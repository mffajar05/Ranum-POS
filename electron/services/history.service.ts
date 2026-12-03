import type { DatabaseSync } from 'node:sqlite';
import type {
  TransactionDetail,
  TransactionFilter,
  TransactionItemDetail,
  TransactionListItem,
  UserPublic
} from '../../src/types/pos';
import { logActivity } from './audit.service';
import { restoreTransactionBatchesOnVoid } from './fifo.service';
import { ForbiddenError, requireAuthenticated, requireOwner } from './rbac.service';

/**
 * Daftar riwayat transaksi dengan penegakan RBAC Lapis 3:
 * - OWNER: semua kasir & semua rentang tanggal, termasuk total_cost & total_profit.
 * - CASHIER: HANYA transaksi miliknya sendiri HARI INI, tanpa total_cost & total_profit.
 */
export function listTransactions(
  db: DatabaseSync,
  actor: UserPublic | null,
  filter?: TransactionFilter
): TransactionListItem[] {
  const authed = requireAuthenticated(actor);
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (authed.role === 'CASHIER') {
    conditions.push('t.user_id = ?');
    params.push(authed.id);
    conditions.push(`date(t.created_at) = date('now', 'localtime')`);
  } else {
    if (filter?.startDate) {
      conditions.push('date(t.created_at) >= date(?)');
      params.push(filter.startDate);
    }
    if (filter?.endDate) {
      conditions.push('date(t.created_at) <= date(?)');
      params.push(filter.endDate);
    }
    if (filter?.cashierId) {
      conditions.push('t.user_id = ?');
      params.push(filter.cashierId);
    }
  }

  if (filter?.paymentMethod && filter.paymentMethod !== 'ALL') {
    conditions.push('t.payment_method = ?');
    params.push(filter.paymentMethod);
  }

  if (filter?.status && filter.status !== 'ALL') {
    conditions.push('t.status = ?');
    params.push(filter.status);
  }

  if (filter?.searchInvoice && filter.searchInvoice.trim()) {
    conditions.push('t.invoice_number LIKE ?');
    params.push(`%${filter.searchInvoice.trim()}%`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = Math.max(1, Math.min(500, Math.floor(filter?.limit ?? 200)));
  params.push(limit);

  const ownerCols =
    authed.role === 'OWNER' ? ', t.total_cost, t.total_profit' : '';

  const sql = `
    SELECT
      t.id, t.invoice_number, t.user_id, t.cashier_name, t.status, t.payment_method,
      t.subtotal, t.discount_amount, t.voucher_id, t.voucher_code, t.total_amount, t.paid_amount, t.change_amount,
      t.notes, t.void_reason, t.voided_by_name, t.created_at, t.voided_at,
      (SELECT COUNT(*) FROM transaction_items ti WHERE ti.transaction_id = t.id) AS item_count
      ${ownerCols}
    FROM transactions t
    ${whereClause}
    ORDER BY t.id DESC
    LIMIT ?
  `;

  return db.prepare(sql).all(...params) as unknown as TransactionListItem[];
}

/**
 * Detail 1 transaksi beserta daftar item-nya (untuk preview/cetak struk).
 * CASHIER hanya dapat mengakses transaksi miliknya hari ini, tanpa field modal/laba.
 */
export function getTransactionDetail(
  db: DatabaseSync,
  actor: UserPublic | null,
  transactionId: number
): TransactionDetail {
  const authed = requireAuthenticated(actor);

  const ownerTxCols =
    authed.role === 'OWNER' ? ', t.total_cost, t.total_profit' : '';

  const tx = db
    .prepare(
      `SELECT
        t.id, t.invoice_number, t.user_id, t.cashier_name, t.status, t.payment_method,
        t.subtotal, t.discount_amount, t.voucher_id, t.voucher_code, t.total_amount, t.paid_amount, t.change_amount,
        t.notes, t.void_reason, t.voided_by_name, t.created_at, t.voided_at,
        (SELECT COUNT(*) FROM transaction_items ti WHERE ti.transaction_id = t.id) AS item_count,
        CASE WHEN date(t.created_at) = date('now', 'localtime') THEN 1 ELSE 0 END AS is_today
        ${ownerTxCols}
      FROM transactions t
      WHERE t.id = ?`
    )
    .get(transactionId) as unknown as (TransactionListItem & { is_today: number }) | undefined;

  if (!tx) {
    throw new Error('Transaksi tidak ditemukan.');
  }

  if (authed.role === 'CASHIER') {
    if (tx.user_id !== authed.id || tx.is_today !== 1) {
      throw new ForbiddenError('Kasir hanya dapat melihat detail transaksi miliknya hari ini.');
    }
  }

  const ownerItemCols =
    authed.role === 'OWNER' ? ', unit_cost, line_cost, line_profit' : '';

  const items = db
    .prepare(
      `SELECT
        id, transaction_id, product_id, item_name, category_name, item_type,
        qty, unit_price, admin_fee, line_total, item_note
        ${ownerItemCols}
      FROM transaction_items
      WHERE transaction_id = ?
      ORDER BY id ASC`
    )
    .all(transactionId) as unknown as TransactionItemDetail[];

  const { is_today: _ignored, ...cleanTx } = tx;
  return {
    ...cleanTx,
    items
  };
}

/**
 * Pembatalan transaksi (Void) — KHUSUS OWNER (atomik BEGIN IMMEDIATE ... COMMIT):
 * - Mengubah status menjadi VOID + menyimpan alasan & petugas void
 * - Mengembalikan stok produk berpelacakan stok (track_stock = 1) + menulis stock_logs (IN / VOID_RETURN)
 * - Mencatat TX_VOID di activity_logs
 */
export function voidTransaction(
  db: DatabaseSync,
  actor: UserPublic | null,
  transactionId: number,
  voidReason: string
): TransactionDetail {
  const owner = requireOwner(actor);
  const reason = voidReason.trim();

  if (reason.length < 3) {
    throw new Error('Alasan pembatalan wajib diisi minimal 3 karakter.');
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const tx = db
      .prepare(
        `SELECT id, invoice_number, status, total_amount, voucher_id, voucher_code FROM transactions WHERE id = ?`
      )
      .get(transactionId) as
      | {
          id: number;
          invoice_number: string;
          status: string;
          total_amount: number;
          voucher_id: number | null;
          voucher_code: string | null;
        }
      | undefined;

    if (!tx) {
      throw new Error('Transaksi tidak ditemukan.');
    }
    if (tx.status === 'VOID') {
      throw new Error(`Transaksi ${tx.invoice_number} sudah pernah dibatalkan.`);
    }

    const updateRes = db
      .prepare(
        `UPDATE transactions
         SET status = 'VOID',
             void_reason = ?,
             voided_by_user_id = ?,
             voided_by_name = ?,
             voided_at = datetime('now', 'localtime')
         WHERE id = ? AND status = 'COMPLETED'`
      )
      .run(reason, owner.id, owner.full_name, transactionId);

    if (updateRes.changes !== 1) {
      throw new Error(`Transaksi ${tx.invoice_number} sudah pernah dibatalkan.`);
    }

    // Kembalikan stok berdasarkan catatan pemotongan aktual saat penjualan (stock_logs SALE) khusus produk yang masih melacak stok
    const saleDeductions = db
      .prepare(
        `SELECT sl.product_id, ABS(sl.change_qty) AS qty, sl.unit_cost_snapshot AS unit_cost, p.stock
         FROM stock_logs sl
         JOIN products p ON p.id = sl.product_id
         WHERE sl.reason = 'SALE' AND sl.reference_id = ? AND p.track_stock = 1
         ORDER BY sl.id ASC`
      )
      .all(transactionId) as Array<{
      product_id: number;
      qty: number;
      unit_cost: number;
      stock: number;
    }>;

    const updateStockStmt = db.prepare(
      `UPDATE products SET stock = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`
    );
    const insertStockLogStmt = db.prepare(
      `INSERT INTO stock_logs
        (product_id, user_id, user_name, direction, stock_before, change_qty, stock_after,
         unit_cost_snapshot, reason, reference_id, note)
       VALUES (?, ?, ?, 'IN', ?, ?, ?, ?, 'VOID_RETURN', ?, ?)`
    );

    const runningStock = new Map<number, number>();
    for (const item of saleDeductions) {
      const before = runningStock.has(item.product_id)
        ? runningStock.get(item.product_id)!
        : item.stock;
      const after = before + item.qty;
      runningStock.set(item.product_id, after);

      updateStockStmt.run(after, item.product_id);
      insertStockLogStmt.run(
        item.product_id,
        owner.id,
        owner.full_name,
        before,
        item.qty,
        after,
        item.unit_cost,
        transactionId,
        `Pengembalian Batal ${tx.invoice_number}: ${reason}`
      );
    }

    restoreTransactionBatchesOnVoid(db, {
      transactionId,
      saleDeductions,
      finalStockMap: runningStock,
      note: `Pengembalian Batal ${tx.invoice_number}: ${reason}`
    });

    if (tx.voucher_id !== null) {
      db.prepare(
        `UPDATE vouchers
         SET used_count = MAX(0, used_count - 1), updated_at = datetime('now', 'localtime')
         WHERE id = ?`
      ).run(tx.voucher_id);
    }

    logActivity(db, {
      userId: owner.id,
      userName: owner.full_name,
      userRole: 'OWNER',
      actionType: 'TX_VOID',
      entityType: 'transaction',
      entityId: transactionId,
      summary: `Membatalkan transaksi ${tx.invoice_number} (Rp${tx.total_amount.toLocaleString('id-ID')}) — Alasan: ${reason}`,
      metadata: {
        invoiceNumber: tx.invoice_number,
        voidReason: reason,
        restoredProductCount: saleDeductions.length
      }
    });

    db.exec('COMMIT');
    return getTransactionDetail(db, owner, transactionId);
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
