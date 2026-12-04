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
  if (!settingsColNames.has('allow_cashier_price_edit')) {
    db.exec(
      `ALTER TABLE store_settings ADD COLUMN allow_cashier_price_edit INTEGER NOT NULL DEFAULT 1;`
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
       SET line_cost = CASE WHEN item_type = 'PPOB' OR admin_fee > 0 THEN 0 ELSE unit_cost * qty END;`
    );
  }

  // Penyederhanaan metode pembayaran: konversi transaksi historis QRIS → TRANSFER secara aman
  db.exec(`UPDATE transactions SET payment_method = 'TRANSFER' WHERE payment_method = 'QRIS';`);

  // Migrasi aman tipe item lama (PRODUCT/SERVICE/PPOB/CUSTOM) → 4 tipe general (PHYSICAL/DIGITAL/SERVICE/OTHER)
  migrateItemTypeTables(db);

  // Pastikan kolom is_passthrough ada pada transaction_items untuk akurasi laporan transaksi titipan historis (termasuk admin_fee = 0)
  const postTxItemCols = db.prepare(`PRAGMA table_info(transaction_items)`).all() as Array<{
    name: string;
  }>;
  const postTxItemColNames = new Set(postTxItemCols.map((c) => c.name));
  if (!postTxItemColNames.has('is_passthrough')) {
    db.exec(`ALTER TABLE transaction_items ADD COLUMN is_passthrough INTEGER NOT NULL DEFAULT 0;`);
    db.exec(
      `UPDATE transaction_items
       SET is_passthrough = 1
       WHERE admin_fee > 0
          OR (item_type = 'DIGITAL' AND line_cost = 0 AND line_profit = 0 AND line_total > 0);`
    );
  }

  // Migrasi aman tabel expenses (hapus CHECK statis) & sinkronisasi kategori biaya dinamis (expense_categories)
  migrateExpensesAndCategories(db);

  // Migrasi stok produk lama ke stock_batches (FIFO) secara idempoten + merekonstruksi histori stock_logs bila tersedia
  migrateLegacyStockBatches(db);
}

function getTableDdl(db: DatabaseSync, tableName: string): string {
  const row = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?`)
    .get(tableName) as { sql?: string } | undefined;
  return row?.sql ?? '';
}

