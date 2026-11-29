import type { DatabaseSync } from 'node:sqlite';
import type {
  AuditActionType,
  MarginType,
  StockBatchItem,
  StockDirection,
  StockLogFilter,
  StockLogItem,
  StockMovementInput,
  StockSummary,
  UserPublic
} from '../../src/types/pos';
import { calculateSellPrice, toIntRupiah } from '../../src/lib/calculations';
import { logActivity } from './audit.service';
import { getStoreSettings } from './auth.service';
import {
  consumeStockFifo,
  createStockBatch,
  getSurplusAdjustmentUnitCost,
  listStockBatchesInternal
} from './fifo.service';
import { requireOwner } from './rbac.service';
import { upsertSupplierPriceInternal } from './supplier.service';

export function getStockSummary(db: DatabaseSync, actor: UserPublic | null): StockSummary {
  requireOwner(actor);

  const row = db
    .prepare(
      `SELECT
        COUNT(*) AS totalTrackedProducts,
        SUM(CASE WHEN stock <= min_stock THEN 1 ELSE 0 END) AS lowStockCount,
        COALESCE(
          (SELECT SUM(sb.qty_remaining * sb.unit_cost)
           FROM stock_batches sb
           JOIN products p2 ON p2.id = sb.product_id
           WHERE p2.track_stock = 1 AND p2.is_active = 1 AND sb.qty_remaining > 0),
          0
        ) AS totalInventoryAssetValue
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

export function listStockBatches(
  db: DatabaseSync,
  actor: UserPublic | null,
  productId?: number | null,
  includeExhausted = false
): StockBatchItem[] {
  requireOwner(actor);
  return listStockBatchesInternal(db, productId, includeExhausted);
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
  if (filter?.supplierId) {
    conditions.push('sl.supplier_id = ?');
    params.push(filter.supplierId);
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
      sl.unit_cost_snapshot, sl.reason, sl.reference_id, sl.supplier_id, sl.supplier_name,
      sl.note, sl.created_at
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
        sl.unit_cost_snapshot, sl.reason, sl.reference_id, sl.supplier_id, sl.supplier_name,
        sl.note, sl.created_at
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
  const note = (input.note ?? '').trim();
  const qty = toIntRupiah(input.quantity);

  db.exec('BEGIN IMMEDIATE');
  try {
    const product = db
      .prepare(
        `SELECT id, name, unit, cost_price, margin_type, margin_value, sell_price, track_stock, stock, is_active
         FROM products WHERE id = ?`
      )
      .get(input.productId) as
      | {
          id: number;
          name: string;
          unit: string;
          cost_price: number;
          margin_type: MarginType;
          margin_value: number;
          sell_price: number;
          track_stock: number;
          stock: number;
          is_active: number;
        }
      | undefined;

    if (!product) {
      throw new Error('Produk tidak ditemukan.');
    }
    if (product.is_active !== 1) {
      throw new Error(`Produk "${product.name}" sedang nonaktif.`);
    }
    if (product.track_stock !== 1) {
      throw new Error(`Produk "${product.name}" tidak mengaktifkan pelacakan stok.`);
    }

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
      if (qty > product.stock) {
        throw new Error(
          `Jumlah stok keluar (${qty} ${product.unit}) melebihi sisa stok saat ini (${product.stock} ${product.unit}).`
        );
      }
      direction = 'OUT';
      changeQty = -qty;
      stockAfter = product.stock - qty;
      actionType = 'STOCK_INTERNAL_USE';
    } else if (input.reason === 'DAMAGED_LOST') {
      if (qty <= 0) throw new Error('Jumlah barang rusak/hilang harus lebih dari 0.');
      if (qty > product.stock) {
        throw new Error(
          `Jumlah barang rusak/hilang (${qty} ${product.unit}) melebihi sisa stok saat ini (${product.stock} ${product.unit}).`
        );
      }
      direction = 'OUT';
      changeQty = -qty;
      stockAfter = product.stock - qty;
      actionType = 'STOCK_DAMAGED_LOST';
    } else {
      // ADJUSTMENT / Opname fisik: quantity = stok fisik aktual di rak (>= 0), alasan wajib
      if (qty < 0) throw new Error('Stok fisik aktual tidak boleh negatif.');
      if (note.length < 3) {
        throw new Error('Catatan alasan opname stok wajib diisi (minimal 3 karakter).');
      }
      direction = 'ADJUST';
      stockAfter = qty;
      changeQty = stockAfter - product.stock;
      actionType = 'STOCK_ADJUSTMENT';
    }

    let resolvedSupplierId: number | null = null;
    let resolvedSupplierName: string | null = null;
    if (input.reason === 'RESTOCK') {
      if (!input.supplierId) {
        throw new Error('Asal supplier wajib dipilih saat mencatat stok masuk (Restok).');
      }
      const sup = db
        .prepare(`SELECT id, name, is_active FROM suppliers WHERE id = ?`)
        .get(input.supplierId) as { id: number; name: string; is_active: number } | undefined;
      if (!sup) {
        throw new Error('Supplier yang dipilih tidak ditemukan.');
      }
      if (sup.is_active !== 1) {
        throw new Error(`Supplier "${sup.name}" sedang nonaktif.`);
      }
      resolvedSupplierId = sup.id;
      resolvedSupplierName = sup.name;
    }

    let unitCostSnapshot = product.cost_price;
    let nextRefCostPrice = product.cost_price;
    let nextSellPrice = product.sell_price;
    let totalCostImpact: number | undefined;
    let createdSurplusCost: number | null = null;

    if (input.reason === 'RESTOCK') {
      const rawBuyPrice =
        input.buyPrice !== undefined && input.buyPrice !== null
          ? input.buyPrice
          : input.newCostPrice !== undefined && input.newCostPrice !== null
            ? input.newCostPrice
            : product.cost_price;
      const buyPrice = Math.max(0, toIntRupiah(rawBuyPrice));
      unitCostSnapshot = buyPrice;
      totalCostImpact = qty * buyPrice;

      const hasExplicitPriceInput =
        (input.buyPrice !== undefined && input.buyPrice !== null) ||
        (input.newCostPrice !== undefined && input.newCostPrice !== null);

      // Kebijakan Harga Jual:
      // - Saat harga beli turun/tetap: default TIDAK menurunkan harga jual katalog agar harga toko stabil.
      // - Saat harga beli naik pada produk bermargin otomatis: default menyesuaikan harga jual (kecuali dimatikan owner).
      const shouldUpdateSellPrice =
        input.updateSellPrice !== undefined
          ? Boolean(input.updateSellPrice)
          : hasExplicitPriceInput &&
            buyPrice > product.cost_price &&
            product.margin_type !== 'MANUAL';

      if (shouldUpdateSellPrice) {
        const settings = getStoreSettings(db);
        const manualTarget =
          input.newSellPrice !== undefined && input.newSellPrice !== null
            ? Math.max(0, toIntRupiah(input.newSellPrice))
            : product.sell_price;

        nextRefCostPrice = buyPrice;
        nextSellPrice =
          input.newSellPrice !== undefined &&
          input.newSellPrice !== null &&
          product.margin_type === 'MANUAL'
            ? manualTarget
            : calculateSellPrice(
                buyPrice,
                product.margin_type,
                product.margin_value,
                settings.price_rounding_step,
                manualTarget
              );
      } else {
        nextSellPrice = product.sell_price;
        nextRefCostPrice =
          product.cost_price === 0 && buyPrice > 0 ? buyPrice : product.cost_price;
      }
    } else if (input.reason === 'INTERNAL_USE' || input.reason === 'DAMAGED_LOST') {
      const fifoOut = consumeStockFifo(db, product.id, qty, product.cost_price);
      unitCostSnapshot = fifoOut.weightedUnitCost;
      totalCostImpact = fifoOut.totalCost;
    } else {
      // ADJUSTMENT / Opname
      if (changeQty < 0) {
        const fifoAdj = consumeStockFifo(db, product.id, Math.abs(changeQty), product.cost_price);
        unitCostSnapshot = fifoAdj.weightedUnitCost;
        totalCostImpact = fifoAdj.totalCost;
      } else if (changeQty > 0) {
        createdSurplusCost = getSurplusAdjustmentUnitCost(db, product.id, product.cost_price);
        unitCostSnapshot = createdSurplusCost;
        totalCostImpact = changeQty * createdSurplusCost;
      }
    }

    db.prepare(
      `UPDATE products
       SET stock = ?, cost_price = ?, sell_price = ?, updated_at = datetime('now', 'localtime')
       WHERE id = ?`
    ).run(stockAfter, nextRefCostPrice, nextSellPrice, product.id);

    const logRes = db
      .prepare(
        `INSERT INTO stock_logs
          (product_id, user_id, user_name, direction, stock_before, change_qty, stock_after,
           unit_cost_snapshot, reason, supplier_id, supplier_name, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        product.id,
        owner.id,
        owner.full_name,
        direction,
        product.stock,
        changeQty,
        stockAfter,
        unitCostSnapshot,
        input.reason,
        resolvedSupplierId,
        resolvedSupplierName,
        note || null
      );

    const stockLogId = Number(logRes.lastInsertRowid);

    // Catat batch stok baru pada stock_batches (FIFO) untuk RESTOCK maupun surplus ADJUSTMENT
    if (input.reason === 'RESTOCK') {
      createStockBatch(db, {
        productId: product.id,
        supplierId: resolvedSupplierId,
        supplierName: resolvedSupplierName,
        sourceReason: 'RESTOCK',
        qtyAdded: qty,
        stockBefore: product.stock,
        unitCost: unitCostSnapshot,
        stockLogId,
        note: note || null
      });
    } else if (input.reason === 'ADJUSTMENT' && changeQty > 0 && createdSurplusCost !== null) {
      createStockBatch(db, {
        productId: product.id,
        sourceReason: 'ADJUSTMENT',
        qtyAdded: changeQty,
        stockBefore: product.stock,
        unitCost: createdSurplusCost,
        stockLogId,
        note: note || null
      });
    }

    // Otomatis catat/perbarui harga beli supplier pada tabel pembanding harga saat RESTOCK
    if (input.reason === 'RESTOCK' && resolvedSupplierId !== null && unitCostSnapshot > 0) {
      upsertSupplierPriceInternal(db, {
        supplierId: resolvedSupplierId,
        productId: product.id,
        buyPrice: unitCostSnapshot,
        note: note || null,
        markRestockNow: true
      });
    }

    logActivity(db, {
      userId: owner.id,
      userName: owner.full_name,
      userRole: 'OWNER',
      actionType,
      entityType: 'stock',
      entityId: stockLogId,
      summary: `Mutasi stok ${input.reason} "${product.name}": ${product.stock} → ${stockAfter} (${changeQty >= 0 ? `+${changeQty}` : changeQty} ${product.unit})${resolvedSupplierName ? ` • Supplier: ${resolvedSupplierName}` : ''}`,
      metadata: {
        productId: product.id,
        stockBefore: product.stock,
        changeQty,
        stockAfter,
        unitCostSnapshot,
        totalCostImpact,
        sellPriceAfter: nextSellPrice,
        supplierId: resolvedSupplierId,
        supplierName: resolvedSupplierName,
        note: note || null
      }
    });

    // Opsi langsung catat sebagai Kas Keluar Belanja Stok pada saat RESTOCK
    if (input.reason === 'RESTOCK' && input.recordAsExpense) {
      const totalSpend = qty * unitCostSnapshot;
      if (totalSpend > 0) {
        const payMethod = input.expensePaymentMethod === 'TRANSFER' ? 'TRANSFER' : 'CASH';
        const supplierSuffix = resolvedSupplierName ? ` — Supplier: ${resolvedSupplierName}` : '';
        const noteSuffix = note ? ` — ${note}` : '';
        const expenseDesc = `Restok ${product.name} (${qty} ${product.unit})${supplierSuffix}${noteSuffix}`;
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
    'Supplier',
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
    l.supplier_name ?? '',
    l.user_name,
    l.note ?? ''
  ]);

  const lines = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(','));
  // UTF-8 BOM agar karakter dan kolom langsung rapi saat dibuka di Microsoft Excel
  return `\uFEFF${lines.join('\r\n')}`;
}
