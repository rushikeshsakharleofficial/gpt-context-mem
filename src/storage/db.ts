import Database from 'better-sqlite3';
import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { paths } from '../shared/paths.js';

let _db: Database.Database | null = null;

export function getDb(): Database.Database {
  if (!_db) {
    mkdirSync(paths.dataHome, { recursive: true });
    _db = new Database(paths.db);
    _db.pragma('journal_mode = WAL');
    _db.pragma('busy_timeout = 5000');
    _db.pragma('foreign_keys = ON');

    // Load schema
    const schemaPath = fileURLToPath(new URL('./schema.sql', import.meta.url));
    const schema = readFileSync(schemaPath, 'utf8');
    _db.exec(schema);

    // Verify FTS5 is compiled in
    const fts5 = (
      _db
        .prepare("SELECT sqlite_compileoption_used('ENABLE_FTS5') as ok")
        .get() as { ok: number }
    ).ok;
    if (!fts5) {
      throw new Error(
        "better-sqlite3 build does not include FTS5 — rebuild with --enable-fts5"
      );
    }
  }
  return _db;
}

export function closeDb(): void {
  _db?.close();
  _db = null;
}
