import { useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import type { TransactionListItem } from '@/types/pos';
import { formatRupiah } from '@/lib/format';

interface VoidModalProps {
  transaction: TransactionListItem | null;
  onClose: () => void;
  onConfirm: (transactionId: number, reason: string) => Promise<void>;
}

export function VoidModal({ transaction, onClose, onConfirm }: VoidModalProps) {
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!transaction) return;
    setReason('');
  }, [transaction]);

  useEffect(() => {
    if (!transaction) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [transaction, onClose]);

  if (!transaction) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 3) return;
    setSubmitting(true);
    try {
      await onConfirm(transaction.id, reason.trim());
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
    >
      <div className="card-ranum max-h-[90vh] w-full max-w-md overflow-y-auto p-6">
        <div className="mb-4 flex items-center justify-between border-b border-border-soft pb-3">
          <div className="flex items-center gap-2 text-danger">
            <AlertTriangle className="h-5 w-5" />
            <h3 className="text-base font-bold">Batalkan Transaksi</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-text-muted hover:bg-subtle"
            aria-label="Tutup modal pembatalan"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="rounded-xl border border-danger/25 bg-danger/5 p-3.5 text-xs text-text-primary">
            <p className="font-bold text-danger">{transaction.invoice_number}</p>
            <p className="mt-1">
              Total: <strong className="tabular-nums">{formatRupiah(transaction.total_amount)}</strong>{' '}
              • Kasir: <strong>{transaction.cashier_name}</strong>
            </p>
            <p className="mt-1.5 text-text-muted">
              Stok barang pada transaksi ini akan dikembalikan otomatis ke Kartu Stok, transaksi
              tidak dihitung di Laporan Keuangan, dan pembatalan tercatat di Log Aktivitas.
            </p>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-text-primary">
              Alasan Pembatalan (Wajib diisi) *
            </label>
            <input
              type="text"
              required
              autoFocus
              minLength={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Contoh: Salah input jumlah item / transaksi dibatalkan pelanggan"
              className="input-ranum w-full px-3.5 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-border-soft px-4 py-2 text-sm font-semibold text-text-primary hover:bg-subtle"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting || reason.trim().length < 3}
              className="rounded-lg bg-danger px-5 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {submitting ? 'Memproses...' : 'Ya, Batalkan Transaksi'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
