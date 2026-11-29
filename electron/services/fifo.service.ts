import type { DatabaseSync } from 'node:sqlite';
import type {
  OwnerProduct,
  StockBatchItem,
  StockBatchSourceReason
} from '../../src/types/pos';
import { toIntRupiah } from '../../src/lib/calculations';

export interface FifoAllocation {
  batchId: number | null;
  qty: number;
  unitCost: number;
  lineCost: number;
}

export interface FifoConsumeResult {
  allocations: FifoAllocation[];
  totalQty: number;
  totalCost: number;
  weightedUnitCost: number;
}

export interface CreateStockBatchParams {
  productId: number;
  supplierId?: number | null;
  supplierName?: string | null;
  sourceReason: StockBatchSourceReason;
  qtyAdded: number;
  stockBefore: number;
  unitCost: number;
  stockLogId?: number | null;
  note?: string | null;
}

export const OWNER_PRODUCT_FIFO_SELECT = `
  SELECT
    p.id, p.sku, p.name, p.category_id, c.name AS category_name,
    p.item_type, p.unit, p.cost_price, p.margin_type, p.margin_value,
    p.sell_price, p.track_stock, p.stock, p.min_stock, p.is_active,
    p.created_at, p.updated_at,
    COALESCE(bf.active_batch_count, 0) AS active_batch_count,
    COALESCE(bf.stock_asset_value, 0) AS stock_asset_value,
    CASE
      WHEN p.track_stock = 1 AND COALESCE(bf.total_rem_qty, 0) > 0
        THEN CAST(ROUND(CAST(bf.stock_asset_value AS REAL) / bf.total_rem_qty) AS INTEGER)
      ELSE p.cost_price
    END AS avg_cost_price,
    COALESCE(
      (SELECT sb2.unit_cost FROM stock_batches sb2
       WHERE sb2.product_id = p.id AND sb2.qty_remaining > 0
       ORDER BY sb2.id ASC LIMIT 1),
      p.cost_price
    ) AS fifo_next_cost,
    COALESCE(bf.max_batch_cost, p.cost_price) AS max_batch_cost
  FROM products p
  JOIN categories c ON c.id = p.category_id
  LEFT JOIN (
    SELECT
      product_id,
      COUNT(*) AS active_batch_count,
      SUM(qty_remaining) AS total_rem_qty,
      SUM(qty_remaining * unit_cost) AS stock_asset_value,
      MAX(unit_cost) AS max_batch_cost
    FROM stock_batches
    WHERE qty_remaining > 0
    GROUP BY product_id
  ) bf ON bf.product_id = p.id
`;

export function getOwnerProductWithFifoById(
  db: DatabaseSync,
  productId: number
): OwnerProduct | undefined {
  return db
    .prepare(`${OWNER_PRODUCT_FIFO_SELECT} WHERE p.id = ?`)
    .get(productId) as unknown as OwnerProduct | undefined;
}

/**
 * Membuat lapisan batch stok baru (FIFO).
 * Menjaga invariant SUM(qty_remaining) === MAX(0, stock_after) bahkan bila stok sebelumnya negatif.
 */
