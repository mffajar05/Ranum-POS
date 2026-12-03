export interface AuditActionMeta {
  label: string;
  tone: 'teal' | 'orange' | 'navy' | 'mustard' | 'danger';
}

const ACTION_META_MAP: Record<string, AuditActionMeta> = {
  LOGIN: { label: 'Masuk Akun', tone: 'teal' },
  LOGOUT: { label: 'Keluar Akun', tone: 'navy' },
  LOGIN_FAILED: { label: 'Gagal Masuk', tone: 'danger' },
  UNAUTHORIZED_ACCESS: { label: 'Akses Ditolak', tone: 'danger' },
  USER_CREATE: { label: 'Buat Akun', tone: 'teal' },
  USER_UPDATE: { label: 'Ubah Akun', tone: 'mustard' },
  USER_DEACTIVATE: { label: 'Nonaktifkan Akun', tone: 'danger' },
  TX_CREATE: { label: 'Transaksi Baru', tone: 'teal' },
  TX_VOID: { label: 'Batalkan Transaksi', tone: 'danger' },
  RECEIPT_REPRINT: { label: 'Cetak Ulang Struk', tone: 'mustard' },
  PRODUCT_CREATE: { label: 'Produk Baru', tone: 'teal' },
  PRODUCT_UPDATE: { label: 'Ubah Produk', tone: 'orange' },
  PRODUCT_DEACTIVATE: { label: 'Nonaktifkan Produk', tone: 'danger' },
  CATEGORY_CREATE: { label: 'Kategori Baru', tone: 'teal' },
  CATEGORY_UPDATE: { label: 'Ubah Kategori', tone: 'orange' },
  CATEGORY_DELETE: { label: 'Hapus Kategori', tone: 'danger' },
  STOCK_RESTOCK: { label: 'Stok Masuk', tone: 'teal' },
  STOCK_INTERNAL_USE: { label: 'Pakai Sendiri', tone: 'mustard' },
  STOCK_DAMAGED_LOST: { label: 'Rusak / Hilang', tone: 'danger' },
  STOCK_ADJUSTMENT: { label: 'Penyesuaian Stok', tone: 'navy' },
  EXPENSE_CREATE: { label: 'Catat Pengeluaran', tone: 'orange' },
  EXPENSE_UPDATE: { label: 'Ubah Pengeluaran', tone: 'orange' },
  EXPENSE_DELETE: { label: 'Hapus Pengeluaran', tone: 'danger' },
  EXPENSE_CATEGORY_CREATE: { label: 'Buat Kategori Biaya', tone: 'teal' },
  EXPENSE_CATEGORY_UPDATE: { label: 'Ubah Kategori Biaya', tone: 'orange' },
  EXPENSE_CATEGORY_DELETE: { label: 'Hapus Kategori Biaya', tone: 'danger' },
  SETTINGS_UPDATE: { label: 'Ubah Pengaturan', tone: 'navy' },
  VOUCHER_CREATE: { label: 'Buat Voucher', tone: 'teal' },
  VOUCHER_UPDATE: { label: 'Ubah Voucher', tone: 'orange' },
  VOUCHER_DELETE: { label: 'Hapus Voucher', tone: 'danger' },
  SUPPLIER_CREATE: { label: 'Tambah Supplier', tone: 'teal' },
  SUPPLIER_UPDATE: { label: 'Ubah Supplier', tone: 'orange' },
  SUPPLIER_DELETE: { label: 'Hapus Supplier', tone: 'danger' },
  SUPPLIER_PRICE_UPSERT: { label: 'Catat Harga Supplier', tone: 'teal' },
  SUPPLIER_PRICE_DELETE: { label: 'Hapus Harga Supplier', tone: 'danger' },
  DB_BACKUP: { label: 'Cadangkan Data', tone: 'teal' },
  DB_RESTORE: { label: 'Pulihkan Data', tone: 'mustard' },
  DB_RESET: { label: 'Reset Aplikasi', tone: 'danger' }
};

export function getAuditActionMeta(actionType: string): AuditActionMeta {
  return ACTION_META_MAP[actionType] ?? { label: actionType, tone: 'navy' };
}
