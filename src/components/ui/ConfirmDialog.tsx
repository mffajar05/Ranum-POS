import { useEffect } from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert, X } from 'lucide-react';

export interface ConfirmDetailRow {
  label: string;
  value: string;
}

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  description: string;
  details?: ConfirmDetailRow[];
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'warning' | 'primary';
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
}

export function ConfirmDialog({
  isOpen,
  title,
  description,
  details,
  confirmLabel = 'Ya, Lanjutkan',
  cancelLabel = 'Batal',
  tone = 'warning',
  loading = false,
  onCancel,
  onConfirm
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, loading, onCancel]);

  if (!isOpen) return null;

  const iconWrapperClass =
    tone === 'danger'
      ? 'bg-danger/10 text-danger'
      : tone === 'primary'
        ? 'bg-accent-teal/15 text-accent-teal'
        : 'bg-accent-mustard/25 text-brand-orange-hover';

  const confirmBtnClass =
    tone === 'danger'
      ? 'rounded-lg bg-danger px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50'
      : 'btn-primary px-4 py-2 text-xs';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="card-ranum w-full max-w-md p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${iconWrapperClass}`}
            >
              {tone === 'danger' ? (
                <ShieldAlert className="h-5 w-5" />
              ) : tone === 'primary' ? (
                <CheckCircle2 className="h-5 w-5" />
              ) : (
                <AlertTriangle className="h-5 w-5" />
              )}
            </div>
            <div>
              <h3 id="confirm-dialog-title" className="text-base font-bold text-brand-navy">
                {title}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-text-muted">{description}</p>
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="rounded-lg p-1 text-text-muted transition-colors hover:bg-subtle hover:text-text-primary disabled:opacity-40"
            aria-label="Tutup dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {details && details.length > 0 && (
          <div className="mt-4 space-y-1.5 rounded-xl border border-border-soft bg-subtle/60 px-3.5 py-3 text-xs">
            {details.map((row) => (
              <div key={row.label} className="flex items-start justify-between gap-3">
                <span className="text-text-muted">{row.label}</span>
                <span className="text-right font-semibold text-text-primary tabular-nums">
                  {row.value}
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="mt-5 flex justify-end gap-2 border-t border-border-soft pt-4">
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="rounded-lg border border-border-soft bg-card px-4 py-2 text-xs font-semibold text-text-primary transition-colors hover:bg-subtle disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void onConfirm()}
            className={confirmBtnClass}
          >
            {loading ? 'Memproses...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
