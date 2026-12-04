import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { initDatabase } from '../electron/db/connection';
import { listActivityLogs } from '../electron/services/audit.service';
import { createUser, hashPassword, setupFirstOwner } from '../electron/services/auth.service';
import { restoreDatabase, validateBackupDatabase } from '../electron/services/backup.service';
import { createCategory } from '../electron/services/category.service';
import { buildFinanceReportWorkbook } from '../electron/services/excel.service';
import {
  createExpense,
  createExpenseCategory,
  deleteExpenseCategory,
  getFinanceExportBundle,
  getFinanceReport,
  listExpenseCategories,
  listExpenses,
  updateExpenseCategory
} from '../electron/services/finance.service';
import { voidTransaction } from '../electron/services/history.service';
import { createProduct, updateProduct } from '../electron/services/product.service';
import { ForbiddenError } from '../electron/services/rbac.service';
import { updateStoreSettings } from '../electron/services/settings.service';
import { getStockSummary, listStockLogs } from '../electron/services/stock.service';
import { checkoutTransaction } from '../electron/services/transaction.service';
import { getQuickCashSuggestions } from '../src/lib/calculations';
import { useCartStore } from '../src/store/useCartStore';

describe('Generalisasi POS — 4 Tipe Item, Kategori Biaya Dinamis, Kebijakan Harga & Migrasi DB Lama', () => {
  it('mendukung tepat 4 tipe item (PHYSICAL, DIGITAL, SERVICE, OTHER), aturan track_stock, dan kebijakan allow_cashier_price_edit', async () => {
    const { db } = initDatabase(':memory:');
    const owner = await setupFirstOwner(db, {
      storeName: 'Toko Multi Usaha',
      fullName: 'Pemilik Toko',
      username: 'owner',
      password: 'password123'
    });
    const cashier = await createUser(db, owner, {
      fullName: 'Kasir Utama',
      username: 'kasir1',
      password: 'password123',
      role: 'CASHIER'
    });

    // Tipe item di luar 4 tipe bawaan harus ditolak
    expect(() =>
      createCategory(db, owner, {
        name: 'Tipe Lama',
        defaultItemType: 'PPOB' as unknown as 'DIGITAL',
        defaultMarginType: 'MANUAL',
        defaultMarginValue: 0
      })
    ).toThrow(/tidak valid/);

    const catPhysical = createCategory(db, owner, {
      name: 'Aksesoris Elektronik',
      defaultItemType: 'PHYSICAL',
      defaultMarginType: 'PERCENT',
      defaultMarginValue: 25
    });
    const catDigital = createCategory(db, owner, {
      name: 'Produk Digital',
      defaultItemType: 'DIGITAL',
      defaultMarginType: 'MANUAL',
      defaultMarginValue: 0
    });
    const catService = createCategory(db, owner, {
      name: 'Jasa Servis',
      defaultItemType: 'SERVICE',
      defaultMarginType: 'MANUAL',
      defaultMarginValue: 0
    });
    const catOther = createCategory(db, owner, {
      name: 'Lainnya',
      defaultItemType: 'OTHER',
      defaultMarginType: 'MANUAL',
      defaultMarginValue: 0
    });

    const prodPhysical = createProduct(db, owner, {
      sku: 'ELK-001',
      name: 'Adaptor Charger 20W',
      categoryId: catPhysical.id,
      itemType: 'PHYSICAL',
      unit: 'pcs',
      costPrice: 80000,
      marginType: 'FIXED',
      marginValue: 20000,
      sellPrice: 100000,
      trackStock: true,
      stock: 10,
      minStock: 2
    });
    expect(prodPhysical.track_stock).toBe(1);

    // Produk Digital reguler: modal Rp45.000, jual Rp50.000 -> laba Rp5.000 tanpa modal PPOB
    const prodDigital = createProduct(db, owner, {
      sku: 'DIG-001',
      name: 'Lisensi Antivirus 1 Tahun',
      categoryId: catDigital.id,
      itemType: 'DIGITAL',
      unit: 'unit',
      costPrice: 45000,
      marginType: 'MANUAL',
      marginValue: 0,
      sellPrice: 50000,
      trackStock: false,
      stock: 0,
      minStock: 0
    });
    expect(prodDigital.track_stock).toBe(0);

    // Jasa selalu non-stok walaupun trackStock dikirim true
    const prodService = createProduct(db, owner, {
      sku: 'SVC-001',
      name: 'Servis Pembersihan Laptop',
      categoryId: catService.id,
      itemType: 'SERVICE',
      unit: 'kali',
      costPrice: 10000,
      marginType: 'MANUAL',
      marginValue: 0,
      sellPrice: 75000,
      trackStock: true,
      stock: 99,
      minStock: 5
    });
    expect(prodService.track_stock).toBe(0);
    expect(prodService.stock).toBe(0);

    const prodOther = createProduct(db, owner, {
      name: 'Kemasan Bubble Wrap',
      categoryId: catOther.id,
      itemType: 'OTHER',
      unit: 'pcs',
      costPrice: 1000,
      marginType: 'MANUAL',
      marginValue: 0,
      sellPrice: 3000,
      trackStock: false,
      stock: 0,
      minStock: 0
    });

    // Default allow_cashier_price_edit = 1:
    // Harga PHYSICAL & DIGITAL terkunci untuk CASHIER, sedangkan SERVICE boleh disesuaikan
    const tx1 = checkoutTransaction(db, cashier, {
      items: [
        {
          productId: prodPhysical.id,
          itemName: prodPhysical.name,
          categoryName: catPhysical.name,
          itemType: 'PHYSICAL',
          qty: 1,
          unitPrice: 1000 // coba manipulasi -> dipaksa 100.000
        },
        {
          productId: prodDigital.id,
          itemName: prodDigital.name,
          categoryName: catDigital.name,
          itemType: 'DIGITAL',
          qty: 1,
          unitPrice: 1000 // coba manipulasi -> dipaksa 50.000
        },
        {
          productId: prodService.id,
          itemName: prodService.name,
          categoryName: catService.name,
          itemType: 'SERVICE',
          qty: 1,
          unitPrice: 90000 // diizinkan saat allow_cashier_price_edit = 1
        }
      ],
      paymentMethod: 'CASH',
      discountAmount: 0,
      paidAmount: 250000
    });
    expect(tx1.totalAmount).toBe(240000); // 100.000 + 50.000 + 90.000

    // Saat OWNER mematikan allow_cashier_price_edit -> harga SERVICE & OTHER katalog ikut terkunci untuk CASHIER
    updateStoreSettings(db, owner, {
      store_name: 'Toko Multi Usaha',
      store_address: '',
      store_phone: '',
      receipt_footer: 'Terima kasih',
      paper_width: '58mm',
      printer_name: '',
      price_rounding_step: 100,
      allow_cashier_discount: false,
      allow_cashier_price_edit: false,
      barcode_scanner_enabled: false,
      barcode_beep_enabled: true
    });

    const tx2 = checkoutTransaction(db, cashier, {
      items: [
        {
          productId: prodService.id,
          itemName: prodService.name,
          categoryName: catService.name,
          itemType: 'SERVICE',
          qty: 1,
          unitPrice: 25000 // diabaikan -> dipaksa katalog 75.000
        },
        {
          productId: prodOther.id,
          itemName: prodOther.name,
          categoryName: catOther.name,
          itemType: 'OTHER',
          qty: 2,
          unitPrice: 500 // diabaikan -> dipaksa katalog 3.000
        }
      ],
      paymentMethod: 'TRANSFER',
      discountAmount: 0,
      paidAmount: 81000
    });
    expect(tx2.totalAmount).toBe(81000); // 75.000 + (2 * 3.000)

    db.close();
  });

  it('menjalankan CRUD Kategori Biaya Dinamis oleh OWNER, propagasi rename ke pengeluaran & Excel, serta proteksi RBAC/hapus', async () => {
    const { db } = initDatabase(':memory:');
    const owner = await setupFirstOwner(db, {
      storeName: 'Butik & Servis Nusantara',
      fullName: 'Pemilik',
      username: 'owner',
      password: 'password123'
    });
    const cashier = await createUser(db, owner, {
      fullName: 'Kasir',
      username: 'kasir1',
      password: 'password123',
      role: 'CASHIER'
    });

    // RBAC: Kasir dilarang mengelola kategori biaya
    expect(() => listExpenseCategories(db, cashier)).toThrow(ForbiddenError);
    expect(() => createExpenseCategory(db, cashier, { name: 'Listrik' })).toThrow(ForbiddenError);

    // Menolak nama cadangan STOCK_PURCHASE
    expect(() => createExpenseCategory(db, owner, { name: 'STOCK_PURCHASE' })).toThrow(/aset barang/);

    const catPacking = createExpenseCategory(db, owner, { name: 'Kemasan & Plastik' });
    const catAds = createExpenseCategory(db, owner, { name: 'Iklan & Promosi' });
    expect(() => createExpenseCategory(db, owner, { name: 'kemasan & plastik' })).toThrow(
      /sudah ada/
    );

    const today = (db.prepare(`SELECT date('now', 'localtime') AS d`).get() as { d: string }).d;

    // Catat pengeluaran memakai ID kategori biaya dinamis + 1 pengeluaran memakai nama kategori baru langsung
    createExpense(db, owner, {
      expenseDate: today,
      expenseCategoryId: catPacking.id,
      paymentMethod: 'CASH',
      amount: 45000,
      description: 'Beli polymailer & lakban bening'
    });
    createExpense(db, owner, {
      expenseDate: today,
      category: 'Perawatan Mesin Jahit',
      paymentMethod: 'TRANSFER',
      amount: 120000,
      description: 'Servis berkala mesin toko'
    });

    expect(listExpenseCategories(db, owner)).toHaveLength(3);

    // Kategori yang sudah memiliki catatan pengeluaran tidak boleh dihapus
    expect(() => deleteExpenseCategory(db, owner, catPacking.id)).toThrow(/masih digunakan/);

    // Kategori kosong (Iklan & Promosi) boleh dihapus
    deleteExpenseCategory(db, owner, catAds.id);
    expect(listExpenseCategories(db, owner)).toHaveLength(2);

    // Rename kategori biaya -> otomatis memperbarui nama kategori pada catatan pengeluaran terkait & laporan
    const renamed = updateExpenseCategory(db, owner, {
      id: catPacking.id,
      name: 'Kemasan & Pengiriman'
    });
    expect(renamed.name).toBe('Kemasan & Pengiriman');

    const expenses = listExpenses(db, owner, { expenseCategoryId: catPacking.id });
    expect(expenses).toHaveLength(1);
    expect(expenses[0].category).toBe('Kemasan & Pengiriman');

    const report = getFinanceReport(db, owner, { startDate: today, endDate: today });
    expect(report.totalExpenses).toBe(165000);
    expect(report.expensesByCategory).toEqual([
      { categoryName: 'Perawatan Mesin Jahit', expenseCount: 1, totalAmount: 120000 },
      { categoryName: 'Kemasan & Pengiriman', expenseCount: 1, totalAmount: 45000 }
    ]);

    // Verifikasi Sheet 3 Excel menampilkan kategori dinamis & Rekap Pengeluaran per Kategori Biaya (kolom B..E merged, F = Jumlah, G = Total + TOTAL REKAP)
    const bundle = getFinanceExportBundle(db, owner, { startDate: today, endDate: today });
    const xlsxBuf = await buildFinanceReportWorkbook(bundle);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxBuf as unknown as ArrayBuffer);
    const expSheet = wb.getWorksheet('Daftar Pengeluaran')!;
    const expSheetText = JSON.stringify(expSheet.getSheetValues() ?? []);
    expect(expSheetText).toContain('Kemasan & Pengiriman');
    expect(expSheetText).toContain('Perawatan Mesin Jahit');
    expect(expSheetText).toContain('REKAP PENGELUARAN PER KATEGORI BIAYA');
    expect(expSheetText).toContain('TOTAL REKAP KATEGORI BIAYA');

    let foundRecapHeaderRow = false;
    let foundRecapTotalRow = false;
    expSheet.eachRow((row) => {
      if (row.getCell(2).value === 'Kategori Biaya' && row.getCell(6).value === 'Jumlah Catatan') {
        foundRecapHeaderRow = true;
      }
      if (row.getCell(2).value === 'TOTAL REKAP KATEGORI BIAYA') {
        foundRecapTotalRow = true;
        const fFormula = (row.getCell(6).value as { formula?: string })?.formula ?? '';
        const gFormula = (row.getCell(7).value as { formula?: string })?.formula ?? '';
        expect(fFormula).toMatch(/^SUM\(F\d+:F\d+\)$/);
        expect(gFormula).toMatch(/^SUM\(G\d+:G\d+\)$/);
      }
    });
    expect(foundRecapHeaderRow).toBe(true);
    expect(foundRecapTotalRow).toBe(true);

    const auditActions = listActivityLogs(db, owner, 30).map((l) => l.action_type);
    expect(auditActions).toContain('EXPENSE_CATEGORY_CREATE');
    expect(auditActions).toContain('EXPENSE_CATEGORY_UPDATE');
    expect(auditActions).toContain('EXPENSE_CATEGORY_DELETE');

    db.close();
  });

  it('memigrasi database lama & file backup .db lama (PRODUCT/PPOB/CUSTOM & OPERATIONAL_PRINT) tanpa kehilangan data', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ranumpos-gen-mig-'));
    const legacyBackupPath = path.join(tmpDir, 'legacy_backup.db');
    const activeDbPath = path.join(tmpDir, 'active_pos.db');

    try {
      const pwHash = await hashPassword('password123');
      const raw = new DatabaseSync(legacyBackupPath);
      raw.exec(`
        CREATE TABLE users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          full_name TEXT NOT NULL,
          username TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL CHECK (role IN ('OWNER', 'CASHIER')),
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );
        CREATE TABLE categories (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE,
          slug TEXT NOT NULL UNIQUE,
          default_item_type TEXT NOT NULL CHECK (default_item_type IN ('PRODUCT', 'SERVICE', 'PPOB', 'CUSTOM')),
          default_margin_type TEXT NOT NULL DEFAULT 'PERCENT',
          default_margin_value INTEGER NOT NULL DEFAULT 0,
          sort_order INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE products (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          sku TEXT UNIQUE,
          name TEXT NOT NULL,
          category_id INTEGER NOT NULL,
          item_type TEXT NOT NULL CHECK (item_type IN ('PRODUCT', 'SERVICE', 'PPOB', 'CUSTOM')),
          unit TEXT NOT NULL DEFAULT 'pcs',
          cost_price INTEGER NOT NULL DEFAULT 0,
          margin_type TEXT NOT NULL DEFAULT 'MANUAL',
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
        CREATE TABLE transactions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          invoice_number TEXT NOT NULL UNIQUE,
          user_id INTEGER,
          cashier_name TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('COMPLETED', 'VOID')),
          payment_method TEXT NOT NULL CHECK (payment_method IN ('CASH', 'TRANSFER')),
          subtotal INTEGER NOT NULL,
          discount_amount INTEGER NOT NULL DEFAULT 0,
          total_amount INTEGER NOT NULL,
          paid_amount INTEGER NOT NULL,
          change_amount INTEGER NOT NULL DEFAULT 0,
          total_cost INTEGER NOT NULL DEFAULT 0,
          total_profit INTEGER NOT NULL DEFAULT 0,
          notes TEXT,
          void_reason TEXT,
          voided_by_user_id INTEGER,
          voided_by_name TEXT,
          created_at TEXT NOT NULL DEFAULT '2026-11-15 10:00:00',
          voided_at TEXT
        );
        CREATE TABLE transaction_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          transaction_id INTEGER NOT NULL,
          product_id INTEGER,
          item_name TEXT NOT NULL,
          category_name TEXT NOT NULL,
          item_type TEXT NOT NULL CHECK (item_type IN ('PRODUCT', 'SERVICE', 'PPOB', 'CUSTOM')),
          qty INTEGER NOT NULL,
          unit_cost INTEGER NOT NULL DEFAULT 0,
          unit_price INTEGER NOT NULL,
          admin_fee INTEGER NOT NULL DEFAULT 0,
          line_total INTEGER NOT NULL,
          line_profit INTEGER NOT NULL,
          item_note TEXT,
          FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE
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
          reference_id INTEGER,
          note TEXT,
          created_at TEXT NOT NULL DEFAULT '2026-11-15 10:00:00'
        );
        CREATE TABLE expenses (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          expense_date TEXT NOT NULL,
          category TEXT NOT NULL CHECK (category IN ('OPERATIONAL_PRINT', 'UTILITIES', 'SALARY', 'RENT_MAINTENANCE', 'OTHER')),
          payment_method TEXT NOT NULL DEFAULT 'CASH' CHECK (payment_method IN ('CASH', 'TRANSFER')),
          amount INTEGER NOT NULL CHECK (amount > 0),
          description TEXT NOT NULL,
          user_id INTEGER,
          user_name TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT '2026-11-15 11:00:00'
        );
        CREATE TABLE activity_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER,
          user_name TEXT NOT NULL,
          user_role TEXT NOT NULL,
          action_type TEXT NOT NULL,
          entity_type TEXT NOT NULL,
          entity_id TEXT,
          summary TEXT NOT NULL,
          metadata_json TEXT,
          created_at TEXT NOT NULL DEFAULT '2026-11-15 10:00:00'
        );
        CREATE TABLE store_settings (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          store_name TEXT NOT NULL DEFAULT 'Toko Ranum Ababil',
          store_address TEXT NOT NULL DEFAULT '',
          store_phone TEXT NOT NULL DEFAULT '',
          receipt_footer TEXT NOT NULL DEFAULT 'Terima kasih!',
          paper_width TEXT NOT NULL DEFAULT '58mm',
          printer_name TEXT DEFAULT '',
          price_rounding_step INTEGER NOT NULL DEFAULT 100,
          allow_cashier_discount INTEGER NOT NULL DEFAULT 0,
          barcode_scanner_enabled INTEGER NOT NULL DEFAULT 0,
          barcode_beep_enabled INTEGER NOT NULL DEFAULT 1
        );
        INSERT INTO store_settings (id, store_name) VALUES (1, 'Toko Ranum Ababil');
      `);

      raw
        .prepare(
          `INSERT INTO users (id, full_name, username, password_hash, role, is_active)
           VALUES (1, 'Sri Ratna Sari', 'srirat', ?, 'OWNER', 1)`
        )
        .run(pwHash);

      raw.exec(`
        INSERT INTO categories (id, name, slug, default_item_type) VALUES
          (1, 'ATK', 'atk', 'PRODUCT'),
          (2, 'Print & Fotokopi', 'print-fotokopi', 'SERVICE'),
          (3, 'PPOB Lama', 'ppob-lama', 'PPOB'),
          (4, 'Design', 'design', 'CUSTOM');

        INSERT INTO products (id, sku, name, category_id, item_type, unit, cost_price, sell_price, track_stock, stock)
        VALUES
          (1, 'ATK-01', 'Buku Tulis', 1, 'PRODUCT', 'pcs', 3000, 5000, 1, 20),
          (2, 'PPOB-01', 'Token Listrik', 3, 'PPOB', 'transaksi', 0, 2500, 0, 0),
          (3, 'SVC-01', 'Jasa Cetak', 2, 'SERVICE', 'lembar', 200, 1000, 0, 0),
          (4, 'DSN-01', 'Desain Logo', 4, 'CUSTOM', 'paket', 0, 50000, 0, 0);

        INSERT INTO transactions (id, invoice_number, user_id, cashier_name, status, payment_method, subtotal, discount_amount, total_amount, paid_amount, total_cost, total_profit, created_at)
        VALUES (1, 'INV-20261115-0001', 1, 'Sri Ratna Sari', 'COMPLETED', 'CASH', 162500, 0, 162500, 165000, 6000, 6500, '2026-11-15 10:15:00');

        INSERT INTO transaction_items (transaction_id, product_id, item_name, category_name, item_type, qty, unit_cost, unit_price, admin_fee, line_total, line_profit)
        VALUES
          (1, 1, 'Buku Tulis', 'ATK', 'PRODUCT', 2, 3000, 5000, 0, 10000, 4000),
          (1, 2, 'Token Listrik', 'PPOB Lama', 'PPOB', 1, 0, 100000, 2500, 102500, 2500),
          (1, 2, 'Transfer Gratis Admin', 'PPOB Lama', 'PPOB', 1, 0, 50000, 0, 50000, 0);

        INSERT INTO expenses (expense_date, category, payment_method, amount, description, user_id, user_name)
        VALUES
          ('2026-11-15', 'OPERATIONAL_PRINT', 'CASH', 15000, 'Beli perlengkapan', 1, 'Sri Ratna Sari'),
          ('2026-11-15', 'UTILITIES', 'TRANSFER', 100000, 'Internet bulanan', 1, 'Sri Ratna Sari');
      `);
      raw.close();

      // Validasi backup lama (9 tabel asli tanpa expense_categories) tetap lolos!
      expect(() => validateBackupDatabase(legacyBackupPath)).not.toThrow();

      // Siapkan DB aktif baru lalu lakukan Restore dari file backup lama
      let ctx = initDatabase(activeDbPath);
      const tempOwner = await setupFirstOwner(ctx.db, {
        storeName: 'Sementara',
        fullName: 'Admin',
        username: 'admin',
        password: 'password123'
      });

      ctx = restoreDatabase(ctx, tempOwner, legacyBackupPath);

      // Pastikan auto-backup pra-migrasi otomatis terbuat sebelum rebuild tabel lama
      const autoBackupDir = path.join(path.dirname(activeDbPath), 'backups');
      expect(fs.existsSync(autoBackupDir)).toBe(true);
      const preMigrationBackups = fs
        .readdirSync(autoBackupDir)
        .filter((f) => f.startsWith('pos-pre-migration-') && f.endsWith('.db'));
      expect(preMigrationBackups.length).toBeGreaterThanOrEqual(1);

      // Pastikan integritas foreign key 100% bersih
      const fkViolations = ctx.db.prepare(`PRAGMA foreign_key_check`).all();
      expect(fkViolations).toEqual([]);

      // Verifikasi seluruh tipe item terkonversi sempurna
      const migratedCats = ctx.db
        .prepare(`SELECT id, default_item_type FROM categories ORDER BY id ASC`)
        .all() as Array<{ id: number; default_item_type: string }>;
      expect(migratedCats.map((c) => c.default_item_type)).toEqual([
        'PHYSICAL',
        'SERVICE',
        'DIGITAL',
        'OTHER'
      ]);

      const migratedProds = ctx.db
        .prepare(`SELECT id, item_type FROM products ORDER BY id ASC`)
        .all() as Array<{ id: number; item_type: string }>;
      expect(migratedProds.map((p) => p.item_type)).toEqual([
        'PHYSICAL',
        'DIGITAL',
        'SERVICE',
        'OTHER'
      ]);

      // Verifikasi kategori pengeluaran lama otomatis masuk ke expense_categories
      const restoredOwner = {
        id: 1,
        full_name: 'Sri Ratna Sari',
        username: 'srirat',
        role: 'OWNER' as const,
        is_active: 1,
        created_at: '',
        updated_at: ''
      };
      const expCats = listExpenseCategories(ctx.db, restoredOwner);
      expect(expCats.map((c) => c.name)).toEqual([
        'Perlengkapan Operasional',
        'Listrik & Internet'
      ]);

      // Verifikasi Laporan Keuangan historis tetap 100% akurat tanpa pergeseran Rp1 pun (termasuk PPOB lama ber-admin_fee = 0)
      const histReport = getFinanceReport(ctx.db, restoredOwner, {
        startDate: '2026-11-15',
        endDate: '2026-11-15'
      });
      expect(histReport.regularSalesRevenue).toBe(10000);
      expect(histReport.ppobAdminRevenue).toBe(2500);
      expect(histReport.ppobPrincipalVolume).toBe(150000);
      expect(histReport.netSalesRevenue).toBe(12500);
      expect(histReport.totalCogs).toBe(6000);
      expect(histReport.grossProfit).toBe(6500);
      expect(histReport.totalExpenses).toBe(115000);
      expect(histReport.netProfit).toBe(6500 - 115000);

      ctx.db.close();
    } finally {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      } catch {
        // ignore Windows temp lock
      }
    }
  });

  it('menghasilkan saran pecahan uang cepat adaptif untuk transaksi kecil maupun besar', () => {
    expect(getQuickCashSuggestions(8000)).toEqual([10000, 20000, 50000, 100000]);
    expect(getQuickCashSuggestions(12000)).toEqual([15000, 20000, 50000, 100000]);
    const bigTicket = getQuickCashSuggestions(275000);
    expect(bigTicket[0]).toBe(280000);
    expect(bigTicket).toContain(300000);
    expect(bigTicket.every((n) => n > 275000)).toBe(true);
  });

  it('menolkan stok & batch FIFO dengan jejak Kartu Stok saat pelacakan stok dimatikan serta tahan terhadap VOID lama', async () => {
    const { db } = initDatabase(':memory:');
    const owner = await setupFirstOwner(db, {
      storeName: 'Toko Ritel & Digital',
      fullName: 'Owner',
      username: 'owner',
      password: 'password123'
    });

    const cat = createCategory(db, owner, {
      name: 'Voucher & Kode',
      defaultItemType: 'DIGITAL',
      defaultMarginType: 'MANUAL',
      defaultMarginValue: 0
    });

    const prod = createProduct(db, owner, {
      sku: 'VCH-100',
      name: 'Kode Lisensi Cloud',
      categoryId: cat.id,
      itemType: 'DIGITAL',
      unit: 'unit',
      costPrice: 40000,
      marginType: 'MANUAL',
      marginValue: 0,
      sellPrice: 55000,
      trackStock: true,
      stock: 10,
      minStock: 2
    });

    expect(getStockSummary(db, owner).totalInventoryAssetValue).toBe(400000);

    // Jual 2 unit -> sisa stok 8 unit (aset 320.000)
    const sale = checkoutTransaction(db, owner, {
      items: [
        {
          productId: prod.id,
          itemName: prod.name,
          categoryName: cat.name,
          itemType: 'DIGITAL',
          qty: 2,
          unitPrice: 55000
        }
      ],
      paymentMethod: 'CASH',
      discountAmount: 0,
      paidAmount: 110000
    });
    expect(getStockSummary(db, owner).totalInventoryAssetValue).toBe(320000);

    // Matikan pelacakan stok -> sisa 8 unit dinolkan bersih bersama batch FIFO + tercatat di Kartu Stok
    const disabled = updateProduct(db, owner, {
      id: prod.id,
      sku: prod.sku,
      name: prod.name,
      categoryId: cat.id,
      itemType: 'DIGITAL',
      unit: 'unit',
      costPrice: 40000,
      marginType: 'MANUAL',
      marginValue: 0,
      sellPrice: 55000,
      trackStock: false,
      minStock: 0
    });
    expect(disabled.track_stock).toBe(0);
    expect(disabled.stock).toBe(0);
    expect(getStockSummary(db, owner).totalInventoryAssetValue).toBe(0);

    const remBatchRow = db
      .prepare(`SELECT COALESCE(SUM(qty_remaining), 0) AS rem FROM stock_batches WHERE product_id = ?`)
      .get(prod.id) as { rem: number };
    expect(Number(remBatchRow.rem)).toBe(0);

    const logs = listStockLogs(db, owner, { productId: prod.id });
    expect(logs[0].reason).toBe('ADJUSTMENT');
    expect(logs[0].change_qty).toBe(-8);
    expect(logs[0].stock_after).toBe(0);

    // Membatalkan transaksi lama saat produk sudah non-lacak tidak boleh menghidupkan stok hantu
    voidTransaction(db, owner, sale.transactionId, 'Pelanggan batal beli lisensi');
    const afterVoidRow = db
      .prepare(`SELECT stock FROM products WHERE id = ?`)
      .get(prod.id) as { stock: number };
    expect(afterVoidRow.stock).toBe(0);

    // Aktifkan kembali pelacakan stok -> mulai bersih dari 0 (bukan stok lama 8)
    const reEnabled = updateProduct(db, owner, {
      id: prod.id,
      sku: prod.sku,
      name: prod.name,
      categoryId: cat.id,
      itemType: 'DIGITAL',
      unit: 'unit',
      costPrice: 40000,
      marginType: 'MANUAL',
      marginValue: 0,
      sellPrice: 55000,
      trackStock: true,
      minStock: 2
    });
    expect(reEnabled.track_stock).toBe(1);
    expect(reEnabled.stock).toBe(0);

    db.close();
  });

  it('mencegah bentrokan alias kategori biaya legacy dengan kategori buatan user & memvalidasi input backend', async () => {
    const { db } = initDatabase(':memory:');
    const owner = await setupFirstOwner(db, {
      storeName: 'Toko Modern',
      fullName: 'Owner',
      username: 'owner',
      password: 'password123'
    });

    const today = (db.prepare(`SELECT date('now', 'localtime') AS d`).get() as { d: string }).d;

    // Buat kategori biaya bernama "Biaya Lainnya" dan kategori buatan user bernama "OTHER"
    createExpenseCategory(db, owner, { name: 'Biaya Lainnya' });
    const userOtherCat = createExpenseCategory(db, owner, { name: 'OTHER' });

    createExpense(db, owner, {
      expenseDate: today,
      category: 'Biaya Lainnya',
      paymentMethod: 'CASH',
      amount: 15000,
      description: 'Parkir kurir'
    });
    createExpense(db, owner, {
      expenseDate: today,
      category: 'OTHER',
      paymentMethod: 'CASH',
      amount: 50000,
      description: 'Pengeluaran kategori OTHER khusus'
    });
    // Sedangkan kode legacy UTILITIES (belum ada kategori bernama "UTILITIES") tetap dipetakan ke "Listrik & Internet"
    createExpense(db, owner, {
      expenseDate: today,
      category: 'UTILITIES',
      paymentMethod: 'TRANSFER',
      amount: 200000,
      description: 'Tagihan WiFi'
    });

    const filteredOther = listExpenses(db, owner, { category: 'OTHER' });
    expect(filteredOther).toHaveLength(1);
    expect(filteredOther[0].expense_category_id).toBe(userOtherCat.id);
    expect(filteredOther[0].amount).toBe(50000);

    const filteredUtilities = listExpenses(db, owner, { category: 'UTILITIES' });
    expect(filteredUtilities).toHaveLength(1);
    expect(filteredUtilities[0].category).toBe('Listrik & Internet');

    // Validasi marginType tidak valid melempar error Bahasa Indonesia yang ramah (bukan SQLite CHECK error)
    const prodCat = createCategory(db, owner, {
      name: 'Umum',
      defaultItemType: 'PHYSICAL',
      defaultMarginType: 'MANUAL',
      defaultMarginValue: 0
    });
    expect(() =>
      createProduct(db, owner, {
        name: 'Barang Tes',
        categoryId: prodCat.id,
        itemType: 'PHYSICAL',
        unit: 'pcs',
        costPrice: 5000,
        marginType: 'WRONG' as unknown as 'MANUAL',
        marginValue: 0,
        sellPrice: 7000,
        trackStock: true,
        stock: 1,
        minStock: 0
      })
    ).toThrow(/margin.*tidak valid/i);

    // Validasi item cepat ad-hoc Rp0 ditolak
    expect(() =>
      checkoutTransaction(db, owner, {
        items: [
          {
            productId: null,
            itemName: 'Item Gratis Ilegal',
            categoryName: 'Lainnya',
            itemType: 'OTHER',
            qty: 1,
            unitPrice: 0
          }
        ],
        paymentMethod: 'CASH',
        discountAmount: 0,
        paidAmount: 0
      })
    ).toThrow(/harus lebih dari Rp0/i);

    db.close();
  });

  it('menyinkronkan keranjang kasir terhadap perubahan harga katalog, produk nonaktif, dan kebijakan allow_cashier_price_edit', () => {
    const store = useCartStore.getState();
    store.clearCart();

    const prodPhys = {
      id: 101,
      sku: 'P-101',
      name: 'Kabel HDMI',
      category_id: 1,
      category_name: 'Elektronik',
      item_type: 'PHYSICAL' as const,
      unit: 'pcs',
      sell_price: 35000,
      track_stock: 1,
      stock: 5,
      min_stock: 1,
      is_active: 1
    };
    const prodSvc = {
      id: 102,
      sku: 'S-102',
      name: 'Jasa Instalasi',
      category_id: 2,
      category_name: 'Jasa',
      item_type: 'SERVICE' as const,
      unit: 'kali',
      sell_price: 50000,
      track_stock: 0,
      stock: 0,
      min_stock: 0,
      is_active: 1
    };
    const prodDig = {
      id: 103,
      sku: 'D-103',
      name: 'Voucher Streaming',
      category_id: 3,
      category_name: 'Digital',
      item_type: 'DIGITAL' as const,
      unit: 'unit',
      sell_price: 25000,
      track_stock: 0,
      stock: 0,
      min_stock: 0,
      is_active: 1
    };

    const physKey = store.addCatalogProduct(prodPhys);
    const svcKey = store.addCatalogProduct(prodSvc);
    store.addCatalogProduct(prodDig);
    store.addCustomItem({ itemName: 'Biaya Packing', qty: 1, unitPrice: 3000, itemNote: '' });

    // Kasir mengubah harga Jasa menjadi Rp65.000 saat allowCashierPriceEdit = true
    store.updateUnitPrice(svcKey, 65000);

    // Katalog diperbarui oleh Owner: Kabel HDMI naik ke Rp40.000, Jasa naik ke Rp55.000, Voucher dinonaktifkan
    const sync1 = useCartStore.getState().syncWithCatalog(
      [
        { ...prodPhys, sell_price: 40000 },
        { ...prodSvc, sell_price: 55000 }
      ],
      { userRole: 'CASHIER', allowCashierPriceEdit: true }
    );

    expect(sync1.removedNames).toEqual(['Voucher Streaming']);
    expect(sync1.updatedPriceNames).toEqual(['Kabel HDMI']);

    const itemsAfterSync1 = useCartStore.getState().items;
    expect(itemsAfterSync1).toHaveLength(3);
    expect(itemsAfterSync1.find((i) => i.key === physKey)?.unitPrice).toBe(40000);
    // Harga Jasa yang sudah diedit manual oleh kasir tetap Rp65.000 selama allowCashierPriceEdit = true
    expect(itemsAfterSync1.find((i) => i.key === svcKey)?.unitPrice).toBe(65000);

    // Saat Owner mematikan allowCashierPriceEdit -> harga Jasa untuk Kasir langsung dikunci ke katalog Rp55.000
    const sync2 = useCartStore.getState().syncWithCatalog(
      [
        { ...prodPhys, sell_price: 40000 },
        { ...prodSvc, sell_price: 55000 }
      ],
      { userRole: 'CASHIER', allowCashierPriceEdit: false }
    );
    expect(sync2.updatedPriceNames).toEqual(['Jasa Instalasi']);
    expect(useCartStore.getState().items.find((i) => i.key === svcKey)?.unitPrice).toBe(55000);

    useCartStore.getState().clearCart();
  });
});
