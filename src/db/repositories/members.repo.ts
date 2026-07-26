import type { DB } from '../index.js';
import { fromBool } from '../index.js';
import type { MemberRow } from '../types.js';

export interface MemberInput {
  tgUserId: string;
  accessHash?: string | null;
  username?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  isBot?: boolean;
  isPremium?: boolean;
}

export function createMembersRepo(db: DB) {
  const upsertStmt = db.prepare(
    `INSERT INTO members
       (tg_user_id, access_hash, username, first_name, last_name, phone, is_bot, is_premium)
     VALUES
       (@tgUserId, @accessHash, @username, @firstName, @lastName, @phone, @isBot, @isPremium)
     ON CONFLICT(tg_user_id) DO UPDATE SET
       access_hash = COALESCE(excluded.access_hash, members.access_hash),
       username    = excluded.username,
       first_name  = excluded.first_name,
       last_name   = excluded.last_name,
       phone       = COALESCE(excluded.phone, members.phone),
       is_bot      = excluded.is_bot,
       is_premium  = excluded.is_premium,
       updated_at  = datetime('now')`,
  );

  const linkStmt = db.prepare(
    `INSERT INTO member_groups (member_id, group_id)
     VALUES (?, ?)
     ON CONFLICT(member_id, group_id) DO NOTHING`,
  );

  const idStmt = db.prepare<[string], { id: number }>(
    'SELECT id FROM members WHERE tg_user_id = ?',
  );

  return {
    /**
     * Saves one page of scraped members and links them to the group, in a single
     * transaction, so an interrupted scrape loses at most the page in flight.
     */
    upsertPage(members: MemberInput[], groupId: number): { saved: number; newMembers: number } {
      const run = db.transaction((batch: MemberInput[]) => {
        let newMembers = 0;

        for (const m of batch) {
          const existing = idStmt.get(m.tgUserId);

          upsertStmt.run({
            tgUserId: m.tgUserId,
            accessHash: m.accessHash ?? null,
            username: m.username ?? null,
            firstName: m.firstName ?? null,
            lastName: m.lastName ?? null,
            phone: m.phone ?? null,
            isBot: fromBool(m.isBot ?? false),
            isPremium: fromBool(m.isPremium ?? false),
          });

          const id = existing?.id ?? idStmt.get(m.tgUserId)!.id;
          linkStmt.run(id, groupId);

          if (!existing) newMembers++;
        }

        return newMembers;
      });

      const newMembers = run(members);
      return { saved: members.length, newMembers };
    },

    byId(id: number): MemberRow | undefined {
      return db.prepare<[number], MemberRow>('SELECT * FROM members WHERE id = ?').get(id);
    },

    byTgId(tgUserId: string): MemberRow | undefined {
      return db
        .prepare<[string], MemberRow>('SELECT * FROM members WHERE tg_user_id = ?')
        .get(tgUserId);
    },

    /** Bots are excluded here rather than at send time - no point queueing them. */
    targetsForGroup(groupId: number): MemberRow[] {
      return db
        .prepare<[number], MemberRow>(
          `SELECT m.* FROM members m
             JOIN member_groups mg ON mg.member_id = m.id
            WHERE mg.group_id = ? AND m.is_bot = 0
            ORDER BY m.id`,
        )
        .all(groupId);
    },

    search(opts: { groupId?: number; q?: string; limit?: number; offset?: number }): {
      rows: MemberRow[];
      total: number;
    } {
      const where: string[] = [];
      const params: Record<string, unknown> = {};

      if (opts.groupId) {
        where.push('m.id IN (SELECT member_id FROM member_groups WHERE group_id = @groupId)');
        params.groupId = opts.groupId;
      }
      if (opts.q) {
        where.push(
          '(m.username LIKE @q OR m.first_name LIKE @q OR m.last_name LIKE @q OR m.tg_user_id LIKE @q)',
        );
        params.q = `%${opts.q}%`;
      }

      const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';

      const total =
        db
          .prepare<Record<string, unknown>, { n: number }>(
            `SELECT COUNT(*) AS n FROM members m ${clause}`,
          )
          .get(params)?.n ?? 0;

      const rows = db
        .prepare<Record<string, unknown>, MemberRow>(
          `SELECT m.* FROM members m ${clause} ORDER BY m.id DESC LIMIT @limit OFFSET @offset`,
        )
        .all({ ...params, limit: opts.limit ?? 50, offset: opts.offset ?? 0 });

      return { rows, total };
    },

    countAll(): number {
      return db.prepare<[], { n: number }>('SELECT COUNT(*) AS n FROM members').get()!.n;
    },
  };
}

export type MembersRepo = ReturnType<typeof createMembersRepo>;
