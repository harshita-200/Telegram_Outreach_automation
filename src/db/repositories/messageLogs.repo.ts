import type { DB } from '../index.js';
import type { MessageLogRow, MessageLogWithMember, MessageStatus } from '../types.js';

/**
 * The send queue and the audit trail.
 *
 * Every method that moves a row to a terminal state also updates the parent
 * campaign's counter in the same transaction, so the dashboard can trust
 * `campaigns.sent_count` instead of aggregating message_logs on every poll.
 */
export function createMessageLogsRepo(db: DB) {
  const bumpCounter = (column: 'sent_count' | 'failed_count' | 'skipped_count') =>
    db.prepare(`UPDATE campaigns SET ${column} = ${column} + 1 WHERE id = ?`);

  const bumpSent = bumpCounter('sent_count');
  const bumpFailed = bumpCounter('failed_count');
  const bumpSkipped = bumpCounter('skipped_count');

  const insertStmt = db.prepare(
    `INSERT INTO message_logs (campaign_id, member_id, status)
     VALUES (?, ?, 'pending')
     ON CONFLICT(campaign_id, member_id) DO NOTHING`,
  );

  return {
    /**
     * Builds the whole to-do list in one transaction. Idempotent: re-queuing a
     * campaign leaves rows that already exist (and their status) untouched.
     * Returns the number of rows actually created.
     */
    enqueue(campaignId: number, memberIds: number[]): number {
      const run = db.transaction((ids: number[]) => {
        let created = 0;
        for (const memberId of ids) {
          const res = insertStmt.run(campaignId, memberId);
          created += res.changes;
        }
        db.prepare(
          `UPDATE campaigns
              SET total_targets = (SELECT COUNT(*) FROM message_logs WHERE campaign_id = ?)
            WHERE id = ?`,
        ).run(campaignId, campaignId);
        return created;
      });

      return run(memberIds);
    },

    /**
     * Atomically takes ownership of the next unsent row, returning null when the
     * queue is drained. Reading and marking as two statements would let a
     * restarted process racing the old one hand out the same row twice.
     */
    claimNext(campaignId: number): MessageLogRow | null {
      const claim = db.transaction((cid: number): MessageLogRow | null => {
        const row = db
          .prepare<[number], MessageLogRow>(
            `SELECT * FROM message_logs
              WHERE campaign_id = ? AND status = 'pending'
              ORDER BY id
              LIMIT 1`,
          )
          .get(cid);

        if (!row) return null;

        db.prepare(
          `UPDATE message_logs
              SET status = 'processing',
                  attempts = attempts + 1,
                  last_attempt_at = datetime('now')
            WHERE id = ?`,
        ).run(row.id);

        return { ...row, status: 'processing', attempts: row.attempts + 1 };
      });

      return claim.immediate(campaignId);
    },

    markSent(id: number, campaignId: number, renderedMessage: string): void {
      db.transaction(() => {
        db.prepare(
          `UPDATE message_logs
              SET status = 'sent',
                  sent_at = datetime('now'),
                  rendered_message = ?,
                  error_message = NULL
            WHERE id = ?`,
        ).run(renderedMessage, id);
        bumpSent.run(campaignId);
      })();
    },

    markFailed(id: number, campaignId: number, error: string): void {
      db.transaction(() => {
        db.prepare(
          `UPDATE message_logs SET status = 'failed', error_message = ? WHERE id = ?`,
        ).run(error, id);
        bumpFailed.run(campaignId);
      })();
    },

    /** A normal outcome, not an error: terminal, never retried, counted as skipped. */
    markPrivacyRestricted(id: number, campaignId: number, error: string): void {
      db.transaction(() => {
        db.prepare(
          `UPDATE message_logs SET status = 'privacy_restricted', error_message = ? WHERE id = ?`,
        ).run(error, id);
        bumpSkipped.run(campaignId);
      })();
    },

    markSkipped(id: number, campaignId: number, reason: string): void {
      db.transaction(() => {
        db.prepare(
          `UPDATE message_logs SET status = 'skipped', error_message = ? WHERE id = ?`,
        ).run(reason, id);
        bumpSkipped.run(campaignId);
      })();
    },

    releaseForRetry(id: number, error: string): void {
      db.prepare(
        `UPDATE message_logs SET status = 'pending', error_message = ? WHERE id = ?`,
      ).run(error, id);
    },

    /**
     * Refunds the attempt: a FloodWait is Telegram pacing us, not the recipient
     * being unreachable, so it must not consume the row's retry budget.
     */
    releaseForFloodWait(id: number, retryAfterSeconds: number): void {
      db.prepare(
        `UPDATE message_logs
            SET status = 'pending',
                attempts = MAX(attempts - 1, 0),
                retry_after = datetime('now', '+' || ? || ' seconds'),
                error_message = ?
          WHERE id = ?`,
      ).run(retryAfterSeconds, `FloodWait: ${retryAfterSeconds}s`, id);
    },

    /**
     * Startup recovery. A row left in 'processing' belongs to a run that died
     * mid-send. The attempt it consumed is deliberately not refunded, so a row
     * that reliably crashes the sender still exhausts its budget eventually.
     */
    requeueStale(campaignId: number): number {
      const res = db
        .prepare(
          `UPDATE message_logs
              SET status = 'pending',
                  error_message = 'Requeued after interrupted run'
            WHERE campaign_id = ? AND status = 'processing'`,
        )
        .run(campaignId);
      return res.changes;
    },

    byId(id: number): MessageLogRow | undefined {
      return db.prepare<[number], MessageLogRow>('SELECT * FROM message_logs WHERE id = ?').get(id);
    },

    countByStatus(campaignId: number): Record<MessageStatus, number> {
      const rows = db
        .prepare<[number], { status: MessageStatus; n: number }>(
          'SELECT status, COUNT(*) AS n FROM message_logs WHERE campaign_id = ? GROUP BY status',
        )
        .all(campaignId);

      const out: Record<MessageStatus, number> = {
        pending: 0,
        processing: 0,
        sent: 0,
        failed: 0,
        floodwait: 0,
        privacy_restricted: 0,
        skipped: 0,
      };
      for (const r of rows) out[r.status] = r.n;
      return out;
    },

    pendingCount(campaignId: number): number {
      return db
        .prepare<[number], { n: number }>(
          `SELECT COUNT(*) AS n FROM message_logs
            WHERE campaign_id = ? AND status IN ('pending','processing')`,
        )
        .get(campaignId)!.n;
    },

    search(opts: {
      campaignId: number;
      q?: string;
      status?: MessageStatus;
      limit?: number;
      offset?: number;
    }): { rows: MessageLogWithMember[]; total: number } {
      const where = ['ml.campaign_id = @campaignId'];
      const params: Record<string, unknown> = { campaignId: opts.campaignId };

      if (opts.status) {
        where.push('ml.status = @status');
        params.status = opts.status;
      }
      if (opts.q) {
        where.push('(m.username LIKE @q OR m.first_name LIKE @q OR m.last_name LIKE @q)');
        params.q = `%${opts.q}%`;
      }

      const clause = `WHERE ${where.join(' AND ')}`;

      const total = db
        .prepare<Record<string, unknown>, { n: number }>(
          `SELECT COUNT(*) AS n FROM message_logs ml
             JOIN members m ON m.id = ml.member_id ${clause}`,
        )
        .get(params)!.n;

      const rows = db
        .prepare<Record<string, unknown>, MessageLogWithMember>(
          `SELECT ml.*, m.tg_user_id, m.username, m.first_name, m.last_name
             FROM message_logs ml
             JOIN members m ON m.id = ml.member_id
             ${clause}
             ORDER BY ml.id
             LIMIT @limit OFFSET @offset`,
        )
        .all({ ...params, limit: opts.limit ?? 50, offset: opts.offset ?? 0 });

      return { rows, total };
    },
  };
}

export type MessageLogsRepo = ReturnType<typeof createMessageLogsRepo>;
