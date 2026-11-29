import type { DatabaseSync } from 'node:sqlite';
import type {
  CashierDepositRow,
  ExpenseCreateInput,
  ExpenseFilter,
  ExpenseItem,
  ExpenseUpdateInput,
  FinanceCategoryRow,
  FinanceFilter,
  FinanceReport,
  TopProductRow,
  UserPublic
} from '../../src/types/pos';
import { toIntRupiah } from '../../src/lib/calculations';
import { logActivity } from './audit.service';
import { requireOwner } from './rbac.service';

const VALID_EXPENSE_CATEGORIES = new Set([
  'OPERATIONAL_PRINT',
  'STOCK_PURCHASE',
  'UTILITIES',
  'SALARY',
  'RENT_MAINTENANCE',
  'OTHER'
]);

/**
 * Menghasilkan Laporan Keuangan Toko lengkap (KHUSUS OWNER):
 * - Hanya menghitung transaksi COMPLETED (VOID otomatis tidak dihitung)
 * - Memisahkan perputaran pokok tagihan PPOB dari omzet & laba riil
 * - Menghitung Laba Bersih Riil = (Laba Kotor ATK/Jasa + Biaya Admin PPOB) - Pengeluaran Operasional
 * - Menghitung Arus Kas per metode bayar (Tunai / QRIS / Transfer)
 */
