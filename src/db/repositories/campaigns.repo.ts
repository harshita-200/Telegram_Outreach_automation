import type { DB } from '../index.js';
import type { CampaignRow, CampaignStatus } from '../types.js';

export function createCampaignsRepo(db: DB) {
  return {
    create(input: {
      name: string;
      groupId: number;
      templateId: number;
      minDelayMs: number;
      maxDelayMs: number;
      maxAttempts: number;
    }): CampaignRow {
      const res = db
        .prepare(
          `INSERT INTO campaigns (name, group_id, template_id, min_delay_ms, max_delay_ms, max_attempts)
           VALUES (@name, @groupId, @templateId, @minDelayMs, @maxDelayMs, @maxAttempts)`,
        )
        .run(input);
      return this.byId(Number(res.lastInsertRowid))!;
    },

    byId(id: number): CampaignRow | undefined {
      return db.prepare<[number], CampaignRow>('SELECT * FROM campaigns WHERE id = ?').get(id);
    },

    all(): CampaignRow[] {
      return db.prepare<[], CampaignRow>('SELECT * FROM campaigns ORDER BY id DESC').all();
    },

    running(): CampaignRow[] {
      return db
        .prepare<[], CampaignRow>("SELECT * FROM campaigns WHERE status = 'running' ORDER BY id")
        .all();
    },

    setStatus(id: number, status: CampaignStatus, reason?: string): void {
      db.prepare(
        `UPDATE campaigns
            SET status = @status,
                paused_reason = @reason,
                started_at = CASE WHEN @status = 'running' AND started_at IS NULL
                                  THEN datetime('now') ELSE started_at END,
                finished_at = CASE WHEN @status IN ('completed','failed')
                                  THEN datetime('now') ELSE NULL END
          WHERE id = @id`,
      ).run({ id, status, reason: reason ?? null });
    },

    fail(id: number, error: string): void {
      db.prepare(
        `UPDATE campaigns
            SET status = 'failed', error_message = ?, finished_at = datetime('now')
          WHERE id = ?`,
      ).run(error, id);
    },

    /**
     * Rebuilds the cached counters from message_logs. They are maintained
     * incrementally during a run; this reconciles a campaign interrupted
     * between the two writes of a transaction.
     */
    recomputeCounters(id: number): void {
      db.prepare(
        `UPDATE campaigns SET
           total_targets = (SELECT COUNT(*) FROM message_logs WHERE campaign_id = @id),
           sent_count    = (SELECT COUNT(*) FROM message_logs WHERE campaign_id = @id AND status = 'sent'),
           failed_count  = (SELECT COUNT(*) FROM message_logs WHERE campaign_id = @id AND status = 'failed'),
           skipped_count = (SELECT COUNT(*) FROM message_logs WHERE campaign_id = @id
                              AND status IN ('skipped','privacy_restricted'))
         WHERE id = @id`,
      ).run({ id });
    },
  };
}

export type CampaignsRepo = ReturnType<typeof createCampaignsRepo>;
