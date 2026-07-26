/** `npm run migrate` - creates the database and applies the schema. */
import { openDatabase } from './index.js';
import { env } from '../config/env.js';

const db = openDatabase();

const tables = db
  .prepare<[], { name: string }>(
    `SELECT name FROM sqlite_master
     WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != '_migrations'
     ORDER BY name`,
  )
  .all();

console.log(`Database ready at ${env.DATABASE_FILE}`);
console.log(`Tables (${tables.length}): ${tables.map((t) => t.name).join(', ')}`);

db.close();
