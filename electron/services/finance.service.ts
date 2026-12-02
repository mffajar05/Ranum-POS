import type { DatabaseSync } from 'node:sqlite';
import type {
  CashierDepositRow,
  ExpenseCategory,
  ExpenseCreateInput,
  ExpenseFilter,
  ExpenseItem,
  ExpenseUpdateInput,
  FinanceCategoryRow,
  FinanceExportBundle,
  FinanceFilter,
  FinanceReport,
  TopProductRow,
  TransactionListItem,
  UserPublic
} from '../../src/types/pos';
import { toIntRupiah } from '../../src/lib/calculations';
import { logActivity } from './audit.service';
import { getStoreSettings } from './auth.service';
import { requireOwner } from './rbac.service';
import { getStockSummary } from './stock.service';

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  OPERATIONAL_PRINT: 'Kebutuhan Cetak & Fotokopi',
  UTILITIES: 'Listrik & Internet',
  SALARY: 'Gaji Karyawan',
  RENT_MAINTENANCE: 'Sewa & Perawatan Toko',
  OTHER: 'Biaya Lainnya'
};

const VALID_EXPENSE_CATEGORIES = new Set<string>(Object.keys(EXPENSE_CATEGORY_LABELS));

/**
 * Menghasilkan Laporan Keuangan Toko yang sederhana & siap pakai untuk keputusan cepat Pemilik:
 * - Hanya menghitung transaksi selesai (transaksi batal tidak dihitung)
 * - Memisahkan tagihan titipan pelanggan PPOB dari penjualan toko
 * - Keuntungan Bersih = Total Penjualan - Modal Barang Terjual - Pengeluaran Toko
 * - Belanja stok murni diperlakukan sebagai Aset Barang (inventoryAsset), bukan pengeluaran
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

  // 1. Ringkasan transaksi & uang masuk per metode bayar (Tunai & Transfer Bank)
  const txAgg = db
    .prepare(
      `SELECT
        COUNT(*) AS txCount,
        COALESCE(SUM(t.discount_amount), 0) AS totalDiscount,
        COALESCE(SUM(CASE WHEN t.payment_method = 'CASH' THEN t.total_amount ELSE 0 END), 0) AS inCash,
        COALESCE(SUM(CASE WHEN t.payment_method != 'CASH' THEN t.total_amount ELSE 0 END), 0) AS inTransfer
      FROM transactions t
      ${txWhere}`
    )
    .get(...txParams) as {
    txCount: number;
    totalDiscount: number;
    inCash: number;
    inTransfer: number;
  };

  // 2. Ringkasan penjualan barang/jasa, biaya jasa PPOB, dan modal barang terjual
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

  // 3. Pengeluaran rutin toko (mengecualikan catatan legacy STOCK_PURCHASE karena belanja stok = aset)
  const expAgg = db
    .prepare(
      `SELECT
        COALESCE(SUM(amount), 0) AS operationalExpenses,
        COUNT(*) AS operationalExpenseCount
      FROM expenses
      WHERE category != 'STOCK_PURCHASE'
        AND date(expense_date) >= date(?)
        AND date(expense_date) <= date(?)`
    )
    .get(filter.startDate, filter.endDate) as {
    operationalExpenses: number;
    operationalExpenseCount: number;
  };

  const regularSalesRevenue = Number(itemAgg.regularSalesRevenue ?? 0);
  const ppobAdminRevenue = Number(itemAgg.ppobAdminRevenue ?? 0);
  const ppobPrincipalVolume = Number(itemAgg.ppobPrincipalVolume ?? 0);
  const totalDiscount = Number(txAgg.totalDiscount ?? 0);
  const totalCogs = Number(itemAgg.totalCogs ?? 0);

  const netSalesRevenue = regularSalesRevenue - totalDiscount + ppobAdminRevenue;
  const grossProfit = netSalesRevenue - totalCogs;
  const totalExpenses = Number(expAgg.operationalExpenses ?? 0);
  const operationalExpenseCount = Number(expAgg.operationalExpenseCount ?? 0);
  const netProfit = grossProfit - totalExpenses;

  const cashReceived = Number(txAgg.inCash ?? 0);
  const transferReceived = Number(txAgg.inTransfer ?? 0);

  // 4. Nilai aset stok barang saat ini (dari stok aktif di toko)
  const stockSummary = getStockSummary(db, actor);

  // 5. Penjualan per kategori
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

  // 6. Setoran per kasir (Tunai & Transfer Bank)
  const byCashier = db
    .prepare(
      `SELECT
        t.user_id AS userId,
        t.cashier_name AS cashierName,
        COUNT(*) AS txCount,
        COALESCE(SUM(CASE WHEN t.payment_method = 'CASH' THEN t.total_amount ELSE 0 END), 0) AS cashTotal,
        COALESCE(SUM(CASE WHEN t.payment_method != 'CASH' THEN t.total_amount ELSE 0 END), 0) AS transferTotal,
        COALESCE(SUM(t.total_amount), 0) AS grandTotal
      FROM transactions t
      ${txWhere}
      GROUP BY t.user_id, t.cashier_name
      ORDER BY grandTotal DESC`
    )
    .all(...txParams) as unknown as CashierDepositRow[];

  // 7. 10 Produk / Jasa Terlaris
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
    operationalExpenseCount,
    netProfit,
    paymentReceived: {
      cash: cashReceived,
      transfer: transferReceived,
      total: cashReceived + transferReceived
    },
    inventoryAsset: {
      totalValue: stockSummary.totalInventoryAssetValue,
      trackedProducts: stockSummary.totalTrackedProducts,
      lowStockCount: stockSummary.lowStockCount
    },
    byCategory,
    byCashier,
    topProducts
  };
}

/**
 * Mengumpulkan paket data lengkap untuk ekspor Excel Laporan Keuangan (3 Sheet bersih).
 */
