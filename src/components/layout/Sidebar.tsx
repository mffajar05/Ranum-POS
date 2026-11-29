import { useState, type ComponentType } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  ClipboardList,
  LogOut,
  Moon,
  Package,
  Receipt,
  Settings,
  ShoppingCart,
  Store,
  Sun,
  Wallet
} from 'lucide-react';
import type { AppRouteKey } from '@/types/pos';
import { canAccessRoute } from '@/lib/rbac';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useAuthStore } from '@/store/useAuthStore';
import { useCartStore } from '@/store/useCartStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useThemeStore } from '@/store/useThemeStore';
import { useToastStore } from '@/store/useToastStore';

interface NavItem {
  key: AppRouteKey;
  label: string;
  to: string;
  icon: ComponentType<{ className?: string }>;
}

const ALL_NAV_ITEMS: NavItem[] = [
  { key: 'cashier', label: 'Kasir', to: '/cashier', icon: ShoppingCart },
  { key: 'products', label: 'Produk & Stok', to: '/products', icon: Package },
  { key: 'history', label: 'Riwayat', to: '/history', icon: Receipt },
  { key: 'finance', label: 'Keuangan', to: '/finance', icon: Wallet },
  { key: 'audit-logs', label: 'Log Aktivitas', to: '/audit-logs', icon: ClipboardList },
  { key: 'settings', label: 'Pengaturan', to: '/settings', icon: Settings }
];

export function Sidebar() {
  const currentUser = useAuthStore((s) => s.currentUser);
  const logout = useAuthStore((s) => s.logout);
  const cartItemsCount = useCartStore((s) => s.items.length);
  const clearCart = useCartStore((s) => s.clearCart);
  const storeName = useSettingsStore((s) => s.settings?.store_name || 'Nama Toko Anda');
  const theme = useThemeStore((s) => s.theme);
  const toggleTheme = useThemeStore((s) => s.toggleTheme);
  const showToast = useToastStore((s) => s.showToast);
  const navigate = useNavigate();

  const [confirmLogoutOpen, setConfirmLogoutOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  if (!currentUser) return null;

  // RBAC Lapis 1 (UI): OWNER melihat 6 menu, CASHIER hanya 2 menu (Kasir & Riwayat)
  const visibleItems = ALL_NAV_ITEMS.filter((item) => canAccessRoute(currentUser.role, item.key));

  const handleConfirmLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
      clearCart();
      setConfirmLogoutOpen(false);
      showToast('Berhasil keluar. Silakan pilih akun lain untuk masuk.', 'info');
      navigate('/login', { replace: true });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal keluar dari sesi.', 'error');
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <>
      <aside className="flex h-full w-[210px] shrink-0 flex-col bg-sidebar text-white">
        {/* Header Brand */}
        <div className="border-b border-white/15 px-4 py-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-orange text-white shadow-sm">
              <Store className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold tracking-tight text-white">Ranum Pos</h1>
              <p className="truncate text-xs text-white/75" title={storeName}>
                {storeName}
              </p>
            </div>
          </div>
        </div>

        {/* Navigasi Utama */}
        <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Menu Utama">
          {visibleItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.key}
                to={item.to}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-brand-orange text-white shadow-sm'
                      : 'text-white/85 hover:bg-sidebar-hover hover:text-white'
                  }`
                }
              >
                <Icon className="h-[18px] w-[18px] shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        {/* Footer Akun, Toggle Tema & Pergantian Shift */}
        <div className="space-y-2 border-t border-white/15 p-3">
          {/* Toggle Light / Dark Mode */}
          <button
            type="button"
            onClick={toggleTheme}
            className="flex w-full items-center justify-between rounded-lg bg-sidebar-hover/80 px-3 py-2 text-xs font-semibold text-white/90 transition-colors hover:bg-sidebar-hover hover:text-white"
            title={theme === 'dark' ? 'Beralih ke Mode Terang' : 'Beralih ke Mode Gelap'}
          >
            <span className="inline-flex items-center gap-2">
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-accent-mustard" />
              ) : (
                <Moon className="h-4 w-4 text-accent-periwinkle" />
              )}
              <span>{theme === 'dark' ? 'Mode Terang' : 'Mode Gelap'}</span>
            </span>
            <span className="rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-medium text-white">
              {theme === 'dark' ? 'Gelap' : 'Terang'}
            </span>
          </button>

          <div className="rounded-lg bg-sidebar-hover/70 px-3 py-2.5">
            <p className="truncate text-sm font-semibold text-white">{currentUser.full_name}</p>
            <div className="mt-1 flex items-center justify-between gap-2">
              <span className="truncate text-xs text-white/65">@{currentUser.username}</span>
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  currentUser.role === 'OWNER'
                    ? 'bg-accent-mustard text-slate-900'
                    : 'bg-accent-periwinkle text-slate-950'
                }`}
              >
                {currentUser.role === 'OWNER' ? 'Pemilik' : 'Kasir'}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setConfirmLogoutOpen(true)}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/20 px-3 py-2 text-xs font-semibold text-white/90 transition-colors hover:bg-sidebar-hover hover:text-white"
          >
            <LogOut className="h-4 w-4" />
            <span>Keluar / Ganti Akun</span>
          </button>
        </div>
      </aside>

      <ConfirmDialog
        isOpen={confirmLogoutOpen}
        title="Keluar / Ganti Akun?"
        description={
          cartItemsCount > 0
            ? `Keranjang kasir masih berisi ${cartItemsCount} baris item yang belum dibayar. Jika Anda keluar sekarang, isi keranjang akan dikosongkan.`
            : 'Anda akan keluar dari sesi saat ini dan kembali ke layar Login untuk pergantian akun/shift.'
        }
        details={[
          { label: 'Akun Aktif', value: `${currentUser.full_name} (@${currentUser.username})` },
          { label: 'Peran', value: currentUser.role === 'OWNER' ? 'Pemilik Toko' : 'Kasir' }
        ]}
        tone={cartItemsCount > 0 ? 'danger' : 'warning'}
        confirmLabel="Ya, Keluar"
        loading={loggingOut}
        onCancel={() => setConfirmLogoutOpen(false)}
        onConfirm={handleConfirmLogout}
      />
    </>
  );
}
