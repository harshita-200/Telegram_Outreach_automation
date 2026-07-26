import pino from 'pino';
import pretty from 'pino-pretty';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { env } from '../config/env.js';
import type { LogLevel } from '../db/types.js';
import type { Repos } from '../db/repositories/index.js';

/** Every event is written twice: to the log file, and to system_logs for the dashboard. */

mkdirSync(dirname(resolve(env.LOG_FILE)), { recursive: true });

const streams: pino.StreamEntry[] = [
  { level: 'debug', stream: pino.destination({ dest: env.LOG_FILE, sync: false, mkdir: true }) },
];

// pino-pretty runs in-process rather than through pino.transport(), which would
// spawn a worker thread and misbehave in the CLI entry points and test runner.
if (env.NODE_ENV !== 'production') {
  streams.push({
    level: 'debug',
    stream: pretty({ colorize: true, translateTime: 'SYS:HH:MM:ss', ignore: 'pid,hostname' }),
  });
}

export const baseLogger = pino({ level: 'debug' }, pino.multistream(streams));

const PINO_LEVEL: Record<LogLevel, 'info' | 'warn' | 'error'> = {
  INFO: 'info',
  SUCCESS: 'info',
  WARNING: 'warn',
  ERROR: 'error',
};

export interface ActivityLogger {
  info(event: string, message: string, ctx?: LogContext): void;
  success(event: string, message: string, ctx?: LogContext): void;
  warn(event: string, message: string, ctx?: LogContext): void;
  error(event: string, message: string, ctx?: LogContext): void;
}

export interface LogContext {
  campaignId?: number | null;
  scrapeJobId?: number | null;
  memberId?: number | null;
  meta?: unknown;
}

export function createActivityLogger(repos: Repos): ActivityLogger {
  const write = (level: LogLevel, event: string, message: string, ctx: LogContext = {}) => {
    baseLogger[PINO_LEVEL[level]]({ level_label: level, event, ...ctx }, message);

    // A logging failure must never take down a running campaign.
    try {
      repos.systemLogs.write({ level, event, message, ...ctx });
    } catch (err) {
      baseLogger.error({ err }, 'Failed to persist log entry to system_logs');
    }
  };

  return {
    info: (e, m, c) => write('INFO', e, m, c),
    success: (e, m, c) => write('SUCCESS', e, m, c),
    warn: (e, m, c) => write('WARNING', e, m, c),
    error: (e, m, c) => write('ERROR', e, m, c),
  };
}

/** For CLI paths that have no database. */
export const consoleOnlyLogger: ActivityLogger = {
  info: (e, m) => baseLogger.info({ event: e }, m),
  success: (e, m) => baseLogger.info({ event: e }, m),
  warn: (e, m) => baseLogger.warn({ event: e }, m),
  error: (e, m) => baseLogger.error({ event: e }, m),
};
