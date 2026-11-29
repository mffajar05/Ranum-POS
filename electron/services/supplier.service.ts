import type { DatabaseSync } from 'node:sqlite';
import type {
  ProductSupplierComparison,
  Supplier,
  SupplierCreateInput,
  SupplierPriceEntry,
  SupplierPriceUpsertInput,
  SupplierUpdateInput,
  UserPublic
} from '../../src/types/pos';
import { toIntRupiah } from '../../src/lib/calculations';
import { formatRupiah } from '../../src/lib/format';
import { logActivity } from './audit.service';
import { requireOwner } from './rbac.service';

function normalizeOptionalText(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim() || '';
  return trimmed.length > 0 ? trimmed : null;
}

function getSupplierById(db: DatabaseSync, id: number): Supplier {
  return db
    .prepare(
      `SELECT
        s.id, s.name, s.contact_person, s.phone, s.address, s.notes,
        s.is_active, s.created_at, s.updated_at,
        (SELECT COUNT(*) FROM supplier_prices sp WHERE sp.supplier_id = s.id) AS product_count,
        (SELECT COUNT(*) FROM stock_logs sl WHERE sl.supplier_id = s.id AND sl.reason = 'RESTOCK') AS restock_count
       FROM suppliers s
       WHERE s.id = ?`
    )
    .get(id) as unknown as Supplier;
}

export function listSuppliers(db: DatabaseSync, actor: UserPublic | null): Supplier[] {
  requireOwner(actor);
  return db
    .prepare(
      `SELECT
        s.id, s.name, s.contact_person, s.phone, s.address, s.notes,
        s.is_active, s.created_at, s.updated_at,
        (SELECT COUNT(*) FROM supplier_prices sp WHERE sp.supplier_id = s.id) AS product_count,
        (SELECT COUNT(*) FROM stock_logs sl WHERE sl.supplier_id = s.id AND sl.reason = 'RESTOCK') AS restock_count
       FROM suppliers s
       ORDER BY s.is_active DESC, lower(s.name) ASC`
    )
    .all() as unknown as Supplier[];
}

export function createSupplier(
  db: DatabaseSync,
  actor: UserPublic | null,
  input: SupplierCreateInput
): Supplier {
  const owner = requireOwner(actor);
  const name = input.name.trim();
  if (name.length < 2) {
    throw new Error('Nama supplier minimal 2 karakter.');
  }

  const dup = db
    .prepare(`SELECT id FROM suppliers WHERE lower(name) = lower(?)`)
    .get(name) as { id: number } | undefined;
  if (dup) {
    throw new Error(`Supplier "${name}" sudah terdaftar.`);
  }

  const contactPerson = normalizeOptionalText(input.contactPerson);
  const phone = normalizeOptionalText(input.phone);
  const address = normalizeOptionalText(input.address);
  const notes = normalizeOptionalText(input.notes);

  const res = db
    .prepare(
      `INSERT INTO suppliers (name, contact_person, phone, address, notes, is_active)
       VALUES (?, ?, ?, ?, ?, 1)`
    )
    .run(name, contactPerson, phone, address, notes);

  const id = Number(res.lastInsertRowid);
  const created = getSupplierById(db, id);

  logActivity(db, {
    userId: owner.id,
    userName: owner.full_name,
    userRole: 'OWNER',
    actionType: 'SUPPLIER_CREATE',
    entityType: 'supplier',
    entityId: id,
    summary: `Menambahkan supplier "${name}"`,
    metadata: { name, phone, contactPerson }
  });

  return created;
}

