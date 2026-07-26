import 'dotenv/config';
import { z } from 'zod';

/**
 * Environment is parsed once, at import time, and fails loudly.
 * A missing API hash should stop the process now - not three hours into a
 * campaign when the client finally tries to reconnect.
 */
const schema = z.object({
  TELEGRAM_API_ID: z.coerce.number().int().positive().optional(),
  TELEGRAM_API_HASH: z.string().min(1).optional(),
  TELEGRAM_PHONE: z.string().min(1).optional(),
  TELEGRAM_SESSION: z.string().default(''),

  DATABASE_FILE: z.string().default('./data/outreach.db'),
  LOG_FILE: z.string().default('./data/activity.log'),

  PORT: z.coerce.number().int().positive().default(3000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),

  MIN_DELAY_MS: z.coerce.number().int().nonnegative().default(30_000),
  MAX_DELAY_MS: z.coerce.number().int().nonnegative().default(90_000),
  MAX_ATTEMPTS: z.coerce.number().int().positive().default(3),
  SCRAPE_PAGE_SIZE: z.coerce.number().int().positive().max(200).default(200),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues
    .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
    .join('\n');
  throw new Error(`Invalid environment configuration:\n${issues}`);
}

export const env = parsed.data;

if (env.MIN_DELAY_MS > env.MAX_DELAY_MS) {
  throw new Error('MIN_DELAY_MS must be less than or equal to MAX_DELAY_MS');
}

/** Telegram credentials are only required for real runs, never for tests. */
export function requireTelegramCredentials(): {
  apiId: number;
  apiHash: string;
  phone: string;
} {
  const { TELEGRAM_API_ID, TELEGRAM_API_HASH, TELEGRAM_PHONE } = env;
  if (!TELEGRAM_API_ID || !TELEGRAM_API_HASH || !TELEGRAM_PHONE) {
    throw new Error(
      'Missing Telegram credentials. Set TELEGRAM_API_ID, TELEGRAM_API_HASH and ' +
        'TELEGRAM_PHONE in .env - get the first two from https://my.telegram.org/apps',
    );
  }
  return { apiId: TELEGRAM_API_ID, apiHash: TELEGRAM_API_HASH, phone: TELEGRAM_PHONE };
}
