import { useEffect } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppLayout } from '@/components/layout/AppLayout';
import { ProtectedRoute } from '@/components/layout/ProtectedRoute';
import { ToastContainer } from '@/components/ui/ToastContainer';
import { AuditLogPage } from '@/pages/AuditLogPage';
import { CashierPage } from '@/pages/CashierPage';
import { FinancePage } from '@/pages/FinancePage';
import { HistoryPage } from '@/pages/HistoryPage';
import { LoginPage } from '@/pages/LoginPage';
import { ProductsPage } from '@/pages/ProductsPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { useAuthStore } from '@/store/useAuthStore';

export function App() {
  const initApp = useAuthStore((s) => s.initApp);
  const isInitialized = useAuthStore((s) => s.isInitialized);

  useEffect(() => {
    void initApp();
  }, [initApp]);

  if (!isInitialized) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-canvas">
        <div className="text-center">
          <p className="text-lg font-bold text-brand-navy">Ranum Pos</p>
          <p className="mt-1 text-xs text-text-muted">Memuat database lokal...</p>
        </div>
      </div>
    );
  }

  return (
    <HashRouter>
      <ToastContainer />
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<AppLayout />}>
          <Route
            path="/cashier"
            element={
              <ProtectedRoute routeKey="cashier">
                <CashierPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/products"
            element={
              <ProtectedRoute routeKey="products">
                <ProductsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/history"
            element={
              <ProtectedRoute routeKey="history">
                <HistoryPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/finance"
            element={
              <ProtectedRoute routeKey="finance">
                <FinancePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/audit-logs"
            element={
              <ProtectedRoute routeKey="audit-logs">
                <AuditLogPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/settings"
            element={
              <ProtectedRoute routeKey="settings">
                <SettingsPage />
              </ProtectedRoute>
            }
          />
        </Route>
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </HashRouter>
  );
}

export default App;
