import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA_SQL } from './schema';
import { seedInitialData, type SeedOptions } from './seed';

export interface DatabaseContext {
  db: DatabaseSync;
  dbPath: string;
}

/**
 * Menentukan path dinamis %APPDATA%\RanumPos\pos.db (tanpa hardcode username Windows).
 * Di Electron main process, appDataDir diteruskan dari app.getPath('appData').
 */
export function resolveDefaultDbPath(appDataDir: string): string {
  const dir = path.join(appDataDir, 'RanumPos');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, 'pos.db');
}

/**
 * Membuka koneksi SQLite, mengaktifkan WAL mode + Foreign Keys,
 * menjalankan migrasi skema 9 tabel + 14 index + trigger append-only,
 * serta melakukan seed data awal secara idempoten.
 */
export function initDatabase(dbPath: string, seedOptions?: SeedOptions): DatabaseContext {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }

  db.exec(SCHEMA_SQL);
  seedInitialData(db, seedOptions);

  return { db, dbPath };
}
