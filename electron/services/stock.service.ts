import type { DatabaseSync } from 'node:sqlite';
import type {
  AuditActionType,
  StockDirection,
  StockLogFilter,
  StockLogItem,
  StockMovementInput,
  StockSummary,
  UserPublic
} from '../../src/types/pos';
import { toIntRupiah } from '../../src/lib/calculations';
import { logActivity } from './audit.service';
import { requireOwner } from './rbac.service';

export function getStockSummary(db: DatabaseSync, actor: UserPublic | null): StockSummary {
  requireOwner(actor);

  const row = db
    .prepare(
      `SELECT
        COUNT(*) AS totalTrackedProducts,
        SUM(CASE WHEN stock <= min_stock THEN 1 ELSE 0 END) AS lowStockCount,
        COALESCE(SUM(CASE WHEN stock > 0 THEN stock * cost_price ELSE 0 END), 0) AS totalInventoryAssetValue
      FROM products
      WHERE track_stock = 1 AND is_active = 1`
    )
    .get() as {
    totalTrackedProducts: number;
    lowStockCount: number | null;
    totalInventoryAssetValue: number | null;
  };

  return {
    totalTrackedProducts: Number(row.totalTrackedProducts ?? 0),
    lowStockCount: Number(row.lowStockCount ?? 0),
    totalInventoryAssetValue: Number(row.totalInventoryAssetValue ?? 0)
  };
}

