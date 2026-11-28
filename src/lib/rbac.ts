import type { AppRouteKey, OwnerProduct, PublicProduct, UserPublic, UserRole } from '../types/pos';

export const OWNER_ONLY_ROUTES: ReadonlySet<AppRouteKey> = new Set<AppRouteKey>([
  'products',
  'finance',
  'audit-logs',
  'settings'
]);

export const CASHIER_ALLOWED_ROUTES: ReadonlySet<AppRouteKey> = new Set<AppRouteKey>([
  'cashier',
  'history'
]);

/**
 * RBAC Lapis 1 & 2: memeriksa apakah role boleh mengakses rute tertentu.
 */
export function canAccessRoute(role: UserRole | null | undefined, route: AppRouteKey): boolean {
  if (!role) return false;
  if (role === 'OWNER') return true;
  return CASHIER_ALLOWED_ROUTES.has(route);
}

/**
 * RBAC Lapis 3 (Helper): memastikan pengguna aktif adalah OWNER.
 */
export function requireOwner(user: UserPublic | null | undefined): asserts user is UserPublic {
  if (!user || user.role !== 'OWNER') {
    throw new Error('Akses ditolak: fitur ini khusus untuk Pemilik Toko.');
  }
}

/**
 * Memastikan field rahasia (cost_price, margin_type, margin_value) tidak pernah
 * terekspos ke UI/state saat login sebagai CASHIER.
 */
export function filterPublicProduct(product: OwnerProduct | PublicProduct): PublicProduct {
  return {
    id: product.id,
    sku: product.sku,
    name: product.name,
    category_id: product.category_id,
    category_name: product.category_name,
    item_type: product.item_type,
    unit: product.unit,
    sell_price: product.sell_price,
    track_stock: product.track_stock,
    stock: product.stock,
    min_stock: product.min_stock,
    is_active: product.is_active
  };
}