function needsTableRebuildMigration(db: DatabaseSync): boolean {
  const catDdl = getTableDdl(db, 'categories');
  const prodDdl = getTableDdl(db, 'products');
  const txItemDdl = getTableDdl(db, 'transaction_items');

  if (
    Boolean(catDdl && !catDdl.includes("'PHYSICAL'")) ||
    Boolean(prodDdl && !prodDdl.includes("'PHYSICAL'")) ||
    Boolean(txItemDdl && !txItemDdl.includes("'PHYSICAL'"))
  ) {
    return true;
  }

  const expDdl = getTableDdl(db, 'expenses');
  if (!expDdl) return false;
  const expCols = db.prepare(`PRAGMA table_info(expenses)`).all() as Array<{ name: string }>;
  const hasExpCatId = expCols.some((c) => c.name === 'expense_category_id');
  const hasStaticCategoryCheck = /CHECK\s*\(\s*category\s+IN/i.test(expDdl);
  return !hasExpCatId || hasStaticCategoryCheck;
}

function createPreMigrationSafetyBackup(db: DatabaseSync, dbPath: string): string | null {
  if (dbPath === ':memory:' || !fs.existsSync(dbPath)) {
    return null;
  }
  const stat = fs.statSync(dbPath);
  if (stat.size === 0) {
    return null;
  }

  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // Tetap lanjutkan penyalinan file database utama bila checkpoint gagal
  }

  const backupDir = path.join(path.dirname(dbPath), 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const now = new Date();
  const pad = (n: number): string => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  let backupPath = path.join(backupDir, `pos-pre-migration-${stamp}.db`);
  let counter = 1;
  while (fs.existsSync(backupPath)) {
    backupPath = path.join(backupDir, `pos-pre-migration-${stamp}-${counter}.db`);
    counter += 1;
  }
  fs.copyFileSync(dbPath, backupPath);
  return backupPath;
}

function slugifySimple(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || 'kategori-biaya';
}

function migrateItemTypeTables(db: DatabaseSync): void {
  const catDdl = getTableDdl(db, 'categories');
  const prodDdl = getTableDdl(db, 'products');
  const txItemDdl = getTableDdl(db, 'transaction_items');

  const rebuildCategories = Boolean(catDdl && !catDdl.includes("'PHYSICAL'"));
  const rebuildProducts = Boolean(prodDdl && !prodDdl.includes("'PHYSICAL'"));
  const rebuildTxItems = Boolean(txItemDdl && !txItemDdl.includes("'PHYSICAL'"));

  if (!rebuildCategories && !rebuildProducts && !rebuildTxItems) {
    return;
  }

  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    db.exec('BEGIN IMMEDIATE');
    try {
      if (rebuildCategories) {
        db.exec(`
          CREATE TABLE categories_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            slug TEXT NOT NULL UNIQUE,
            default_item_type TEXT NOT NULL CHECK (default_item_type IN ('PHYSICAL', 'DIGITAL', 'SERVICE', 'OTHER')),
            default_margin_type TEXT NOT NULL DEFAULT 'PERCENT' CHECK (default_margin_type IN ('MANUAL', 'PERCENT', 'FIXED')),
            default_margin_value INTEGER NOT NULL DEFAULT 0,
            sort_order INTEGER NOT NULL DEFAULT 0
          );
          INSERT INTO categories_new (
            id, name, slug, default_item_type, default_margin_type, default_margin_value, sort_order
          )
          SELECT
            id,
            name,
            slug,
            CASE default_item_type
              WHEN 'PRODUCT' THEN 'PHYSICAL'
              WHEN 'PHYSICAL' THEN 'PHYSICAL'
              WHEN 'PPOB' THEN 'DIGITAL'
              WHEN 'DIGITAL' THEN 'DIGITAL'
              WHEN 'SERVICE' THEN 'SERVICE'
              ELSE 'OTHER'
            END,
            default_margin_type,
            default_margin_value,
            sort_order
          FROM categories;
          DROP TABLE categories;
          ALTER TABLE categories_new RENAME TO categories;
        `);
      }

      if (rebuildProducts) {
        db.exec(`
          CREATE TABLE products_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            sku TEXT UNIQUE,
            name TEXT NOT NULL,
            category_id INTEGER NOT NULL,
            item_type TEXT NOT NULL CHECK (item_type IN ('PHYSICAL', 'DIGITAL', 'SERVICE', 'OTHER')),
            unit TEXT NOT NULL DEFAULT 'pcs',
            cost_price INTEGER NOT NULL DEFAULT 0,
            margin_type TEXT NOT NULL DEFAULT 'MANUAL' CHECK (margin_type IN ('MANUAL', 'PERCENT', 'FIXED')),
            margin_value INTEGER NOT NULL DEFAULT 0,
            sell_price INTEGER NOT NULL DEFAULT 0,
            track_stock INTEGER NOT NULL DEFAULT 0,
            stock INTEGER NOT NULL DEFAULT 0,
            min_stock INTEGER NOT NULL DEFAULT 5,
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            FOREIGN KEY (category_id) REFERENCES categories(id)
          );
          INSERT INTO products_new (
            id, sku, name, category_id, item_type, unit, cost_price, margin_type, margin_value,
            sell_price, track_stock, stock, min_stock, is_active, created_at, updated_at
          )
          SELECT
            id,
            sku,
            name,
            category_id,
            CASE item_type
              WHEN 'PRODUCT' THEN 'PHYSICAL'
              WHEN 'PHYSICAL' THEN 'PHYSICAL'
              WHEN 'PPOB' THEN 'DIGITAL'
              WHEN 'DIGITAL' THEN 'DIGITAL'
              WHEN 'SERVICE' THEN 'SERVICE'
              ELSE 'OTHER'
            END,
            unit,
            cost_price,
            margin_type,
            margin_value,
            sell_price,
            track_stock,
            stock,
            min_stock,
            is_active,
            created_at,
            updated_at
          FROM products;
          DROP TABLE products;
          ALTER TABLE products_new RENAME TO products;
          CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
          CREATE INDEX IF NOT EXISTS idx_products_active ON products(is_active);
          CREATE INDEX IF NOT EXISTS idx_products_sku ON products(sku);
        `);
      }

      if (rebuildTxItems) {
        const txItemColsBefore = db
          .prepare(`PRAGMA table_info(transaction_items)`)
          .all() as Array<{ name: string }>;
        const hasPassthroughBefore = txItemColsBefore.some((c) => c.name === 'is_passthrough');
        const passthroughExpr = hasPassthroughBefore
          ? `CASE WHEN item_type = 'PPOB' OR admin_fee > 0 OR is_passthrough = 1 THEN 1 ELSE 0 END`
          : `CASE WHEN item_type = 'PPOB' OR admin_fee > 0 THEN 1 ELSE 0 END`;

        db.exec(`
          CREATE TABLE transaction_items_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            transaction_id INTEGER NOT NULL,
            product_id INTEGER,
            item_name TEXT NOT NULL,
            category_name TEXT NOT NULL,
            item_type TEXT NOT NULL CHECK (item_type IN ('PHYSICAL', 'DIGITAL', 'SERVICE', 'OTHER')),
            qty INTEGER NOT NULL,
            unit_cost INTEGER NOT NULL DEFAULT 0,
            line_cost INTEGER NOT NULL DEFAULT 0,
            unit_price INTEGER NOT NULL,
            admin_fee INTEGER NOT NULL DEFAULT 0,
            is_passthrough INTEGER NOT NULL DEFAULT 0,
            line_total INTEGER NOT NULL,
            line_profit INTEGER NOT NULL,
            item_note TEXT,
            FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE,
            FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL
          );
          INSERT INTO transaction_items_new (
            id, transaction_id, product_id, item_name, category_name, item_type,
            qty, unit_cost, line_cost, unit_price, admin_fee, is_passthrough, line_total, line_profit, item_note
          )
          SELECT
            id,
            transaction_id,
            product_id,
            item_name,
            category_name,
            CASE item_type
              WHEN 'PRODUCT' THEN 'PHYSICAL'
              WHEN 'PHYSICAL' THEN 'PHYSICAL'
              WHEN 'PPOB' THEN 'DIGITAL'
              WHEN 'DIGITAL' THEN 'DIGITAL'
              WHEN 'SERVICE' THEN 'SERVICE'
              ELSE 'OTHER'
            END,
            qty,
            unit_cost,
            line_cost,
            unit_price,
            admin_fee,
            ${passthroughExpr},
            line_total,
            line_profit,
            item_note
          FROM transaction_items;
          DROP TABLE transaction_items;
          ALTER TABLE transaction_items_new RENAME TO transaction_items;
          CREATE INDEX IF NOT EXISTS idx_tx_items_tx_id ON transaction_items(transaction_id);
        `);
      }

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

function migrateExpensesAndCategories(db: DatabaseSync): void {
  const expDdl = getTableDdl(db, 'expenses');
  const expCols = db.prepare(`PRAGMA table_info(expenses)`).all() as Array<{ name: string }>;
  const expColNames = new Set(expCols.map((c) => c.name));

  const hasStaticCategoryCheck = /CHECK\s*\(\s*category\s+IN/i.test(expDdl);
  const needsExpensesRebuild = !expColNames.has('expense_category_id') || hasStaticCategoryCheck;

  if (needsExpensesRebuild) {
    const selectCatIdExpr = expColNames.has('expense_category_id') ? 'expense_category_id' : 'NULL';

    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      db.exec('BEGIN IMMEDIATE');
      try {
        db.exec(`
          CREATE TABLE expenses_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            expense_date TEXT NOT NULL,
            expense_category_id INTEGER,
            category TEXT NOT NULL,
            payment_method TEXT NOT NULL DEFAULT 'CASH' CHECK (payment_method IN ('CASH', 'TRANSFER')),
            amount INTEGER NOT NULL CHECK (amount > 0),
            description TEXT NOT NULL,
            user_id INTEGER,
            user_name TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            FOREIGN KEY (expense_category_id) REFERENCES expense_categories(id) ON DELETE SET NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
          );
          INSERT INTO expenses_new (
            id, expense_date, expense_category_id, category, payment_method,
            amount, description, user_id, user_name, created_at
          )
          SELECT
            id,
            expense_date,
            ${selectCatIdExpr},
            CASE category
              WHEN 'OPERATIONAL_PRINT' THEN 'Perlengkapan Operasional'
              WHEN 'UTILITIES' THEN 'Listrik & Internet'
              WHEN 'SALARY' THEN 'Gaji Karyawan'
              WHEN 'RENT_MAINTENANCE' THEN 'Sewa & Perawatan'
              WHEN 'OTHER' THEN 'Biaya Lainnya'
              ELSE category
            END,
            CASE WHEN payment_method = 'TRANSFER' THEN 'TRANSFER' ELSE 'CASH' END,
            amount,
            description,
            user_id,
            user_name,
            created_at
          FROM expenses;
          DROP TABLE expenses;
          ALTER TABLE expenses_new RENAME TO expenses;
          CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date);
        `);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  db.exec(`CREATE INDEX IF NOT EXISTS idx_expenses_category_id ON expenses(expense_category_id);`);

  // Sinkronkan kategori dari baris expenses yang belum tertaut ke expense_categories
  const unlinkedCategories = db
    .prepare(
      `SELECT DISTINCT trim(category) AS catName
       FROM expenses
       WHERE category != 'STOCK_PURCHASE'
         AND trim(category) != ''
         AND expense_category_id IS NULL
       ORDER BY id ASC`
    )
    .all() as Array<{ catName: string }>;

  if (unlinkedCategories.length === 0) {
    return;
  }

  const findCatByName = db.prepare(
    `SELECT id, name FROM expense_categories WHERE lower(name) = lower(?)`
  );
  const findCatBySlug = db.prepare(`SELECT id FROM expense_categories WHERE slug = ?`);
  const getMaxOrder = db.prepare(
    `SELECT COALESCE(MAX(sort_order), 0) AS maxOrder FROM expense_categories`
  );
  const insertExpenseCat = db.prepare(
    `INSERT INTO expense_categories (name, slug, sort_order) VALUES (?, ?, ?)`
  );
  const linkExpensesStmt = db.prepare(
    `UPDATE expenses
     SET expense_category_id = ?, category = ?
     WHERE expense_category_id IS NULL
       AND category != 'STOCK_PURCHASE'
       AND lower(trim(category)) = lower(?)`
  );

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const row of unlinkedCategories) {
      const cleanName = row.catName.trim();
      if (!cleanName || cleanName.toUpperCase() === 'STOCK_PURCHASE') continue;

      let existing = findCatByName.get(cleanName) as { id: number; name: string } | undefined;
      if (!existing) {
        const baseSlug = slugifySimple(cleanName);
        let slug = baseSlug;
        let suffix = 2;
        while (findCatBySlug.get(slug)) {
          slug = `${baseSlug}-${suffix}`;
          suffix += 1;
        }
        const maxOrder = Number(
          (getMaxOrder.get() as { maxOrder: number } | undefined)?.maxOrder ?? 0
        );
        const res = insertExpenseCat.run(cleanName, slug, maxOrder + 1);
        existing = { id: Number(res.lastInsertRowid), name: cleanName };
      }

      linkExpensesStmt.run(existing.id, existing.name, cleanName);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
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
    if (needsTableRebuildMigration(db)) {
      createPreMigrationSafetyBackup(db, dbPath);
    }
  }

  db.exec(SCHEMA_SQL);
  runSafeMigrations(db);
  seedInitialData(db, seedOptions);

  return { db, dbPath };
}
