import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Barcode,
  Database,
  Download,
  KeyRound,
  Printer,
  RotateCcw,
  Save,
  ShieldCheck,
  Store,
  Upload,
  UserPlus,
  Users,
  X
} from 'lucide-react';
import type { PriceRoundingStep, SystemPrinterInfo, UserPublic } from '@/types/pos';
import { getPosApi, unwrapResult } from '@/lib/ipc';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { useAuthStore } from '@/store/useAuthStore';
import { useCartStore } from '@/store/useCartStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useToastStore } from '@/store/useToastStore';

type SettingsSubTab = 'store' | 'policy' | 'users' | 'backup';

export function SettingsPage() {
  const navigate = useNavigate();
  const currentUser = useAuthStore((s) => s.currentUser);
  const bootstrap = useAuthStore((s) => s.bootstrap);
  const initApp = useAuthStore((s) => s.initApp);
  const refreshBootstrap = useAuthStore((s) => s.refreshBootstrap);
  const clearCart = useCartStore((s) => s.clearCart);
  const settings = useSettingsStore((s) => s.settings);
  const setSettings = useSettingsStore((s) => s.setSettings);
  const showToast = useToastStore((s) => s.showToast);

  const [subTab, setSubTab] = useState<SettingsSubTab>('store');

  // Form Pengaturan Toko, Kebijakan & Scanner
  const [storeName, setStoreName] = useState(settings?.store_name ?? 'Nama Toko Anda');
  const [storeAddress, setStoreAddress] = useState(settings?.store_address ?? '');
  const [storePhone, setStorePhone] = useState(settings?.store_phone ?? '');
  const [receiptFooter, setReceiptFooter] = useState(
    settings?.receipt_footer ?? 'Terima kasih telah berbelanja!'
  );
  const [paperWidth, setPaperWidth] = useState<'58mm' | '80mm'>(settings?.paper_width ?? '58mm');
  const [printerName, setPrinterName] = useState(settings?.printer_name ?? '');
  const [roundingStep, setRoundingStep] = useState<PriceRoundingStep>(
    settings?.price_rounding_step ?? 100
  );
  const [allowCashierDiscount, setAllowCashierDiscount] = useState(
    settings?.allow_cashier_discount === 1
  );
  const [barcodeScannerEnabled, setBarcodeScannerEnabled] = useState(
    settings?.barcode_scanner_enabled === 1
  );
  const [barcodeBeepEnabled, setBarcodeBeepEnabled] = useState(
    settings?.barcode_beep_enabled !== 0
  );

  const [printers, setPrinters] = useState<SystemPrinterInfo[]>([]);
  const [savingSettings, setSavingSettings] = useState(false);
  const [testingPrint, setTestingPrint] = useState(false);

  // Dialog konfirmasi perubahan pengaturan & akun
  const [confirmSaveSettingsOpen, setConfirmSaveSettingsOpen] = useState(false);
  const [toggleUserTarget, setToggleUserTarget] = useState<UserPublic | null>(null);
  const [togglingUser, setTogglingUser] = useState(false);

  // Manajemen Akun
  const [users, setUsers] = useState<UserPublic[]>([]);
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submittingUser, setSubmittingUser] = useState(false);

  // Modal Reset / Ubah Password
  const [resetTarget, setResetTarget] = useState<UserPublic | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resettingPassword, setResettingPassword] = useState(false);

  // Backup, Restore & Reset Menyeluruh
  const [busyBackup, setBusyBackup] = useState(false);
  const [confirmRestoreModal, setConfirmRestoreModal] = useState(false);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetIncludeSamples, setResetIncludeSamples] = useState(false);
  const [resetPassword, setResetPassword] = useState('');
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resettingApp, setResettingApp] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setStoreName(settings.store_name);
    setStoreAddress(settings.store_address);
    setStorePhone(settings.store_phone);
    setReceiptFooter(settings.receipt_footer);
    setPaperWidth(settings.paper_width);
    setPrinterName(settings.printer_name);
    setRoundingStep(settings.price_rounding_step);
    setAllowCashierDiscount(settings.allow_cashier_discount === 1);
    setBarcodeScannerEnabled(settings.barcode_scanner_enabled === 1);
    setBarcodeBeepEnabled(settings.barcode_beep_enabled !== 0);
  }, [settings]);

  const loadAll = useCallback(async () => {
    try {
      const api = getPosApi();
      const [usersRes, printerRes] = await Promise.all([
        api.listUsers(),
        api.listSystemPrinters()
      ]);
      setUsers(unwrapResult(usersRes));
      if (printerRes.ok && printerRes.data) {
        setPrinters(printerRes.data);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat pengaturan.', 'error');
    }
  }, [showToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleTestPrint = async () => {
    setTestingPrint(true);
    try {
      const res = unwrapResult(await getPosApi().printTestReceipt());
      if (res.printed) {
        showToast('Tes cetak struk berhasil dikirim ke printer.', 'success');
      } else {
        showToast('Tes cetak dibatalkan.', 'info');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menjalankan tes cetak.', 'error');
    } finally {
      setTestingPrint(false);
    }
  };

  const handleConfirmSaveSettings = async () => {
    setSavingSettings(true);
    try {
      const updated = unwrapResult(
        await getPosApi().updateStoreSettings({
          store_name: storeName,
          store_address: storeAddress,
          store_phone: storePhone,
          receipt_footer: receiptFooter,
          paper_width: paperWidth,
          printer_name: printerName,
          price_rounding_step: roundingStep,
          allow_cashier_discount: allowCashierDiscount,
          barcode_scanner_enabled: barcodeScannerEnabled,
          barcode_beep_enabled: barcodeBeepEnabled
        })
      );
      setSettings(updated);
      setConfirmSaveSettingsOpen(false);
      await refreshBootstrap();
      showToast('Pengaturan toko berhasil disimpan.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCreateCashier = async (e: FormEvent) => {
    e.preventDefault();
    setSubmittingUser(true);
    try {
      const created = unwrapResult(
        await getPosApi().createUser({
          fullName,
          username,
          password,
          role: 'CASHIER'
        })
      );
      showToast(`Akun Kasir "${created.full_name}" berhasil ditambahkan.`, 'success');
      setFullName('');
      setUsername('');
      setPassword('');
      await Promise.all([loadAll(), refreshBootstrap()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menambahkan akun kasir.', 'error');
    } finally {
      setSubmittingUser(false);
    }
  };

  const handleConfirmToggleUser = async () => {
    if (!toggleUserTarget) return;
    setTogglingUser(true);
    try {
      const nextActive = toggleUserTarget.is_active !== 1;
      await getPosApi().toggleUserActive(toggleUserTarget.id, nextActive).then(unwrapResult);
      showToast(
        `Akun ${toggleUserTarget.full_name} berhasil ${nextActive ? 'diaktifkan' : 'dinonaktifkan'}.`,
        'info'
      );
      setToggleUserTarget(null);
      await Promise.all([loadAll(), refreshBootstrap()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengubah status akun.', 'error');
    } finally {
      setTogglingUser(false);
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    if (newPassword !== confirmPassword) {
      showToast('Konfirmasi password baru tidak cocok.', 'error');
      return;
    }
    setResettingPassword(true);
    try {
      unwrapResult(await getPosApi().resetUserPassword(resetTarget.id, newPassword));
      showToast(`Password untuk "${resetTarget.full_name}" berhasil diperbarui.`, 'success');
      setResetTarget(null);
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui password.', 'error');
    } finally {
      setResettingPassword(false);
    }
  };

  const handleBackup = async () => {
    setBusyBackup(true);
    try {
      const res = unwrapResult(await getPosApi().backupDatabase());
      if (res) {
        showToast(`Backup database berhasil disimpan ke ${res.filePath}`, 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membuat backup database.', 'error');
    } finally {
      setBusyBackup(false);
    }
  };

  const handleRestore = async () => {
    setBusyBackup(true);
    try {
      const res = unwrapResult(await getPosApi().restoreDatabase());
      setConfirmRestoreModal(false);
      if (res) {
        clearCart();
        showToast(
          'Database berhasil dipulihkan! Silakan login kembali dengan akun dari database baru.',
          'success'
        );
        await initApp();
        navigate('/login', { replace: true });
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memulihkan database.', 'error');
    } finally {
      setBusyBackup(false);
    }
  };

  const handleFactoryReset = async (e: FormEvent) => {
    e.preventDefault();
    if (resetConfirmText.trim().toUpperCase() !== 'RESET') {
      showToast('Ketik kata RESET dengan benar untuk melanjutkan.', 'error');
      return;
    }
    setResettingApp(true);
    try {
      const res = unwrapResult(
        await getPosApi().resetApplicationDatabase({
          password: resetPassword,
          includeSampleProducts: resetIncludeSamples
        })
      );
      clearCart();
      setResetModalOpen(false);
      setResetPassword('');
      setResetConfirmText('');
      showToast(
        `Aplikasi berhasil direset menyeluruh. Backup pengaman tersimpan di ${res.autoBackupPath}`,
        'success'
      );
      await initApp();
      navigate('/login', { replace: true });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal melakukan reset menyeluruh.', 'error');
    } finally {
      setResettingApp(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-brand-navy">Pengaturan</h2>
        <p className="text-sm text-text-muted">
          Khusus Pemilik Toko — kelola profil toko, printer struk, kebijakan kasir, pembulatan harga,
          scanner, akun pengguna, dan backup/restore database lokal.
        </p>
      </div>

      {/* Sub-Tab Navigasi Internal Pengaturan */}
      <div className="flex flex-wrap gap-2 border-b border-border-soft pb-3">
        {(
          [
            { key: 'store', label: 'Profil & Printer', icon: Store },
            { key: 'policy', label: 'Kebijakan & Scanner', icon: ShieldCheck },
            { key: 'users', label: 'Akun Pengguna', icon: Users },
            { key: 'backup', label: 'Backup & Restore', icon: Database }
          ] as const
        ).map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            onClick={() => setSubTab(key)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              subTab === key
                ? 'bg-brand-orange text-white'
                : 'bg-subtle text-text-primary hover:bg-border-soft/70'
            }`}
          >
            <Icon className="h-4 w-4" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* TAB 1: Profil Toko & Printer Struk */}
      {subTab === 'store' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setConfirmSaveSettingsOpen(true);
          }}
          className="card-ranum max-w-2xl space-y-4 p-6"
        >
          <div className="flex items-center gap-2 border-b border-border-soft pb-3">
            <Printer className="h-5 w-5 text-brand-navy" />
            <h3 className="text-base font-bold text-brand-navy">Profil Toko &amp; Printer Struk</h3>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-text-primary">
                Nama Toko *
              </label>
              <input
                type="text"
                required
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                className="input-ranum w-full px-3.5 py-2 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-text-primary">
                Alamat Toko (Tampil di Header Struk)
              </label>
              <input
                type="text"
                value={storeAddress}
                onChange={(e) => setStoreAddress(e.target.value)}
                placeholder="Jl. Merdeka No. 10, Kecamatan..."
                className="input-ranum w-full px-3.5 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-text-primary">
                Nomor HP / WhatsApp
              </label>
              <input
                type="text"
                value={storePhone}
                onChange={(e) => setStorePhone(e.target.value)}
                placeholder="0812-3456-7890"
                className="input-ranum w-full px-3.5 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-text-primary">
                Lebar Kertas Struk
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(['58mm', '80mm'] as const).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setPaperWidth(w)}
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
                      paperWidth === w
                        ? 'border-brand-navy bg-brand-navy text-white'
                        : 'border-border-soft bg-subtle text-text-primary'
                    }`}
                  >
                    Thermal {w}
                  </button>
                ))}
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-text-primary">
                Printer Default Windows (Kosongkan untuk tampilkan dialog cetak)
              </label>
              <select
                value={printerName}
                onChange={(e) => setPrinterName(e.target.value)}
                className="input-ranum w-full px-3 py-2 text-sm"
              >
                <option value="">-- Tampilkan Dialog Pilih Printer Windows --</option>
                {printers.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.displayName} {p.isDefault ? '(Default Windows)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-text-primary">
                Pesan Penutup Struk (Footer)
              </label>
              <input
                type="text"
                value={receiptFooter}
                onChange={(e) => setReceiptFooter(e.target.value)}
                placeholder="Terima kasih telah berbelanja!"
                className="input-ranum w-full px-3.5 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-soft pt-4">
            <button
              type="button"
              disabled={testingPrint}
              onClick={handleTestPrint}
              className="btn-secondary inline-flex items-center gap-2 px-4 py-2.5 text-xs"
            >
              <Printer className="h-4 w-4" />
              <span>{testingPrint ? 'Mencetak...' : 'Tes Cetak Struk'}</span>
            </button>
            <button
              type="submit"
              disabled={savingSettings}
              className="btn-primary inline-flex items-center gap-2 px-5 py-2.5 text-sm"
            >
              <Save className="h-4 w-4" />
              <span>Simpan Profil &amp; Printer</span>
            </button>
          </div>
        </form>
      )}

      {/* TAB 2: Kebijakan Kasir, Pembulatan & Scanner Barcode */}
      {subTab === 'policy' && (
        <div className="card-ranum max-w-2xl space-y-4 p-6">
          <div className="flex items-center gap-2 border-b border-border-soft pb-3">
            <Barcode className="h-5 w-5 text-brand-navy" />
            <h3 className="text-base font-bold text-brand-navy">
              Kebijakan Kasir, Pembulatan &amp; Scanner
            </h3>
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border-soft bg-subtle/50 p-3.5">
            <input
              type="checkbox"
              checked={allowCashierDiscount}
              onChange={(e) => setAllowCashierDiscount(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-brand-orange"
            />
            <div className="text-xs">
              <p className="font-bold text-text-primary">Izinkan Kasir Memberi Diskon Transaksi</p>
              <p className="mt-0.5 text-text-muted">
                Default nonaktif. Jika dimatikan, hanya Pemilik Toko yang dapat mengisi diskon di kasir.
              </p>
            </div>
          </label>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-text-primary">
              Pembulatan Otomatis Harga Jual (Mode Margin %)
            </label>
            <div className="grid grid-cols-3 gap-2">
              {([0, 100, 500] as const).map((step) => (
                <button
                  key={step}
                  type="button"
                  onClick={() => setRoundingStep(step)}
                  className={`rounded-lg border px-2.5 py-2 text-xs font-semibold tabular-nums ${
                    roundingStep === step
                      ? 'border-brand-navy bg-brand-navy text-white'
                      : 'border-border-soft bg-subtle text-text-primary'
                  }`}
                >
                  {step === 0 ? 'Tanpa Bulat' : `Rp${step}`}
                </button>
              ))}
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border-soft bg-subtle/50 p-3.5">
            <input
              type="checkbox"
              checked={barcodeScannerEnabled}
              onChange={(e) => setBarcodeScannerEnabled(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-brand-orange"
            />
            <div className="text-xs">
              <p className="font-bold text-text-primary">
                Aktifkan Scanner Barcode (USB / Bluetooth HID)
              </p>
              <p className="mt-0.5 text-text-muted">
                Default nonaktif (Mode Manual). Dapat juga di-toggle langsung dari layar Kasir.
              </p>
            </div>
          </label>

          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border-soft bg-subtle/50 p-3.5">
            <input
              type="checkbox"
              checked={barcodeBeepEnabled}
              onChange={(e) => setBarcodeBeepEnabled(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-brand-orange"
            />
            <div className="text-xs">
              <p className="font-bold text-text-primary">Bunyi Beep Saat Scan Berhasil</p>
              <p className="mt-0.5 text-text-muted">
                Menggunakan Web Audio API lokal (100% offline tanpa file audio eksternal).
              </p>
            </div>
          </label>

          <div className="flex justify-end border-t border-border-soft pt-4">
            <button
              type="button"
              disabled={savingSettings}
              onClick={() => setConfirmSaveSettingsOpen(true)}
              className="btn-primary inline-flex items-center gap-2 px-5 py-2.5 text-sm"
            >
              <Save className="h-4 w-4" />
              <span>Simpan Kebijakan &amp; Scanner</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 3: Manajemen Akun Pengguna */}
      {subTab === 'users' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="card-ranum h-fit p-5 lg:col-span-5">
            <div className="mb-4 flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-brand-orange" />
              <h3 className="text-base font-bold text-brand-navy">Tambah Akun Kasir</h3>
            </div>
            <form onSubmit={handleCreateCashier} className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-text-primary">
                  Nama Lengkap Kasir
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Contoh: Rina Kartika"
                  className="input-ranum w-full px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-text-primary">
                  Username
                </label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Contoh: kasir1"
                  className="input-ranum w-full px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-text-primary">
                  Password Awal
                </label>
                <PasswordInput
                  required
                  minLength={4}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimal 4 karakter (huruf atau angka)"
                  className="py-2"
                />
              </div>
              <button
                type="submit"
                disabled={submittingUser}
                className="btn-primary w-full py-2.5 text-sm"
              >
                {submittingUser ? 'Menyimpan...' : 'Simpan Akun Kasir'}
              </button>
            </form>
          </div>

          <div className="card-ranum p-5 lg:col-span-7">
            <div className="mb-4 flex items-center gap-2">
              <Users className="h-5 w-5 text-brand-navy" />
              <h3 className="text-base font-bold text-brand-navy">Daftar Akun Pengguna</h3>
            </div>
            <div className="divide-y divide-border-soft">
              {users.map((u) => (
                <div key={u.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <p className="text-sm font-semibold text-text-primary">
                      {u.full_name}{' '}
                      <span className="text-xs font-normal text-text-muted">(@{u.username})</span>
                    </p>
                    <div className="mt-1 flex items-center gap-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          u.role === 'OWNER'
                            ? 'bg-accent-mustard/30 text-text-primary'
                            : 'bg-accent-periwinkle/25 text-brand-navy'
                        }`}
                      >
                        {u.role === 'OWNER' ? 'Pemilik' : 'Kasir'}
                      </span>
                      <span
                        className={`text-[11px] font-medium ${
                          u.is_active === 1 ? 'text-accent-teal' : 'text-danger'
                        }`}
                      >
                        {u.is_active === 1 ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setResetTarget(u);
                        setNewPassword('');
                        setConfirmPassword('');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-border-soft bg-card px-2.5 py-1.5 text-xs font-semibold text-brand-navy hover:bg-subtle"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      <span>{u.id === currentUser?.id ? 'Ubah Password' : 'Reset Password'}</span>
                    </button>
                    {u.id !== currentUser?.id && (
                      <button
                        type="button"
                        onClick={() => setToggleUserTarget(u)}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                          u.is_active === 1
                            ? 'border-danger/30 bg-card text-danger hover:bg-danger/10'
                            : 'border-accent-teal/30 bg-card text-accent-teal hover:bg-accent-teal/10'
                        }`}
                      >
                        {u.is_active === 1 ? 'Nonaktifkan' : 'Aktifkan'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: Backup & Restore Database Lokal */}
      {subTab === 'backup' && (
        <div className="max-w-2xl space-y-4">
          <div className="card-ranum flex items-start gap-3 p-5">
            <Database className="mt-0.5 h-5 w-5 shrink-0 text-accent-teal" />
            <div className="min-w-0 text-xs">
              <p className="text-sm font-bold text-brand-navy">Lokasi Database SQLite Aktif (WAL)</p>
              <p className="mt-1 break-all font-mono text-text-muted">{bootstrap?.dbPath || '-'}</p>
              <p className="mt-2 text-text-muted">
                Seluruh data katalog, stok, transaksi, pengeluaran, akun, dan log audit tersimpan
                dalam 1 file SQLite lokal ini. Untuk memindahkan data ke laptop Windows baru, cukup
                lakukan <strong>Backup Database</strong> lalu <strong>Restore Database</strong> di
                laptop tujuan.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="card-ranum flex flex-col justify-between p-5">
              <div>
                <h4 className="text-base font-bold text-brand-navy">Backup Database</h4>
                <p className="mt-1 text-xs text-text-muted">
                  Menyalin seluruh data toko secara aman (atomik) ke file{' '}
                  <code>backup_ranum_pos_YYYYMMDD_HHmm.db</code> di folder atau flashdisk pilihan Anda.
                </p>
              </div>
              <button
                type="button"
                disabled={busyBackup}
                onClick={handleBackup}
                className="btn-primary mt-4 inline-flex w-full items-center justify-center gap-2 py-2.5 text-sm"
              >
                <Download className="h-4 w-4" />
                <span>{busyBackup ? 'Memproses...' : 'Backup Database (.db)'}</span>
              </button>
            </div>

            <div className="card-ranum flex flex-col justify-between p-5">
              <div>
                <h4 className="text-base font-bold text-brand-navy">Restore Database</h4>
                <p className="mt-1 text-xs text-text-muted">
                  Memulihkan data toko dari file <code>.db</code> backup. Skema database akan
                  divalidasi terlebih dahulu sebelum mengganti data aktif.
                </p>
              </div>
              <button
                type="button"
                disabled={busyBackup}
                onClick={() => setConfirmRestoreModal(true)}
                className="btn-secondary mt-4 inline-flex w-full items-center justify-center gap-2 py-2.5 text-sm"
              >
                <Upload className="h-4 w-4" />
                <span>Restore Database (.db)</span>
              </button>
            </div>
          </div>

          {/* Zona Berbahaya: Reset Menyeluruh Aplikasi */}
          <div className="rounded-xl border border-danger/35 bg-card p-5 shadow-soft">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-danger/10 text-danger">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div className="max-w-md text-xs">
                  <h4 className="text-sm font-bold text-danger">Reset Menyeluruh Aplikasi</h4>
                  <p className="mt-1 leading-relaxed text-text-muted">
                    Menghapus seluruh data (akun, produk, stok, riwayat transaksi, pengeluaran, dan
                    pengaturan) untuk memulai ulang aplikasi dari nol. Salinan pengaman otomatis
                    tetap disimpan sebelum data dihapus.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={busyBackup || resettingApp}
                onClick={() => {
                  setResetIncludeSamples(false);
                  setResetPassword('');
                  setResetConfirmText('');
                  setResetModalOpen(true);
                }}
                className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-danger bg-danger px-4 py-2.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Reset Menyeluruh</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Ubah / Reset Password */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="card-ranum w-full max-w-sm p-6">
            <div className="mb-4 flex items-center justify-between border-b border-border-soft pb-3">
              <h3 className="text-base font-bold text-brand-navy">
                {resetTarget.id === currentUser?.id ? 'Ubah Password' : 'Reset Password Kasir'}
              </h3>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="rounded-lg p-1 text-text-muted hover:bg-subtle"
                aria-label="Tutup modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleResetPassword} className="space-y-3.5">
              <p className="text-xs text-text-muted">
                Akun: <strong className="text-text-primary">{resetTarget.full_name}</strong> (@
                {resetTarget.username})
              </p>
              <div>
                <label className="mb-1 block text-xs font-semibold text-text-primary">
                  Password Baru
                </label>
                <PasswordInput
                  required
                  autoFocus
                  minLength={4}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimal 4 karakter (huruf atau angka)"
                  className="py-2"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-text-primary">
                  Konfirmasi Password Baru
                </label>
                <PasswordInput
                  required
                  minLength={4}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Ketik ulang password baru"
                  className="py-2"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="rounded-lg border border-border-soft px-4 py-2 text-xs font-semibold text-text-primary hover:bg-subtle"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={resettingPassword}
                  className="btn-primary px-4 py-2 text-xs"
                >
                  {resettingPassword ? 'Menyimpan...' : 'Simpan Password Baru'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Konfirmasi Simpan Pengaturan Toko / Kebijakan */}
      <ConfirmDialog
        isOpen={confirmSaveSettingsOpen}
        title="Simpan Perubahan Pengaturan?"
        description="Perubahan profil toko, printer, kebijakan kasir, dan scanner akan langsung berlaku dan dicatat di Log Aktivitas."
        details={[
          { label: 'Nama Toko', value: storeName || '-' },
          { label: 'Kertas Struk', value: `Thermal ${paperWidth}` },
          { label: 'Diskon Kasir', value: allowCashierDiscount ? 'Diizinkan' : 'Terkunci' },
          {
            label: 'Pembulatan Harga',
            value: roundingStep === 0 ? 'Tanpa pembulatan' : `Kelipatan Rp${roundingStep}`
          },
          { label: 'Scanner Barcode', value: barcodeScannerEnabled ? 'Aktif' : 'Mode Manual' }
        ]}
        tone="primary"
        confirmLabel="Ya, Simpan Pengaturan"
        loading={savingSettings}
        onCancel={() => setConfirmSaveSettingsOpen(false)}
        onConfirm={handleConfirmSaveSettings}
      />

      {/* Konfirmasi Nonaktifkan / Aktifkan Akun Pengguna */}
      <ConfirmDialog
        isOpen={Boolean(toggleUserTarget)}
        title={
          toggleUserTarget?.is_active === 1
            ? 'Nonaktifkan Akun Pengguna?'
            : 'Aktifkan Kembali Akun Pengguna?'
        }
        description={
          toggleUserTarget?.is_active === 1
            ? 'Akun yang dinonaktifkan tidak akan muncul di layar Login dan tidak dapat masuk, namun seluruh riwayat transaksi dan log auditnya tetap tersimpan utuh.'
            : 'Akun ini akan dapat kembali masuk ke aplikasi Ranum Pos.'
        }
        details={
          toggleUserTarget
            ? [
                { label: 'Nama', value: toggleUserTarget.full_name },
                { label: 'Username', value: `@${toggleUserTarget.username}` },
                {
                  label: 'Peran',
                  value: toggleUserTarget.role === 'OWNER' ? 'Pemilik Toko' : 'Kasir'
                }
              ]
            : undefined
        }
        tone={toggleUserTarget?.is_active === 1 ? 'danger' : 'primary'}
        confirmLabel={toggleUserTarget?.is_active === 1 ? 'Ya, Nonaktifkan' : 'Ya, Aktifkan'}
        loading={togglingUser}
        onCancel={() => setToggleUserTarget(null)}
        onConfirm={handleConfirmToggleUser}
      />

      {/* Konfirmasi Restore Database */}
      <ConfirmDialog
        isOpen={confirmRestoreModal}
        title="Konfirmasi Restore Database"
        description="Proses Restore akan menimpa seluruh data aktif saat ini dengan isi file backup (.db) yang Anda pilih, lalu mengarahkan Anda kembali ke layar Login. Pastikan Anda sudah membuat backup data saat ini terlebih dahulu."
        tone="danger"
        confirmLabel="Pilih File Backup & Restore"
        loading={busyBackup}
        onCancel={() => setConfirmRestoreModal(false)}
        onConfirm={handleRestore}
      />

      {/* Modal Konfirmasi Ganda: Reset Menyeluruh Aplikasi */}
      {resetModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="card-ranum w-full max-w-md p-6">
            <div className="mb-4 flex items-center justify-between border-b border-border-soft pb-3">
              <div className="flex items-center gap-2 text-danger">
                <AlertTriangle className="h-5 w-5" />
                <h3 className="text-base font-bold">Reset Menyeluruh Aplikasi</h3>
              </div>
              <button
                type="button"
                disabled={resettingApp}
                onClick={() => setResetModalOpen(false)}
                className="rounded-lg p-1 text-text-muted hover:bg-subtle"
                aria-label="Tutup modal reset"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleFactoryReset} className="space-y-4">
              <div className="rounded-xl border border-danger/25 bg-danger/5 p-3.5 text-xs leading-relaxed text-text-primary">
                Seluruh transaksi, stok, pengeluaran, katalog produk, akun pengguna, dan pengaturan
                saat ini akan <strong>dihapus permanen</strong>, lalu Anda diarahkan ke layar Setup
                Awal Pemilik Toko. Backup pengaman otomatis akan disimpan di folder{' '}
                <code>auto_backups</code>.
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold text-text-primary">
                  Pilih Kondisi Awal Setelah Reset
                </p>
                <div className="space-y-2">
                  <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border-soft bg-subtle/50 p-3 text-xs">
                    <input
                      type="radio"
                      name="resetMode"
                      checked={!resetIncludeSamples}
                      onChange={() => setResetIncludeSamples(false)}
                      className="mt-0.5 accent-brand-orange"
                    />
                    <span>
                      <strong className="text-text-primary">
                        Kosong Total — 0 Kategori &amp; 0 Produk (Direkomendasikan)
                      </strong>
                      <span className="mt-0.5 block text-text-muted">
                        Memulai aplikasi benar-benar bersih dari nol tanpa kategori maupun produk
                        bawaan.
                      </span>
                    </span>
                  </label>
                  <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border-soft bg-subtle/50 p-3 text-xs">
                    <input
                      type="radio"
                      name="resetMode"
                      checked={resetIncludeSamples}
                      onChange={() => setResetIncludeSamples(true)}
                      className="mt-0.5 accent-brand-orange"
                    />
                    <span>
                      <strong className="text-text-primary">
                        Sertakan Data Contoh Bawaan (5 Kategori &amp; 10 Produk)
                      </strong>
                      <span className="mt-0.5 block text-text-muted">
                        Mengisi 5 kategori dan 10 item contoh ATK, Print, Fotokopi, dan PPOB untuk
                        simulasi atau uji coba.
                      </span>
                    </span>
                  </label>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-text-primary">
                  1. Masukkan Password Pemilik Saat Ini *
                </label>
                <PasswordInput
                  required
                  minLength={4}
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                  placeholder="Verifikasi password akun Pemilik"
                  className="py-2"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-text-primary">
                  2. Ketik kata <span className="font-mono text-danger">RESET</span> untuk
                  konfirmasi *
                </label>
                <input
                  type="text"
                  required
                  value={resetConfirmText}
                  onChange={(e) => setResetConfirmText(e.target.value)}
                  placeholder="Ketik RESET"
                  className="input-ranum w-full px-3 py-2 text-sm font-semibold uppercase tracking-wider"
                />
              </div>

              <div className="flex justify-end gap-2 border-t border-border-soft pt-4">
                <button
                  type="button"
                  disabled={resettingApp}
                  onClick={() => setResetModalOpen(false)}
                  className="rounded-lg border border-border-soft px-4 py-2 text-xs font-semibold text-text-primary hover:bg-subtle"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={
                    resettingApp ||
                    resetPassword.length < 4 ||
                    resetConfirmText.trim().toUpperCase() !== 'RESET'
                  }
                  className="rounded-lg bg-danger px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {resettingApp ? 'Mereset Aplikasi...' : 'Ya, Reset Menyeluruh'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