export function updateSupplier(
  db: DatabaseSync,
  actor: UserPublic | null,
  input: SupplierUpdateInput
): Supplier {
  const owner = requireOwner(actor);
  const existing = db.prepare(`SELECT id, name FROM suppliers WHERE id = ?`).get(input.id) as
    | { id: number; name: string }
    | undefined;
  if (!existing) {
    throw new Error('Supplier tidak ditemukan.');
  }

  const name = input.name.trim();
  if (name.length < 2) {
    throw new Error('Nama supplier minimal 2 karakter.');
  }

  const dup = db
    .prepare(`SELECT id FROM suppliers WHERE lower(name) = lower(?) AND id != ?`)
    .get(name, input.id) as { id: number } | undefined;
  if (dup) {
    throw new Error(`Nama supplier "${name}" sudah digunakan oleh supplier lain.`);
  }

  const contactPerson = normalizeOptionalText(input.contactPerson);
  const phone = normalizeOptionalText(input.phone);
  const address = normalizeOptionalText(input.address);
  const notes = normalizeOptionalText(input.notes);

  db.prepare(
    `UPDATE suppliers
     SET name = ?, contact_person = ?, phone = ?, address = ?, notes = ?,
         updated_at = datetime('now', 'localtime')
     WHERE id = ?`
  ).run(name, contactPerson, phone, address, notes, input.id);

  const updated = getSupplierById(db, input.id);

  logActivity(db, {
    userId: owner.id,
    userName: owner.full_name,
    userRole: 'OWNER',
    actionType: 'SUPPLIER_UPDATE',
    entityType: 'supplier',
    entityId: input.id,
    summary: `Memperbarui data supplier "${name}"`,
    metadata: { name, phone, contactPerson }
  });

  return updated;
}

export function toggleSupplierActive(
  db: DatabaseSync,
  actor: UserPublic | null,
  supplierId: number,
  isActive: boolean
): Supplier {
  const owner = requireOwner(actor);
  const existing = db.prepare(`SELECT id, name FROM suppliers WHERE id = ?`).get(supplierId) as
    | { id: number; name: string }
    | undefined;
  if (!existing) {
    throw new Error('Supplier tidak ditemukan.');
  }

  db.prepare(
    `UPDATE suppliers SET is_active = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`
  ).run(isActive ? 1 : 0, supplierId);

  logActivity(db, {
    userId: owner.id,
    userName: owner.full_name,
    userRole: 'OWNER',
    actionType: 'SUPPLIER_UPDATE',
    entityType: 'supplier',
    entityId: supplierId,
    summary: `${isActive ? 'Mengaktifkan' : 'Menonaktifkan'} supplier "${existing.name}"`
  });

  return getSupplierById(db, supplierId);
}

export function deleteSupplier(
  db: DatabaseSync,
  actor: UserPublic | null,
  supplierId: number
): void {
  const owner = requireOwner(actor);
  const existing = db.prepare(`SELECT id, name FROM suppliers WHERE id = ?`).get(supplierId) as
    | { id: number; name: string }
    | undefined;
  if (!existing) {
    throw new Error('Supplier tidak ditemukan.');
  }

  db.prepare(`DELETE FROM suppliers WHERE id = ?`).run(supplierId);

  logActivity(db, {
    userId: owner.id,
    userName: owner.full_name,
    userRole: 'OWNER',
    actionType: 'SUPPLIER_DELETE',
    entityType: 'supplier',
    entityId: supplierId,
    summary: `Menghapus supplier "${existing.name}"`
  });
}

/**
 * Internal helper untuk mencatat / memperbarui harga beli supplier (bisa dipanggil dari restok maupun manual).
 */
export function upsertSupplierPriceInternal(
  db: DatabaseSync,
  params: {
    supplierId: number;
    productId: number;
    buyPrice: number;
    note?: string | null;
    markRestockNow?: boolean;
  }
): number {
  const buyPrice = toIntRupiah(params.buyPrice);
  if (buyPrice <= 0) {
    throw new Error('Harga beli supplier harus lebih dari Rp0.');
  }

  const note = normalizeOptionalText(params.note);

  if (params.markRestockNow) {
    db.prepare(
      `INSERT INTO supplier_prices (supplier_id, product_id, buy_price, last_restock_at, note, updated_at)
       VALUES (?, ?, ?, datetime('now', 'localtime'), ?, datetime('now', 'localtime'))
       ON CONFLICT(supplier_id, product_id) DO UPDATE SET
         buy_price = excluded.buy_price,
         last_restock_at = datetime('now', 'localtime'),
         note = COALESCE(excluded.note, supplier_prices.note),
         updated_at = datetime('now', 'localtime')`
    ).run(params.supplierId, params.productId, buyPrice, note);
  } else {
    db.prepare(
      `INSERT INTO supplier_prices (supplier_id, product_id, buy_price, note, updated_at)
       VALUES (?, ?, ?, ?, datetime('now', 'localtime'))
       ON CONFLICT(supplier_id, product_id) DO UPDATE SET
         buy_price = excluded.buy_price,
         note = excluded.note,
         updated_at = datetime('now', 'localtime')`
    ).run(params.supplierId, params.productId, buyPrice, note);
  }

  const row = db
    .prepare(`SELECT id FROM supplier_prices WHERE supplier_id = ? AND product_id = ?`)
    .get(params.supplierId, params.productId) as { id: number };
  return row.id;
}

