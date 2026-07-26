import type { DB } from '../index.js';
import type { ScrapeJobRow, ScrapeJobStatus } from '../types.js';

export function createScrapeJobsRepo(db: DB) {
  return {
    create(groupId: number): ScrapeJobRow {
      const res = db.prepare('INSERT INTO scrape_jobs (group_id) VALUES (?)').run(groupId);
      return this.byId(Number(res.lastInsertRowid))!;
    },

    byId(id: number): ScrapeJobRow | undefined {
      return db.prepare<[number], ScrapeJobRow>('SELECT * FROM scrape_jobs WHERE id = ?').get(id);
    },

    all(limit = 50): ScrapeJobRow[] {
      return db
        .prepare<[number], ScrapeJobRow>('SELECT * FROM scrape_jobs ORDER BY id DESC LIMIT ?')
        .all(limit);
    },

    /**
     * An interrupted job for this group, if one exists. Its last_offset is still
     * a valid checkpoint, so the next run continues from there.
     */
    resumable(groupId: number): ScrapeJobRow | undefined {
      return db
        .prepare<[number], ScrapeJobRow>(
          `SELECT * FROM scrape_jobs
            WHERE group_id = ? AND status IN ('running','pending')
            ORDER BY id DESC LIMIT 1`,
        )
        .get(groupId);
    },

    start(id: number): void {
      db.prepare(
        `UPDATE scrape_jobs SET status = 'running', started_at = COALESCE(started_at, datetime('now'))
          WHERE id = ?`,
      ).run(id);
    },

    checkpoint(id: number, lastOffset: number, fetchedDelta: number, newDelta: number): void {
      db.prepare(
        `UPDATE scrape_jobs
            SET last_offset = ?,
                total_fetched = total_fetched + ?,
                new_members = new_members + ?
          WHERE id = ?`,
      ).run(lastOffset, fetchedDelta, newDelta, id);
    },

    finish(id: number, status: Extract<ScrapeJobStatus, 'completed' | 'failed'>, error?: string): void {
      db.prepare(
        `UPDATE scrape_jobs
            SET status = ?, error_message = ?, finished_at = datetime('now')
          WHERE id = ?`,
      ).run(status, error ?? null, id);
    },
  };
}

export type ScrapeJobsRepo = ReturnType<typeof createScrapeJobsRepo>;
