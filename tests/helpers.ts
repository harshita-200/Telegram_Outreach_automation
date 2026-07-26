import { openDatabase } from '../src/db/index.js';
import { createRepos, type Repos } from '../src/db/repositories/index.js';
import type { ActivityLogger, LogContext } from '../src/lib/logger.js';

export interface RecordedLog {
  level: string;
  event: string;
  message: string;
  ctx?: LogContext;
}

/** Records events instead of writing them, so tests can assert on what was logged. */
export function recordingLogger(): ActivityLogger & { entries: RecordedLog[] } {
  const entries: RecordedLog[] = [];
  const push = (level: string) => (event: string, message: string, ctx?: LogContext) =>
    void entries.push({ level, event, message, ctx });

  return {
    entries,
    info: push('INFO'),
    success: push('SUCCESS'),
    warn: push('WARNING'),
    error: push('ERROR'),
  };
}

/** A fresh, fully migrated in-memory database. Nothing touches the disk. */
export function testRepos(): Repos {
  return createRepos(openDatabase(':memory:'));
}

export function seedGroupWithMembers(
  repos: Repos,
  n: number,
  opts: { botEvery?: number } = {},
): { groupId: number; memberIds: number[] } {
  const group = repos.groups.upsert({
    tgGroupId: '-1001234567890',
    title: 'Startup Founders India',
    username: 'startupfounders',
  });

  const names = ['Rohan', 'Priya', 'Arjun', 'Sneha', 'Vikram', 'Ananya', 'Karan', 'Meera'];

  repos.members.upsertPage(
    Array.from({ length: n }, (_, i) => ({
      tgUserId: String(1000 + i),
      accessHash: String(5000 + i),
      username: `user${i}`,
      firstName: names[i % names.length]!,
      lastName: `Test${i}`,
      isBot: opts.botEvery ? (i + 1) % opts.botEvery === 0 : false,
      isPremium: false,
    })),
    group.id,
  );

  return {
    groupId: group.id,
    memberIds: repos.members.targetsForGroup(group.id).map((m) => m.id),
  };
}
