import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useToastStore, type ToastVariant } from '@/store/useToastStore';

const VARIANT_STYLES: Record<ToastVariant, string> = {
  success: 'border-accent-teal/30 bg-card text-text-primary',
  error: 'border-danger/30 bg-card text-text-primary',
  warning: 'border-accent-mustard/50 bg-card text-text-primary',
  info: 'border-brand-navy/25 bg-card text-text-primary'
};

function ToastIcon({ variant }: { variant: ToastVariant }) {
  switch (variant) {
    case 'success':
      return <CheckCircle2 className="h-5 w-5 shrink-0 text-accent-teal" />;
    case 'error':
      return <XCircle className="h-5 w-5 shrink-0 text-danger" />;
    case 'warning':
      return <AlertTriangle className="h-5 w-5 shrink-0 text-accent-mustard" />;
    default:
      return <Info className="h-5 w-5 shrink-0 text-brand-navy" />;
  }
}

export function ToastContainer() {
  const toasts = useToastStore((s) => s.toasts);
  const dismissToast = useToastStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed right-5 top-5 z-50 flex w-80 flex-col gap-2.5">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className={`flex items-start gap-3 rounded-xl border px-4 py-3 shadow-soft ${VARIANT_STYLES[toast.variant]}`}
        >
          <ToastIcon variant={toast.variant} />
          <p className="flex-1 text-sm font-medium leading-snug">{toast.message}</p>
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            className="text-text-muted transition-colors hover:text-text-primary"
            aria-label="Tutup notifikasi"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
