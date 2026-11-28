export interface AuditActionMeta {
  label: string;
  tone: 'teal' | 'orange' | 'navy' | 'mustard' | 'danger';
}

const ACTION_META_MAP: Record<string, AuditActionMeta> = {
  LOGIN: { label: 'Login', tone: 'teal' },
  LOGOUT: { label: 'Logout', tone: 'navy' },
  LOGIN_FAILED: { label: 'Login Gagal', tone: 'danger' },
  UNAUTHORIZED_ACCESS: { label: 'Akses Ditolak', tone: 'danger' },
  USER_CREATE: { label: 'Buat Akun', tone: 'teal' },
  USER_UPDATE: { label: 'Ubah Akun', tone: 'mustard' },
  USER_DEACTIVATE: { label: 'Nonaktifkan Akun', tone: 'danger' },
  TX_CREATE: { label: 'Transaksi Baru', tone: 'teal' },
  TX_VOID: { label: 'Void Transaksi', tone: 'danger' },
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
  STOCK_ADJUSTMENT: { label: 'Opname Stok', tone: 'navy' },
  EXPENSE_CREATE: { label: 'Catat Pengeluaran', tone: 'orange' },
  EXPENSE_DELETE: { label: 'Hapus Pengeluaran', tone: 'danger' },
  SETTINGS_UPDATE: { label: 'Ubah Pengaturan', tone: 'navy' },
  DB_BACKUP: { label: 'Backup DB', tone: 'teal' },
  DB_RESTORE: { label: 'Restore DB', tone: 'mustard' },
  DB_RESET: { label: 'Reset Aplikasi', tone: 'danger' }
};

export function getAuditActionMeta(actionType: string): AuditActionMeta {
  return ACTION_META_MAP[actionType] ?? { label: actionType, tone: 'navy' };
}