export function getFinanceReport(
  db: DatabaseSync,
  actor: UserPublic | null,
  filter: FinanceFilter
): FinanceReport {
  requireOwner(actor);

  const txConditions = [
    `t.status = 'COMPLETED'`,
    `date(t.created_at) >= date(?)`,
    `date(t.created_at) <= date(?)`
  ];
  const txParams: Array<string | number> = [filter.startDate, filter.endDate];

  if (filter.cashierId) {
    txConditions.push('t.user_id = ?');
    txParams.push(filter.cashierId);
  }
  const txWhere = `WHERE ${txConditions.join(' AND ')}`;

  // 1. Agregasi header transaksi (jumlah, diskon, kas masuk per metode)
  const txAgg = db
    .prepare(
      `SELECT
        COUNT(*) AS txCount,
        COALESCE(SUM(t.discount_amount), 0) AS totalDiscount,
        COALESCE(SUM(CASE WHEN t.payment_method = 'CASH' THEN t.total_amount ELSE 0 END), 0) AS inCash,
        COALESCE(SUM(CASE WHEN t.payment_method = 'QRIS' THEN t.total_amount ELSE 0 END), 0) AS inQris,
        COALESCE(SUM(CASE WHEN t.payment_method = 'TRANSFER' THEN t.total_amount ELSE 0 END), 0) AS inTransfer
      FROM transactions t
      ${txWhere}`
    )
    .get(...txParams) as {
    txCount: number;
    totalDiscount: number;
    inCash: number;
    inQris: number;
    inTransfer: number;
  };

  // 2. Agregasi item transaksi (pisahkan PPOB principal vs admin fee vs regular sales, gunakan line_cost eksak FIFO)
  const itemAgg = db
    .prepare(
      `SELECT
        COALESCE(SUM(CASE WHEN ti.item_type != 'PPOB' THEN ti.line_total ELSE 0 END), 0) AS regularSalesRevenue,
        COALESCE(SUM(CASE WHEN ti.item_type = 'PPOB' THEN ti.admin_fee * ti.qty ELSE 0 END), 0) AS ppobAdminRevenue,
        COALESCE(SUM(CASE WHEN ti.item_type = 'PPOB' THEN ti.unit_price * ti.qty ELSE 0 END), 0) AS ppobPrincipalVolume,
        COALESCE(SUM(CASE WHEN ti.item_type != 'PPOB' THEN ti.line_cost ELSE 0 END), 0) AS totalCogs
      FROM transaction_items ti
      JOIN transactions t ON t.id = ti.transaction_id
      ${txWhere}`
    )
    .get(...txParams) as {
    regularSalesRevenue: number;
    ppobAdminRevenue: number;
    ppobPrincipalVolume: number;
    totalCogs: number;
  };

  // 3. Agregasi pengeluaran toko pada periode terpilih:
  //    - operationalExpenses mengecualikan STOCK_PURCHASE agar tidak double-counting dengan totalCogs di Laba Bersih.
  //    - outCash & outTransfer tetap menghitung seluruh kas keluar (termasuk STOCK_PURCHASE) untuk Arus Kas.
  const expAgg = db
    .prepare(
      `SELECT
        COALESCE(SUM(CASE WHEN category != 'STOCK_PURCHASE' THEN amount ELSE 0 END), 0) AS operationalExpenses,
        COALESCE(SUM(CASE WHEN category = 'STOCK_PURCHASE' THEN amount ELSE 0 END), 0) AS stockPurchaseTotal,
        COALESCE(SUM(CASE WHEN payment_method = 'CASH' THEN amount ELSE 0 END), 0) AS outCash,
        COALESCE(SUM(CASE WHEN payment_method = 'TRANSFER' THEN amount ELSE 0 END), 0) AS outTransfer
      FROM expenses
      WHERE date(expense_date) >= date(?) AND date(expense_date) <= date(?)`
    )
    .get(filter.startDate, filter.endDate) as {
    operationalExpenses: number;
    stockPurchaseTotal: number;
    outCash: number;
    outTransfer: number;
  };

  const regularSalesRevenue = Number(itemAgg.regularSalesRevenue ?? 0);
  const ppobAdminRevenue = Number(itemAgg.ppobAdminRevenue ?? 0);
  const ppobPrincipalVolume = Number(itemAgg.ppobPrincipalVolume ?? 0);
  const totalDiscount = Number(txAgg.totalDiscount ?? 0);
  const totalCogs = Number(itemAgg.totalCogs ?? 0);

  const netSalesRevenue = regularSalesRevenue - totalDiscount + ppobAdminRevenue;
  const grossProfit = netSalesRevenue - totalCogs;
  const totalExpenses = Number(expAgg.operationalExpenses ?? 0);
  const stockPurchaseTotal = Number(expAgg.stockPurchaseTotal ?? 0);
  const netProfit = grossProfit - totalExpenses;

  const inCash = Number(txAgg.inCash ?? 0);
  const inQris = Number(txAgg.inQris ?? 0);
  const inTransfer = Number(txAgg.inTransfer ?? 0);
  const totalIn = inCash + inQris + inTransfer;
  const outCash = Number(expAgg.outCash ?? 0);
  const outTransfer = Number(expAgg.outTransfer ?? 0);
  const totalOut = outCash + outTransfer;

  // 4. Ringkasan per kategori
  const byCategory = db
    .prepare(
      `SELECT
        ti.category_name AS categoryName,
        COALESCE(SUM(ti.qty), 0) AS itemCount,
        COALESCE(SUM(CASE WHEN ti.item_type = 'PPOB' THEN ti.admin_fee * ti.qty ELSE ti.line_total END), 0) AS revenue,
        COALESCE(SUM(CASE WHEN ti.item_type = 'PPOB' THEN 0 ELSE ti.line_cost END), 0) AS cost,
        COALESCE(SUM(ti.line_profit), 0) AS profit,
        COALESCE(SUM(CASE WHEN ti.item_type = 'PPOB' THEN ti.unit_price * ti.qty ELSE 0 END), 0) AS ppobPrincipal
      FROM transaction_items ti
      JOIN transactions t ON t.id = ti.transaction_id
      ${txWhere}
      GROUP BY ti.category_name
      ORDER BY revenue DESC`
    )
    .all(...txParams) as unknown as FinanceCategoryRow[];

  // 5. Tabel Setoran per Kasir
  const byCashier = db
    .prepare(
      `SELECT
        t.user_id AS userId,
        t.cashier_name AS cashierName,
        COUNT(*) AS txCount,
        COALESCE(SUM(CASE WHEN t.payment_method = 'CASH' THEN t.total_amount ELSE 0 END), 0) AS cashTotal,
        COALESCE(SUM(CASE WHEN t.payment_method = 'QRIS' THEN t.total_amount ELSE 0 END), 0) AS qrisTotal,
        COALESCE(SUM(CASE WHEN t.payment_method = 'TRANSFER' THEN t.total_amount ELSE 0 END), 0) AS transferTotal,
        COALESCE(SUM(t.total_amount), 0) AS grandTotal
      FROM transactions t
      ${txWhere}
      GROUP BY t.user_id, t.cashier_name
      ORDER BY grandTotal DESC`
    )
    .all(...txParams) as unknown as CashierDepositRow[];

  // 6. Top 10 Produk/Jasa Terlaris
  const topProducts = db
    .prepare(
      `SELECT
        ti.item_name AS itemName,
        ti.category_name AS categoryName,
        ti.item_type AS itemType,
        COALESCE(SUM(ti.qty), 0) AS totalQty,
        COALESCE(SUM(CASE WHEN ti.item_type = 'PPOB' THEN ti.admin_fee * ti.qty ELSE ti.line_total END), 0) AS totalRevenue,
        COALESCE(SUM(ti.line_profit), 0) AS totalProfit
      FROM transaction_items ti
      JOIN transactions t ON t.id = ti.transaction_id
      ${txWhere}
      GROUP BY ti.item_name, ti.category_name, ti.item_type
      ORDER BY totalQty DESC, totalRevenue DESC
      LIMIT 10`
    )
    .all(...txParams) as unknown as TopProductRow[];

  return {
    startDate: filter.startDate,
    endDate: filter.endDate,
    transactionCount: Number(txAgg.txCount ?? 0),
    regularSalesRevenue,
    ppobAdminRevenue,
    ppobPrincipalVolume,
    totalDiscount,
    netSalesRevenue,
    totalCogs,
    grossProfit,
    totalExpenses,
    stockPurchaseTotal,
    netProfit,
    cashFlow: {
      inCash,
      inQris,
      inTransfer,
      totalIn,
      outCash,
      outTransfer,
      totalOut,
      netCash: inCash - outCash,
      netNonCash: inQris + inTransfer - outTransfer,
      netTotal: totalIn - totalOut
    },
    byCategory,
    byCashier,
    topProducts
  };
}