export function listStockLogs(
  db: DatabaseSync,
  actor: UserPublic | null,
  filter?: StockLogFilter
): StockLogItem[] {
  requireOwner(actor);

  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (filter?.productId) {
    conditions.push('sl.product_id = ?');
    params.push(filter.productId);
  }
  if (filter?.direction && filter.direction !== 'ALL') {
    conditions.push('sl.direction = ?');
    params.push(filter.direction);
  }
  if (filter?.startDate) {
    conditions.push('date(sl.created_at) >= date(?)');
    params.push(filter.startDate);
  }
  if (filter?.endDate) {
    conditions.push('date(sl.created_at) <= date(?)');
    params.push(filter.endDate);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = Math.max(1, Math.min(1000, Math.floor(filter?.limit ?? 200)));
  params.push(limit);

  const sql = `
    SELECT
      sl.id, sl.product_id, p.name AS product_name, p.sku AS product_sku, p.unit AS product_unit,
      sl.user_id, sl.user_name, sl.direction, sl.stock_before, sl.change_qty, sl.stock_after,
      sl.unit_cost_snapshot, sl.reason, sl.reference_id, sl.note, sl.created_at
    FROM stock_logs sl
    JOIN products p ON p.id = sl.product_id
    ${whereClause}
    ORDER BY sl.id DESC
    LIMIT ?
  `;

  return db.prepare(sql).all(...params) as unknown as StockLogItem[];
}

function getStockLogById(db: DatabaseSync, id: number): StockLogItem {
  return db
    .prepare(
      `SELECT
        sl.id, sl.product_id, p.name AS product_name, p.sku AS product_sku, p.unit AS product_unit,
        sl.user_id, sl.user_name, sl.direction, sl.stock_before, sl.change_qty, sl.stock_after,
        sl.unit_cost_snapshot, sl.reason, sl.reference_id, sl.note, sl.created_at
      FROM stock_logs sl
      JOIN products p ON p.id = sl.product_id
      WHERE sl.id = ?`
    )
    .get(id) as unknown as StockLogItem;
}

export function recordStockMovement(
  db: DatabaseSync,
  actor: UserPublic | null,
  input: StockMovementInput
): StockLogItem {
  const owner = requireOwner(actor);

  const product = db
    .prepare(
      `SELECT id, name, unit, cost_price, track_stock, stock FROM products WHERE id = ?`
    )
    .get(input.productId) as
    | { id: number; name: string; unit: string; cost_price: number; track_stock: number; stock: number }
    | undefined;

  if (!product) {
    throw new Error('Produk tidak ditemukan.');
  }
  if (product.track_stock !== 1) {
    throw new Error(`Produk "${product.name}" tidak mengaktifkan pelacakan stok.`);
  }

  const note = (input.note ?? '').trim();
  const qty = toIntRupiah(input.quantity);

  let direction: StockDirection;
  let changeQty: number;
  let stockAfter: number;
  let actionType: AuditActionType;

  if (input.reason === 'RESTOCK') {
    if (qty <= 0) throw new Error('Jumlah stok masuk harus lebih dari 0.');
    direction = 'IN';
    changeQty = qty;
    stockAfter = product.stock + qty;
    actionType = 'STOCK_RESTOCK';
  } else if (input.reason === 'INTERNAL_USE') {
    if (qty <= 0) throw new Error('Jumlah stok keluar harus lebih dari 0.');
    direction = 'OUT';
    changeQty = -qty;
    stockAfter = product.stock - qty;
    actionType = 'STOCK_INTERNAL_USE';
  } else if (input.reason === 'DAMAGED_LOST') {
    if (qty <= 0) throw new Error('Jumlah barang rusak/hilang harus lebih dari 0.');
    direction = 'OUT';
    changeQty = -qty;
    stockAfter = product.stock - qty;
    actionType = 'STOCK_DAMAGED_LOST';
  } else {
    // ADJUSTMENT / Opname fisik: quantity = stok fisik aktual di rak (>= 0), alasan wajib
    if (qty < 0) throw new Error('Stok fisik aktual tidak boleh negatif.');
    if (note.length < 3) throw new Error('Catatan alasan opname stok wajib diisi (minimal 3 karakter).');
    direction = 'ADJUST';
    stockAfter = qty;
    changeQty = stockAfter - product.stock;
    actionType = 'STOCK_ADJUSTMENT';
  }

  const effectiveCostPrice =
    input.reason === 'RESTOCK' && input.newCostPrice !== undefined && input.newCostPrice !== null
      ? Math.max(0, toIntRupiah(input.newCostPrice))
      : product.cost_price;

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      `UPDATE products
       SET stock = ?, cost_price = ?, updated_at = datetime('now', 'localtime')
       WHERE id = ?`
    ).run(stockAfter, effectiveCostPrice, product.id);

    const logRes = db
      .prepare(
        `INSERT INTO stock_logs
          (product_id, user_id, user_name, direction, stock_before, change_qty, stock_after, unit_cost_snapshot, reason, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        product.id,
        owner.id,
        owner.full_name,
        direction,
        product.stock,
        changeQty,
        stockAfter,
        effectiveCostPrice,
        input.reason,
        note || null
      );

    const stockLogId = Number(logRes.lastInsertRowid);

    logActivity(db, {
      userId: owner.id,
      userName: owner.full_name,
      userRole: 'OWNER',
      actionType,
      entityType: 'stock',
      entityId: stockLogId,
      summary: `Mutasi stok ${input.reason} "${product.name}": ${product.stock} → ${stockAfter} (${changeQty >= 0 ? `+${changeQty}` : changeQty} ${product.unit})`,
      metadata: {
        productId: product.id,
        stockBefore: product.stock,
        changeQty,
        stockAfter,
        unitCostSnapshot: effectiveCostPrice,
        note: note || null
      }
    });

    // Opsi langsung catat sebagai Pengeluaran Belanja Stok pada saat RESTOCK
    if (input.reason === 'RESTOCK' && input.recordAsExpense) {
      const totalSpend = qty * effectiveCostPrice;
      if (totalSpend > 0) {
        const payMethod = input.expensePaymentMethod === 'TRANSFER' ? 'TRANSFER' : 'CASH';
        const expenseDesc = `Restok ${product.name} (${qty} ${product.unit})${note ? ` — ${note}` : ''}`;
        const expRes = db
          .prepare(
            `INSERT INTO expenses
              (expense_date, category, payment_method, amount, description, user_id, user_name)
             VALUES (date('now', 'localtime'), 'STOCK_PURCHASE', ?, ?, ?, ?, ?)`
          )
          .run(payMethod, totalSpend, expenseDesc, owner.id, owner.full_name);

        logActivity(db, {
          userId: owner.id,
          userName: owner.full_name,
          userRole: 'OWNER',
          actionType: 'EXPENSE_CREATE',
          entityType: 'expense',
          entityId: Number(expRes.lastInsertRowid),
          summary: `Catat pengeluaran belanja stok otomatis: ${expenseDesc} (Rp${totalSpend.toLocaleString('id-ID')})`
        });
      }
    }

    db.exec('COMMIT');
    return getStockLogById(db, stockLogId);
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

export function buildStockLogsCsv(logs: StockLogItem[]): string {
  const headers = [
    'Waktu',
    'SKU',
    'Nama Produk',
    'Arah',
    'Alasan',
    'Stok Sebelum',
    'Perubahan',
    'Stok Sesudah',
    'Satuan',
    'Harga Modal Snapshot (Rp)',
    'Petugas',
    'Catatan'
  ];

  const rows = logs.map((l) => [
    l.created_at,
    l.product_sku ?? '',
    l.product_name,
    l.direction,
    l.reason,
    l.stock_before,
    l.change_qty,
    l.stock_after,
    l.product_unit,
    l.unit_cost_snapshot,
    l.user_name,
    l.note ?? ''
  ]);

  const lines = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(','));
  // UTF-8 BOM agar karakter dan kolom langsung rapi saat dibuka di Microsoft Excel
  return `\uFEFF${lines.join('\r\n')}`;
}
