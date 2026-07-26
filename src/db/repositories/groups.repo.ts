import type { DB } from '../index.js';
import type { GroupRow } from '../types.js';

export function createGroupsRepo(db: DB) {
  return {
    upsert(input: {
      tgGroupId: string;
      username?: string | null;
      title?: string | null;
      accessHash?: string | null;
      memberCount?: number | null;
    }): GroupRow {
      db.prepare(
        `INSERT INTO groups (tg_group_id, username, title, access_hash, member_count)
         VALUES (@tgGroupId, @username, @title, @accessHash, @memberCount)
         ON CONFLICT(tg_group_id) DO UPDATE SET
           username     = COALESCE(excluded.username,     groups.username),
           title        = COALESCE(excluded.title,        groups.title),
           access_hash  = COALESCE(excluded.access_hash,  groups.access_hash),
           member_count = COALESCE(excluded.member_count, groups.member_count)`,
      ).run({
        tgGroupId: input.tgGroupId,
        username: input.username ?? null,
        title: input.title ?? null,
        accessHash: input.accessHash ?? null,
        memberCount: input.memberCount ?? null,
      });

      return this.byTgId(input.tgGroupId)!;
    },

    byId(id: number): GroupRow | undefined {
      return db.prepare<[number], GroupRow>('SELECT * FROM groups WHERE id = ?').get(id);
    },

    byTgId(tgGroupId: string): GroupRow | undefined {
      return db
        .prepare<[string], GroupRow>('SELECT * FROM groups WHERE tg_group_id = ?')
        .get(tgGroupId);
    },

    all(): GroupRow[] {
      return db
        .prepare<[], GroupRow>('SELECT * FROM groups ORDER BY last_scraped_at DESC, id DESC')
        .all();
    },

    markScraped(id: number): void {
      db.prepare("UPDATE groups SET last_scraped_at = datetime('now') WHERE id = ?").run(id);
    },

    memberCount(id: number): number {
      const row = db
        .prepare<[number], { n: number }>(
          'SELECT COUNT(*) AS n FROM member_groups WHERE group_id = ?',
        )
        .get(id);
      return row?.n ?? 0;
    },
  };
}

export type GroupsRepo = ReturnType<typeof createGroupsRepo>;
