import { describe, expect, it } from 'vitest';
import { initDatabase } from '../electron/db/connection';
import { listActivityLogs, logActivity } from '../electron/services/audit.service';
import {
  createUser,
  getBootstrapInfo,
  hashPassword,
  loginUser,
  logoutUser,
  setupFirstOwner,
  toggleUserActive,
  verifyPassword
} from '../electron/services/auth.service';
import { ForbiddenError, listProductsForRole } from '../electron/services/rbac.service';
import { formatRupiah } from '../src/lib/format';
import { canAccessRoute, filterPublicProduct, requireOwner } from '../src/lib/rbac';
import type { OwnerProduct } from '../src/types/pos';

describe('Fase 1 — Database Schema, Seed, Auth Argon2, RBAC 3 Lapis & Audit Log', () => {
  it('menginisialisasi 15 tabel, 24 index, dan kondisi awal bersih 0 kategori & 0 produk secara default', () => {
    const { db } = initDatabase(':memory:');

    const tables = db
      .prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`)
      .all() as { name: string }[];
    const tableNames = tables.map((t) => t.name).sort();
    expect(tableNames).toEqual([
      'activity_logs',
      'categories',
      'expense_categories',
      'expenses',
      'products',
      'stock_batches',
      'stock_logs',
      'store_settings',
      'supplier_prices',
      'suppliers',
      'transaction_item_batches',
      'transaction_items',
      'transactions',
      'users',
      'vouchers'
    ]);

    const indexes = db
      .prepare(`SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_%'`)
      .all() as { name: string }[];
    expect(indexes.length).toBe(24);

    const catCount = (db.prepare(`SELECT COUNT(*) AS c FROM categories`).get() as { c: number }).c;
    const prodCount = (db.prepare(`SELECT COUNT(*) AS c FROM products`).get() as { c: number }).c;
    const expCatCount = (
      db.prepare(`SELECT COUNT(*) AS c FROM expense_categories`).get() as { c: number }
    ).c;
    const boot = getBootstrapInfo(db, ':memory:');

    // Instalasi baru bersih total: 0 kategori, 0 produk, 0 kategori biaya
    expect(catCount).toBe(0);
    expect(prodCount).toBe(0);
    expect(expCatCount).toBe(0);
    expect(boot.needsOwnerSetup).toBe(true);
    expect(boot.storeSettings.paper_width).toBe('58mm');
    expect(boot.storeSettings.barcode_scanner_enabled).toBe(0);
    expect(boot.storeSettings.allow_cashier_discount).toBe(0);
    expect(boot.storeSettings.allow_cashier_price_edit).toBe(1);

    db.close();

    // Seed data contoh opsional tetap berjalan idempoten bila diaktifkan eksplisit
    const sample = initDatabase(':memory:', { seedCategories: true, seedProducts: true });
    expect(
      (sample.db.prepare(`SELECT COUNT(*) AS c FROM categories`).get() as { c: number }).c
    ).toBe(4);
    expect(
      (sample.db.prepare(`SELECT COUNT(*) AS c FROM products`).get() as { c: number }).c
    ).toBe(8);
    sample.db.close();
  });

  it('melakukan hashing & verifikasi password dengan Argon2 (bukan plain text)', async () => {
    const hashed = await hashPassword('123456');
    expect(hashed).not.toContain('123456');
    expect(hashed.startsWith('$argon2')).toBe(true);
    expect(await verifyPassword(hashed, '123456')).toBe(true);
    expect(await verifyPassword(hashed, 'salah')).toBe(false);
  });

  it('menjalankan onboarding OWNER, buat akun CASHIER, login/logout, dan mencatat activity_logs', async () => {
    const { db } = initDatabase(':memory:');

    const owner = await setupFirstOwner(db, {
      storeName: 'Toko Ranum Sejahtera',
      fullName: 'Budi Pemilik',
      username: 'owner1',
      password: 'password123'
    });
    expect(owner.role).toBe('OWNER');

    // Setup ulang harus ditolak
    await expect(
      setupFirstOwner(db, {
        storeName: 'Toko Lain',
        fullName: 'Hacker',
        username: 'owner2',
        password: 'password123'
      })
    ).rejects.toThrow();

    // Tambah akun kasir oleh OWNER
    const cashier = await createUser(db, owner, {
      fullName: 'Rina Kasir',
      username: 'kasir1',
      password: 'pin1234',
      role: 'CASHIER'
    });
    expect(cashier.role).toBe('CASHIER');

    // Login salah mencatat LOGIN_FAILED
    await expect(loginUser(db, { username: 'kasir1', password: 'wrong' })).rejects.toThrow();

    // Login benar mencatat LOGIN
    const loggedInCashier = await loginUser(db, { username: 'kasir1', password: 'pin1234' });
    expect(loggedInCashier.id).toBe(cashier.id);

    // Logout mencatat LOGOUT
    logoutUser(db, loggedInCashier);

    // Nonaktifkan kasir -> tidak boleh bisa login lagi
    toggleUserActive(db, owner, cashier.id, false);
    await expect(loginUser(db, { username: 'kasir1', password: 'pin1234' })).rejects.toThrow();

    // Periksa catatan audit log
    const logs = listActivityLogs(db, owner, 50);
    const actionTypes = logs.map((l) => l.action_type);
    expect(actionTypes).toContain('USER_CREATE');
    expect(actionTypes).toContain('LOGIN');
    expect(actionTypes).toContain('LOGIN_FAILED');
    expect(actionTypes).toContain('LOGOUT');
    expect(actionTypes).toContain('USER_DEACTIVATE');

    db.close();
  });

  it('menegakkan RBAC 3 lapis dan mengisolasi cost_price & margin_value dari CASHIER', async () => {
    const { db } = initDatabase(':memory:', { seedCategories: true, seedProducts: true });

    const owner = await setupFirstOwner(db, {
      storeName: 'Ranum ATK',
      fullName: 'Pemilik',
      username: 'pemilik',
      password: 'secret123'
    });
    const cashier = await createUser(db, owner, {
      fullName: 'Kasir A',
      username: 'kasira',
      password: 'pin1234',
      role: 'CASHIER'
    });

    // Lapis 1 & 2: Route access
    expect(canAccessRoute('OWNER', 'products')).toBe(true);
    expect(canAccessRoute('OWNER', 'finance')).toBe(true);
    expect(canAccessRoute('OWNER', 'audit-logs')).toBe(true);
    expect(canAccessRoute('OWNER', 'settings')).toBe(true);

    expect(canAccessRoute('CASHIER', 'cashier')).toBe(true);
    expect(canAccessRoute('CASHIER', 'history')).toBe(true);
    expect(canAccessRoute('CASHIER', 'products')).toBe(false);
    expect(canAccessRoute('CASHIER', 'finance')).toBe(false);
    expect(canAccessRoute('CASHIER', 'audit-logs')).toBe(false);
    expect(canAccessRoute('CASHIER', 'settings')).toBe(false);

    // Lapis 3: Service guard
    expect(() => requireOwner(cashier)).toThrow();
    expect(() => listActivityLogs(db, cashier, 10)).toThrow(ForbiddenError);
    await expect(
      createUser(db, cashier, {
        fullName: 'Ilegal',
        username: 'ilegal',
        password: '1234',
        role: 'CASHIER'
      })
    ).rejects.toThrow(ForbiddenError);

    // Isolasi data rahasia produk pada query SQLite
    const ownerProducts = listProductsForRole(db, owner) as OwnerProduct[];
    const cashierProducts = listProductsForRole(db, cashier);
    expect(ownerProducts.length).toBe(8);
    expect(cashierProducts.length).toBe(8);
    expect('cost_price' in ownerProducts[0]).toBe(true);
    expect('margin_value' in ownerProducts[0]).toBe(true);
    expect('cost_price' in cashierProducts[0]).toBe(false);
    expect('margin_value' in cashierProducts[0]).toBe(false);

    const sanitized = filterPublicProduct(ownerProducts[0]);
    expect('cost_price' in sanitized).toBe(false);
    expect('margin_value' in sanitized).toBe(false);

    db.close();
  });

  it('menjamin activity_logs bersifat append-only (UPDATE & DELETE ditolak oleh SQLite)', () => {
    const { db } = initDatabase(':memory:');
    logActivity(db, {
      userName: 'Sistem',
      userRole: 'SYSTEM',
      actionType: 'UNAUTHORIZED_ACCESS',
      entityType: 'route',
      entityId: '/finance',
      summary: 'Uji coba akses tidak sah'
    });

    expect(() => {
      db.prepare(`DELETE FROM activity_logs`).run();
    }).toThrow(/append-only/);

    expect(() => {
      db.prepare(`UPDATE activity_logs SET summary = 'diubah' WHERE id = 1`).run();
    }).toThrow(/append-only/);

    db.close();
  });

  it('memformat Rupiah berbasis integer dengan presisi', () => {
    expect(formatRupiah(0)).toBe('Rp0');
    expect(formatRupiah(500)).toBe('Rp500');
    expect(formatRupiah(12500)).toBe('Rp12.500');
    expect(formatRupiah(1500000)).toBe('Rp1.500.000');
    expect(formatRupiah(-2500)).toBe('-Rp2.500');
  });
});