export function createStockBatch(db: DatabaseSync, params: CreateStockBatchParams): number {
  const qtyInitial = Math.max(1, toIntRupiah(params.qtyAdded));
  const unitCost = Math.max(0, toIntRupiah(params.unitCost));
  const qtyRemaining =
    params.stockBefore < 0 ? Math.max(0, params.stockBefore + qtyInitial) : qtyInitial;

  const res = db
    .prepare(
      `INSERT INTO stock_batches
        (product_id, supplier_id, supplier_name, source_reason, qty_initial, qty_remaining, unit_cost, stock_log_id, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      params.productId,
      params.supplierId ?? null,
      params.supplierName ?? null,
      params.sourceReason,
      qtyInitial,
      qtyRemaining,
      unitCost,
      params.stockLogId ?? null,
      params.note ?? null
    );

  return Number(res.lastInsertRowid);
}

/**
 * Memotong batch stok aktif secara berurutan dari yang paling lama masuk (FIFO: ORDER BY id ASC).
 * Bila permintaan melebihi total batch aktif (oversell/stok minus), selisihnya memakai fallbackUnitCost.
 */
export function consumeStockFifo(
  db: DatabaseSync,
  productId: number,
  qtyToConsume: number,
  fallbackUnitCost: number
): FifoConsumeResult {
  const totalQty = Math.max(1, toIntRupiah(qtyToConsume));
  const safeFallback = Math.max(0, toIntRupiah(fallbackUnitCost));

  const activeBatches = db
    .prepare(
      `SELECT id, qty_remaining, unit_cost
       FROM stock_batches
       WHERE product_id = ? AND qty_remaining > 0
       ORDER BY id ASC`
    )
    .all(productId) as Array<{
    id: number;
    qty_remaining: number;
    unit_cost: number;
  }>;

  const updateBatchStmt = db.prepare(`UPDATE stock_batches SET qty_remaining = ? WHERE id = ?`);

  const allocations: FifoAllocation[] = [];
  let remaining = totalQty;
  let totalCost = 0;

  for (const batch of activeBatches) {
    if (remaining <= 0) break;
    const take = Math.min(batch.qty_remaining, remaining);
    if (take <= 0) continue;

    const nextRem = batch.qty_remaining - take;
    updateBatchStmt.run(nextRem, batch.id);

    const lineCost = take * batch.unit_cost;
    allocations.push({
      batchId: batch.id,
      qty: take,
      unitCost: batch.unit_cost,
      lineCost
    });
    totalCost += lineCost;
    remaining -= take;
  }

  if (remaining > 0) {
    const lineCost = remaining * safeFallback;
    allocations.push({
      batchId: null,
      qty: remaining,
      unitCost: safeFallback,
      lineCost
    });
    totalCost += lineCost;
  }

  const weightedUnitCost = Math.round(totalCost / totalQty);

  return {
    allocations,
    totalQty,
    totalCost,
    weightedUnitCost
  };
}

/**
 * Mencatat rincian pemotongan batch FIFO untuk satu baris item transaksi kasir.
 */
export function recordTransactionItemBatches(
  db: DatabaseSync,
  transactionId: number,
  transactionItemId: number,
  productId: number,
  allocations: FifoAllocation[]
): void {
  const stmt = db.prepare(
    `INSERT INTO transaction_item_batches
      (transaction_id, transaction_item_id, product_id, batch_id, qty, unit_cost, line_cost)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );

  for (const alloc of allocations) {
    stmt.run(
      transactionId,
      transactionItemId,
      productId,
      alloc.batchId,
      alloc.qty,
      alloc.unitCost,
      alloc.lineCost
    );
  }
}

/**
 * Mengembalikan potongan batch FIFO saat transaksi dibatalkan (VOID):
 * - Mengembalikan qty_remaining ke batch_id asal bila masih ada.
 * - Mendukung fallback untuk transaksi lama pra-FIFO atau transaksi shortfall (batch_id = NULL).
 * - Menjaga invariant SUM(qty_remaining) === MAX(0, stock_after) pada semua kondisi.
 */