export function getFinanceExportBundle(
  db: DatabaseSync,
  actor: UserPublic | null,
  filter: FinanceFilter
): FinanceExportBundle {
  requireOwner(actor);

  const report = getFinanceReport(db, actor, filter);
  const storeSettings = getStoreSettings(db);

  const txConditions = [
    `t.status = 'COMPLETED'`,
    `date(t.created_at) >= date(?)`,
    `date(t.created_at) <= date(?)`
  ];
  const txParams: Array<string | number> = [filter.startDate, filter.endDate];
  let cashierFilterLabel = 'Semua Kasir';

  if (filter.cashierId) {
    txConditions.push('t.user_id = ?');
    txParams.push(filter.cashierId);
    const userRow = db
      .prepare(`SELECT full_name FROM users WHERE id = ?`)
      .get(filter.cashierId) as { full_name: string } | undefined;
    if (userRow?.full_name) {
      cashierFilterLabel = userRow.full_name;
    }
  }

  const transactions = db
    .prepare(
      `SELECT
        t.id, t.invoice_number, t.user_id, t.cashier_name, t.status, t.payment_method,
        t.subtotal, t.discount_amount, t.voucher_id, t.voucher_code,
        t.total_amount, t.paid_amount, t.change_amount, t.notes,
        t.void_reason, t.voided_by_name, t.created_at, t.voided_at,
        t.total_cost, t.total_profit,
        (SELECT COALESCE(SUM(qty), 0) FROM transaction_items WHERE transaction_id = t.id) AS item_count
      FROM transactions t
      WHERE ${txConditions.join(' AND ')}
      ORDER BY t.created_at ASC, t.id ASC`
    )
    .all(...txParams) as unknown as TransactionListItem[];

  const expenses = db
    .prepare(
      `SELECT id, expense_date, category, payment_method, amount, description, user_id, user_name, created_at
       FROM expenses
       WHERE category != 'STOCK_PURCHASE'
         AND date(expense_date) >= date(?)
         AND date(expense_date) <= date(?)
       ORDER BY expense_date ASC, id ASC`
    )
    .all(filter.startDate, filter.endDate) as unknown as ExpenseItem[];

  return {
    report,
    transactions,
    expenses,
    storeSettings,
    cashierFilterLabel
  };
}

export function listExpenses(
  db: DatabaseSync,
  actor: UserPublic | null,
  filter?: ExpenseFilter
): ExpenseItem[] {
  requireOwner(actor);

  const conditions: string[] = [`category != 'STOCK_PURCHASE'`];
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

  const whereClause = `WHERE ${conditions.join(' AND ')}`;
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
  const rawCategory = String(input.category);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate)) {
    throw new Error('Format tanggal pengeluaran tidak valid (YYYY-MM-DD).');
  }
  if (rawCategory === 'STOCK_PURCHASE') {
    throw new Error(
      'Belanja stok merupakan aset barang dan dicatat melalui menu Produk & Stok → Tambah Stok Masuk, bukan di Pengeluaran Toko.'
    );
  }
  if (!VALID_EXPENSE_CATEGORIES.has(rawCategory)) {
    throw new Error('Kategori pengeluaran tidak valid.');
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
      .run(expenseDate, rawCategory, paymentMethod, amount, description, owner.id, owner.full_name);

    const newId = Number(res.lastInsertRowid);
    const created = db
      .prepare(
        `SELECT id, expense_date, category, payment_method, amount, description, user_id, user_name, created_at
         FROM expenses WHERE id = ?`
      )
      .get(newId) as unknown as ExpenseItem;

    const catLabel = EXPENSE_CATEGORY_LABELS[rawCategory as ExpenseCategory] ?? rawCategory;
    logActivity(db, {
      userId: owner.id,
      userName: owner.full_name,
      userRole: 'OWNER',
      actionType: 'EXPENSE_CREATE',
      entityType: 'expense',
      entityId: newId,
      summary: `Mencatat pengeluaran (${catLabel}): "${description}" sebesar Rp${amount.toLocaleString('id-ID')} (${paymentMethod === 'CASH' ? 'Tunai' : 'Transfer Bank'})`,
      metadata: { expenseDate, category: rawCategory, paymentMethod, amount }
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
       FROM expenses WHERE id = ? AND category != 'STOCK_PURCHASE'`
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
  const rawCategory = String(input.category);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate)) {
    throw new Error('Format tanggal pengeluaran tidak valid (YYYY-MM-DD).');
  }
  if (rawCategory === 'STOCK_PURCHASE') {
    throw new Error('Belanja stok merupakan aset barang dan tidak dapat dicatat sebagai pengeluaran.');
  }
  if (!VALID_EXPENSE_CATEGORIES.has(rawCategory)) {
    throw new Error('Kategori pengeluaran tidak valid.');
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
    ).run(expenseDate, rawCategory, paymentMethod, amount, description, input.id);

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
      summary: `Memperbarui pengeluaran "${description}" (Rp${existing.amount.toLocaleString('id-ID')} → Rp${amount.toLocaleString('id-ID')})`,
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
          category: rawCategory,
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
    .prepare(
      `SELECT id, category, amount, description, expense_date
       FROM expenses WHERE id = ? AND category != 'STOCK_PURCHASE'`
    )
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
