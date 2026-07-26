import { env } from './config/env.js';
import { createContext } from './context.js';
import { createServer } from './web/server.js';
import { baseLogger } from './lib/logger.js';
import { closeDatabase } from './db/index.js';

const ctx = createContext();

// Anything the database still believes is running was interrupted by a crash or
// a shutdown, not paused on purpose. Pick it back up before serving requests.
const resumed = ctx.runner.resumeInterrupted();
if (resumed.length > 0) {
  baseLogger.info({ campaigns: resumed }, 'Resumed interrupted campaigns');
}

const server = createServer(ctx).listen(env.PORT, () => {
  baseLogger.info(`Dashboard API listening on http://localhost:${env.PORT}`);
  if (!env.TELEGRAM_SESSION) {
    baseLogger.warn('No TELEGRAM_SESSION set - run `npm run login` before scraping or sending.');
  }
});

async function shutdown(signal: string) {
  baseLogger.info(`${signal} received - finishing in-flight work`);
  server.close();
  await ctx.runner.shutdown();
  await ctx.telegram.disconnect().catch(() => undefined);
  closeDatabase();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
