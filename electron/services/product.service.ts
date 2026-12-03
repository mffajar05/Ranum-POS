import type { DatabaseSync } from 'node:sqlite';
import type {
  ItemType,
  MarginType,
  OwnerProduct,
  ProductCreateInput,
  ProductUpdateInput,
  UserPublic
} from '../../src/types/pos';
import { toIntRupiah } from '../../src/lib/calculations';
import { logActivity } from './audit.service';
import {
  consumeStockFifo,
  createStockBatch,
  getOwnerProductWithFifoById
} from './fifo.service';
import { requireOwner } from './rbac.service';

const VALID_ITEM_TYPES = new Set<ItemType>(['PHYSICAL', 'DIGITAL', 'SERVICE', 'OTHER']);
const VALID_MARGIN_TYPES = new Set<MarginType>(['MANUAL', 'PERCENT', 'FIXED']);

function normalizeSku(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function getOwnerProductById(db: DatabaseSync, id: number): OwnerProduct | undefined {
  return getOwnerProductWithFifoById(db, id);
}

export function createProduct(
  db: DatabaseSync,
  actor: UserPublic | null,
  input: ProductCreateInput
): OwnerProduct {
  const owner = requireOwner(actor);

  const name = input.name.trim();
  const unit = input.unit.trim() || 'pcs';
  const sku = normalizeSku(input.sku);
  const costPrice = Math.max(0, toIntRupiah(input.costPrice));
  const marginValue = Math.max(0, toIntRupiah(input.marginValue));
  const sellPrice = Math.max(0, toIntRupiah(input.sellPrice));
  const canTrackStock = input.itemType === 'PHYSICAL' || input.itemType === 'DIGITAL';
  const trackStock = canTrackStock && input.trackStock ? 1 : 0;
  const initialStock = trackStock === 1 ? Math.max(0, toIntRupiah(input.stock)) : 0;
  const minStock = trackStock === 1 ? Math.max(0, toIntRupiah(input.minStock)) : 0;

  if (!VALID_ITEM_TYPES.has(input.itemType)) {
    throw new Error('Tipe item produk tidak valid.');
  }
  if (!VALID_MARGIN_TYPES.has(input.marginType)) {
    throw new Error('Cara hitung keuntungan (margin) tidak valid.');
  }
  if (name.length < 2) {
    throw new Error('Nama produk/layanan minimal 2 karakter.');
  }

  const category = db
    .prepare(`SELECT id, name FROM categories WHERE id = ?`)
    .get(input.categoryId) as { id: number; name: string } | undefined;
  if (!category) {
    throw new Error('Kategori tidak ditemukan.');
  }

  if (sku) {
    const dup = db.prepare(`SELECT id FROM products WHERE sku = ?`).get(sku);
    if (dup) {
      throw new Error(`Kode / Barcode (SKU) "${sku}" sudah digunakan produk lain.`);
    }
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const res = db
      .prepare(
        `INSERT INTO products
          (sku, name, category_id, item_type, unit, cost_price, margin_type, margin_value, sell_price, track_stock, stock, min_stock, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      )
      .run(
        sku,
        name,
        input.categoryId,
        input.itemType,
        unit,
        costPrice,
        input.marginType,
        marginValue,
        sellPrice,
        trackStock,
        initialStock,
        minStock
      );

    const newId = Number(res.lastInsertRowid);

    if (trackStock === 1 && initialStock > 0) {
      const logRes = db
        .prepare(
          `INSERT INTO stock_logs
            (product_id, user_id, user_name, direction, stock_before, change_qty, stock_after, unit_cost_snapshot, reason, note)
           VALUES (?, ?, ?, 'IN', 0, ?, ?, ?, 'RESTOCK', 'Stok awal produk baru')`
        )
        .run(newId, owner.id, owner.full_name, initialStock, initialStock, costPrice);

      createStockBatch(db, {
        productId: newId,
        sourceReason: 'INITIAL',
        qtyAdded: initialStock,
        stockBefore: 0,
        unitCost: costPrice,
        stockLogId: Number(logRes.lastInsertRowid),
        note: 'Stok awal produk baru'
      });
    }

    logActivity(db, {
      userId: owner.id,
      userName: owner.full_name,
      userRole: 'OWNER',
      actionType: 'PRODUCT_CREATE',
      entityType: 'product',
      entityId: newId,
      summary: `Menambahkan produk "${name}" (Jual Rp${sellPrice.toLocaleString('id-ID')})`,
      metadata: {
        sku,
        itemType: input.itemType,
        costPrice,
        marginType: input.marginType,
        marginValue,
        sellPrice,
        initialStock
      }
    });

    db.exec('COMMIT');
    return getOwnerProductById(db, newId)!;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function updateProduct(
  db: DatabaseSync,
  actor: UserPublic | null,
  input: ProductUpdateInput
): OwnerProduct {
  const owner = requireOwner(actor);

  const existing = getOwnerProductById(db, input.id);
  if (!existing) {
    throw new Error('Produk tidak ditemukan.');
  }

  const name = input.name.trim();
  const unit = input.unit.trim() || 'pcs';
  const sku = normalizeSku(input.sku);
  const costPrice = Math.max(0, toIntRupiah(input.costPrice));
  const marginValue = Math.max(0, toIntRupiah(input.marginValue));
  const sellPrice = Math.max(0, toIntRupiah(input.sellPrice));
  const canTrackStock = input.itemType === 'PHYSICAL' || input.itemType === 'DIGITAL';
  const trackStock = canTrackStock && input.trackStock ? 1 : 0;
  const minStock = trackStock === 1 ? Math.max(0, toIntRupiah(input.minStock)) : 0;

  if (!VALID_ITEM_TYPES.has(input.itemType)) {
    throw new Error('Tipe item produk tidak valid.');
  }
  if (!VALID_MARGIN_TYPES.has(input.marginType)) {
    throw new Error('Cara hitung keuntungan (margin) tidak valid.');
  }
  if (name.length < 2) {
    throw new Error('Nama produk/layanan minimal 2 karakter.');
  }

  const category = db
    .prepare(`SELECT id FROM categories WHERE id = ?`)
    .get(input.categoryId) as { id: number } | undefined;
  if (!category) {
    throw new Error('Kategori yang dipilih tidak ditemukan.');
  }

  if (sku) {
    const dup = db
      .prepare(`SELECT id FROM products WHERE sku = ? AND id != ?`)
      .get(sku, input.id);
    if (dup) {
      throw new Error(`Kode / Barcode (SKU) "${sku}" sudah digunakan produk lain.`);
    }
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      `UPDATE products
       SET sku = ?, name = ?, category_id = ?, item_type = ?, unit = ?,
           cost_price = ?, margin_type = ?, margin_value = ?, sell_price = ?,
           track_stock = ?, min_stock = ?, updated_at = datetime('now', 'localtime')
       WHERE id = ?`
    ).run(
      sku,
      name,
      input.categoryId,
      input.itemType,
      unit,
      costPrice,
      input.marginType,
      marginValue,
      sellPrice,
      trackStock,
      minStock,
      input.id
    );

    // Bila pelacakan stok dimatikan (1 → 0), nolkan sisa stok & batch FIFO dengan jejak audit di Kartu Stok
    let clearedStockOnDisable = 0;
    if (existing.track_stock === 1 && trackStock === 0) {
      if (existing.stock > 0) {
        const fifoOut = consumeStockFifo(db, input.id, existing.stock, existing.cost_price);
        db.prepare(
          `UPDATE stock_batches SET qty_remaining = 0 WHERE product_id = ? AND qty_remaining > 0`
        ).run(input.id);
        db.prepare(`UPDATE products SET stock = 0 WHERE id = ?`).run(input.id);
        db.prepare(
          `INSERT INTO stock_logs
            (product_id, user_id, user_name, direction, stock_before, change_qty, stock_after,
             unit_cost_snapshot, reason, note)
           VALUES (?, ?, ?, 'ADJUST', ?, ?, 0, ?, 'ADJUSTMENT', 'Pelacakan stok dinonaktifkan — sisa stok dinolkan')`
        ).run(
          input.id,
          owner.id,
          owner.full_name,
          existing.stock,
          -existing.stock,
          fifoOut.weightedUnitCost
        );
        clearedStockOnDisable = existing.stock;
      } else if (existing.stock < 0) {
        db.prepare(
          `UPDATE stock_batches SET qty_remaining = 0 WHERE product_id = ? AND qty_remaining > 0`
        ).run(input.id);
        db.prepare(`UPDATE products SET stock = 0 WHERE id = ?`).run(input.id);
        db.prepare(
          `INSERT INTO stock_logs
            (product_id, user_id, user_name, direction, stock_before, change_qty, stock_after,
             unit_cost_snapshot, reason, note)
           VALUES (?, ?, ?, 'ADJUST', ?, ?, 0, ?, 'ADJUSTMENT', 'Pelacakan stok dinonaktifkan — stok minus dinolkan')`
        ).run(
          input.id,
          owner.id,
          owner.full_name,
          existing.stock,
          -existing.stock,
          existing.cost_price
        );
        clearedStockOnDisable = existing.stock;
      } else {
        db.prepare(
          `UPDATE stock_batches SET qty_remaining = 0 WHERE product_id = ? AND qty_remaining > 0`
        ).run(input.id);
      }
    } else if (trackStock === 1 && existing.stock > 0) {
      // Bila produk baru diaktifkan pelacakan stoknya dan sudah memiliki stok > 0 tanpa batch, sinkronkan batch FIFO
      const remRow = db
        .prepare(
          `SELECT COALESCE(SUM(qty_remaining), 0) AS totalRem
           FROM stock_batches
           WHERE product_id = ? AND qty_remaining > 0`
        )
        .get(input.id) as { totalRem: number };
      const totalRem = Number(remRow.totalRem ?? 0);
      if (totalRem < existing.stock) {
        createStockBatch(db, {
          productId: input.id,
          sourceReason: 'MIGRATION',
          qtyAdded: existing.stock - totalRem,
          stockBefore: totalRem,
          unitCost: costPrice,
          note: 'Sinkronisasi stok saat mengaktifkan pelacakan FIFO'
        });
      }
    }

    logActivity(db, {
      userId: owner.id,
      userName: owner.full_name,
      userRole: 'OWNER',
      actionType: 'PRODUCT_UPDATE',
      entityType: 'product',
      entityId: input.id,
      summary: `Memperbarui produk "${name}" (Modal ${existing.cost_price} → ${costPrice}, Jual ${existing.sell_price} → ${sellPrice})`,
      metadata: {
        before: {
          name: existing.name,
          item_type: existing.item_type,
          cost_price: existing.cost_price,
          margin_type: existing.margin_type,
          margin_value: existing.margin_value,
          sell_price: existing.sell_price,
          track_stock: existing.track_stock,
          stock: existing.stock
        },
        after: {
          name,
          item_type: input.itemType,
          cost_price: costPrice,
          margin_type: input.marginType,
          margin_value: marginValue,
          sell_price: sellPrice,
          track_stock: trackStock,
          stock: existing.track_stock === 1 && trackStock === 0 ? 0 : existing.stock
        },
        ...(clearedStockOnDisable !== 0 ? { clearedStockOnDisable } : {})
      }
    });

    db.exec('COMMIT');
    return getOwnerProductById(db, input.id)!;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function toggleProductActive(
  db: DatabaseSync,
  actor: UserPublic | null,
  productId: number,
  isActive: boolean
): OwnerProduct {
  const owner = requireOwner(actor);
  const existing = getOwnerProductById(db, productId);
  if (!existing) {
    throw new Error('Produk tidak ditemukan.');
  }

  const nextVal = isActive ? 1 : 0;
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      `UPDATE products SET is_active = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`
    ).run(nextVal, productId);

    logActivity(db, {
      userId: owner.id,
      userName: owner.full_name,
      userRole: 'OWNER',
      actionType: isActive ? 'PRODUCT_UPDATE' : 'PRODUCT_DEACTIVATE',
      entityType: 'product',
      entityId: productId,
      summary: `${isActive ? 'Mengaktifkan kembali' : 'Menonaktifkan'} produk "${existing.name}"`
    });

    db.exec('COMMIT');
    return getOwnerProductById(db, productId)!;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