export function upsertSupplierPrice(
  db: DatabaseSync,
  actor: UserPublic | null,
  input: SupplierPriceUpsertInput
): SupplierPriceEntry {
  const owner = requireOwner(actor);

  const supplier = db
    .prepare(`SELECT id, name, is_active FROM suppliers WHERE id = ?`)
    .get(input.supplierId) as { id: number; name: string; is_active: number } | undefined;
  if (!supplier) {
    throw new Error('Supplier tidak ditemukan.');
  }
  if (supplier.is_active !== 1) {
    throw new Error(`Supplier "${supplier.name}" sedang nonaktif.`);
  }

  const product = db
    .prepare(`SELECT id, name, is_active FROM products WHERE id = ?`)
    .get(input.productId) as { id: number; name: string; is_active: number } | undefined;
  if (!product) {
    throw new Error('Produk tidak ditemukan.');
  }
  if (product.is_active !== 1) {
    throw new Error(`Produk "${product.name}" sedang nonaktif.`);
  }

  const priceId = upsertSupplierPriceInternal(db, {
    supplierId: input.supplierId,
    productId: input.productId,
    buyPrice: input.buyPrice,
    note: input.note,
    markRestockNow: false
  });

  const buyPrice = toIntRupiah(input.buyPrice);
  logActivity(db, {
    userId: owner.id,
    userName: owner.full_name,
    userRole: 'OWNER',
    actionType: 'SUPPLIER_PRICE_UPSERT',
    entityType: 'supplier_price',
    entityId: priceId,
    summary: `Mencatat harga supplier "${supplier.name}" untuk "${product.name}": ${formatRupiah(buyPrice)}`,
    metadata: {
      supplierId: supplier.id,
      productId: product.id,
      buyPrice
    }
  });

  const comparisons = getProductSupplierComparison(db, owner, product.id);
  const found = comparisons[0]?.offers.find((o) => o.id === priceId);
  if (!found) {
    throw new Error('Gagal memuat data harga supplier yang baru disimpan.');
  }
  return found;
}

export function deleteSupplierPrice(
  db: DatabaseSync,
  actor: UserPublic | null,
  priceId: number
): void {
  const owner = requireOwner(actor);
  const existing = db
    .prepare(
      `SELECT sp.id, s.name AS supplier_name, p.name AS product_name, sp.buy_price
       FROM supplier_prices sp
       JOIN suppliers s ON s.id = sp.supplier_id
       JOIN products p ON p.id = sp.product_id
       WHERE sp.id = ?`
    )
    .get(priceId) as
    | { id: number; supplier_name: string; product_name: string; buy_price: number }
    | undefined;

  if (!existing) {
    throw new Error('Data harga supplier tidak ditemukan.');
  }

  db.prepare(`DELETE FROM supplier_prices WHERE id = ?`).run(priceId);

  logActivity(db, {
    userId: owner.id,
    userName: owner.full_name,
    userRole: 'OWNER',
    actionType: 'SUPPLIER_PRICE_DELETE',
    entityType: 'supplier_price',
    entityId: priceId,
    summary: `Menghapus catatan harga supplier "${existing.supplier_name}" untuk "${existing.product_name}" (${formatRupiah(existing.buy_price)})`
  });
}

/**
 * Mengembalikan perbandingan harga beli antar supplier per produk,
 * diurutkan dari supplier termurah ke termahal pada setiap produk.
 */
