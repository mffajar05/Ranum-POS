import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { initDatabase } from '../electron/db/connection';
import { listActivityLogs } from '../electron/services/audit.service';
import {
  createUser,
  loginUser,
  resetUserPassword,
  setupFirstOwner
} from '../electron/services/auth.service';
import {
  backupDatabase,
  formatBackupFilename,
  resetApplicationDatabase,
  restoreDatabase,
  validateBackupDatabase
} from '../electron/services/backup.service';
import {
  createCategory,
  deleteCategory,
  updateCategory
} from '../electron/services/category.service';
import { prepareTestReceiptForPrint } from '../electron/services/printer.service';
import { toggleProductActive, updateProduct } from '../electron/services/product.service';
import { ForbiddenError } from '../electron/services/rbac.service';
import {
  updateCategoryDefaults,
  updateStoreSettings
} from '../electron/services/settings.service';
import { checkoutTransaction } from '../electron/services/transaction.service';

describe('Fase 4 — Pengaturan Lengkap, Reset Password, Backup/Restore, RBAC & Audit Offline', () => {
  it('memperbarui pengaturan toko & margin default per kategori (khusus OWNER) dan mencatat SETTINGS_UPDATE', async () => {
    const { db } = initDatabase(':memory:', { seedCategories: true, seedProducts: true });
    const owner = await setupFirstOwner(db, {
      storeName: 'Toko Lama',
      fullName: 'Pemilik',
      username: 'owner',
      password: 'password123'
    });
    const cashier = await createUser(db, owner, {
      fullName: 'Kasir 1',
      username: 'kasir1',
      password: 'pin1234',
      role: 'CASHIER'
    });

    // CASHIER diblokir mengubah pengaturan toko & margin default
    expect(() =>
      updateStoreSettings(db, cashier, {
        store_name: 'Hacked',
        store_address: '',
        store_phone: '',
        receipt_footer: '',
        paper_width: '80mm',
        printer_name: '',
        price_rounding_step: 500,
        allow_cashier_discount: true,
        barcode_scanner_enabled: true,
        barcode_beep_enabled: true
      })
    ).toThrow(ForbiddenError);

    // OWNER mengubah pengaturan toko
    const updated = updateStoreSettings(db, owner, {
      store_name: 'Ranum ATK & Print Cabang Utama',
      store_address: 'Jl. Diponegoro No. 5',
      store_phone: '08123456789',
      receipt_footer: 'Terima kasih sudah mampir!',
      paper_width: '80mm',
      printer_name: 'EPSON TM-T82',
      price_rounding_step: 500,
      allow_cashier_discount: true,
      barcode_scanner_enabled: true,
      barcode_beep_enabled: false
    });
    expect(updated.store_name).toBe('Ranum ATK & Print Cabang Utama');
    expect(updated.paper_width).toBe('80mm');
    expect(updated.price_rounding_step).toBe(500);
    expect(updated.allow_cashier_discount).toBe(1);
    expect(updated.barcode_scanner_enabled).toBe(1);
    expect(updated.barcode_beep_enabled).toBe(0);

    // OWNER mengubah margin default kategori Produk Fisik -> 30%
    const phys = db.prepare(`SELECT id FROM categories WHERE slug = 'produk-fisik'`).get() as {
      id: number;
    };
    expect(() =>
      updateCategoryDefaults(db, cashier, [
        { id: phys.id, default_margin_type: 'PERCENT', default_margin_value: 30 }
      ])
    ).toThrow(ForbiddenError);

    const cats = updateCategoryDefaults(db, owner, [
      { id: phys.id, default_margin_type: 'PERCENT', default_margin_value: 30 }
    ]);
    const physUpdated = cats.find((c) => c.id === phys.id)!;
    expect(physUpdated.default_margin_type).toBe('PERCENT');
    expect(physUpdated.default_margin_value).toBe(30);

    const logs = listActivityLogs(db, owner, { actionType: 'SETTINGS_UPDATE' });
    expect(logs.length).toBe(2);

    db.close();
  });

  it('mereset PIN/Password akun dengan Argon2 (khusus OWNER) dan menolak password lama', async () => {
    const { db } = initDatabase(':memory:');
    const owner = await setupFirstOwner(db, {
      storeName: 'Ranum Pos',
      fullName: 'Pemilik',
      username: 'owner',
      password: 'password123'
    });
    const cashier = await createUser(db, owner, {
      fullName: 'Kasir A',
      username: 'kasira',
      password: 'oldpin',
      role: 'CASHIER'
    });

    await expect(resetUserPassword(db, cashier, owner.id, '9999')).rejects.toThrow(ForbiddenError);

    await resetUserPassword(db, owner, cashier.id, 'newpin99');
    await expect(loginUser(db, { username: 'kasira', password: 'oldpin' })).rejects.toThrow();
    const okUser = await loginUser(db, { username: 'kasira', password: 'newpin99' });
    expect(okUser.id).toBe(cashier.id);

    const logs = listActivityLogs(db, owner, { actionType: 'USER_UPDATE' });
    expect(logs.length).toBe(1);

    db.close();
  });

  it('menjalankan Backup (VACUUM INTO), validasi skema, dan Restore database end-to-end', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ranum-pos-backup-test-'));
    try {
      const activeDbPath = path.join(tmpDir, 'pos.db');
      const backupFilePath = path.join(tmpDir, formatBackupFilename());
      const invalidFilePath = path.join(tmpDir, 'not_a_db.db');
      fs.writeFileSync(invalidFilePath, 'bukan file sqlite', 'utf8');

      let ctx = initDatabase(activeDbPath);
      const owner = await setupFirstOwner(ctx.db, {
        storeName: 'Toko Asli Sebelum Restore',
        fullName: 'Pemilik Asli',
        username: 'owner',
        password: 'password123'
      });
      const cashier = await createUser(ctx.db, owner, {
        fullName: 'Kasir Backup',
        username: 'kasirbak',
        password: 'pin1234',
        role: 'CASHIER'
      });

      // CASHIER tidak boleh backup/restore
      expect(() => backupDatabase(ctx.db, cashier, backupFilePath)).toThrow(ForbiddenError);

      // OWNER membuat backup
      const res = backupDatabase(ctx.db, owner, backupFilePath);
      expect(fs.existsSync(res.filePath)).toBe(true);

      // Validasi menolak file rusak/bukan DB dan meloloskan file backup valid
      expect(() => validateBackupDatabase(invalidFilePath)).toThrow();
      expect(() => validateBackupDatabase(backupFilePath)).not.toThrow();

      // Ubah nama toko pada DB aktif setelah backup dibuat
      updateStoreSettings(ctx.db, owner, {
        store_name: 'Toko Diubah Sementara',
        store_address: '',
        store_phone: '',
        receipt_footer: 'Footer',
        paper_width: '58mm',
        printer_name: '',
        price_rounding_step: 100,
        allow_cashier_discount: false,
        barcode_scanner_enabled: false,
        barcode_beep_enabled: true
      });

      // Restore dari backup -> nama toko kembali ke 'Toko Asli Sebelum Restore' + tercatat DB_RESTORE
      ctx = restoreDatabase(ctx, owner, backupFilePath);
      const restoredStore = ctx.db
        .prepare(`SELECT store_name FROM store_settings WHERE id = 1`)
        .get() as { store_name: string };
      expect(restoredStore.store_name).toBe('Toko Asli Sebelum Restore');

      const restoreLogs = listActivityLogs(ctx.db, owner, { actionType: 'DB_RESTORE' });
      expect(restoreLogs.length).toBe(1);

      ctx.db.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('Audit Offline 100%: nol referensi URL eksternal / CDN di index.html dan seluruh kode sumber src/', () => {
    const projectRoot = path.resolve(__dirname, '..');
    const filesToCheck: string[] = [path.join(projectRoot, 'index.html')];

    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx|css|html)$/.test(entry.name)) filesToCheck.push(full);
      }
    };
    walk(path.join(projectRoot, 'src'));

    const externalUrlPattern = /https?:\/\//i;
    const violations: string[] = [];
    for (const filePath of filesToCheck) {
      const content = fs.readFileSync(filePath, 'utf8');
      if (externalUrlPattern.test(content)) {
        violations.push(path.relative(projectRoot, filePath));
      }
    }

    expect(violations).toEqual([]);
  });

  it('menjalankan CRUD Kategori Produk (khusus OWNER), mencegah hapus kategori yang masih dipakai produk, dan mencatat audit log', async () => {
    const { db } = initDatabase(':memory:', { seedCategories: true, seedProducts: true });
    const owner = await setupFirstOwner(db, {
      storeName: 'Ranum Pos',
      fullName: 'Pemilik',
      username: 'owner',
      password: 'password123'
    });
    const cashier = await createUser(db, owner, {
      fullName: 'Kasir 1',
      username: 'kasir1',
      password: 'password123',
      role: 'CASHIER'
    });

    // CASHIER diblokir membuat kategori
    expect(() =>
      createCategory(db, cashier, {
        name: 'Aksesoris',
        defaultItemType: 'PHYSICAL',
        defaultMarginType: 'PERCENT',
        defaultMarginValue: 20
      })
    ).toThrow(ForbiddenError);

    // OWNER menambah kategori baru
    const created = createCategory(db, owner, {
      name: 'Aksesoris HP',
      defaultItemType: 'PHYSICAL',
      defaultMarginType: 'PERCENT',
      defaultMarginValue: 30,
      sortOrder: 6
    });
    expect(created.name).toBe('Aksesoris HP');
    expect(created.slug).toBe('aksesoris-hp');
    expect(created.product_count).toBe(0);

    // OWNER mengubah nama & margin kategori
    const updated = updateCategory(db, owner, {
      id: created.id,
      name: 'Aksesoris Gadget',
      defaultItemType: 'PHYSICAL',
      defaultMarginType: 'FIXED',
      defaultMarginValue: 5000,
      sortOrder: 2
    });
    expect(updated.name).toBe('Aksesoris Gadget');
    expect(updated.slug).toBe('aksesoris-gadget');
    expect(updated.default_margin_value).toBe(5000);

    // Kategori Produk Fisik yang masih dipakai produk seed tidak boleh dihapus
    const phys = db.prepare(`SELECT id FROM categories WHERE slug = 'produk-fisik'`).get() as {
      id: number;
    };
    expect(() => deleteCategory(db, owner, phys.id)).toThrow(/masih digunakan/);

    // Kategori kosong boleh dihapus
    deleteCategory(db, owner, created.id);
    const afterDelete = db.prepare(`SELECT id FROM categories WHERE id = ?`).get(created.id);
    expect(afterDelete).toBeUndefined();

    // Audit log mencatat CATEGORY_CREATE, CATEGORY_UPDATE, CATEGORY_DELETE
    const logs = listActivityLogs(db, owner, { limit: 20 });
    const actions = logs.map((l) => l.action_type);
    expect(actions).toContain('CATEGORY_CREATE');
    expect(actions).toContain('CATEGORY_UPDATE');
    expect(actions).toContain('CATEGORY_DELETE');

    db.close();
  });

  it('regresi bug: menolak checkout produk nonaktif, menolak kategori invalid saat update, tes cetak printer, dan restore lintas laptop tanpa FK error', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ranum-pos-reg-test-'));
    try {
      const dbPath = path.join(tmpDir, 'pos.db');
      const backupPath = path.join(tmpDir, 'backup_other_laptop.db');

      // 1. Buat DB laptop sumber (hanya punya 1 user id=1 + sample data untuk uji produk)
      let ctx = initDatabase(dbPath, { seedCategories: true, seedProducts: true });
      const owner1 = await setupFirstOwner(ctx.db, {
        storeName: 'Laptop Lama',
        fullName: 'Pemilik Lama',
        username: 'owner1',
        password: 'password123'
      });
      backupDatabase(ctx.db, owner1, backupPath);

      // 2. Uji produk nonaktif ditolak saat checkout & kategori tidak ada ditolak saat updateProduct
      const prod = ctx.db
        .prepare(`SELECT id, name, category_id, sell_price FROM products WHERE sku = 'PRD-FSK-001'`)
        .get() as { id: number; name: string; category_id: number; sell_price: number };
      toggleProductActive(ctx.db, owner1, prod.id, false);

      expect(() =>
        checkoutTransaction(ctx.db, owner1, {
          items: [
            {
              productId: prod.id,
              itemName: prod.name,
              categoryName: 'Produk Fisik',
              itemType: 'PHYSICAL',
              qty: 1,
              unitPrice: prod.sell_price
            }
          ],
          paymentMethod: 'CASH',
          discountAmount: 0,
          paidAmount: 20000
        })
      ).toThrow(/dinonaktifkan/);

      expect(() =>
        updateProduct(ctx.db, owner1, {
          id: prod.id,
          sku: 'PRD-FSK-001',
          name: prod.name,
          categoryId: 999999,
          itemType: 'PHYSICAL',
          unit: 'pcs',
          costPrice: 10000,
          marginType: 'MANUAL',
          marginValue: 0,
          sellPrice: 15000,
          trackStock: true,
          minStock: 5
        })
      ).toThrow(/Kategori yang dipilih tidak ditemukan/);

      // 3. Tes cetak struk khusus OWNER
      const cashier = await createUser(ctx.db, owner1, {
        fullName: 'Kasir Uji',
        username: 'kasiruji',
        password: 'password123',
        role: 'CASHIER'
      });
      expect(() => prepareTestReceiptForPrint(ctx.db, cashier)).toThrow(ForbiddenError);
      const testReceipt = prepareTestReceiptForPrint(ctx.db, owner1);
      expect(testReceipt.html).toContain('TES-CETAK-0001');

      // 4. Simulasi restore lintas laptop oleh OWNER dengan user_id berbeda (id=99 tidak ada di backup)
      const otherLaptopOwner = { ...owner1, id: 99, full_name: 'Pemilik Laptop Baru' };
      ctx = restoreDatabase(ctx, otherLaptopOwner, backupPath);
      const restoreLog = ctx.db
        .prepare(`SELECT user_id, user_name FROM activity_logs WHERE action_type = 'DB_RESTORE' ORDER BY id DESC LIMIT 1`)
        .get() as { user_id: number | null; user_name: string };
      expect(restoreLog.user_id).toBeNull();
      expect(restoreLog.user_name).toBe('Pemilik Laptop Baru');

      ctx.db.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('menjalankan Reset Menyeluruh (khusus OWNER + wajib password benar + auto-backup + opsi 0 produk / produk contoh)', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ranum-pos-reset-test-'));
    let ctx: ReturnType<typeof initDatabase> | null = null;
    try {
      const dbPath = path.join(tmpDir, 'pos.db');
      ctx = initDatabase(dbPath);
      const owner = await setupFirstOwner(ctx.db, {
        storeName: 'Toko Uji Reset',
        fullName: 'Pemilik Utama',
        username: 'owner',
        password: 'password123'
      });
      const cashier = await createUser(ctx.db, owner, {
        fullName: 'Kasir Uji',
        username: 'kasir1',
        password: 'password123',
        role: 'CASHIER'
      });

      // CASHIER diblokir melakukan reset
      await expect(
        resetApplicationDatabase(ctx, cashier, {
          password: 'password123',
          includeSampleProducts: false
        })
      ).rejects.toThrow(ForbiddenError);

      // Password OWNER salah -> ditolak
      await expect(
        resetApplicationDatabase(ctx, owner, {
          password: 'password-salah',
          includeSampleProducts: false
        })
      ).rejects.toThrow(/Password Pemilik salah/);

      // 1. Reset Kosong Total (0 kategori & 0 produk)
      const reset1 = await resetApplicationDatabase(ctx, owner, {
        password: 'password123',
        includeSampleProducts: false
      });
      ctx = reset1.nextCtx;
      expect(fs.existsSync(reset1.autoBackupPath)).toBe(true);
      expect((ctx.db.prepare(`SELECT COUNT(*) AS c FROM users`).get() as { c: number }).c).toBe(0);
      expect((ctx.db.prepare(`SELECT COUNT(*) AS c FROM products`).get() as { c: number }).c).toBe(0);
      expect((ctx.db.prepare(`SELECT COUNT(*) AS c FROM categories`).get() as { c: number }).c).toBe(0);
      const resetLog = ctx.db
        .prepare(`SELECT action_type FROM activity_logs ORDER BY id DESC LIMIT 1`)
        .get() as { action_type: string };
      expect(resetLog.action_type).toBe('DB_RESET');

      // 2. Buat owner lagi, buat 1 kategori lalu hapus kembali sampai 0 kategori, lalu reset dengan data contoh
      const owner2 = await setupFirstOwner(ctx.db, {
        storeName: 'Toko Baru',
        fullName: 'Pemilik 2',
        username: 'owner2',
        password: 'password456'
      });
      const firstCat = createCategory(ctx.db, owner2, {
        name: 'Elektronik',
        defaultItemType: 'PHYSICAL',
        defaultMarginType: 'PERCENT',
        defaultMarginValue: 20
      });
      deleteCategory(ctx.db, owner2, firstCat.id);
      expect((ctx.db.prepare(`SELECT COUNT(*) AS c FROM categories`).get() as { c: number }).c).toBe(0);

      const reset2 = await resetApplicationDatabase(ctx, owner2, {
        password: 'password456',
        includeSampleProducts: true
      });
      ctx = reset2.nextCtx;
      expect((ctx.db.prepare(`SELECT COUNT(*) AS c FROM categories`).get() as { c: number }).c).toBe(4);
      expect((ctx.db.prepare(`SELECT COUNT(*) AS c FROM products`).get() as { c: number }).c).toBe(8);
    } finally {
      try {
        ctx?.db.close();
      } catch {
        // already closed
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
