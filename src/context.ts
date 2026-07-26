import { db as openSingleton, type DB } from './db/index.js';
import { createRepos, type Repos } from './db/repositories/index.js';
import { createActivityLogger, type ActivityLogger } from './lib/logger.js';
import { GramJsTelegramClient } from './telegram/gramjs.client.js';
import type { TelegramPort } from './telegram/port.js';
import { Runner } from './services/runner.js';

/**
 * Everything the HTTP layer needs, assembled once. `telegram` is typed as the
 * port rather than the concrete client so the server can be booted against
 * MockTelegramClient.
 */
export interface AppContext {
  db: DB;
  repos: Repos;
  log: ActivityLogger;
  telegram: TelegramPort;
  runner: Runner;
}

export function createContext(overrides: Partial<AppContext> = {}): AppContext {
  const db = overrides.db ?? openSingleton();
  const repos = overrides.repos ?? createRepos(db);
  const log = overrides.log ?? createActivityLogger(repos);
  const telegram = overrides.telegram ?? new GramJsTelegramClient();
  const runner = overrides.runner ?? new Runner(repos, telegram, log);

  return { db, repos, log, telegram, runner };
}
