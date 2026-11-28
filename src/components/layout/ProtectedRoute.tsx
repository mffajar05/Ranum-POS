import { useEffect, useRef, type ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import type { AppRouteKey } from '@/types/pos';
import { canAccessRoute } from '@/lib/rbac';
import { getPosApi } from '@/lib/ipc';
import { useAuthStore } from '@/store/useAuthStore';
import { useToastStore } from '@/store/useToastStore';

interface ProtectedRouteProps {
  routeKey: AppRouteKey;
  children: ReactNode;
}

/**
 * RBAC Lapis 2 (Route Guard):
 * - Belum login -> arahkan ke /login
 * - CASHIER mencoba akses rute khusus OWNER -> alihkan ke /cashier + catat UNAUTHORIZED_ACCESS
 */
export function ProtectedRoute({ routeKey, children }: ProtectedRouteProps) {
  const currentUser = useAuthStore((s) => s.currentUser);
  const showToast = useToastStore((s) => s.showToast);
  const loggedRef = useRef(false);

  const isUnauthorizedRole = Boolean(currentUser && !canAccessRoute(currentUser.role, routeKey));

  useEffect(() => {
    if (isUnauthorizedRole && !loggedRef.current) {
      loggedRef.current = true;
      showToast('Akses ditolak: halaman tersebut khusus Pemilik Toko.', 'warning');
      void getPosApi().logUnauthorizedAccess(`/${routeKey}`).catch(() => undefined);
    }
  }, [isUnauthorizedRole, routeKey, showToast]);

  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }

  if (isUnauthorizedRole) {
    return <Navigate to="/cashier" replace />;
  }

  return <>{children}</>;
}
