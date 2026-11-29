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

function runSafeMigrations(db: DatabaseSync): void {
  const txColumns = db.prepare(`PRAGMA table_info(transactions)`).all() as Array<{ name: string }>;
  const txColNames = new Set(txColumns.map((c) => c.name));

  if (!txColNames.has('voucher_id')) {
    db.exec(`ALTER TABLE transactions ADD COLUMN voucher_id INTEGER REFERENCES vouchers(id) ON DELETE SET NULL;`);
  }
  if (!txColNames.has('voucher_code')) {
    db.exec(`ALTER TABLE transactions ADD COLUMN voucher_code TEXT;`);
  }

  const stockLogCols = db.prepare(`PRAGMA table_info(stock_logs)`).all() as Array<{ name: string }>;
  const stockLogColNames = new Set(stockLogCols.map((c) => c.name));

  if (!stockLogColNames.has('supplier_id')) {
    db.exec(`ALTER TABLE stock_logs ADD COLUMN supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL;`);
  }
  if (!stockLogColNames.has('supplier_name')) {
    db.exec(`ALTER TABLE stock_logs ADD COLUMN supplier_name TEXT;`);
  }

  // Index pada kolom hasil migrasi dibuat setelah kolom dipastikan ada
  db.exec(`CREATE INDEX IF NOT EXISTS idx_stock_logs_supplier_id ON stock_logs(supplier_id);`);

  const settingsCols = db.prepare(`PRAGMA table_info(store_settings)`).all() as Array<{
    name: string;
  }>;
  const settingsColNames = new Set(settingsCols.map((c) => c.name));

  if (!settingsColNames.has('allow_remember_login')) {
    db.exec(`ALTER TABLE store_settings ADD COLUMN allow_remember_login INTEGER NOT NULL DEFAULT 1;`);
  }
  if (!settingsColNames.has('remembered_user_id')) {
    db.exec(
      `ALTER TABLE store_settings ADD COLUMN remembered_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;`
    );
  }
}

/**
 * Membuka koneksi SQLite, mengaktifkan WAL mode + Foreign Keys,
 * menjalankan migrasi skema tabel + index + trigger append-only,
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
  runSafeMigrations(db);
  seedInitialData(db, seedOptions);

  return { db, dbPath };
}
