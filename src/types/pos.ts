export type UserRole = 'OWNER' | 'CASHIER';
export type AuditActorRole = UserRole | 'SYSTEM';

export type ItemType = 'PHYSICAL' | 'DIGITAL' | 'SERVICE' | 'OTHER';
export type MarginType = 'MANUAL' | 'PERCENT' | 'FIXED';
export type PaymentMethod = 'CASH' | 'TRANSFER';
export type ExpensePaymentMethod = 'CASH' | 'TRANSFER';
export type TransactionStatus = 'COMPLETED' | 'VOID';
export type StockDirection = 'IN' | 'OUT' | 'ADJUST';
export type StockReason =
  | 'SALE'
  | 'VOID_RETURN'
  | 'RESTOCK'
  | 'INTERNAL_USE'
  | 'DAMAGED_LOST'
  | 'ADJUSTMENT';

export type StockBatchSourceReason =
  | 'INITIAL'
  | 'RESTOCK'
  | 'ADJUSTMENT'
  | 'MIGRATION'
  | 'VOID_RETURN';

export type ExpenseCategory = string;

export type AuditActionType =
  | 'LOGIN'
  | 'LOGOUT'
  | 'LOGIN_FAILED'
  | 'UNAUTHORIZED_ACCESS'
  | 'TX_CREATE'
  | 'TX_VOID'
  | 'RECEIPT_REPRINT'
  | 'PRODUCT_CREATE'
  | 'PRODUCT_UPDATE'
  | 'PRODUCT_DEACTIVATE'
  | 'CATEGORY_CREATE'
  | 'CATEGORY_UPDATE'
  | 'CATEGORY_DELETE'
  | 'STOCK_RESTOCK'
  | 'STOCK_INTERNAL_USE'
  | 'STOCK_DAMAGED_LOST'
  | 'STOCK_ADJUSTMENT'
  | 'EXPENSE_CREATE'
  | 'EXPENSE_UPDATE'
  | 'EXPENSE_DELETE'
  | 'EXPENSE_CATEGORY_CREATE'
  | 'EXPENSE_CATEGORY_UPDATE'
  | 'EXPENSE_CATEGORY_DELETE'
  | 'USER_CREATE'
  | 'USER_UPDATE'
  | 'USER_DEACTIVATE'
  | 'SETTINGS_UPDATE'
  | 'VOUCHER_CREATE'
  | 'VOUCHER_UPDATE'
  | 'VOUCHER_DELETE'
  | 'SUPPLIER_CREATE'
  | 'SUPPLIER_UPDATE'
  | 'SUPPLIER_DELETE'
  | 'SUPPLIER_PRICE_UPSERT'
  | 'SUPPLIER_PRICE_DELETE'
  | 'DB_BACKUP'
  | 'DB_RESTORE'
  | 'DB_RESET';

export type VoucherDiscountType = 'PERCENT' | 'FIXED';

