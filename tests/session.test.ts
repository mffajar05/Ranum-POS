import { describe, expect, it } from 'vitest';
import { initDatabase } from '../electron/db/connection';
import {
  createUser,
  getStoreSettings,
  loginUser,
  logoutUser,
  resetUserPassword,
  restoreRememberedSession,
  setupFirstOwner,
  toggleUserActive
} from '../electron/services/auth.service';
import { updateStoreSettings } from '../electron/services/settings.service';

describe('Opsi Tetap Masuk (Remember Session)', () => {
  it('menyimpan sesi otomatis saat login dengan rememberMe=true dan membersihkannya saat logout atau rememberMe=false', async () => {
    const { db } = initDatabase(':memory:');
    const owner = await setupFirstOwner(db, {
      storeName: 'Toko Sesi',
      fullName: 'Pemilik Toko',
      username: 'owner',
      password: 'password123',
      rememberMe: true
    });

    // Setelah onboarding dengan rememberMe=true, tutup & buka ulang langsung memulihkan sesi owner
    expect(restoreRememberedSession(db)?.id).toBe(owner.id);

    // Logout -> sesi tersimpan dibersihkan
    logoutUser(db, owner);
    expect(restoreRememberedSession(db)).toBeNull();

    // Login dengan rememberMe=false -> tidak tersimpan saat tutup aplikasi
    await loginUser(db, { username: 'owner', password: 'password123', rememberMe: false });
    expect(restoreRememberedSession(db)).toBeNull();

    // Login dengan rememberMe=true -> tersimpan kembali
    await loginUser(db, { username: 'owner', password: 'password123', rememberMe: true });
    expect(restoreRememberedSession(db)?.username).toBe('owner');

    db.close();
  });

  it('menghanguskan sesi tersimpan saat akun dinonaktifkan, password direset, atau kebijakan allow_remember_login dimatikan', async () => {
    const { db } = initDatabase(':memory:');
    const owner = await setupFirstOwner(db, {
      storeName: 'Toko Sesi 2',
      fullName: 'Pemilik',
      username: 'owner',
      password: 'password123'
    });
    const cashier = await createUser(db, owner, {
      fullName: 'Kasir Shift 1',
      username: 'kasir1',
      password: 'password123',
      role: 'CASHIER'
    });

    // Kasir login dengan rememberMe=true
    await loginUser(db, { username: 'kasir1', password: 'password123', rememberMe: true });
    expect(restoreRememberedSession(db)?.id).toBe(cashier.id);

    // Pemilik menonaktifkan kasir -> sesi tersimpan langsung hangus
    toggleUserActive(db, owner, cashier.id, false);
    expect(restoreRememberedSession(db)).toBeNull();

    // Aktifkan lagi, login kasir lagi, lalu reset password -> sesi tersimpan hangus
    toggleUserActive(db, owner, cashier.id, true);
    await loginUser(db, { username: 'kasir1', password: 'password123', rememberMe: true });
    expect(restoreRememberedSession(db)?.id).toBe(cashier.id);

    await resetUserPassword(db, owner, cashier.id, 'newpass456');
    expect(restoreRememberedSession(db)).toBeNull();

    // Login lagi dengan password baru, lalu Pemilik mematikan kebijakan allow_remember_login
    await loginUser(db, { username: 'kasir1', password: 'newpass456', rememberMe: true });
    expect(restoreRememberedSession(db)?.id).toBe(cashier.id);

    const cur = getStoreSettings(db);
    updateStoreSettings(db, owner, {
      store_name: cur.store_name,
      store_address: cur.store_address,
      store_phone: cur.store_phone,
      receipt_footer: cur.receipt_footer,
      paper_width: cur.paper_width,
      printer_name: cur.printer_name,
      price_rounding_step: cur.price_rounding_step,
      allow_cashier_discount: cur.allow_cashier_discount === 1,
      barcode_scanner_enabled: cur.barcode_scanner_enabled === 1,
      barcode_beep_enabled: cur.barcode_beep_enabled === 1,
      allow_remember_login: false
    });

    expect(restoreRememberedSession(db)).toBeNull();

    // Meski login mengirim rememberMe=true, jika kebijakan dimatikan tetap tidak disimpan
    await loginUser(db, { username: 'owner', password: 'password123', rememberMe: true });
    expect(restoreRememberedSession(db)).toBeNull();

    db.close();
  });
});
