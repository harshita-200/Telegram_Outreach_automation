import type { DB } from '../index.js';
import type { LogLevel, SystemLogRow } from '../types.js';

export function createSystemLogsRepo(db: DB) {
  return {
    write(entry: {
      level: LogLevel;
      event: string;
      message: string;
      campaignId?: number | null;
      scrapeJobId?: number | null;
      memberId?: number | null;
      meta?: unknown;
    }): void {
      db.prepare(
        `INSERT INTO system_logs (level, event, message, campaign_id, scrape_job_id, member_id, meta)
         VALUES (@level, @event, @message, @campaignId, @scrapeJobId, @memberId, @meta)`,
      ).run({
        level: entry.level,
        event: entry.event,
        message: entry.message,
        campaignId: entry.campaignId ?? null,
        scrapeJobId: entry.scrapeJobId ?? null,
        memberId: entry.memberId ?? null,
        meta: entry.meta === undefined ? null : JSON.stringify(entry.meta),
      });
    },

    search(opts: {
      level?: LogLevel;
      campaignId?: number;
      q?: string;
      limit?: number;
      offset?: number;
    }): { rows: SystemLogRow[]; total: number } {
      const where: string[] = [];
      const params: Record<string, unknown> = {};

      if (opts.level) {
        where.push('level = @level');
        params.level = opts.level;
      }
      if (opts.campaignId) {
        where.push('campaign_id = @campaignId');
        params.campaignId = opts.campaignId;
      }
      if (opts.q) {
        where.push('(message LIKE @q OR event LIKE @q)');
        params.q = `%${opts.q}%`;
      }

      const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';

      const total = db
        .prepare<Record<string, unknown>, { n: number }>(
          `SELECT COUNT(*) AS n FROM system_logs ${clause}`,
        )
        .get(params)!.n;

      const rows = db
        .prepare<Record<string, unknown>, SystemLogRow>(
          `SELECT * FROM system_logs ${clause} ORDER BY id DESC LIMIT @limit OFFSET @offset`,
        )
        .all({ ...params, limit: opts.limit ?? 100, offset: opts.offset ?? 0 });

      return { rows, total };
    },
  };
}

export type SystemLogsRepo = ReturnType<typeof createSystemLogsRepo>;
