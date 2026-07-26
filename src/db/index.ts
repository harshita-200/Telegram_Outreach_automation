import Database from 'better-sqlite3';
import { readFileSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../config/env.js';

export type DB = Database.Database;

const here = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = join(here, 'migrations');

/** Opens a database and brings it up to date. Tests pass ':memory:'. */
export function openDatabase(file: string = env.DATABASE_FILE): DB {
  if (file !== ':memory:') {
    mkdirSync(dirname(resolve(file)), { recursive: true });
  }

  const db = new Database(file);

  // WAL lets the dashboard read while a campaign is mid-write.
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  migrate(db);
  return db;
}

/** Applies every migration not yet recorded, in filename order. */
export function migrate(db: DB): string[] {
  db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      name        TEXT PRIMARY KEY,
      applied_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const applied = new Set(
    db.prepare<[], { name: string }>('SELECT name FROM _migrations').all().map((r) => r.name),
  );

  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const ran: string[] = [];

  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8');

    db.transaction(() => {
      db.exec(sql);
      db.prepare('INSERT INTO _migrations (name) VALUES (?)').run(file);
    })();

    ran.push(file);
  }

  return ran;
}

export const toBool = (v: number | null | undefined): boolean => v === 1;
export const fromBool = (v: boolean): number => (v ? 1 : 0);

let singleton: DB | null = null;

export function db(): DB {
  if (!singleton) singleton = openDatabase();
  return singleton;
}

export function closeDatabase(): void {
  singleton?.close();
  singleton = null;
}