export function restoreTransactionBatchesOnVoid(
  db: DatabaseSync,
  params: {
    transactionId: number;
    saleDeductions: Array<{
      product_id: number;
      qty: number;
      unit_cost: number;
    }>;
    finalStockMap: Map<number, number>;
    note: string;
  }
): void {
  if (params.saleDeductions.length === 0) return;

  const txBatchRows = db
    .prepare(
      `SELECT id, product_id, batch_id, qty, unit_cost
       FROM transaction_item_batches
       WHERE transaction_id = ?
       ORDER BY id ASC`
    )
    .all(params.transactionId) as Array<{
    id: number;
    product_id: number;
    batch_id: number | null;
    qty: number;
    unit_cost: number;
  }>;

  const checkBatchStmt = db.prepare(`SELECT id FROM stock_batches WHERE id = ?`);
  const restoreBatchStmt = db.prepare(
    `UPDATE stock_batches SET qty_remaining = qty_remaining + ? WHERE id = ?`
  );
  const insertFallbackBatchStmt = db.prepare(
    `INSERT INTO stock_batches
      (product_id, source_reason, qty_initial, qty_remaining, unit_cost, note)
     VALUES (?, 'VOID_RETURN', ?, ?, ?, ?)`
  );

  const productsWithBatchRecords = new Set<number>();

  for (const row of txBatchRows) {
    productsWithBatchRecords.add(row.product_id);
    const batchExists = row.batch_id !== null ? Boolean(checkBatchStmt.get(row.batch_id)) : false;
    if (batchExists && row.batch_id !== null) {
      restoreBatchStmt.run(row.qty, row.batch_id);
    } else {
      insertFallbackBatchStmt.run(
        row.product_id,
        row.qty,
        row.qty,
        Math.max(0, row.unit_cost),
        params.note
      );
    }
  }

  // Fallback untuk transaksi lama pra-FIFO yang belum memiliki catatan di transaction_item_batches
  for (const ded of params.saleDeductions) {
    if (!productsWithBatchRecords.has(ded.product_id) && ded.qty > 0) {
      insertFallbackBatchStmt.run(
        ded.product_id,
        ded.qty,
        ded.qty,
        Math.max(0, ded.unit_cost),
        params.note
      );
    }
  }

  // Pastikan invariant SUM(qty_remaining) === MAX(0, stock_after) terjaga (mis. bila sempat terjadi stok minus)
  for (const [productId, finalStock] of params.finalStockMap.entries()) {
    const targetRem = Math.max(0, finalStock);
    const sumRow = db
      .prepare(
        `SELECT COALESCE(SUM(qty_remaining), 0) AS totalRem
         FROM stock_batches
         WHERE product_id = ? AND qty_remaining > 0`
      )
      .get(productId) as { totalRem: number };

    const currentRem = Number(sumRow.totalRem ?? 0);
    if (currentRem > targetRem) {
      consumeStockFifo(db, productId, currentRem - targetRem, 0);
    }
  }
}

/**
 * Mengambil modal referensi terbaik saat terjadi surplus Opname Stok (ADJUSTMENT naik):
 * memprioritaskan unit_cost batch terbaru produk, fallback ke cost_price produk.
 */
export function getSurplusAdjustmentUnitCost(
  db: DatabaseSync,
  productId: number,
  fallbackCostPrice: number
): number {
  const row = db
    .prepare(
      `SELECT unit_cost
       FROM stock_batches
       WHERE product_id = ?
       ORDER BY qty_remaining > 0 DESC, id DESC
       LIMIT 1`
    )
    .get(productId) as { unit_cost: number } | undefined;

  return row ? Math.max(0, row.unit_cost) : Math.max(0, toIntRupiah(fallbackCostPrice));
}

export function listStockBatchesInternal(
  db: DatabaseSync,
  productId?: number | null,
  includeExhausted = false
): StockBatchItem[] {
  const conditions: string[] = ['p.track_stock = 1'];
  const params: Array<number> = [];

  if (productId) {
    conditions.push('sb.product_id = ?');
    params.push(productId);
  }
  if (!includeExhausted) {
    conditions.push('sb.qty_remaining > 0');
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;

  return db
    .prepare(
      `SELECT
        sb.id,
        sb.product_id,
        p.name AS product_name,
        p.sku AS product_sku,
        p.unit AS product_unit,
        sb.supplier_id,
        sb.supplier_name,
        sb.source_reason,
        sb.qty_initial,
        sb.qty_remaining,
        sb.unit_cost,
        (sb.qty_remaining * sb.unit_cost) AS batch_asset_value,
        sb.stock_log_id,
        sb.note,
        sb.created_at
       FROM stock_batches sb
       JOIN products p ON p.id = sb.product_id
       ${whereClause}
       ORDER BY lower(p.name) ASC, sb.id ASC`
    )
    .all(...params) as unknown as StockBatchItem[];
}
