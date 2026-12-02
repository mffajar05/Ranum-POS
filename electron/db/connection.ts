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

  // Migrasi kolom line_cost pada transaction_items untuk akurasi HPP lintas batch FIFO
  const txItemCols = db.prepare(`PRAGMA table_info(transaction_items)`).all() as Array<{
    name: string;
  }>;
  const txItemColNames = new Set(txItemCols.map((c) => c.name));
  if (!txItemColNames.has('line_cost')) {
    db.exec(`ALTER TABLE transaction_items ADD COLUMN line_cost INTEGER NOT NULL DEFAULT 0;`);
    db.exec(
      `UPDATE transaction_items
       SET line_cost = CASE WHEN item_type = 'PPOB' THEN 0 ELSE unit_cost * qty END;`
    );
  }

  // Penyederhanaan metode pembayaran: konversi transaksi historis QRIS → TRANSFER secara aman
  db.exec(`UPDATE transactions SET payment_method = 'TRANSFER' WHERE payment_method = 'QRIS';`);

  // Migrasi stok produk lama ke stock_batches (FIFO) secara idempoten + merekonstruksi histori stock_logs bila tersedia
  migrateLegacyStockBatches(db);
}

function migrateLegacyStockBatches(db: DatabaseSync): void {
  const unmigratedProducts = db
    .prepare(
      `SELECT p.id, p.stock, p.cost_price, p.created_at, p.updated_at
       FROM products p
       WHERE p.track_stock = 1
         AND p.stock > 0
         AND NOT EXISTS (SELECT 1 FROM stock_batches sb WHERE sb.product_id = p.id)`
    )
    .all() as Array<{
    id: number;
    stock: number;
    cost_price: number;
    created_at: string;
    updated_at: string;
  }>;

  if (unmigratedProducts.length === 0) return;

  const getLogsStmt = db.prepare(
    `SELECT id, stock_before, change_qty, unit_cost_snapshot, reason, supplier_id, supplier_name, note, created_at
     FROM stock_logs
     WHERE product_id = ?
     ORDER BY id ASC`
  );

  const insertBatchStmt = db.prepare(
    `INSERT INTO stock_batches
       (product_id, supplier_id, supplier_name, source_reason, qty_initial, qty_remaining, unit_cost, stock_log_id, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const prod of unmigratedProducts) {
      const logs = getLogsStmt.all(prod.id) as Array<{
        id: number;
        stock_before: number;
        change_qty: number;
        unit_cost_snapshot: number;
        reason: string;
        supplier_id: number | null;
        supplier_name: string | null;
        note: string | null;
        created_at: string;
      }>;

      if (logs.length === 0) {
        insertBatchStmt.run(
          prod.id,
          null,
          null,
          'MIGRATION',
          prod.stock,
          prod.stock,
          Math.max(0, prod.cost_price),
          null,
          'Migrasi stok awal ke sistem FIFO',
          prod.created_at
        );
        continue;
      }

      interface ReplayedBatch {
        supplierId: number | null;
        supplierName: string | null;
        sourceReason: 'INITIAL' | 'RESTOCK' | 'ADJUSTMENT' | 'MIGRATION' | 'VOID_RETURN';
        qtyInitial: number;
        qtyRemaining: number;
        unitCost: number;
        stockLogId: number | null;
        note: string | null;
        createdAt: string;
      }

      const batches: ReplayedBatch[] = [];
      let runningStock = logs[0].stock_before;

      if (runningStock > 0) {
        const preCost =
          logs[0].change_qty < 0 && logs[0].unit_cost_snapshot > 0
            ? logs[0].unit_cost_snapshot
            : Math.max(0, prod.cost_price);
        batches.push({
          supplierId: null,
          supplierName: null,
          sourceReason: 'MIGRATION',
          qtyInitial: runningStock,
          qtyRemaining: runningStock,
          unitCost: preCost,
          stockLogId: null,
          note: 'Stok awal sebelum riwayat mutasi',
          createdAt: prod.created_at
        });
      }

      for (const log of logs) {
        if (log.change_qty > 0) {
          const effectiveRemaining =
            runningStock < 0
              ? Math.max(0, runningStock + log.change_qty)
              : log.change_qty;
          runningStock += log.change_qty;

          const sourceReason: ReplayedBatch['sourceReason'] =
            log.reason === 'RESTOCK'
              ? 'RESTOCK'
              : log.reason === 'VOID_RETURN'
                ? 'VOID_RETURN'
                : 'ADJUSTMENT';

          batches.push({
            supplierId: log.supplier_id,
            supplierName: log.supplier_name,
            sourceReason,
            qtyInitial: log.change_qty,
            qtyRemaining: effectiveRemaining,
            unitCost: Math.max(0, log.unit_cost_snapshot),
            stockLogId: log.id,
            note: log.note,
            createdAt: log.created_at
          });
        } else if (log.change_qty < 0) {
          let toConsume = Math.abs(log.change_qty);
          for (const b of batches) {
            if (toConsume <= 0) break;
            if (b.qtyRemaining <= 0) continue;
            const take = Math.min(b.qtyRemaining, toConsume);
            b.qtyRemaining -= take;
            toConsume -= take;
          }
          runningStock += log.change_qty;
        }
      }

      const sumRemaining = batches.reduce((acc, b) => acc + b.qtyRemaining, 0);
      if (sumRemaining > prod.stock) {
        let excess = sumRemaining - prod.stock;
        for (const b of batches) {
          if (excess <= 0) break;
          if (b.qtyRemaining <= 0) continue;
          const take = Math.min(b.qtyRemaining, excess);
          b.qtyRemaining -= take;
          excess -= take;
        }
      } else if (sumRemaining < prod.stock) {
        const deficit = prod.stock - sumRemaining;
        batches.push({
          supplierId: null,
          supplierName: null,
          sourceReason: 'MIGRATION',
          qtyInitial: deficit,
          qtyRemaining: deficit,
          unitCost: Math.max(0, prod.cost_price),
          stockLogId: null,
          note: 'Penyesuaian migrasi stok FIFO',
          createdAt: prod.updated_at
        });
      }

      for (const b of batches) {
        insertBatchStmt.run(
          prod.id,
          b.supplierId,
          b.supplierName,
          b.sourceReason,
          b.qtyInitial,
          b.qtyRemaining,
          b.unitCost,
          b.stockLogId,
          b.note,
          b.createdAt
        );
      }
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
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
