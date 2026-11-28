import { contextBridge, ipcRenderer } from 'electron';
import type {
  ActivityLogFilter,
  CategoryCreateInput,
  CategoryDefaultUpdateItem,
  CategoryUpdateInput,
  CheckoutInput,
  CreateUserInput,
  ExpenseCreateInput,
  ExpenseFilter,
  FinanceFilter,
  LoginInput,
  PosIpcApi,
  ProductCreateInput,
  ProductUpdateInput,
  ResetApplicationInput,
  SetupOwnerInput,
  StockLogFilter,
  StockMovementInput,
  StoreSettingsUpdateInput,
  TransactionFilter
} from '../src/types/pos';

const posApi: PosIpcApi = {
  // Fase 1
  getBootstrapInfo: () => ipcRenderer.invoke('pos:getBootstrapInfo'),
  setupFirstOwner: (input: SetupOwnerInput) => ipcRenderer.invoke('pos:setupFirstOwner', input),
  login: (input: LoginInput) => ipcRenderer.invoke('pos:login', input),
  logout: () => ipcRenderer.invoke('pos:logout'),
  getCurrentUser: () => ipcRenderer.invoke('pos:getCurrentUser'),
  logUnauthorizedAccess: (attemptedRoute: string) =>
    ipcRenderer.invoke('pos:logUnauthorizedAccess', attemptedRoute),
  listUsers: () => ipcRenderer.invoke('pos:listUsers'),
  createUser: (input: CreateUserInput) => ipcRenderer.invoke('pos:createUser', input),
  toggleUserActive: (userId: number, isActive: boolean) =>
    ipcRenderer.invoke('pos:toggleUserActive', userId, isActive),
  listProducts: () => ipcRenderer.invoke('pos:listProducts'),
  listCategories: () => ipcRenderer.invoke('pos:listCategories'),
  listActivityLogs: (filter?: ActivityLogFilter | number) =>
    ipcRenderer.invoke('pos:listActivityLogs', filter),
  exportActivityLogsCsv: (filter?: ActivityLogFilter) =>
    ipcRenderer.invoke('pos:exportActivityLogsCsv', filter),

  // Fase 2 — Produk & Margin
  createProduct: (input: ProductCreateInput) => ipcRenderer.invoke('pos:createProduct', input),
  updateProduct: (input: ProductUpdateInput) => ipcRenderer.invoke('pos:updateProduct', input),
  toggleProductActive: (productId: number, isActive: boolean) =>
    ipcRenderer.invoke('pos:toggleProductActive', productId, isActive),
  createCategory: (input: CategoryCreateInput) => ipcRenderer.invoke('pos:createCategory', input),
  updateCategory: (input: CategoryUpdateInput) => ipcRenderer.invoke('pos:updateCategory', input),
  deleteCategory: (categoryId: number) => ipcRenderer.invoke('pos:deleteCategory', categoryId),

  // Fase 2 — Keluar-Masuk Stok
  getStockSummary: () => ipcRenderer.invoke('pos:getStockSummary'),
  listStockLogs: (filter?: StockLogFilter) => ipcRenderer.invoke('pos:listStockLogs', filter),
  recordStockMovement: (input: StockMovementInput) =>
    ipcRenderer.invoke('pos:recordStockMovement', input),
  exportStockLogsCsv: (filter?: StockLogFilter) =>
    ipcRenderer.invoke('pos:exportStockLogsCsv', filter),

  // Fase 2 — Kasir, Scanner & Checkout
  findProductBySku: (sku: string) => ipcRenderer.invoke('pos:findProductBySku', sku),
  setBarcodeScannerEnabled: (enabled: boolean) =>
    ipcRenderer.invoke('pos:setBarcodeScannerEnabled', enabled),
  checkoutTransaction: (input: CheckoutInput) =>
    ipcRenderer.invoke('pos:checkoutTransaction', input),

  // Fase 3 — Riwayat, Void & Cetak Struk
  listTransactions: (filter?: TransactionFilter) =>
    ipcRenderer.invoke('pos:listTransactions', filter),
  getTransactionDetail: (transactionId: number) =>
    ipcRenderer.invoke('pos:getTransactionDetail', transactionId),
  voidTransaction: (transactionId: number, voidReason: string) =>
    ipcRenderer.invoke('pos:voidTransaction', transactionId, voidReason),
  printReceipt: (transactionId: number, isReprint: boolean) =>
    ipcRenderer.invoke('pos:printReceipt', transactionId, isReprint),
  printTestReceipt: () => ipcRenderer.invoke('pos:printTestReceipt'),

  // Fase 3 — Laporan Keuangan & Pengeluaran Toko
  getFinanceReport: (filter: FinanceFilter) => ipcRenderer.invoke('pos:getFinanceReport', filter),
  exportFinanceReportCsv: (filter: FinanceFilter) =>
    ipcRenderer.invoke('pos:exportFinanceReportCsv', filter),
  listExpenses: (filter?: ExpenseFilter) => ipcRenderer.invoke('pos:listExpenses', filter),
  createExpense: (input: ExpenseCreateInput) => ipcRenderer.invoke('pos:createExpense', input),
  deleteExpense: (expenseId: number) => ipcRenderer.invoke('pos:deleteExpense', expenseId),

  // Fase 4 — Pengaturan Lengkap, Reset Password & Backup/Restore
  listSystemPrinters: () => ipcRenderer.invoke('pos:listSystemPrinters'),
  updateStoreSettings: (input: StoreSettingsUpdateInput) =>
    ipcRenderer.invoke('pos:updateStoreSettings', input),
  updateCategoryDefaults: (items: CategoryDefaultUpdateItem[]) =>
    ipcRenderer.invoke('pos:updateCategoryDefaults', items),
  resetUserPassword: (userId: number, newPassword: string) =>
    ipcRenderer.invoke('pos:resetUserPassword', userId, newPassword),
  backupDatabase: () => ipcRenderer.invoke('pos:backupDatabase'),
  restoreDatabase: () => ipcRenderer.invoke('pos:restoreDatabase'),
  resetApplicationDatabase: (input: ResetApplicationInput) =>
    ipcRenderer.invoke('pos:resetApplicationDatabase', input),
  setNativeTheme: (theme: 'light' | 'dark') => ipcRenderer.invoke('pos:setNativeTheme', theme)
};

contextBridge.exposeInMainWorld('posApi', posApi);
