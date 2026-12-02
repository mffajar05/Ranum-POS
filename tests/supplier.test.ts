import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { initDatabase } from '../electron/db/connection';
import { createUser, getStoreSettings, setupFirstOwner } from '../electron/services/auth.service';
import { buildStockLogsWorkbook } from '../electron/services/excel.service';
import { ForbiddenError } from '../electron/services/rbac.service';
import {
  listStockLogs,
  recordStockMovement
} from '../electron/services/stock.service';
import {
  createSupplier,
  deleteSupplier,
  deleteSupplierPrice,
  getProductSupplierComparison,
  listSuppliers,
  toggleSupplierActive,
  updateSupplier,
  upsertSupplierPrice
} from '../electron/services/supplier.service';

async function setupSupplierTestEnv() {
  const { db } = initDatabase(':memory:', { seedCategories: true, seedProducts: true });
  const owner = await setupFirstOwner(db, {
    storeName: 'Toko Supplier Test',
    fullName: 'Pemilik Toko',
    username: 'owner',
    password: 'password123'
  });
  const cashier = await createUser(db, owner, {
    fullName: 'Kasir Satu',
    username: 'kasir1',
    password: 'password123',
    role: 'CASHIER'
  });
  const product = db
    .prepare(`SELECT id, name, cost_price FROM products WHERE track_stock = 1 LIMIT 1`)
    .get() as { id: number; name: string; cost_price: number };
  return { db, owner, cashier, product };
}

