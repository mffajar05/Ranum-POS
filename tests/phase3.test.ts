import { describe, expect, it } from 'vitest';
import { initDatabase } from '../electron/db/connection';
import { buildActivityLogsCsv, listActivityLogs } from '../electron/services/audit.service';
import { createUser, setupFirstOwner } from '../electron/services/auth.service';
import {
  buildFinanceReportCsv,
  createExpense,
  deleteExpense,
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

    const pen = db.prepare(`SELECT id, name, sell_price FROM products WHERE sku = 'ATK-PEN-AE7'`).get() as {
      id: number;
      name: string;
      sell_price: number;
    };

    // Transaksi oleh OWNER
    const ownerTx = checkoutTransaction(db, owner, {
      items: [
        {
          productId: pen.id,
          itemName: pen.name,
          categoryName: 'ATK',
          itemType: 'PRODUCT',
          qty: 2,
          unitPrice: pen.sell_price
        }
      ],
      paymentMethod: 'CASH',
      discountAmount: 0,
      paidAmount: 10000
    });

    // Transaksi oleh CASHIER hari ini
    const cashierTx = checkoutTransaction(db, cashier, {
      items: [
        {
          productId: pen.id,
          itemName: pen.name,
          categoryName: 'ATK',
          itemType: 'PRODUCT',
          qty: 1,
          unitPrice: pen.sell_price
        }
      ],
      paymentMethod: 'QRIS',
      discountAmount: 0,
      paidAmount: 3000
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

    const penBefore = db.prepare(`SELECT id, name, sell_price, stock FROM products WHERE sku = 'ATK-PEN-AE7'`).get() as {
      id: number;
      name: string;
      sell_price: number;
      stock: number;
    };

    const tx = checkoutTransaction(db, cashier, {
      items: [
        {
          productId: penBefore.id,
          itemName: penBefore.name,
          categoryName: 'ATK',
          itemType: 'PRODUCT',
          qty: 5,
          unitPrice: penBefore.sell_price
        }
      ],
      paymentMethod: 'CASH',
      discountAmount: 0,
      paidAmount: 20000
    });

    const stockAfterSale = (
      db.prepare(`SELECT stock FROM products WHERE id = ?`).get(penBefore.id) as { stock: number }
    ).stock;
    expect(stockAfterSale).toBe(penBefore.stock - 5);

    // CASHIER dilarang Void
    expect(() => voidTransaction(db, cashier, tx.transactionId, 'Salah input')).toThrow(
      ForbiddenError
    );

    // OWNER melakukan Void -> stok kembali utuh + stock_logs VOID_RETURN + TX_VOID
    const voided = voidTransaction(db, owner, tx.transactionId, 'Pelanggan batal membeli');
    expect(voided.status).toBe('VOID');
    expect(voided.void_reason).toBe('Pelanggan batal membeli');

    const stockAfterVoid = (
      db.prepare(`SELECT stock FROM products WHERE id = ?`).get(penBefore.id) as { stock: number }
    ).stock;
    expect(stockAfterVoid).toBe(penBefore.stock);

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

  it('menghitung Laporan Keuangan (Laba Bersih Riil, Arus Kas, Pokok PPOB terpisah), Pengeluaran, dan Ekspor CSV', async () => {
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
    const pen = db.prepare(`SELECT id, name, sell_price FROM products WHERE sku = 'ATK-PEN-AE7'`).get() as {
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
        category: 'UTILITIES',
        paymentMethod: 'CASH',
        amount: 50000,
        description: 'Listrik'
      })
    ).toThrow(ForbiddenError);

    // Transaksi 1 (CASH): 10 Pulpen (Jual 3000, Modal 2000 -> Omzet 30.000, HPP 20.000, Laba 10.000)
    checkoutTransaction(db, cashier, {
      items: [
        {
          productId: pen.id,
          itemName: pen.name,
          categoryName: 'ATK',
          itemType: 'PRODUCT',
          qty: 10,
          unitPrice: pen.sell_price
        }
      ],
      paymentMethod: 'CASH',
      discountAmount: 0,
      paidAmount: 30000
    });

    // Transaksi 2 (TRANSFER): PPOB Tagihan 200.000 + Admin 3.000 (Omzet riil = 3.000, Pokok = 200.000)
    checkoutTransaction(db, owner, {
      items: [
        {
          productId: null,
          itemName: 'Bayar Listrik PLN',
          categoryName: 'Pembayaran Online',
          itemType: 'PPOB',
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

    // Arus Kas
    expect(report.cashFlow.inCash).toBe(30000);
    expect(report.cashFlow.inTransfer).toBe(203000);
    expect(report.cashFlow.outCash).toBe(5000);
    expect(report.cashFlow.netCash).toBe(25000);
    expect(report.cashFlow.netTotal).toBe(228000);

    // Setoran per kasir & Top Produk
    expect(report.byCashier.length).toBe(2);
    expect(report.topProducts.length).toBe(2);

    // Ekspor CSV Laporan Keuangan & Log Audit (UTF-8 BOM)
    const financeCsv = buildFinanceReportCsv(report);
    expect(financeCsv.startsWith('\uFEFFLAPORAN KEUANGAN RANUM POS')).toBe(true);
    expect(financeCsv).toContain('LABA BERSIH RIIL,8000');

    const auditLogs = listActivityLogs(db, owner, { startDate: today, endDate: today });
    const auditCsv = buildActivityLogsCsv(auditLogs);
    expect(auditCsv.startsWith('\uFEFFID,Waktu,Pengguna')).toBe(true);
    expect(auditCsv).toContain('EXPENSE_CREATE');
    expect(auditCsv).toContain('EXPENSE_DELETE');

    db.close();
  });
});