export interface Voucher {
  id: number;
  code: string;
  name: string;
  discount_type: VoucherDiscountType;
  discount_value: number;
  min_purchase: number;
  max_discount: number | null;
  usage_limit: number | null;
  used_count: number;
  valid_from: string | null;
  valid_until: string | null;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export interface VoucherCreateInput {
  code: string;
  name: string;
  discountType: VoucherDiscountType;
  discountValue: number;
  minPurchase?: number;
  maxDiscount?: number | null;
  usageLimit?: number | null;
  validFrom?: string | null;
  validUntil?: string | null;
}

export interface VoucherUpdateInput extends VoucherCreateInput {
  id: number;
}

export interface AppliedVoucher {
  id: number;
  code: string;
  name: string;
  discount_type: VoucherDiscountType;
  discount_value: number;
  min_purchase: number;
  max_discount: number | null;
}

export interface VoucherValidationResult {
  voucher: AppliedVoucher;
  discountAmount: number;
}

export type AppRouteKey =
  | 'cashier'
  | 'products'
  | 'history'
  | 'finance'
  | 'audit-logs'
  | 'settings';

export type PriceRoundingStep = 0 | 100 | 500;

export interface UserPublic {
  id: number;
  full_name: string;
  username: string;
  role: UserRole;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export interface Category {
  id: number;
  name: string;
  slug: string;
  default_item_type: ItemType;
  default_margin_type: MarginType;
  default_margin_value: number;
  sort_order: number;
  product_count?: number;
}

export interface CategoryCreateInput {
  name: string;
  defaultItemType: ItemType;
  defaultMarginType: MarginType;
  defaultMarginValue: number;
  sortOrder?: number;
}

export interface CategoryUpdateInput extends CategoryCreateInput {
  id: number;
}

/** Produk publik yang aman dikirim ke CASHIER (tanpa cost_price & margin_value) */
export interface PublicProduct {
  id: number;
  sku: string | null;
  name: string;
  category_id: number;
  category_name?: string;
  item_type: ItemType;
  unit: string;
  sell_price: number;
  track_stock: number;
  stock: number;
  min_stock: number;
  is_active: number;
}

/** Produk lengkap khusus OWNER (mencakup harga modal, margin, & agregat batch FIFO) */
export interface OwnerProduct extends PublicProduct {
  cost_price: number;
  margin_type: MarginType;
  margin_value: number;
  created_at: string;
  updated_at: string;
  /** Jumlah batch FIFO aktif (qty_remaining > 0) untuk produk lacak stok */
  active_batch_count?: number;
  /** Total nilai aset stok aktual dari seluruh batch FIFO aktif */
  stock_asset_value?: number;
  /** Harga modal rata-rata tertimbang dari stok aktif (atau cost_price bila stok <= 0 / non-stok) */
  avg_cost_price?: number;
  /** Harga modal batch FIFO tertua yang akan keluar duluan */
  fifo_next_cost?: number;
  /** Harga modal batch tertinggi di antara batch aktif (deteksi risiko jual rugi) */
  max_batch_cost?: number;
}

export interface ProductCreateInput {
  sku?: string | null;
  name: string;
  categoryId: number;
  itemType: ItemType;
  unit: string;
  costPrice: number;
  marginType: MarginType;
  marginValue: number;
  sellPrice: number;
  trackStock: boolean;
  stock: number;
  minStock: number;
}

export interface ProductUpdateInput extends Omit<ProductCreateInput, 'stock'> {
  id: number;
}

export interface StockSummary {
  totalTrackedProducts: number;
  lowStockCount: number;
  totalInventoryAssetValue: number;
}

export interface StockLogItem {
  id: number;
  product_id: number;
  product_name: string;
  product_sku: string | null;
  product_unit: string;
  user_id: number | null;
  user_name: string;
  direction: StockDirection;
  stock_before: number;
  change_qty: number;
  stock_after: number;
  unit_cost_snapshot: number;
  reason: StockReason;
  reference_id: number | null;
  supplier_id: number | null;
  supplier_name: string | null;
  note: string | null;
  created_at: string;
}

export interface StockLogFilter {
  productId?: number | null;
  supplierId?: number | null;
  direction?: StockDirection | 'ALL';
  startDate?: string;
  endDate?: string;
  limit?: number;
}

export interface StockBatchItem {
  id: number;
  product_id: number;
  product_name: string;
  product_sku: string | null;
  product_unit: string;
  supplier_id: number | null;
  supplier_name: string | null;
  source_reason: StockBatchSourceReason;
  qty_initial: number;
  qty_remaining: number;
  unit_cost: number;
  batch_asset_value: number;
  stock_log_id: number | null;
  note: string | null;
  created_at: string;
}

export interface StockMovementInput {
  productId: number;
  reason: 'RESTOCK' | 'INTERNAL_USE' | 'DAMAGED_LOST' | 'ADJUSTMENT';
  /** Untuk RESTOCK/INTERNAL_USE/DAMAGED_LOST: jumlah > 0. Untuk ADJUSTMENT: jumlah stok fisik aktual >= 0 */
  quantity: number;
  note?: string;
  /** Khusus RESTOCK: wajib pilih asal supplier */
  supplierId?: number | null;
  /** Khusus RESTOCK: harga beli satuan pada nota kulakan ini (independen dari harga jual katalog) */
  buyPrice?: number | null;
  /** Alias kompatibilitas untuk harga beli baru */
  newCostPrice?: number | null;
  /** Khusus RESTOCK: apakah sekaligus menyesuaikan harga jual katalog */
  updateSellPrice?: boolean;
  /** Khusus RESTOCK bila updateSellPrice = true pada mode MANUAL atau override harga jual */
  newSellPrice?: number | null;
}

export interface Supplier {
  id: number;
  name: string;
  contact_person: string | null;
  phone: string | null;
  address: string | null;
  notes: string | null;
  is_active: number;
  created_at: string;
  updated_at: string;
  product_count: number;
  restock_count: number;
}

export interface SupplierCreateInput {
  name: string;
  contactPerson?: string | null;
  phone?: string | null;
  address?: string | null;
  notes?: string | null;
}

export interface SupplierUpdateInput extends SupplierCreateInput {
  id: number;
}

export interface SupplierPriceUpsertInput {
  supplierId: number;
  productId: number;
  buyPrice: number;
  note?: string | null;
}

export interface SupplierPriceEntry {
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
  is_cheapest: boolean;
  diff_from_cheapest: number;
}

export interface ProductSupplierComparison {
  product_id: number;
  product_name: string;
  product_sku: string | null;
  product_unit: string;
  current_cost_price: number;
  cheapest_price: number;
  cheapest_supplier_name: string;
  offers: SupplierPriceEntry[];
}

export interface CheckoutItemInput {
  productId: number | null;
  itemName: string;
  categoryName: string;
  itemType: ItemType;
  qty: number;
  /** Harga jual satuan item */
  unitPrice: number;
  /** Kompatibilitas historis transaksi lama (default 0) */
  adminFee?: number;
  itemNote?: string | null;
}

export interface CheckoutInput {
  items: CheckoutItemInput[];
  paymentMethod: PaymentMethod;
  discountAmount: number;
  voucherCode?: string | null;
  paidAmount: number;
  notes?: string | null;
}

export interface CheckoutResult {
  transactionId: number;
  invoiceNumber: string;
  cashierName: string;
  paymentMethod: PaymentMethod;
  subtotal: number;
  discountAmount: number;
  voucherCode: string | null;
  totalAmount: number;
  paidAmount: number;
  changeAmount: number;
  createdAt: string;
}

// === Fase 3: Riwayat Transaksi, Struk, Keuangan & Pengeluaran ===

export interface TransactionListItem {
  id: number;
  invoice_number: string;
  user_id: number | null;
  cashier_name: string;
  status: TransactionStatus;
  payment_method: PaymentMethod;
  subtotal: number;
  discount_amount: number;
  voucher_id?: number | null;
  voucher_code?: string | null;
  total_amount: number;
  paid_amount: number;
  change_amount: number;
  notes: string | null;
  void_reason: string | null;
  voided_by_name: string | null;
  created_at: string;
  voided_at: string | null;
  item_count: number;
  /** Hanya diisi untuk OWNER; tidak pernah dikirim ke CASHIER */
  total_cost?: number;
  total_profit?: number;
}

export interface TransactionItemDetail {
  id: number;
  transaction_id: number;
  product_id: number | null;
  item_name: string;
  category_name: string;
  item_type: ItemType;
  qty: number;
  unit_price: number;
  admin_fee: number;
  line_total: number;
  item_note: string | null;
  /** Hanya diisi untuk OWNER; tidak pernah dikirim ke CASHIER */
  unit_cost?: number;
  line_cost?: number;
  line_profit?: number;
}

export interface TransactionDetail extends TransactionListItem {
  items: TransactionItemDetail[];
}

export interface TransactionFilter {
  startDate?: string;
  endDate?: string;
  paymentMethod?: PaymentMethod | 'ALL';
  cashierId?: number | null;
  status?: TransactionStatus | 'ALL';
  searchInvoice?: string;
  limit?: number;
}

export interface ExpenseCategoryRecord {
  id: number;
  name: string;
  slug: string;
  sort_order: number;
  created_at: string;
  expense_count?: number;
}

export interface ExpenseCategoryCreateInput {
  name: string;
  sortOrder?: number;
}

export interface ExpenseCategoryUpdateInput extends ExpenseCategoryCreateInput {
  id: number;
}

export interface ExpenseCategorySummaryRow {
  categoryName: string;
  expenseCount: number;
  totalAmount: number;
}

export interface ExpenseItem {
  id: number;
  expense_date: string;
  expense_category_id: number | null;
  category: string;
  payment_method: ExpensePaymentMethod;
  amount: number;
  description: string;
  user_id: number | null;
  user_name: string;
  created_at: string;
}

export interface ExpenseCreateInput {
  expenseDate: string;
  expenseCategoryId?: number | null;
  category?: string;
  paymentMethod: ExpensePaymentMethod;
  amount: number;
  description: string;
}

export interface ExpenseUpdateInput extends ExpenseCreateInput {
  id: number;
}

export interface ExpenseFilter {
  startDate?: string;
  endDate?: string;
  expenseCategoryId?: number | null;
  category?: string | 'ALL';
  limit?: number;
}

export interface FinanceFilter {
  startDate: string;
  endDate: string;
  cashierId?: number | null;
}

export interface FinanceCategoryRow {
  categoryName: string;
  itemCount: number;
  revenue: number;
  cost: number;
  profit: number;
  ppobPrincipal: number;
}

export interface CashierDepositRow {
  userId: number | null;
  cashierName: string;
  txCount: number;
  cashTotal: number;
  transferTotal: number;
  grandTotal: number;
}

export interface TopProductRow {
  itemName: string;
  categoryName: string;
  itemType: ItemType;
  totalQty: number;
  totalRevenue: number;
  totalProfit: number;
}

export interface FinanceReport {
  startDate: string;
  endDate: string;
  transactionCount: number;
  /** Penjualan barang & jasa sebelum diskon */
  regularSalesRevenue: number;
  /** Pendapatan biaya jasa / admin layanan pembayaran online */
  ppobAdminRevenue: number;
  /** Nominal pokok transaksi titipan historis (di luar penjualan toko) */
  ppobPrincipalVolume: number;
  /** Total potongan diskon & voucher */
  totalDiscount: number;
  /** Total Penjualan = (regularSalesRevenue - totalDiscount) + ppobAdminRevenue */
  netSalesRevenue: number;
  /** Modal barang yang terjual pada periode ini */
  totalCogs: number;
  /** Untung sebelum dikurangi pengeluaran rutin = netSalesRevenue - totalCogs */
  grossProfit: number;
  /** Total pengeluaran rutin toko (listrik, gaji, sewa, dll. — tanpa belanja stok) */
  totalExpenses: number;
  /** Jumlah catatan pengeluaran rutin pada periode ini */
  operationalExpenseCount: number;
  /** Keuntungan Bersih = Total Penjualan - Modal Barang Terjual - Pengeluaran Toko */
  netProfit: number;
  /** Uang masuk dari penjualan berdasarkan metode pembayaran */
  paymentReceived: {
    cash: number;
    transfer: number;
    total: number;
  };
  /** Posisi nilai aset stok barang dagangan di toko saat ini (bukan pengeluaran) */
  inventoryAsset: {
    totalValue: number;
    trackedProducts: number;
    lowStockCount: number;
  };
  byCategory: FinanceCategoryRow[];
  byCashier: CashierDepositRow[];
  topProducts: TopProductRow[];
  expensesByCategory: ExpenseCategorySummaryRow[];
}

export interface FinanceExportBundle {
  report: FinanceReport;
  transactions: TransactionListItem[];
  expenses: ExpenseItem[];
  storeSettings: StoreSettings;
  cashierFilterLabel: string;
}

export interface ActivityLogFilter {
  startDate?: string;
  endDate?: string;
  userId?: number | null;
  actionType?: string | 'ALL';
  limit?: number;
}

export interface StoreSettings {
  id: number;
  store_name: string;
  store_address: string;
  store_phone: string;
  receipt_footer: string;
  paper_width: '58mm' | '80mm';
  printer_name: string;
  price_rounding_step: PriceRoundingStep;
  allow_cashier_discount: number;
  allow_cashier_price_edit: number;
  barcode_scanner_enabled: number;
  barcode_beep_enabled: number;
  allow_remember_login: number;
  remembered_user_id?: number | null;
}

export interface StoreSettingsUpdateInput {
  store_name: string;
  store_address: string;
  store_phone: string;
  receipt_footer: string;
  paper_width: '58mm' | '80mm';
  printer_name: string;
  price_rounding_step: PriceRoundingStep;
  allow_cashier_discount: boolean;
  allow_cashier_price_edit?: boolean;
  barcode_scanner_enabled: boolean;
  barcode_beep_enabled: boolean;
  allow_remember_login?: boolean;
}

export interface CategoryDefaultUpdateItem {
  id: number;
  default_margin_type: MarginType;
  default_margin_value: number;
}

export interface SystemPrinterInfo {
  name: string;
  displayName: string;
  isDefault: boolean;
}

export interface ResetApplicationInput {
  password: string;
  includeSampleProducts: boolean;
}

export interface ActivityLog {
  id: number;
  user_id: number | null;
  user_name: string;
  user_role: AuditActorRole;
  action_type: string;
  entity_type: string;
  entity_id: string | null;
  summary: string;
  metadata_json: string | null;
  created_at: string;
}

export interface BootstrapInfo {
  needsOwnerSetup: boolean;
  storeSettings: StoreSettings;
  activeUsers: Pick<UserPublic, 'id' | 'full_name' | 'username' | 'role'>[];
  dbPath: string;
}

export interface SetupOwnerInput {
  storeName: string;
  fullName: string;
  username: string;
  password: string;
  rememberMe?: boolean;
}

export interface LoginInput {
  username: string;
  password: string;
  rememberMe?: boolean;
}

export interface CreateUserInput {
  fullName: string;
  username: string;
  password: string;
  role: UserRole;
}

export interface ApiResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface PosIpcApi {
  // Fase 1 — Auth, Bootstrap, Users & Audit
  getBootstrapInfo: () => Promise<ApiResult<BootstrapInfo>>;
  setupFirstOwner: (input: SetupOwnerInput) => Promise<ApiResult<UserPublic>>;
  login: (input: LoginInput) => Promise<ApiResult<UserPublic>>;
  logout: () => Promise<ApiResult<null>>;
  getCurrentUser: () => Promise<ApiResult<UserPublic | null>>;
  logUnauthorizedAccess: (attemptedRoute: string) => Promise<ApiResult<null>>;
  listUsers: () => Promise<ApiResult<UserPublic[]>>;
  createUser: (input: CreateUserInput) => Promise<ApiResult<UserPublic>>;
  toggleUserActive: (userId: number, isActive: boolean) => Promise<ApiResult<UserPublic>>;
  listProducts: () => Promise<ApiResult<Array<PublicProduct | OwnerProduct>>>;
  listCategories: () => Promise<ApiResult<Category[]>>;
  listActivityLogs: (filter?: ActivityLogFilter | number) => Promise<ApiResult<ActivityLog[]>>;
  exportActivityLogsExcel: (
    filter?: ActivityLogFilter
  ) => Promise<ApiResult<{ filePath: string; rowCount: number } | null>>;