export function listExpenses(
  db: DatabaseSync,
  actor: UserPublic | null,
  filter?: ExpenseFilter
): ExpenseItem[] {
  requireOwner(actor);

  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (filter?.startDate) {
    conditions.push('date(expense_date) >= date(?)');
    params.push(filter.startDate);
  }
  if (filter?.endDate) {
    conditions.push('date(expense_date) <= date(?)');
    params.push(filter.endDate);
  }
  if (filter?.category && filter.category !== 'ALL') {
    conditions.push('category = ?');
    params.push(filter.category);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = Math.max(1, Math.min(500, Math.floor(filter?.limit ?? 200)));
  params.push(limit);

  return db
    .prepare(
      `SELECT id, expense_date, category, payment_method, amount, description, user_id, user_name, created_at
       FROM expenses
       ${whereClause}
       ORDER BY expense_date DESC, id DESC
       LIMIT ?`
    )
    .all(...params) as unknown as ExpenseItem[];
}

export function createExpense(
  db: DatabaseSync,
  actor: UserPublic | null,
  input: ExpenseCreateInput
): ExpenseItem {
  const owner = requireOwner(actor);

  const expenseDate = input.expenseDate.trim();
  const amount = toIntRupiah(input.amount);
  const description = input.description.trim();
  const paymentMethod = input.paymentMethod === 'TRANSFER' ? 'TRANSFER' : 'CASH';

  if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate)) {
    throw new Error('Format tanggal pengeluaran tidak valid (YYYY-MM-DD).');
  }
  if (!VALID_EXPENSE_CATEGORIES.has(input.category)) {
    throw new Error('Kategori pengeluaran tidak valid.');
  }
  if (input.category === 'STOCK_PURCHASE') {
    throw new Error(
      'Belanja / kulakan stok tidak dapat dicatat manual di sini. Silakan catat melalui menu Produk & Stok → Restok Masuk.'
    );
  }
  if (amount <= 0) {
    throw new Error('Nominal pengeluaran harus lebih dari Rp0.');
  }
  if (description.length < 3) {
    throw new Error('Keterangan pengeluaran minimal 3 karakter.');
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const res = db
      .prepare(
        `INSERT INTO expenses (expense_date, category, payment_method, amount, description, user_id, user_name)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(expenseDate, input.category, paymentMethod, amount, description, owner.id, owner.full_name);

    const newId = Number(res.lastInsertRowid);
    const created = db
      .prepare(
        `SELECT id, expense_date, category, payment_method, amount, description, user_id, user_name, created_at
         FROM expenses WHERE id = ?`
      )
      .get(newId) as unknown as ExpenseItem;

    logActivity(db, {
      userId: owner.id,
      userName: owner.full_name,
      userRole: 'OWNER',
      actionType: 'EXPENSE_CREATE',
      entityType: 'expense',
      entityId: newId,
      summary: `Mencatat pengeluaran ${input.category}: "${description}" sebesar Rp${amount.toLocaleString('id-ID')} (${paymentMethod})`,
      metadata: { expenseDate, category: input.category, paymentMethod, amount }
    });

    db.exec('COMMIT');
    return created;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function updateExpense(
  db: DatabaseSync,
  actor: UserPublic | null,
  input: ExpenseUpdateInput
): ExpenseItem {
  const owner = requireOwner(actor);

  const existing = db
    .prepare(
      `SELECT id, expense_date, category, payment_method, amount, description
       FROM expenses WHERE id = ?`
    )
    .get(input.id) as
    | {
        id: number;
        expense_date: string;
        category: string;
        payment_method: string;
        amount: number;
        description: string;
      }
    | undefined;

  if (!existing) {
    throw new Error('Catatan pengeluaran tidak ditemukan.');
  }

  const expenseDate = input.expenseDate.trim();
  const amount = toIntRupiah(input.amount);
  const description = input.description.trim();
  const paymentMethod = input.paymentMethod === 'TRANSFER' ? 'TRANSFER' : 'CASH';

  if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate)) {
    throw new Error('Format tanggal pengeluaran tidak valid (YYYY-MM-DD).');
  }
  if (!VALID_EXPENSE_CATEGORIES.has(input.category)) {
    throw new Error('Kategori pengeluaran tidak valid.');
  }
  if (input.category === 'STOCK_PURCHASE' && existing.category !== 'STOCK_PURCHASE') {
    throw new Error(
      'Kategori Belanja / Kulakan Stok hanya untuk catatan otomatis dari Restok Masuk.'
    );
  }
  if (amount <= 0) {
    throw new Error('Nominal pengeluaran harus lebih dari Rp0.');
  }
  if (description.length < 3) {
    throw new Error('Keterangan pengeluaran minimal 3 karakter.');
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      `UPDATE expenses
       SET expense_date = ?, category = ?, payment_method = ?, amount = ?, description = ?
       WHERE id = ?`
    ).run(expenseDate, input.category, paymentMethod, amount, description, input.id);

    const updated = db
      .prepare(
        `SELECT id, expense_date, category, payment_method, amount, description, user_id, user_name, created_at
         FROM expenses WHERE id = ?`
      )
      .get(input.id) as unknown as ExpenseItem;

    logActivity(db, {
      userId: owner.id,
      userName: owner.full_name,
      userRole: 'OWNER',
      actionType: 'EXPENSE_UPDATE',
      entityType: 'expense',
      entityId: input.id,
      summary: `Memperbarui pengeluaran "${description}" (${existing.amount.toLocaleString('id-ID')} → Rp${amount.toLocaleString('id-ID')})`,
      metadata: {
        before: {
          expenseDate: existing.expense_date,
          category: existing.category,
          paymentMethod: existing.payment_method,
          amount: existing.amount,
          description: existing.description
        },
        after: {
          expenseDate,
          category: input.category,
          paymentMethod,
          amount,
          description
        }
      }
    });

    db.exec('COMMIT');
    return updated;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function deleteExpense(
  db: DatabaseSync,
  actor: UserPublic | null,
  expenseId: number
): void {
  const owner = requireOwner(actor);

  const existing = db
    .prepare(`SELECT id, category, amount, description, expense_date FROM expenses WHERE id = ?`)
    .get(expenseId) as
    | { id: number; category: string; amount: number; description: string; expense_date: string }
    | undefined;

  if (!existing) {
    throw new Error('Catatan pengeluaran tidak ditemukan.');
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(`DELETE FROM expenses WHERE id = ?`).run(expenseId);

    logActivity(db, {
      userId: owner.id,
      userName: owner.full_name,
      userRole: 'OWNER',
      actionType: 'EXPENSE_DELETE',
      entityType: 'expense',
      entityId: expenseId,
      summary: `Menghapus pengeluaran "${existing.description}" (Rp${existing.amount.toLocaleString('id-ID')}, tgl ${existing.expense_date})`,
      metadata: existing
    });

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildFinanceReportCsv(report: FinanceReport): string {
  const lines: Array<Array<string | number>> = [
    ['LAPORAN KEUANGAN RANUM POS'],
    ['Periode', `${report.startDate} s/d ${report.endDate}`],
    ['Jumlah Transaksi Selesai', report.transactionCount],
    [],
    ['RINGKASAN LABA RUGI (Rp)', 'Nominal'],
    ['Pendapatan Penjualan ATK & Jasa', report.regularSalesRevenue],
    ['Pendapatan Jasa / Admin PPOB', report.ppobAdminRevenue],
    ['Diskon Transaksi', -report.totalDiscount],
    ['Pendapatan Penjualan Bersih', report.netSalesRevenue],
    ['Harga Pokok Penjualan (Modal Terjual)', -report.totalCogs],
    ['Laba Kotor', report.grossProfit],
    ['Total Pengeluaran Operasional', -report.totalExpenses],
    ['LABA BERSIH RIIL', report.netProfit],
    ['Info: Belanja / Kulakan Stok (Arus Kas, Non-Beban Laba Rugi)', report.stockPurchaseTotal],
    ['Info: Perputaran Pokok Tagihan PPOB (Non-Omzet)', report.ppobPrincipalVolume],
    [],
    ['ARUS KAS', 'Masuk (Rp)', 'Keluar (Rp)', 'Bersih (Rp)'],
    ['Tunai (CASH)', report.cashFlow.inCash, report.cashFlow.outCash, report.cashFlow.netCash],
    ['QRIS', report.cashFlow.inQris, 0, report.cashFlow.inQris],
    [
      'Transfer Bank',
      report.cashFlow.inTransfer,
      report.cashFlow.outTransfer,
      report.cashFlow.inTransfer - report.cashFlow.outTransfer
    ],
    ['Total Arus Kas', report.cashFlow.totalIn, report.cashFlow.totalOut, report.cashFlow.netTotal],
    [],
    ['SETORAN PER KASIR', 'Jumlah Transaksi', 'Tunai', 'QRIS', 'Transfer', 'Total Setoran'],
    ...report.byCashier.map((c) => [
      c.cashierName,
      c.txCount,
      c.cashTotal,
      c.qrisTotal,
      c.transferTotal,
      c.grandTotal
    ]),
    [],
    ['RINGKASAN PER KATEGORI', 'Qty Terjual', 'Pendapatan', 'Modal', 'Laba', 'Pokok PPOB'],
    ...report.byCategory.map((cat) => [
      cat.categoryName,
      cat.itemCount,
      cat.revenue,
      cat.cost,
      cat.profit,
      cat.ppobPrincipal
    ])
  ];

  return `\uFEFF${lines.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n')}`;
}
