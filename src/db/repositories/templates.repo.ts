import type { DB } from '../index.js';
import type { TemplateRow } from '../types.js';

export function createTemplatesRepo(db: DB) {
  return {
    create(name: string, body: string): TemplateRow {
      const res = db
        .prepare('INSERT INTO message_templates (name, body) VALUES (?, ?)')
        .run(name, body);
      return this.byId(Number(res.lastInsertRowid))!;
    },

    byId(id: number): TemplateRow | undefined {
      return db
        .prepare<[number], TemplateRow>('SELECT * FROM message_templates WHERE id = ?')
        .get(id);
    },

    all(): TemplateRow[] {
      return db
        .prepare<[], TemplateRow>('SELECT * FROM message_templates ORDER BY id DESC')
        .all();
    },

    update(id: number, name: string, body: string): void {
      db.prepare('UPDATE message_templates SET name = ?, body = ? WHERE id = ?').run(
        name,
        body,
        id,
      );
    },

    remove(id: number): void {
      db.prepare('DELETE FROM message_templates WHERE id = ?').run(id);
    },
  };
}

export type TemplatesRepo = ReturnType<typeof createTemplatesRepo>;
