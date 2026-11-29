import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Moon, ShieldCheck, Store, Sun, User } from 'lucide-react';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { useAuthStore } from '@/store/useAuthStore';
import { useThemeStore } from '@/store/useThemeStore';
import { useToastStore } from '@/store/useToastStore';

export function LoginPage() {
  const navigate = useNavigate();
  const bootstrap = useAuthStore((s) => s.bootstrap);
  const currentUser = useAuthStore((s) => s.currentUser);
  const isLoading = useAuthStore((s) => s.isLoading);
  const setupFirstOwner = useAuthStore((s) => s.setupFirstOwner);
  const login = useAuthStore((s) => s.login);
  const theme = useThemeStore((s) => s.theme);
  const toggleTheme = useThemeStore((s) => s.toggleTheme);
  const showToast = useToastStore((s) => s.showToast);

  // State Setup Pemilik Pertama
  const [storeName, setStoreName] = useState('Toko ATK & Print');
  const [ownerFullName, setOwnerFullName] = useState('');
  const [ownerUsername, setOwnerUsername] = useState('pemilik');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [ownerPasswordConfirm, setOwnerPasswordConfirm] = useState('');

  // State Login Reguler
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);

  useEffect(() => {
    if (currentUser) {
      navigate('/cashier', { replace: true });
    }
  }, [currentUser, navigate]);

  useEffect(() => {
    if (bootstrap && !bootstrap.needsOwnerSetup && bootstrap.activeUsers.length > 0 && !username) {
      setUsername(bootstrap.activeUsers[0].username);
    }
  }, [bootstrap, username]);

  const handleSetupOwner = async (e: FormEvent) => {
    e.preventDefault();
    if (ownerPassword !== ownerPasswordConfirm) {
      showToast('Konfirmasi password tidak cocok.', 'error');
      return;
    }
    try {
      const owner = await setupFirstOwner({
        storeName,
        fullName: ownerFullName,
        username: ownerUsername,
        password: ownerPassword,
        rememberMe: true
      });
      showToast(`Selamat datang, ${owner.full_name}! Akun Pemilik Toko berhasil dibuat.`, 'success');
      navigate('/cashier', { replace: true });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membuat akun Pemilik Toko.', 'error');
    }
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const allowRemember = bootstrap?.storeSettings.allow_remember_login !== 0;
      const user = await login({
        username,
        password,
        rememberMe: allowRemember ? rememberMe : false
      });
      showToast(`Selamat datang, ${user.full_name}.`, 'success');
      navigate('/cashier', { replace: true });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal masuk ke aplikasi.', 'error');
    }
  };

  const needsSetup = bootstrap?.needsOwnerSetup ?? false;
  const activeStoreName = bootstrap?.storeSettings.store_name || 'Nama Toko Anda';
  const activeUsers = bootstrap?.activeUsers ?? [];
  const allowRememberLogin = bootstrap?.storeSettings.allow_remember_login !== 0;

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-canvas px-4 py-8">
      <button
        type="button"
        onClick={toggleTheme}
        className="card-ranum absolute right-5 top-5 inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-text-primary transition-colors hover:bg-subtle"
        title={theme === 'dark' ? 'Beralih ke Mode Terang' : 'Beralih ke Mode Gelap'}
      >
        {theme === 'dark' ? (
          <>
            <Sun className="h-4 w-4 text-accent-mustard" />
            <span>Mode Terang</span>
          </>
        ) : (
          <>
            <Moon className="h-4 w-4 text-brand-navy" />
            <span>Mode Gelap</span>
          </>
        )}
      </button>

      <div className="card-ranum w-full max-w-md p-7">
        {/* Header Ranum Pos */}
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-brand-orange text-white shadow-soft">
            <Store className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-brand-navy">Ranum Pos</h1>
          <p className="mt-1 text-sm text-text-muted">
            {needsSetup ? 'Pengaturan Awal Pemilik Toko (100% Lokal)' : activeStoreName}
          </p>
        </div>

        {needsSetup ? (
          <form onSubmit={handleSetupOwner} className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-lg border border-accent-teal/25 bg-subtle px-3.5 py-2.5 text-xs text-text-primary">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent-teal" />
              <span>
                Buat akun <strong>Pemilik Toko</strong> pertama untuk mengelola katalog, stok,
                keuangan, dan akun kasir secara lokal.
              </span>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-text-primary">
                Nama Toko
              </label>
              <input
                type="text"
                required
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                placeholder="Contoh: Toko ATK & Print Sejahtera"
                className="input-ranum w-full px-3.5 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-text-primary">
                Nama Lengkap Pemilik
              </label>
              <input
                type="text"
                required
                value={ownerFullName}
                onChange={(e) => setOwnerFullName(e.target.value)}
                placeholder="Contoh: Budi Santoso"
                className="input-ranum w-full px-3.5 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-text-primary">
                Username
              </label>
              <input
                type="text"
                required
                value={ownerUsername}
                onChange={(e) => setOwnerUsername(e.target.value)}
                placeholder="pemilik"
                className="input-ranum w-full px-3.5 py-2.5 text-sm"
              />
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-text-primary">
                  Password
                </label>
                <PasswordInput
                  required
                  minLength={4}
                  value={ownerPassword}
                  onChange={(e) => setOwnerPassword(e.target.value)}
                  placeholder="Minimal 4 karakter (huruf atau angka)"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-text-primary">
                  Konfirmasi Password
                </label>
                <PasswordInput
                  required
                  minLength={4}
                  value={ownerPasswordConfirm}
                  onChange={(e) => setOwnerPasswordConfirm(e.target.value)}
                  placeholder="Ketik ulang password"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="btn-primary mt-2 w-full py-2.5 text-sm"
            >
              {isLoading ? 'Menyimpan...' : 'Buat Akun Pemilik & Mulai'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleLogin} className="space-y-4">
            {/* Daftar pilihan cepat akun aktif */}
            {activeUsers.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-semibold text-text-muted">Pilih Akun Aktif</p>
                <div className="grid grid-cols-2 gap-2">
                  {activeUsers.map((acc) => {
                    const selected = username.toLowerCase() === acc.username.toLowerCase();
                    return (
                      <button
                        key={acc.id}
                        type="button"
                        onClick={() => {
                          setUsername(acc.username);
                          window.setTimeout(() => {
                            document.getElementById('login-password')?.focus();
                          }, 0);
                        }}
                        className={`flex flex-col items-start rounded-lg border px-3 py-2 text-left transition-colors ${
                          selected
                            ? 'border-brand-orange bg-canvas ring-1 ring-brand-orange'
                            : 'border-border-soft bg-subtle hover:border-brand-navy/40'
                        }`}
                      >
                        <span className="w-full truncate text-xs font-semibold text-text-primary">
                          {acc.full_name}
                        </span>
                        <span
                          className={`mt-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            acc.role === 'OWNER'
                              ? 'bg-accent-mustard/30 text-text-primary'
                              : 'bg-accent-periwinkle/25 text-brand-navy'
                          }`}
                        >
                          {acc.role === 'OWNER' ? 'Pemilik' : 'Kasir'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-text-primary">
                Username
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Masukkan username"
                  className="input-ranum w-full py-2.5 pl-9 pr-3.5 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-text-primary">
                Password
              </label>
              <PasswordInput
                id="login-password"
                withLockIcon
                required
                autoFocus
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan password akun"
              />
            </div>

            {allowRememberLogin && (
              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border-soft bg-subtle/50 px-3 py-2.5 text-xs">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-brand-orange"
                />
                <span>
                  <span className="font-semibold text-text-primary">
                    Tetap masuk di perangkat ini
                  </span>
                  <span className="mt-0.5 block text-[11px] text-text-muted">
                    Tidak perlu masukkan password lagi saat buka aplikasi, sampai Anda klik Keluar.
                  </span>
                </span>
              </label>
            )}

            <button
              type="submit"
              disabled={isLoading}
              className="btn-primary w-full py-2.5 text-sm"
            >
              {isLoading ? 'Memverifikasi...' : 'Masuk'}
            </button>
          </form>
        )}

        <p className="mt-5 text-center text-[11px] text-text-muted">
          Mode Offline Lokal • Data tersimpan aman di perangkat ini
        </p>
      </div>
    </div>
  );
}
