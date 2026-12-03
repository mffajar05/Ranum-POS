import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { initDatabase } from '../electron/db/connection';
import { listActivityLogs } from '../electron/services/audit.service';
import { createUser, getStoreSettings, setupFirstOwner } from '../electron/services/auth.service';
import {
  buildActivityLogsWorkbook,
  buildFinanceReportWorkbook
} from '../electron/services/excel.service';
import {
  createExpense,
  deleteExpense,
  getFinanceExportBundle,
  getFinanceReport,
  listExpenses
} from '../electron/services/finance.service';
import {
  getTransactionDetail,
  listTransactions,
  voidTransaction
} from '../electron/services/history.service';
import { prepareReceiptForPrint } from '../electron/services/printer.service';
import { ForbiddenError } from '../electron/services/rbac.service';
import { checkoutTransaction } from '../electron/services/transaction.service';

describe('Fase 3 — Struk 58mm/80mm, Riwayat & Void, Laporan Keuangan, Pengeluaran & Audit', () => {
  it('mengisolasi riwayat transaksi CASHIER (hari ini & milik sendiri, tanpa modal/laba) dan mencatat RECEIPT_REPRINT', async () => {
    const { db } = initDatabase(':memory:', { seedCategories: true, seedProducts: true });
    const owner = await setupFirstOwner(db, {
      storeName: 'Ranum ATK Sejahtera',
      fullName: 'Pemilik Toko',
      username: 'owner',
      password: 'password123'
    });
    const cashier = await createUser(db, owner, {
      fullName: 'Kasir Pagi',
      username: 'kasir1',
      password: 'pin1234',
      role: 'CASHIER'
    });

    const prod = db.prepare(`SELECT id, name, sell_price FROM products WHERE sku = 'PRD-FSK-001'`).get() as {
      id: number;
      name: string;
      sell_price: number;
    };

    // Transaksi oleh OWNER
    const ownerTx = checkoutTransaction(db, owner, {
      items: [
        {
          productId: prod.id,
          itemName: prod.name,
          categoryName: 'Produk Fisik',
          itemType: 'PHYSICAL',
          qty: 2,
          unitPrice: prod.sell_price
        }
      ],
      paymentMethod: 'CASH',
      discountAmount: 0,
      paidAmount: 40000
    });

    // Transaksi oleh CASHIER hari ini
    const cashierTx = checkoutTransaction(db, cashier, {
      items: [
        {
          productId: prod.id,
          itemName: prod.name,
          categoryName: 'Produk Fisik',
          itemType: 'PHYSICAL',
          qty: 1,
          unitPrice: prod.sell_price
        }
      ],
      paymentMethod: 'TRANSFER',
      discountAmount: 0,
      paidAmount: 15000
    });

    // OWNER melihat semua (2 transaksi) termasuk total_profit
    const ownerList = listTransactions(db, owner);
    expect(ownerList.length).toBe(2);
    expect(ownerList[0].total_profit).toBeDefined();

    // CASHIER hanya melihat transaksi miliknya sendiri hari ini (1 transaksi) tanpa total_cost/total_profit
    const cashierList = listTransactions(db, cashier);
    expect(cashierList.length).toBe(1);
    expect(cashierList[0].id).toBe(cashierTx.transactionId);
    expect('total_cost' in cashierList[0]).toBe(false);
    expect('total_profit' in cashierList[0]).toBe(false);

    // CASHIER dilarang melihat detail transaksi milik OWNER
    expect(() => getTransactionDetail(db, cashier, ownerTx.transactionId)).toThrow(ForbiddenError);

    // CASHIER boleh melihat detail & cetak ulang struk miliknya sendiri -> tercatat RECEIPT_REPRINT
    const detailForCashier = getTransactionDetail(db, cashier, cashierTx.transactionId);
    expect('unit_cost' in detailForCashier.items[0]).toBe(false);
    expect('line_profit' in detailForCashier.items[0]).toBe(false);

    const receiptPayload = prepareReceiptForPrint(db, cashier, cashierTx.transactionId, true);
    expect(receiptPayload.html).toContain('Ranum ATK Sejahtera');
    expect(receiptPayload.html).toContain(cashierTx.invoiceNumber);
    expect(receiptPayload.html).toContain('Kasir Pagi');

    const reprintLogs = listActivityLogs(db, owner, { actionType: 'RECEIPT_REPRINT' });
    expect(reprintLogs.length).toBe(1);
    expect(reprintLogs[0].user_id).toBe(cashier.id);

    db.close();
  });

  it('menjalankan Void atomik khusus OWNER, mengembalikan stok ATK, dan memperbarui Laporan Keuangan', async () => {
    const { db } = initDatabase(':memory:', { seedCategories: true, seedProducts: true });
    const owner = await setupFirstOwner(db, {
      storeName: 'Ranum Pos Store',
      fullName: 'Pemilik',
      username: 'owner',
      password: 'password123'
    });
    const cashier = await createUser(db, owner, {
      fullName: 'Kasir 1',
      username: 'kasir1',
      password: 'pin1234',
      role: 'CASHIER'
    });

    const prodBefore = db.prepare(`SELECT id, name, sell_price, stock FROM products WHERE sku = 'PRD-FSK-001'`).get() as {
      id: number;
      name: string;
      sell_price: number;
      stock: number;
    };

    const tx = checkoutTransaction(db, cashier, {
      items: [
        {
          productId: prodBefore.id,
          itemName: prodBefore.name,
          categoryName: 'Produk Fisik',
          itemType: 'PHYSICAL',
          qty: 5,
          unitPrice: prodBefore.sell_price
        }
      ],
      paymentMethod: 'CASH',
      discountAmount: 0,
      paidAmount: 80000
    });

    const stockAfterSale = (
      db.prepare(`SELECT stock FROM products WHERE id = ?`).get(prodBefore.id) as { stock: number }
    ).stock;
    expect(stockAfterSale).toBe(prodBefore.stock - 5);

    // CASHIER dilarang Void
    expect(() => voidTransaction(db, cashier, tx.transactionId, 'Salah input')).toThrow(
      ForbiddenError
    );

    // OWNER melakukan Void -> stok kembali utuh + stock_logs VOID_RETURN + TX_VOID
    const voided = voidTransaction(db, owner, tx.transactionId, 'Pelanggan batal membeli');
    expect(voided.status).toBe('VOID');
    expect(voided.void_reason).toBe('Pelanggan batal membeli');

    const stockAfterVoid = (
      db.prepare(`SELECT stock FROM products WHERE id = ?`).get(prodBefore.id) as { stock: number }
    ).stock;
    expect(stockAfterVoid).toBe(prodBefore.stock);

    const voidStockLog = db
      .prepare(`SELECT reason, direction, change_qty FROM stock_logs WHERE reference_id = ? AND reason = 'VOID_RETURN'`)
      .get(tx.transactionId) as { reason: string; direction: string; change_qty: number };
    expect(voidStockLog.direction).toBe('IN');
    expect(voidStockLog.change_qty).toBe(5);

    const today = (db.prepare(`SELECT date('now', 'localtime') AS d`).get() as { d: string }).d;
    const report = getFinanceReport(db, owner, { startDate: today, endDate: today });
    expect(report.transactionCount).toBe(0);
    expect(report.netSalesRevenue).toBe(0);

    const voidLogs = listActivityLogs(db, owner, { actionType: 'TX_VOID' });
    expect(voidLogs.length).toBe(1);

    db.close();
  });

  it('menghitung Laporan Keuangan (Laba Bersih Riil, Arus Kas 2 Metode, Rincian Pengeluaran, Tren Harian) dan Ekspor Excel (.xlsx)', async () => {
    const { db } = initDatabase(':memory:', { seedCategories: true, seedProducts: true });
    const owner = await setupFirstOwner(db, {
      storeName: 'Ranum Print & ATK',
      fullName: 'Pemilik',
      username: 'owner',
      password: 'password123'
    });
    const cashier = await createUser(db, owner, {
      fullName: 'Kasir A',
      username: 'kasira',
      password: 'pin1234',
      role: 'CASHIER'
    });

    const today = (db.prepare(`SELECT date('now', 'localtime') AS d`).get() as { d: string }).d;
    const prod = db.prepare(`SELECT id, name, sell_price FROM products WHERE sku = 'PRD-FSK-001'`).get() as {
      id: number;
      name: string;
      sell_price: number;
    };

    // CASHIER diblokir mengakses Laporan Keuangan & Pengeluaran
    expect(() => getFinanceReport(db, cashier, { startDate: today, endDate: today })).toThrow(
      ForbiddenError
    );
    expect(() =>
      createExpense(db, cashier, {
        expenseDate: today,
        category: 'Listrik & Internet',
        paymentMethod: 'CASH',
        amount: 50000,
        description: 'Listrik'
      })
    ).toThrow(ForbiddenError);

    // Transaksi 1 (CASH): 2 Produk Fisik (Jual 15000, Modal 10000 -> Omzet 30.000, HPP 20.000, Laba 10.000)
    checkoutTransaction(db, cashier, {
      items: [
        {
          productId: prod.id,
          itemName: prod.name,
          categoryName: 'Produk Fisik',
          itemType: 'PHYSICAL',
          qty: 2,
          unitPrice: prod.sell_price
        }
      ],
      paymentMethod: 'CASH',
      discountAmount: 0,
      paidAmount: 30000
    });

    // Transaksi 2 (TRANSFER): Kompatibilitas historis adminFee (Pokok 200.000 + Admin 3.000 -> Omzet riil = 3.000)
    checkoutTransaction(db, owner, {
      items: [
        {
          productId: null,
          itemName: 'Bayar Listrik PLN',
          categoryName: 'Produk Digital',
          itemType: 'DIGITAL',
          qty: 1,
          unitPrice: 200000,
          adminFee: 3000
        }
      ],
      paymentMethod: 'TRANSFER',
      discountAmount: 0,
      paidAmount: 203000
    });

    // Pengeluaran 1 (CASH): Rp5.000 + Pengeluaran 2 (TRANSFER): Rp2.000 (lalu dihapus)
    const exp1 = createExpense(db, owner, {
      expenseDate: today,
      category: 'OPERATIONAL_PRINT',
      paymentMethod: 'CASH',
      amount: 5000,
      description: 'Beli kertas lakban'
    });
    const exp2 = createExpense(db, owner, {
      expenseDate: today,
      category: 'OTHER',
      paymentMethod: 'TRANSFER',
      amount: 2000,
      description: 'Salah input pengeluaran'
    });
    expect(listExpenses(db, owner).length).toBe(2);
    deleteExpense(db, owner, exp2.id);
    expect(listExpenses(db, owner).length).toBe(1);
    expect(exp1.amount).toBe(5000);

    const report = getFinanceReport(db, owner, { startDate: today, endDate: today });
    expect(report.transactionCount).toBe(2);
    expect(report.regularSalesRevenue).toBe(30000);
    expect(report.ppobAdminRevenue).toBe(3000);
    expect(report.ppobPrincipalVolume).toBe(200000);
    expect(report.netSalesRevenue).toBe(33000);
    expect(report.totalCogs).toBe(20000);
    expect(report.grossProfit).toBe(13000); // 10.000 ATK + 3.000 Admin PPOB
    expect(report.totalExpenses).toBe(5000);
    expect(report.netProfit).toBe(8000); // Laba Kotor 13.000 - Pengeluaran 5.000

    // Uang Masuk (Tunai & Transfer Bank) & Nilai Aset Stok
    expect(report.paymentReceived.cash).toBe(30000);
    expect(report.paymentReceived.transfer).toBe(203000);
    expect(report.paymentReceived.total).toBe(233000);
    expect(report.operationalExpenseCount).toBe(1);
    expect(report.inventoryAsset.totalValue).toBeGreaterThan(0);
    expect(report.inventoryAsset.trackedProducts).toBeGreaterThan(0);

    // Setoran per kasir & Top Produk
    expect(report.byCashier.length).toBe(2);
    expect(report.topProducts.length).toBe(2);

    // Ekspor Excel Laporan Keuangan (3 Sheet Bersih) & Log Aktivitas
    const exportBundle = getFinanceExportBundle(db, owner, { startDate: today, endDate: today });
    const financeXlsx = await buildFinanceReportWorkbook(exportBundle);
    const wbFinance = new ExcelJS.Workbook();
    await wbFinance.xlsx.load(financeXlsx as unknown as ArrayBuffer);
    expect(wbFinance.worksheets.map((w) => w.name)).toEqual([
      'Ringkasan Toko',
      'Daftar Transaksi',
      'Daftar Pengeluaran'
    ]);
    const summaryText = JSON.stringify(wbFinance.getWorksheet('Ringkasan Toko')?.getSheetValues() ?? []);
    expect(summaryText).toContain('KEUNTUNGAN BERSIH');
    expect(summaryText).toContain('Nilai Aset Stok Saat Ini');
    expect(summaryText).toContain('8000');
    expect(summaryText).toContain('Transfer Bank');
    expect(summaryText).not.toContain('QRIS');

    const txSheetText = JSON.stringify(wbFinance.getWorksheet('Daftar Transaksi')?.getSheetValues() ?? []);
    expect(txSheetText).toContain('Kasir A');
    const expSheetText = JSON.stringify(wbFinance.getWorksheet('Daftar Pengeluaran')?.getSheetValues() ?? []);
    expect(expSheetText).toContain('Beli kertas lakban');

    const auditLogs = listActivityLogs(db, owner, { startDate: today, endDate: today });
    const auditXlsx = await buildActivityLogsWorkbook(auditLogs, getStoreSettings(db));
    const wbAudit = new ExcelJS.Workbook();
    await wbAudit.xlsx.load(auditXlsx as unknown as ArrayBuffer);
    const auditText = JSON.stringify(wbAudit.getWorksheet('Log Aktivitas')?.getSheetValues() ?? []);
    expect(auditText).toContain('EXPENSE_CREATE');
    expect(auditText).toContain('EXPENSE_DELETE');

    db.close();
  });

  it('menolak metode pembayaran QRIS saat checkout dan otomatis memigrasi transaksi QRIS lama ke TRANSFER', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ranum-qris-mig-'));
    const dbPath = path.join(tmpDir, 'legacy.db');

    try {
      // Simulasikan database lama yang masih menerima payment_method = 'QRIS'
      const legacyDb = new DatabaseSync(dbPath);
      legacyDb.exec(`
        CREATE TABLE transactions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          invoice_number TEXT NOT NULL UNIQUE,
          user_id INTEGER,
          cashier_name TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('COMPLETED', 'VOID')),
          payment_method TEXT NOT NULL CHECK (payment_method IN ('CASH', 'QRIS', 'TRANSFER')),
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
          created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
          voided_at TEXT
        );
        CREATE TABLE expenses (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          expense_date TEXT NOT NULL,
          category TEXT NOT NULL CHECK (category IN ('OPERATIONAL_PRINT', 'STOCK_PURCHASE', 'UTILITIES', 'SALARY', 'RENT_MAINTENANCE', 'OTHER')),
          payment_method TEXT NOT NULL DEFAULT 'CASH' CHECK (payment_method IN ('CASH', 'TRANSFER')),
          amount INTEGER NOT NULL CHECK (amount > 0),
          description TEXT NOT NULL,
          user_id INTEGER,
          user_name TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );
        INSERT INTO transactions (invoice_number, cashier_name, status, payment_method, subtotal, total_amount, paid_amount)
        VALUES ('INV-LEGACY-0001', 'Kasir Lama', 'COMPLETED', 'QRIS', 15000, 15000, 15000);
        INSERT INTO expenses (expense_date, category, payment_method, amount, description, user_name)
        VALUES ('2026-11-30', 'STOCK_PURCHASE', 'TRANSFER', 1136978, 'Restok lama yang tercatat sebagai pengeluaran', 'Owner');
        INSERT INTO expenses (expense_date, category, payment_method, amount, description, user_name)
        VALUES ('2026-11-30', 'UTILITIES', 'CASH', 250000, 'Listrik toko', 'Owner');
      `);
      legacyDb.close();

      // Buka lewat initDatabase -> migrasi aman harus mengubah QRIS -> TRANSFER
      const { db } = initDatabase(dbPath, { seedCategories: true, seedProducts: false });
      const migrated = db
        .prepare(`SELECT payment_method FROM transactions WHERE invoice_number = 'INV-LEGACY-0001'`)
        .get() as { payment_method: string };
      expect(migrated.payment_method).toBe('TRANSFER');

      const owner = await setupFirstOwner(db, {
        storeName: 'Toko Migrasi',
        fullName: 'Owner',
        username: 'owner',
        password: 'password123'
      });

      // Catatan legacy STOCK_PURCHASE disembunyikan dari daftar pengeluaran, laporan keuangan, dan ekspor Excel
      const visibleExpenses = listExpenses(db, owner);
      expect(visibleExpenses).toHaveLength(1);
      expect(visibleExpenses[0].description).toBe('Listrik toko');

      const legacyReport = getFinanceReport(db, owner, {
        startDate: '2026-11-01',
        endDate: '2026-11-30'
      });
      expect(legacyReport.totalExpenses).toBe(250000);

      const legacyBundle = getFinanceExportBundle(db, owner, {
        startDate: '2026-11-01',
        endDate: '2026-11-30'
      });
      expect(legacyBundle.expenses).toHaveLength(1);

      // Checkout baru dengan 'QRIS' harus ditolak
      expect(() =>
        checkoutTransaction(db, owner, {
          items: [
            {
              productId: null,
              itemName: 'Jasa Servis',
              categoryName: 'Jasa',
              itemType: 'OTHER',
              qty: 1,
              unitPrice: 5000
            }
          ],
          paymentMethod: 'QRIS' as unknown as 'CASH',
          discountAmount: 0,
          paidAmount: 5000
        })
      ).toThrow(/Metode pembayaran tidak valid/);

      db.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
