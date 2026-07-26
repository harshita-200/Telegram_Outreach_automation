import type { Repos } from '../db/repositories/index.js';
import type { ActivityLogger } from '../lib/logger.js';
import type { CampaignRow } from '../db/types.js';
import { validateTemplate } from './template.service.js';
import { env } from '../config/env.js';

export interface CreateCampaignInput {
  name: string;
  groupId: number;
  templateId: number;
  minDelayMs?: number;
  maxDelayMs?: number;
  maxAttempts?: number;
  excludePreviouslyContacted?: boolean;
}

/**
 * Builds the to-do list before a single message goes out.
 *
 * Once every target exists as a 'pending' row, the sender needs no memory of
 * its own, resuming is just "ask for the next pending row", and the dashboard's
 * totals are correct from the moment the campaign is created.
 */
export function createCampaign(
  repos: Repos,
  log: ActivityLogger,
  input: CreateCampaignInput,
): CampaignRow {
  const group = repos.groups.byId(input.groupId);
  if (!group) throw new Error(`Group ${input.groupId} not found`);

  const template = repos.templates.byId(input.templateId);
  if (!template) throw new Error(`Template ${input.templateId} not found`);

  const check = validateTemplate(template.body);
  if (!check.valid) {
    throw new Error(`Template is not valid: ${check.errors.join(' ')}`);
  }

  let targets = repos.members.targetsForGroup(input.groupId);

  if (input.excludePreviouslyContacted) {
    const contacted = previouslyContactedIds(repos);
    targets = targets.filter((m) => !contacted.has(m.id));
  }

  if (targets.length === 0) {
    throw new Error(
      'No eligible members for this group. Scrape it first, or relax the exclusion filter.',
    );
  }

  const campaign = repos.campaigns.create({
    name: input.name,
    groupId: input.groupId,
    templateId: input.templateId,
    minDelayMs: input.minDelayMs ?? env.MIN_DELAY_MS,
    maxDelayMs: input.maxDelayMs ?? env.MAX_DELAY_MS,
    maxAttempts: input.maxAttempts ?? env.MAX_ATTEMPTS,
  });

  const created = repos.messageLogs.enqueue(
    campaign.id,
    targets.map((m) => m.id),
  );

  log.info(
    'campaign.created',
    `Campaign "${input.name}" queued ${created} targets from "${group.title ?? group.tg_group_id}"`,
    { campaignId: campaign.id, meta: { targets: created, templateId: input.templateId } },
  );

  return repos.campaigns.byId(campaign.id)!;
}

/**
 * The UNIQUE constraint stops double-sends within a run; this is the opt-in
 * guard for the separate question of contacting someone across two runs.
 */
function previouslyContactedIds(repos: Repos): Set<number> {
  const rows = repos.db
    .prepare<[], { member_id: number }>(
      "SELECT DISTINCT member_id FROM message_logs WHERE status = 'sent'",
    )
    .all();
  return new Set(rows.map((r) => r.member_id));
}

/** Re-queues failed rows. Rows already 'sent' are untouched, so no one is messaged twice. */
export function retryFailed(repos: Repos, log: ActivityLogger, campaignId: number): number {
  const res = repos.db
    .prepare(
      `UPDATE message_logs
          SET status = 'pending', attempts = 0, error_message = NULL
        WHERE campaign_id = ? AND status = 'failed'`,
    )
    .run(campaignId);

  repos.campaigns.recomputeCounters(campaignId);

  log.info('campaign.retry_failed', `Re-queued ${res.changes} failed rows`, {
    campaignId,
    meta: { requeued: res.changes },
  });

  return res.changes;
}