describe('Manajemen Supplier & Pembanding Harga', () => {
  it('menegakkan RBAC khusus OWNER dan CRUD Master Supplier', async () => {
    const { db, owner, cashier } = await setupSupplierTestEnv();

    expect(() => listSuppliers(db, cashier)).toThrow(ForbiddenError);
    expect(() => createSupplier(db, cashier, { name: 'Grosir A' })).toThrow(ForbiddenError);
    expect(() => getProductSupplierComparison(db, cashier)).toThrow(ForbiddenError);

    const s1 = createSupplier(db, owner, {
      name: 'Mitra ATK Jaya',
      contactPerson: 'Pak Budi',
      phone: '081234567890',
      address: 'Pasar Pagi Blok B'
    });
    expect(s1.name).toBe('Mitra ATK Jaya');
    expect(s1.is_active).toBe(1);

    // Duplikat nama case-insensitive ditolak
    expect(() => createSupplier(db, owner, { name: 'mitra atk jaya' })).toThrow(/sudah terdaftar/);

    const updated = updateSupplier(db, owner, {
      id: s1.id,
      name: 'Mitra ATK Nusantara',
      phone: '081200001111'
    });
    expect(updated.name).toBe('Mitra ATK Nusantara');

    const deactivated = toggleSupplierActive(db, owner, s1.id, false);
    expect(deactivated.is_active).toBe(0);

    deleteSupplier(db, owner, s1.id);
    expect(listSuppliers(db, owner)).toHaveLength(0);
    db.close();
  });

  it('membandingkan harga antar supplier dari termurah, auto-catat saat restok, dan menjaga snapshot Excel', async () => {
    const { db, owner, product } = await setupSupplierTestEnv();

    const supMahal = createSupplier(db, owner, { name: 'Supplier Mahal', phone: '08111' });
    const supMurah = createSupplier(db, owner, { name: 'Supplier Termurah', phone: '08222' });
    const supSedang = createSupplier(db, owner, { name: 'Supplier Sedang', phone: '08333' });

    // Input penawaran manual untuk Supplier Mahal & Sedang
    upsertSupplierPrice(db, owner, {
      supplierId: supMahal.id,
      productId: product.id,
      buyPrice: 3500,
      note: 'Harga eceran grosir'
    });
    const offerSedang = upsertSupplierPrice(db, owner, {
      supplierId: supSedang.id,
      productId: product.id,
      buyPrice: 3000
    });

    // Restok masuk dari Supplier Termurah dengan harga modal baru Rp2.600 -> otomatis upsert ke supplier_prices
    const stockLog = recordStockMovement(db, owner, {
      productId: product.id,
      reason: 'RESTOCK',
      quantity: 10,
      supplierId: supMurah.id,
      newCostPrice: 2600,
      note: 'Nota #001'
    });

    expect(stockLog.supplier_id).toBe(supMurah.id);
    expect(stockLog.supplier_name).toBe('Supplier Termurah');

    // Perbandingan harus mengurutkan dari termurah: 2600 -> 3000 -> 3500
    const comparisons = getProductSupplierComparison(db, owner, product.id);
    expect(comparisons).toHaveLength(1);
    const comp = comparisons[0];
    expect(comp.cheapest_supplier_name).toBe('Supplier Termurah');
    expect(comp.cheapest_price).toBe(2600);
    expect(comp.offers.map((o) => o.buy_price)).toEqual([2600, 3000, 3500]);
    expect(comp.offers[0].is_cheapest).toBe(true);
    expect(comp.offers[0].diff_from_cheapest).toBe(0);
    expect(comp.offers[0].last_restock_at).toBeTruthy();
    expect(comp.offers[1].diff_from_cheapest).toBe(400);
    expect(comp.offers[2].diff_from_cheapest).toBe(900);

    // Filter Kartu Stok berdasarkan supplier & verifikasi Excel memuat nama supplier
    const filteredLogs = listStockLogs(db, owner, { supplierId: supMurah.id });
    expect(filteredLogs).toHaveLength(1);
    const xlsxBuf = await buildStockLogsWorkbook(filteredLogs, getStoreSettings(db));
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxBuf as unknown as ArrayBuffer);
    const allText = JSON.stringify(wb.getWorksheet('Kartu Stok')?.getSheetValues() ?? []);
    expect(allText).toContain('Supplier');
    expect(allText).toContain('Supplier Termurah');

    // Hapus 1 catatan harga penawaran
    deleteSupplierPrice(db, owner, offerSedang.id);
    expect(getProductSupplierComparison(db, owner, product.id)[0].offers).toHaveLength(2);

    // Hapus supplier -> snapshot supplier_name di stock_logs tetap utuh sebagai arsip
    deleteSupplier(db, owner, supMurah.id);
    const allLogs = listStockLogs(db, owner, { productId: product.id });
    const restockEntry = allLogs.find((l) => l.id === stockLog.id);
    expect(restockEntry?.supplier_id).toBeNull();
    expect(restockEntry?.supplier_name).toBe('Supplier Termurah');

    db.close();
  });

  it('berhasil memigrasi database lama (tanpa kolom supplier_id & voucher_id) tanpa error', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ranumpos-legacy-mig-'));
    const legacyDbPath = path.join(tmpDir, 'legacy.db');
    try {
      // Simulasikan database lama sebelum fitur voucher & supplier ada
      const raw = new DatabaseSync(legacyDbPath);
      raw.exec(`
        CREATE TABLE transactions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          invoice_number TEXT NOT NULL UNIQUE,
          user_id INTEGER,
          cashier_name TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'COMPLETED',
          payment_method TEXT NOT NULL,
          subtotal INTEGER NOT NULL,
          discount_amount INTEGER NOT NULL DEFAULT 0,
          total_amount INTEGER NOT NULL,
          paid_amount INTEGER NOT NULL,
          change_amount INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );
        CREATE TABLE stock_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          product_id INTEGER NOT NULL,
          user_id INTEGER,
          user_name TEXT NOT NULL,
          direction TEXT NOT NULL,
          stock_before INTEGER NOT NULL,
          change_qty INTEGER NOT NULL,
          stock_after INTEGER NOT NULL,
          unit_cost_snapshot INTEGER NOT NULL DEFAULT 0,
          reason TEXT NOT NULL,
          note TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );
      `);
      raw.close();

      // Buka ulang lewat initDatabase -> tidak boleh lempar "no such column: supplier_id"
      const { db } = initDatabase(legacyDbPath);
      const stockCols = (
        db.prepare(`PRAGMA table_info(stock_logs)`).all() as Array<{ name: string }>
      ).map((c) => c.name);
      expect(stockCols).toContain('supplier_id');
      expect(stockCols).toContain('supplier_name');

      const txCols = (
        db.prepare(`PRAGMA table_info(transactions)`).all() as Array<{ name: string }>
      ).map((c) => c.name);
      expect(txCols).toContain('voucher_id');
      expect(txCols).toContain('voucher_code');
      db.close();
    } finally {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      } catch {
        // Abaikan lock sementara file WAL Windows pada folder temp
      }
    }
  });
});