  // Fase 2 — Produk & Margin (OWNER)
  createProduct: (input: ProductCreateInput) => Promise<ApiResult<OwnerProduct>>;
  updateProduct: (input: ProductUpdateInput) => Promise<ApiResult<OwnerProduct>>;
  toggleProductActive: (productId: number, isActive: boolean) => Promise<ApiResult<OwnerProduct>>;
  createCategory: (input: CategoryCreateInput) => Promise<ApiResult<Category>>;
  updateCategory: (input: CategoryUpdateInput) => Promise<ApiResult<Category>>;
  deleteCategory: (categoryId: number) => Promise<ApiResult<null>>;

  // Fase 2 — Keluar-Masuk Stok (OWNER)
  getStockSummary: () => Promise<ApiResult<StockSummary>>;
  listStockLogs: (filter?: StockLogFilter) => Promise<ApiResult<StockLogItem[]>>;
  listStockBatches: (
    productId?: number | null,
    includeExhausted?: boolean
  ) => Promise<ApiResult<StockBatchItem[]>>;
  recordStockMovement: (input: StockMovementInput) => Promise<ApiResult<StockLogItem>>;
  exportStockLogsExcel: (
    filter?: StockLogFilter
  ) => Promise<ApiResult<{ filePath: string; rowCount: number } | null>>;

