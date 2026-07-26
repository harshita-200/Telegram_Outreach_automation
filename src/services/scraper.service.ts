import type { Repos } from '../db/repositories/index.js';
import type { TelegramPort } from '../telegram/port.js';
import type { ActivityLogger } from '../lib/logger.js';
import { classifyError } from '../lib/errors.js';
import { sleep } from '../lib/sleep.js';
import { env } from '../config/env.js';
import type { ScrapeJobRow } from '../db/types.js';

export interface ScrapeOptions {
  identifier: string;
  pageSize?: number;
  /** Ignore an existing checkpoint and re-walk from offset 0. */
  restart?: boolean;
}

export interface ScrapeResult {
  jobId: number;
  groupId: number;
  totalFetched: number;
  newMembers: number;
  resumedFromOffset: number;
}

/**
 * Collects members page by page.
 *
 * The loop order matters: fetch, persist, then advance the checkpoint. A crash
 * therefore leaves the checkpoint pointing at a page already saved, so the worst
 * case is one page re-fetched - and since members are upserted on tg_user_id,
 * replaying a page is a no-op rather than a duplicate.
 */
export async function runScrape(
  repos: Repos,
  tg: TelegramPort,
  log: ActivityLogger,
  opts: ScrapeOptions,
): Promise<ScrapeResult> {
  const pageSize = opts.pageSize ?? env.SCRAPE_PAGE_SIZE;

  const resolved = await tg.resolveGroup(opts.identifier);
  const group = repos.groups.upsert({
    tgGroupId: resolved.tgGroupId,
    username: resolved.username,
    title: resolved.title,
    accessHash: resolved.accessHash,
    memberCount: resolved.memberCount,
  });

  const job = pickJob(repos, group.id, opts.restart ?? false);
  const startOffset = opts.restart ? 0 : job.last_offset;

  repos.scrapeJobs.start(job.id);

  log.info('scrape.started', `Scraping "${resolved.title ?? opts.identifier}" from offset ${startOffset}`, {
    scrapeJobId: job.id,
    meta: { groupId: group.id, pageSize, resumed: startOffset > 0 },
  });

  let offset = startOffset;
  let totalFetched = 0;
  let newMembers = 0;

  try {
    for (;;) {
      const page = await fetchPageWithFloodWaitHandling(tg, log, job.id, opts.identifier, offset, pageSize);

      // Telegram gives no total up front; an empty page is the end signal.
      if (page.length === 0) break;

      const { saved, newMembers: fresh } = repos.members.upsertPage(
        page.map((m) => ({
          tgUserId: m.tgUserId,
          accessHash: m.accessHash,
          username: m.username,
          firstName: m.firstName,
          lastName: m.lastName,
          phone: m.phone,
          isBot: m.isBot,
          isPremium: m.isPremium,
        })),
        group.id,
      );

      offset += page.length;
      totalFetched += saved;
      newMembers += fresh;

      repos.scrapeJobs.checkpoint(job.id, offset, saved, fresh);

      log.info('scrape.page', `Saved ${saved} members (${fresh} new), offset now ${offset}`, {
        scrapeJobId: job.id,
        meta: { offset, saved, fresh },
      });

      await sleep(1000);

      if (page.length < pageSize) break;
    }

    repos.scrapeJobs.finish(job.id, 'completed');
    repos.groups.markScraped(group.id);

    log.success(
      'scrape.completed',
      `Finished "${resolved.title ?? opts.identifier}": ${totalFetched} fetched, ${newMembers} new`,
      { scrapeJobId: job.id, meta: { groupId: group.id, totalFetched, newMembers } },
    );

    return {
      jobId: job.id,
      groupId: group.id,
      totalFetched,
      newMembers,
      resumedFromOffset: startOffset,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    repos.scrapeJobs.finish(job.id, 'failed', message);
    log.error('scrape.failed', `Scrape failed at offset ${offset}: ${message}`, {
      scrapeJobId: job.id,
      meta: { offset },
    });
    throw err;
  }
}

/** Reuses an interrupted job so its checkpoint survives. */
function pickJob(repos: Repos, groupId: number, restart: boolean): ScrapeJobRow {
  if (restart) return repos.scrapeJobs.create(groupId);
  return repos.scrapeJobs.resumable(groupId) ?? repos.scrapeJobs.create(groupId);
}

/** Absorbs a FloodWait in place - the checkpoint is durable, so waiting costs only time. */
async function fetchPageWithFloodWaitHandling(
  tg: TelegramPort,
  log: ActivityLogger,
  jobId: number,
  identifier: string,
  offset: number,
  limit: number,
) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await tg.fetchMembers(identifier, offset, limit);
    } catch (err) {
      const classified = classifyError(err);

      if (classified.kind === 'flood_wait') {
        const wait = classified.waitSeconds ?? 60;
        log.warn('scrape.floodwait', `Telegram asked us to wait ${wait}s at offset ${offset}`, {
          scrapeJobId: jobId,
          meta: { offset, waitSeconds: wait },
        });
        await sleep((wait + 2) * 1000);
        continue;
      }

      if (classified.kind === 'retry' && attempt < 3) {
        log.warn('scrape.retry', `Page fetch failed (attempt ${attempt}/3): ${classified.message}`, {
          scrapeJobId: jobId,
        });
        await sleep(2000 * attempt);
        continue;
      }

      throw err;
    }
  }

  throw new Error(`Failed to fetch members at offset ${offset} after 3 attempts`);
}