export function getProductSupplierComparison(
  db: DatabaseSync,
  actor: UserPublic | null,
  productId?: number | null
): ProductSupplierComparison[] {
  requireOwner(actor);

  const conditions: string[] = ['p.is_active = 1'];
  const params: Array<number> = [];

  if (productId) {
    conditions.push('sp.product_id = ?');
    params.push(productId);
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;

  const rows = db
    .prepare(
      `SELECT
        sp.id,
        sp.supplier_id,
        s.name AS supplier_name,
        s.phone AS supplier_phone,
        s.is_active AS supplier_is_active,
        sp.product_id,
        p.name AS product_name,
        p.sku AS product_sku,
        p.unit AS product_unit,
        CASE
          WHEN p.track_stock = 1 AND COALESCE(bf.total_rem_qty, 0) > 0
            THEN CAST(ROUND(CAST(bf.stock_asset_value AS REAL) / bf.total_rem_qty) AS INTEGER)
          ELSE p.cost_price
        END AS product_cost_price,
        sp.buy_price,
        sp.last_restock_at,
        sp.note,
        sp.updated_at
       FROM supplier_prices sp
       JOIN suppliers s ON s.id = sp.supplier_id
       JOIN products p ON p.id = sp.product_id
       LEFT JOIN (
         SELECT
           product_id,
           SUM(qty_remaining) AS total_rem_qty,
           SUM(qty_remaining * unit_cost) AS stock_asset_value
         FROM stock_batches
         WHERE qty_remaining > 0
         GROUP BY product_id
       ) bf ON bf.product_id = p.id
       ${whereClause}
       ORDER BY lower(p.name) ASC, s.is_active DESC, sp.buy_price ASC, sp.updated_at DESC`
    )
    .all(...params) as Array<{
    id: number;
    supplier_id: number;
    supplier_name: string;
    supplier_phone: string | null;
    supplier_is_active: number;
    product_id: number;
    product_name: string;
    product_sku: string | null;
    product_unit: string;
    product_cost_price: number;
    buy_price: number;
    last_restock_at: string | null;
    note: string | null;
    updated_at: string;
  }>;

  const grouped = new Map<
    number,
    {
      product_id: number;
      product_name: string;
      product_sku: string | null;
      product_unit: string;
      current_cost_price: number;
      rawOffers: typeof rows;
    }
  >();

  for (const r of rows) {
    let entry = grouped.get(r.product_id);
    if (!entry) {
      entry = {
        product_id: r.product_id,
        product_name: r.product_name,
        product_sku: r.product_sku,
        product_unit: r.product_unit,
        current_cost_price: r.product_cost_price,
        rawOffers: []
      };
      grouped.set(r.product_id, entry);
    }
    entry.rawOffers.push(r);
  }

  const result: ProductSupplierComparison[] = [];

  for (const group of grouped.values()) {
    // Prioritaskan supplier aktif untuk menentukan harga termurah (fallback ke semua jika tidak ada yang aktif)
    const activeOffers = group.rawOffers.filter((o) => o.supplier_is_active === 1);
    const poolForCheapest = activeOffers.length > 0 ? activeOffers : group.rawOffers;
    const sortedPool = [...poolForCheapest].sort((a, b) => a.buy_price - b.buy_price);
    const cheapestPrice = sortedPool[0].buy_price;
    const cheapestSupplierName = sortedPool[0].supplier_name;

    // Urutkan tampilan: supplier aktif dulu, lalu dari buy_price termurah ke termahal
    const sortedOffers = [...group.rawOffers].sort((a, b) => {
      if (a.supplier_is_active !== b.supplier_is_active) {
        return b.supplier_is_active - a.supplier_is_active;
      }
      return a.buy_price - b.buy_price;
    });

    const offers: SupplierPriceEntry[] = sortedOffers.map((o) => ({
      ...o,
      is_cheapest:
        o.buy_price === cheapestPrice &&
        (activeOffers.length === 0 || o.supplier_is_active === 1),
      diff_from_cheapest: Math.max(0, o.buy_price - cheapestPrice)
    }));

    result.push({
      product_id: group.product_id,
      product_name: group.product_name,
      product_sku: group.product_sku,
      product_unit: group.product_unit,
      current_cost_price: group.current_cost_price,
      cheapest_price: cheapestPrice,
      cheapest_supplier_name: cheapestSupplierName,
      offers
    });
  }

  return result;
}