  // Fase 2 — Kasir, Scanner & Checkout Atomik (OWNER & CASHIER)
  findProductBySku: (sku: string) => Promise<ApiResult<PublicProduct | OwnerProduct | null>>;
  setBarcodeScannerEnabled: (enabled: boolean) => Promise<ApiResult<StoreSettings>>;
  checkoutTransaction: (input: CheckoutInput) => Promise<ApiResult<CheckoutResult>>;

  // Fase 3 — Riwayat, Void & Cetak Struk
  listTransactions: (filter?: TransactionFilter) => Promise<ApiResult<TransactionListItem[]>>;
  getTransactionDetail: (transactionId: number) => Promise<ApiResult<TransactionDetail>>;
  voidTransaction: (
    transactionId: number,
    voidReason: string
  ) => Promise<ApiResult<TransactionDetail>>;
  printReceipt: (transactionId: number, isReprint: boolean) => Promise<ApiResult<{ printed: boolean }>>;
  printTestReceipt: () => Promise<ApiResult<{ printed: boolean }>>;

  // Fase 3 — Laporan Keuangan & Pengeluaran Toko (OWNER)
  getFinanceReport: (filter: FinanceFilter) => Promise<ApiResult<FinanceReport>>;
  exportFinanceReportExcel: (
    filter: FinanceFilter
  ) => Promise<ApiResult<{ filePath: string } | null>>;
  listExpenses: (filter?: ExpenseFilter) => Promise<ApiResult<ExpenseItem[]>>;
  createExpense: (input: ExpenseCreateInput) => Promise<ApiResult<ExpenseItem>>;
  updateExpense: (input: ExpenseUpdateInput) => Promise<ApiResult<ExpenseItem>>;
  deleteExpense: (expenseId: number) => Promise<ApiResult<null>>;
  listExpenseCategories: () => Promise<ApiResult<ExpenseCategoryRecord[]>>;
  createExpenseCategory: (
    input: ExpenseCategoryCreateInput
  ) => Promise<ApiResult<ExpenseCategoryRecord>>;
  updateExpenseCategory: (
    input: ExpenseCategoryUpdateInput
  ) => Promise<ApiResult<ExpenseCategoryRecord>>;
  deleteExpenseCategory: (categoryId: number) => Promise<ApiResult<null>>;

