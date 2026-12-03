import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, nativeImage, nativeTheme } from 'electron';
import type {
  ActivityLogFilter,
  ApiResult,
  CategoryCreateInput,
  CategoryDefaultUpdateItem,
  CategoryUpdateInput,
  CheckoutInput,
  CreateUserInput,
  ExpenseCategoryCreateInput,
  ExpenseCategoryUpdateInput,
  ExpenseCreateInput,
  ExpenseFilter,
  ExpenseUpdateInput,
  FinanceFilter,
  LoginInput,
  ProductCreateInput,
  ProductUpdateInput,
  ResetApplicationInput,
  SetupOwnerInput,
  StockLogFilter,
  StockMovementInput,
  StoreSettingsUpdateInput,
  SupplierCreateInput,
  SupplierPriceUpsertInput,
  SupplierUpdateInput,
  SystemPrinterInfo,
  TransactionFilter,
  UserPublic,
  VoucherCreateInput,
  VoucherUpdateInput
} from '../src/types/pos';
import { initDatabase, resolveDefaultDbPath, type DatabaseContext } from './db/connection';
import { listActivityLogs, logActivity } from './services/audit.service';
import {
  clearRememberedSession,
  createUser,
  getBootstrapInfo,
  getStoreSettings,
  listUsers,
  loginUser,
  logoutUser,
  resetUserPassword,
  restoreRememberedSession,
  setupFirstOwner,
  toggleUserActive
} from './services/auth.service';
import {
  backupDatabase,
  formatBackupFilename,
  resetApplicationDatabase,
  restoreDatabase
} from './services/backup.service';
import { createCategory, deleteCategory, updateCategory } from './services/category.service';
import {
  buildActivityLogsWorkbook,
  buildFinanceReportWorkbook,
  buildStockLogsWorkbook
} from './services/excel.service';
import {
  createExpense,
  createExpenseCategory,
  deleteExpense,
  deleteExpenseCategory,
  getFinanceExportBundle,
  getFinanceReport,
  listExpenseCategories,
  listExpenses,
  updateExpense,
  updateExpenseCategory
} from './services/finance.service';
import {
  getTransactionDetail,
  listTransactions,
  voidTransaction
} from './services/history.service';
import { prepareReceiptForPrint, prepareTestReceiptForPrint } from './services/printer.service';
import { createProduct, toggleProductActive, updateProduct } from './services/product.service';
import { listCategoriesForUser, listProductsForRole, requireOwner } from './services/rbac.service';
import { updateCategoryDefaults, updateStoreSettings } from './services/settings.service';
import {
  getStockSummary,
  listStockBatches,
  listStockLogs,
  recordStockMovement
} from './services/stock.service';
import {
  createSupplier,
  deleteSupplier,
  deleteSupplierPrice,
  getProductSupplierComparison,
  listSuppliers,
  toggleSupplierActive,
  updateSupplier,
  upsertSupplierPrice
} from './services/supplier.service';
import {
  checkoutTransaction,
  findProductBySku,
  setBarcodeScannerEnabled
} from './services/transaction.service';
import {
  createVoucher,
  deleteVoucher,
  listVouchers,
  toggleVoucherActive,
  updateVoucher,
  validateVoucherCode
} from './services/voucher.service';

let dbCtx: DatabaseContext | null = null;
let currentSessionUser: UserPublic | null = null;

function ok<T>(data: T): ApiResult<T> {
  return { ok: true, data };
}

function fail<T = never>(err: unknown): ApiResult<T> {
  const message = err instanceof Error ? err.message : 'Terjadi kesalahan sistem lokal.';
  return { ok: false, error: message };
}

function ensureDb(): DatabaseContext {
  if (!dbCtx) {
    const dbPath = resolveDefaultDbPath(app.getPath('appData'));
    dbCtx = initDatabase(dbPath);
    currentSessionUser = restoreRememberedSession(dbCtx.db);
  }
  return dbCtx;
}

