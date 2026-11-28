import type { DatabaseSync } from 'node:sqlite';
import type { Category, OwnerProduct, PublicProduct, UserPublic } from '../../src/types/pos';

export class ForbiddenError extends Error {
  constructor(message = 'Akses ditolak: fitur ini khusus untuk Pemilik Toko.') {
    super(message);
    this.name = 'ForbiddenError';
  }
}

export class UnauthorizedError extends Error {
  constructor(message = 'Sesi login tidak ditemukan. Silakan masuk kembali.') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

export function requireAuthenticated(actor: UserPublic | null): UserPublic {
  if (!actor) {
    throw new UnauthorizedError();
  }
  return actor;
}

/**
 * RBAC Lapis 3 (Service/DB): wajib dipanggil sebelum mutasi/query khusus OWNER.
 */
export function requireOwner(actor: UserPublic | null): UserPublic {
  const authed = requireAuthenticated(actor);
  if (authed.role !== 'OWNER') {
    throw new ForbiddenError();
  }
  return authed;
}

/**
 * Query produk sesuai peran:
 * - CASHIER hanya menerima kolom publik (tanpa cost_price, margin_type, margin_value).
 * - OWNER menerima seluruh kolom termasuk modal & margin.
 */
export function listProductsForRole(
  db: DatabaseSync,
  actor: UserPublic | null
): Array<PublicProduct | OwnerProduct> {
  const authed = requireAuthenticated(actor);

  if (authed.role === 'OWNER') {
    const stmt = db.prepare(`
      SELECT
        p.id, p.sku, p.name, p.category_id, c.name AS category_name,
        p.item_type, p.unit, p.cost_price, p.margin_type, p.margin_value,
        p.sell_price, p.track_stock, p.stock, p.min_stock, p.is_active,
        p.created_at, p.updated_at
      FROM products p
      JOIN categories c ON c.id = p.category_id
      ORDER BY c.sort_order ASC, p.name ASC
    `);
    return stmt.all() as unknown as OwnerProduct[];
  }

  // Untuk CASHIER: query SQL sendiri tidak pernah memilih cost_price maupun margin_value
  const stmt = db.prepare(`
    SELECT
      p.id, p.sku, p.name, p.category_id, c.name AS category_name,
      p.item_type, p.unit, p.sell_price, p.track_stock, p.stock, p.min_stock, p.is_active
    FROM products p
    JOIN categories c ON c.id = p.category_id
    WHERE p.is_active = 1
    ORDER BY c.sort_order ASC, p.name ASC
  `);
  return stmt.all() as unknown as PublicProduct[];
}

export function listCategoriesForUser(db: DatabaseSync, actor: UserPublic | null): Category[] {
  requireAuthenticated(actor);
  const stmt = db.prepare(`
    SELECT
      c.id, c.name, c.slug, c.default_item_type, c.default_margin_type,
      c.default_margin_value, c.sort_order,
      COUNT(p.id) AS product_count
    FROM categories c
    LEFT JOIN products p ON p.category_id = c.id
    GROUP BY c.id
    ORDER BY c.sort_order ASC, c.id ASC
  `);
  return stmt.all() as unknown as Category[];
}
