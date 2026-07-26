import type { Repos } from '../db/repositories/index.js';
import type { TelegramPort } from '../telegram/port.js';
import type { ActivityLogger } from '../lib/logger.js';
import { classifyError } from '../lib/errors.js';
import { interruptibleSleep, jitteredDelay } from '../lib/sleep.js';
import { renderTemplate } from './template.service.js';

export interface RunSummary {
  campaignId: number;
  sent: number;
  failed: number;
  skipped: number;
  floodWaits: number;
  requeuedOnStart: number;
  finalStatus: string;
}

/**
 * Works through the queue.
 *
 * The loop holds no list in memory - it asks the database for the next pending
 * row every iteration. That is why resuming after a crash needed no special
 * code: a restarted process asks the same question and gets the right answer.
 */
export async function runCampaign(
  repos: Repos,
  tg: TelegramPort,
  log: ActivityLogger,
  campaignId: number,
  control: { isCancelled: () => boolean } = { isCancelled: () => false },
): Promise<RunSummary> {
  const campaign = repos.campaigns.byId(campaignId);
  if (!campaign) throw new Error(`Campaign ${campaignId} not found`);

  const template = repos.templates.byId(campaign.template_id);
  if (!template) throw new Error(`Template ${campaign.template_id} not found`);

  const requeued = repos.messageLogs.requeueStale(campaignId);
  if (requeued > 0) {
    log.warn('campaign.recovered', `Re-queued ${requeued} rows left mid-send by a previous run`, {
      campaignId,
      meta: { requeued },
    });
  }

  repos.campaigns.recomputeCounters(campaignId);
  repos.campaigns.setStatus(campaignId, 'running');
  log.info('campaign.started', `Campaign "${campaign.name}" is running`, { campaignId });

  if (!tg.isConnected()) await tg.connect();

  const summary: RunSummary = {
    campaignId,
    sent: 0,
    failed: 0,
    skipped: 0,
    floodWaits: 0,
    requeuedOnStart: requeued,
    finalStatus: 'running',
  };

  try {
    for (;;) {
      // A pause requested from the dashboard lands in the database; re-reading
      // the row each iteration is how the loop notices.
      const current = repos.campaigns.byId(campaignId)!;
      if (current.status !== 'running' || control.isCancelled()) {
        log.info('campaign.stopped', `Campaign stopped (status: ${current.status})`, {
          campaignId,
        });
        summary.finalStatus = current.status;
        return summary;
      }

      const row = repos.messageLogs.claimNext(campaignId);

      if (!row) {
        repos.campaigns.setStatus(campaignId, 'completed');
        repos.campaigns.recomputeCounters(campaignId);
        summary.finalStatus = 'completed';
        log.success(
          'campaign.completed',
          `Campaign "${campaign.name}" finished: ${summary.sent} sent, ${summary.failed} failed, ${summary.skipped} skipped`,
          { campaignId, meta: summary },
        );
        return summary;
      }

      const member = repos.members.byId(row.member_id);
      if (!member) {
        repos.messageLogs.markSkipped(row.id, campaignId, 'Member record disappeared');
        summary.skipped++;
        continue;
      }

      const text = renderTemplate(template.body, {
        first_name: member.first_name,
        last_name: member.last_name,
        username: member.username,
      });

      try {
        await tg.sendMessage(
          {
            tgUserId: member.tg_user_id,
            accessHash: member.access_hash,
            username: member.username,
          },
          text,
        );

        repos.messageLogs.markSent(row.id, campaignId, text);
        summary.sent++;

        log.success('message.sent', `Sent to ${describe(member)}`, {
          campaignId,
          memberId: member.id,
        });
      } catch (err) {
        const outcome = classifyError(err);

        switch (outcome.kind) {
          case 'flood_wait': {
            const wait = outcome.waitSeconds ?? 60;
            summary.floodWaits++;

            repos.messageLogs.releaseForFloodWait(row.id, wait);

            log.warn('message.floodwait', `Telegram asked us to wait ${wait}s - pausing`, {
              campaignId,
              memberId: member.id,
              meta: { waitSeconds: wait },
            });

            const completed = await interruptibleSleep(
              (wait + 2) * 1000,
              () => control.isCancelled() || repos.campaigns.byId(campaignId)?.status !== 'running',
            );
            if (!completed) {
              summary.finalStatus = repos.campaigns.byId(campaignId)?.status ?? 'paused';
              return summary;
            }
            continue;
          }

          case 'privacy': {
            repos.messageLogs.markPrivacyRestricted(row.id, campaignId, outcome.message);
            summary.skipped++;
            log.info('message.privacy', `${describe(member)} does not accept DMs - skipped`, {
              campaignId,
              memberId: member.id,
            });
            break;
          }

          case 'permanent': {
            repos.messageLogs.markSkipped(row.id, campaignId, outcome.message);
            summary.skipped++;
            log.info('message.unreachable', `${describe(member)} is unreachable - skipped`, {
              campaignId,
              memberId: member.id,
              meta: { reason: outcome.message },
            });
            break;
          }

          case 'abort_campaign': {
            // The account itself is flagged. Continuing deepens the restriction
            // and risks a ban, so the run stops and the row stays claimable.
            repos.messageLogs.releaseForRetry(row.id, outcome.message);
            repos.campaigns.setStatus(campaignId, 'paused', `Telegram: ${outcome.message}`);
            repos.campaigns.recomputeCounters(campaignId);
            summary.finalStatus = 'paused';

            log.error(
              'campaign.paused',
              `Telegram flagged this account (${outcome.message}). Campaign paused - do not resume immediately.`,
              { campaignId, memberId: member.id },
            );
            return summary;
          }

          case 'retry':
          default: {
            if (row.attempts >= campaign.max_attempts) {
              repos.messageLogs.markFailed(row.id, campaignId, outcome.message);
              summary.failed++;
              log.error(
                'message.failed',
                `Giving up on ${describe(member)} after ${row.attempts} attempts: ${outcome.message}`,
                { campaignId, memberId: member.id },
              );
            } else {
              repos.messageLogs.releaseForRetry(row.id, outcome.message);
              log.warn(
                'message.retry',
                `Attempt ${row.attempts}/${campaign.max_attempts} failed for ${describe(member)}: ${outcome.message}`,
                { campaignId, memberId: member.id },
              );
            }
            break;
          }
        }
      }

      // Applied after every attempt, not just successes: a failure still cost a
      // request, so it still counts against the rate budget.
      const delay = jitteredDelay(campaign.min_delay_ms, campaign.max_delay_ms);
      if (delay > 0) {
        const completed = await interruptibleSleep(
          delay,
          () => control.isCancelled() || repos.campaigns.byId(campaignId)?.status !== 'running',
        );
        if (!completed) {
          summary.finalStatus = repos.campaigns.byId(campaignId)?.status ?? 'paused';
          return summary;
        }
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    repos.campaigns.fail(campaignId, message);
    summary.finalStatus = 'failed';
    log.error('campaign.failed', `Campaign crashed: ${message}`, { campaignId });
    throw err;
  }
}

function describe(m: { username: string | null; first_name: string | null; tg_user_id: string }) {
  return m.username ? `@${m.username}` : (m.first_name ?? m.tg_user_id);
}