function getDateStamp(): string {
  const now = new Date();
  return `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

async function printHtmlViaHiddenWindow(
  html: string,
  deviceName?: string,
  paperWidth: '58mm' | '80mm' = '58mm'
): Promise<boolean> {
  const printWin = new BrowserWindow({
    show: false,
    width: paperWidth === '80mm' ? 360 : 280,
    height: 600,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  try {
    const dataUrl = `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
    await printWin.loadURL(dataUrl);
    return await new Promise<boolean>((resolve) => {
      printWin.webContents.print(
        {
          silent: Boolean(deviceName && deviceName.trim()),
          printBackground: true,
          margins: { marginType: 'none' },
          deviceName: deviceName?.trim() || undefined
        },
        (success) => {
          resolve(success);
        }
      );
    });
  } finally {
    if (!printWin.isDestroyed()) {
      printWin.close();
    }
  }
}

function registerIpcHandlers(): void {
  // === Fase 1: Bootstrap, Auth, Users, Categories & Audit ===
  ipcMain.handle('pos:getBootstrapInfo', async () => {
    try {
      const { db, dbPath } = ensureDb();
      return ok(getBootstrapInfo(db, dbPath));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:setupFirstOwner', async (_event, input: SetupOwnerInput) => {
    try {
      const { db } = ensureDb();
      const owner = await setupFirstOwner(db, input);
      currentSessionUser = owner;
      return ok(owner);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:login', async (_event, input: LoginInput) => {
    try {
      const { db } = ensureDb();
      const user = await loginUser(db, input);
      currentSessionUser = user;
      return ok(user);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:logout', async () => {
    try {
      const { db } = ensureDb();
      logoutUser(db, currentSessionUser);
      currentSessionUser = null;
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:getCurrentUser', async () => {
    try {
      ensureDb();
      return ok(currentSessionUser);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:logUnauthorizedAccess', async (_event, attemptedRoute: string) => {
    try {
      const { db } = ensureDb();
      const actor = currentSessionUser;
      logActivity(db, {
        userId: actor?.id ?? null,
        userName: actor?.full_name ?? 'Tamu',
        userRole: actor?.role ?? 'SYSTEM',
        actionType: 'UNAUTHORIZED_ACCESS',
        entityType: 'route',
        entityId: attemptedRoute,
        summary: `Percobaan akses tidak sah ke halaman "${attemptedRoute}" oleh ${actor?.full_name ?? 'Tamu'}`
      });
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:listUsers', async () => {
    try {
      const { db } = ensureDb();
      return ok(listUsers(db, currentSessionUser));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:createUser', async (_event, input: CreateUserInput) => {
    try {
      const { db } = ensureDb();
      const created = await createUser(db, currentSessionUser, input);
      return ok(created);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:toggleUserActive', async (_event, userId: number, isActive: boolean) => {
    try {
      const { db } = ensureDb();
      const updated = toggleUserActive(db, currentSessionUser, userId, isActive);
      return ok(updated);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:listProducts', async () => {
    try {
      const { db } = ensureDb();
      return ok(listProductsForRole(db, currentSessionUser));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:listCategories', async () => {
    try {
      const { db } = ensureDb();
      return ok(listCategoriesForUser(db, currentSessionUser));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle(
    'pos:listActivityLogs',
    async (_event, filterOrLimit?: ActivityLogFilter | number) => {
      try {
        const { db } = ensureDb();
        return ok(listActivityLogs(db, currentSessionUser, filterOrLimit));
      } catch (err) {
        return fail(err);
      }
    }
  );

  ipcMain.handle('pos:exportActivityLogsExcel', async (_event, filter?: ActivityLogFilter) => {
    try {
      const { db } = ensureDb();
      const logs = listActivityLogs(db, currentSessionUser, { ...filter, limit: 1000 });
      const settings = getStoreSettings(db);
      const { canceled, filePath } = await dialog.showSaveDialog({
        title: 'Ekspor Log Aktivitas (Excel)',
        defaultPath: path.join(
          app.getPath('documents'),
          `log_aktivitas_ranum_pos_${getDateStamp()}.xlsx`
        ),
        filters: [{ name: 'Excel Workbook', extensions: ['xlsx'] }]
      });
      if (canceled || !filePath) return ok(null);
      const buffer = await buildActivityLogsWorkbook(logs, settings);
      fs.writeFileSync(filePath, buffer);
      return ok({ filePath, rowCount: logs.length });
    } catch (err) {
      return fail(err);
    }
  });

  // === Fase 2: Produk & Margin (OWNER) ===
  ipcMain.handle('pos:createProduct', async (_event, input: ProductCreateInput) => {
    try {
      const { db } = ensureDb();
      return ok(createProduct(db, currentSessionUser, input));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:updateProduct', async (_event, input: ProductUpdateInput) => {
    try {
      const { db } = ensureDb();
      return ok(updateProduct(db, currentSessionUser, input));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:toggleProductActive', async (_event, productId: number, isActive: boolean) => {
    try {
      const { db } = ensureDb();
      return ok(toggleProductActive(db, currentSessionUser, productId, isActive));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:createCategory', async (_event, input: CategoryCreateInput) => {
    try {
      const { db } = ensureDb();
      return ok(createCategory(db, currentSessionUser, input));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:updateCategory', async (_event, input: CategoryUpdateInput) => {
    try {
      const { db } = ensureDb();
      return ok(updateCategory(db, currentSessionUser, input));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:deleteCategory', async (_event, categoryId: number) => {
    try {
      const { db } = ensureDb();
      deleteCategory(db, currentSessionUser, categoryId);
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  // === Fase 2: Keluar-Masuk Stok (OWNER) ===
  ipcMain.handle('pos:getStockSummary', async () => {
    try {
      const { db } = ensureDb();
      return ok(getStockSummary(db, currentSessionUser));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:listStockLogs', async (_event, filter?: StockLogFilter) => {
    try {
      const { db } = ensureDb();
      return ok(listStockLogs(db, currentSessionUser, filter));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle(
    'pos:listStockBatches',
    async (_event, productId?: number | null, includeExhausted?: boolean) => {
      try {
        const { db } = ensureDb();
        return ok(listStockBatches(db, currentSessionUser, productId, includeExhausted));
      } catch (err) {
        return fail(err);
      }
    }
  );

  ipcMain.handle('pos:recordStockMovement', async (_event, input: StockMovementInput) => {
    try {
      const { db } = ensureDb();
      return ok(recordStockMovement(db, currentSessionUser, input));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:exportStockLogsExcel', async (_event, filter?: StockLogFilter) => {
    try {
      const { db } = ensureDb();
      const logs = listStockLogs(db, currentSessionUser, { ...filter, limit: 1000 });
      const settings = getStoreSettings(db);
      const { canceled, filePath } = await dialog.showSaveDialog({
        title: 'Ekspor Kartu Stok (Excel)',
        defaultPath: path.join(
          app.getPath('documents'),
          `kartu_stok_ranum_pos_${getDateStamp()}.xlsx`
        ),
        filters: [{ name: 'Excel Workbook', extensions: ['xlsx'] }]
      });
      if (canceled || !filePath) {
        return ok(null);
      }
      const buffer = await buildStockLogsWorkbook(logs, settings);
      fs.writeFileSync(filePath, buffer);
      return ok({ filePath, rowCount: logs.length });
    } catch (err) {
      return fail(err);
    }
  });

  // === Fase 2: Kasir, Scanner & Checkout Atomik ===
  ipcMain.handle('pos:findProductBySku', async (_event, sku: string) => {
    try {
      const { db } = ensureDb();
      return ok(findProductBySku(db, currentSessionUser, sku));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:setBarcodeScannerEnabled', async (_event, enabled: boolean) => {
    try {
      const { db } = ensureDb();
      return ok(setBarcodeScannerEnabled(db, currentSessionUser, enabled));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:checkoutTransaction', async (_event, input: CheckoutInput) => {
    try {
      const { db } = ensureDb();
      return ok(checkoutTransaction(db, currentSessionUser, input));
    } catch (err) {
      return fail(err);
    }
  });

  // === Fase 3: Riwayat Transaksi, Void & Cetak Struk ===
  ipcMain.handle('pos:listTransactions', async (_event, filter?: TransactionFilter) => {
    try {
      const { db } = ensureDb();
      return ok(listTransactions(db, currentSessionUser, filter));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:getTransactionDetail', async (_event, transactionId: number) => {
    try {
      const { db } = ensureDb();
      return ok(getTransactionDetail(db, currentSessionUser, transactionId));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle(
    'pos:voidTransaction',
    async (_event, transactionId: number, voidReason: string) => {
      try {
        const { db } = ensureDb();
        return ok(voidTransaction(db, currentSessionUser, transactionId, voidReason));
      } catch (err) {
        return fail(err);
      }
    }
  );

  ipcMain.handle('pos:printReceipt', async (_event, transactionId: number, isReprint: boolean) => {
    try {
      const { db } = ensureDb();
      const { html, settings } = prepareReceiptForPrint(
        db,
        currentSessionUser,
        transactionId,
        isReprint
      );
      const printed = await printHtmlViaHiddenWindow(
        html,
        settings.printer_name,
        settings.paper_width
      );
      return ok({ printed });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:printTestReceipt', async () => {
    try {
      const { db } = ensureDb();
      const { html, settings } = prepareTestReceiptForPrint(db, currentSessionUser);
      const printed = await printHtmlViaHiddenWindow(
        html,
        settings.printer_name,
        settings.paper_width
      );
      return ok({ printed });
    } catch (err) {
      return fail(err);
    }
  });

  // === Fase 3: Laporan Keuangan & Pengeluaran Toko (OWNER) ===
  ipcMain.handle('pos:getFinanceReport', async (_event, filter: FinanceFilter) => {
    try {
      const { db } = ensureDb();
      return ok(getFinanceReport(db, currentSessionUser, filter));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:exportFinanceReportExcel', async (_event, filter: FinanceFilter) => {
    try {
      const { db } = ensureDb();
      const bundle = getFinanceExportBundle(db, currentSessionUser, filter);
      const { canceled, filePath } = await dialog.showSaveDialog({
        title: 'Ekspor Laporan Keuangan (Excel)',
        defaultPath: path.join(
          app.getPath('documents'),
          `laporan_keuangan_ranum_pos_${bundle.report.startDate}_${bundle.report.endDate}.xlsx`
        ),
        filters: [{ name: 'Excel Workbook', extensions: ['xlsx'] }]
      });
      if (canceled || !filePath) return ok(null);
      const buffer = await buildFinanceReportWorkbook(bundle);
      fs.writeFileSync(filePath, buffer);
      return ok({ filePath });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:listExpenses', async (_event, filter?: ExpenseFilter) => {
    try {
      const { db } = ensureDb();
      return ok(listExpenses(db, currentSessionUser, filter));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:createExpense', async (_event, input: ExpenseCreateInput) => {
    try {
      const { db } = ensureDb();
      return ok(createExpense(db, currentSessionUser, input));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:updateExpense', async (_event, input: ExpenseUpdateInput) => {
    try {
      const { db } = ensureDb();
      return ok(updateExpense(db, currentSessionUser, input));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:deleteExpense', async (_event, expenseId: number) => {
    try {
      const { db } = ensureDb();
      deleteExpense(db, currentSessionUser, expenseId);
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:listExpenseCategories', async () => {
    try {
      const { db } = ensureDb();
      return ok(listExpenseCategories(db, currentSessionUser));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle(
    'pos:createExpenseCategory',
    async (_event, input: ExpenseCategoryCreateInput) => {
      try {
        const { db } = ensureDb();
        return ok(createExpenseCategory(db, currentSessionUser, input));
      } catch (err) {
        return fail(err);
      }
    }
  );

  ipcMain.handle(
    'pos:updateExpenseCategory',
    async (_event, input: ExpenseCategoryUpdateInput) => {
      try {
        const { db } = ensureDb();
        return ok(updateExpenseCategory(db, currentSessionUser, input));
      } catch (err) {
        return fail(err);
      }
    }
  );

  ipcMain.handle('pos:deleteExpenseCategory', async (_event, categoryId: number) => {
    try {
      const { db } = ensureDb();
      deleteExpenseCategory(db, currentSessionUser, categoryId);
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  // === Fase 4: Pengaturan Lengkap, Reset Password & Backup/Restore (OWNER) ===
  ipcMain.handle('pos:listSystemPrinters', async (event) => {
    try {
      requireOwner(currentSessionUser);
      const printers = await event.sender.getPrintersAsync();
      const mapped: SystemPrinterInfo[] = printers.map((p) => ({
        name: p.name,
        displayName: p.displayName || p.name,
        isDefault: Boolean(p.isDefault)
      }));
      return ok(mapped);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:updateStoreSettings', async (_event, input: StoreSettingsUpdateInput) => {
    try {
      const { db } = ensureDb();
      return ok(updateStoreSettings(db, currentSessionUser, input));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle(
    'pos:updateCategoryDefaults',
    async (_event, items: CategoryDefaultUpdateItem[]) => {
      try {
        const { db } = ensureDb();
        return ok(updateCategoryDefaults(db, currentSessionUser, items));
      } catch (err) {
        return fail(err);
      }
    }
  );

  ipcMain.handle('pos:resetUserPassword', async (_event, userId: number, newPassword: string) => {
    try {
      const { db } = ensureDb();
      await resetUserPassword(db, currentSessionUser, userId, newPassword);
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:backupDatabase', async () => {
    try {
      const { db, dbPath } = ensureDb();
      requireOwner(currentSessionUser);
      const { canceled, filePath } = await dialog.showSaveDialog({
        title: 'Cadangkan Database Ranum Pos (.db)',
        defaultPath: path.join(app.getPath('documents'), formatBackupFilename()),
        filters: [{ name: 'SQLite Database', extensions: ['db'] }]
      });
      if (canceled || !filePath) return ok(null);
      return ok(backupDatabase(db, currentSessionUser, filePath, dbPath));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:restoreDatabase', async () => {
    try {
      const ctx = ensureDb();
      requireOwner(currentSessionUser);
      const { canceled, filePaths } = await dialog.showOpenDialog({
        title: 'Pilih File Cadangan Database Ranum Pos (.db)',
        properties: ['openFile'],
        filters: [{ name: 'SQLite Database', extensions: ['db'] }]
      });
      if (canceled || filePaths.length === 0) return ok(null);

      const sourcePath = filePaths[0];
      try {
        dbCtx = restoreDatabase(ctx, currentSessionUser, sourcePath);
      } catch (restoreErr) {
        // Jika restore gagal setelah koneksi lama ditutup, reset referensi agar ensureDb() membuka ulang DB aktif
        dbCtx = null;
        throw restoreErr;
      }
      clearRememberedSession(dbCtx.db);
      // Kosongkan sesi agar pengguna login ulang memakai data database hasil restore
      currentSessionUser = null;
      return ok({ restoredFrom: sourcePath });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:resetApplicationDatabase', async (_event, input: ResetApplicationInput) => {
    try {
      const ctx = ensureDb();
      let result: { nextCtx: DatabaseContext; autoBackupPath: string };
      try {
        result = await resetApplicationDatabase(ctx, currentSessionUser, input);
      } catch (resetErr) {
        dbCtx = null;
        throw resetErr;
      }
      dbCtx = result.nextCtx;
      currentSessionUser = null;
      return ok({ autoBackupPath: result.autoBackupPath });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:setNativeTheme', async (_event, theme: 'light' | 'dark') => {
    nativeTheme.themeSource = theme === 'dark' ? 'dark' : 'light';
    return ok(null);
  });

  // Diskon & Voucher
  ipcMain.handle('pos:listVouchers', () => {
    try {
      const { db } = ensureDb();
      return ok(listVouchers(db, currentSessionUser));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:createVoucher', (_event, input: VoucherCreateInput) => {
    try {
      const { db } = ensureDb();
      return ok(createVoucher(db, currentSessionUser, input));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:updateVoucher', (_event, input: VoucherUpdateInput) => {
    try {
      const { db } = ensureDb();
      return ok(updateVoucher(db, currentSessionUser, input));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:toggleVoucherActive', (_event, voucherId: number, isActive: boolean) => {
    try {
      const { db } = ensureDb();
      return ok(toggleVoucherActive(db, currentSessionUser, voucherId, isActive));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:deleteVoucher', (_event, voucherId: number) => {
    try {
      const { db } = ensureDb();
      deleteVoucher(db, currentSessionUser, voucherId);
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:validateVoucherCode', (_event, code: string, subtotal: number) => {
    try {
      const { db } = ensureDb();
      return ok(validateVoucherCode(db, currentSessionUser, code, subtotal));
    } catch (err) {
      return fail(err);
    }
  });

  // Manajemen Supplier & Pembanding Harga (OWNER)
  ipcMain.handle('pos:listSuppliers', () => {
    try {
      const { db } = ensureDb();
      return ok(listSuppliers(db, currentSessionUser));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:createSupplier', (_event, input: SupplierCreateInput) => {
    try {
      const { db } = ensureDb();
      return ok(createSupplier(db, currentSessionUser, input));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:updateSupplier', (_event, input: SupplierUpdateInput) => {
    try {
      const { db } = ensureDb();
      return ok(updateSupplier(db, currentSessionUser, input));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:toggleSupplierActive', (_event, supplierId: number, isActive: boolean) => {
    try {
      const { db } = ensureDb();
      return ok(toggleSupplierActive(db, currentSessionUser, supplierId, isActive));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:deleteSupplier', (_event, supplierId: number) => {
    try {
      const { db } = ensureDb();
      deleteSupplier(db, currentSessionUser, supplierId);
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:upsertSupplierPrice', (_event, input: SupplierPriceUpsertInput) => {
    try {
      const { db } = ensureDb();
      return ok(upsertSupplierPrice(db, currentSessionUser, input));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:deleteSupplierPrice', (_event, priceId: number) => {
    try {
      const { db } = ensureDb();
      deleteSupplierPrice(db, currentSessionUser, priceId);
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('pos:getProductSupplierComparison', (_event, productId?: number | null) => {
    try {
      const { db } = ensureDb();
      return ok(getProductSupplierComparison(db, currentSessionUser, productId));
    } catch (err) {
      return fail(err);
    }
  });
}

function resolveAppIcon(): Electron.NativeImage | undefined {
  const candidates = [
    path.join(process.resourcesPath, 'icon.ico'),
    path.join(process.resourcesPath, 'icon.png'),
    path.join(__dirname, '../../build/icon.ico'),
    path.join(__dirname, '../../build/icon.png')
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      const img = nativeImage.createFromPath(candidate);
      if (!img.isEmpty()) return img;
    }
  }
  return undefined;
}

function createMainWindow(): void {
  const appIcon = resolveAppIcon();
  const mainWindow = new BrowserWindow({
    width: 1366,
    height: 768,
    minWidth: 1024,
    minHeight: 680,
    title: 'Ranum Pos',
    icon: appIcon,
    backgroundColor: '#FEF6EB',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }
}

app.setAppUserModelId('com.ranumpos.desktop');

app.whenReady().then(() => {
  ensureDb();
  registerIpcHandlers();
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('before-quit', () => {
  if (dbCtx) {
    try {
      dbCtx.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      dbCtx.db.close();
    } catch {
      // ignore close error on shutdown
    }
    dbCtx = null;
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