  // Fase 4 — Pengaturan Lengkap, Reset Password & Backup/Restore (OWNER)
  listSystemPrinters: () => Promise<ApiResult<SystemPrinterInfo[]>>;
  updateStoreSettings: (input: StoreSettingsUpdateInput) => Promise<ApiResult<StoreSettings>>;
  updateCategoryDefaults: (items: CategoryDefaultUpdateItem[]) => Promise<ApiResult<Category[]>>;
  resetUserPassword: (userId: number, newPassword: string) => Promise<ApiResult<null>>;
  backupDatabase: () => Promise<ApiResult<{ filePath: string } | null>>;
  restoreDatabase: () => Promise<ApiResult<{ restoredFrom: string } | null>>;
  resetApplicationDatabase: (
    input: ResetApplicationInput
  ) => Promise<ApiResult<{ autoBackupPath: string }>>;
  setNativeTheme: (theme: 'light' | 'dark') => Promise<ApiResult<null>>;

  // Diskon & Voucher
  listVouchers: () => Promise<ApiResult<Voucher[]>>;
  createVoucher: (input: VoucherCreateInput) => Promise<ApiResult<Voucher>>;
  updateVoucher: (input: VoucherUpdateInput) => Promise<ApiResult<Voucher>>;
  toggleVoucherActive: (voucherId: number, isActive: boolean) => Promise<ApiResult<Voucher>>;
  deleteVoucher: (voucherId: number) => Promise<ApiResult<null>>;
  validateVoucherCode: (
    code: string,
    subtotal: number
  ) => Promise<ApiResult<VoucherValidationResult>>;

  // Manajemen Supplier & Pembanding Harga (OWNER)
  listSuppliers: () => Promise<ApiResult<Supplier[]>>;
  createSupplier: (input: SupplierCreateInput) => Promise<ApiResult<Supplier>>;
  updateSupplier: (input: SupplierUpdateInput) => Promise<ApiResult<Supplier>>;
  toggleSupplierActive: (supplierId: number, isActive: boolean) => Promise<ApiResult<Supplier>>;
  deleteSupplier: (supplierId: number) => Promise<ApiResult<null>>;
  upsertSupplierPrice: (input: SupplierPriceUpsertInput) => Promise<ApiResult<SupplierPriceEntry>>;
  deleteSupplierPrice: (priceId: number) => Promise<ApiResult<null>>;
  getProductSupplierComparison: (
    productId?: number | null
  ) => Promise<ApiResult<ProductSupplierComparison[]>>;
}

declare global {
  interface Window {
    posApi?: PosIpcApi;
  }
}
