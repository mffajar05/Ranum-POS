import { useEffect, useState } from 'react';
import { Banknote, CheckCircle2, Landmark, Printer, QrCode, X } from 'lucide-react';
import type { PaymentMethod } from '@/types/pos';
import { calculateChange } from '@/lib/calculations';
import { formatRupiah } from '@/lib/format';

interface PaymentModalProps {
  isOpen: boolean;
  totalAmount: number;
  submitting: boolean;
  onClose: () => void;
  onComplete: (params: {
    paymentMethod: PaymentMethod;
    paidAmount: number;
    shouldPrint: boolean;
  }) => Promise<void>;
}

const QUICK_DENOMINATIONS = [5000, 10000, 20000, 50000, 100000];

export function PaymentModal({
  isOpen,
  totalAmount,
  submitting,
  onClose,
  onComplete
}: PaymentModalProps) {
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [paidInput, setPaidInput] = useState<string>(String(totalAmount));

  useEffect(() => {
    if (!isOpen) return;
    setPaymentMethod('CASH');
    setPaidInput(String(totalAmount));
  }, [isOpen, totalAmount]);

  const parsedPaid = Number.parseInt(paidInput, 10);
  const paidAmount = Number.isFinite(parsedPaid) && parsedPaid >= 0 ? parsedPaid : 0;

  const paymentCalc = calculateChange(totalAmount, paidAmount, paymentMethod);
  const canConfirm = !submitting && totalAmount >= 0 && paymentCalc.isSufficient;

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        e.preventDefault();
        onClose();
      } else if (e.key === 'Enter' && canConfirm) {
        // Jangan bajak tombol yang sedang fokus (mis. "Selesaikan Tanpa Cetak" atau tombol pecahan)
        if (e.target instanceof HTMLButtonElement) return;
        e.preventDefault();
        void onComplete({
          paymentMethod,
          paidAmount: paymentCalc.paidAmount,
          shouldPrint: true
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, submitting, canConfirm, paymentMethod, paymentCalc.paidAmount, onClose, onComplete]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4"
    >
      <div className="card-ranum max-h-[90vh] w-full max-w-lg overflow-y-auto p-6">
        <div className="mb-4 flex items-center justify-between border-b border-border-soft pb-3">
          <div>
            <h3 className="text-lg font-bold text-brand-navy">Pembayaran</h3>
            <p className="text-xs text-text-muted">Tekan Enter untuk konfirmasi, Esc untuk batal</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-text-muted hover:bg-subtle"
            aria-label="Tutup modal pembayaran"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4">
          {/* Total Tagihan */}
          <div className="rounded-xl bg-canvas px-4 py-3.5 text-center">
            <p className="text-xs font-semibold text-text-muted">Total yang Harus Dibayar</p>
            <p className="mt-1 text-3xl font-extrabold text-brand-navy tabular-nums">
              {formatRupiah(totalAmount)}
            </p>
          </div>

          {/* Pilihan Metode Bayar */}
          <div>
            <p className="mb-2 text-xs font-semibold text-text-primary">Metode Pembayaran</p>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { key: 'CASH', label: 'Tunai', icon: Banknote },
                  { key: 'QRIS', label: 'QRIS (Manual)', icon: QrCode },
                  { key: 'TRANSFER', label: 'Transfer Bank', icon: Landmark }
                ] as const
              ).map(({ key, label, icon: Icon }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setPaymentMethod(key);
                    if (key !== 'CASH') setPaidInput(String(totalAmount));
                  }}
                  className={`flex flex-col items-center gap-1.5 rounded-xl border px-3 py-3 text-xs font-semibold transition-colors ${
                    paymentMethod === key
                      ? 'border-brand-orange bg-brand-orange/10 text-brand-navy'
                      : 'border-border-soft bg-card text-text-muted hover:bg-subtle'
                  }`}
                >
                  <Icon className="h-5 w-5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Input Tunai & Pecahan Cepat */}
          {paymentMethod === 'CASH' && (
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-text-primary">
                  Uang Diterima (Rp)
                </label>
                <input
                  type="number"
                  autoFocus
                  min={0}
                  step={1}
                  value={paidInput}
                  placeholder="0"
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => setPaidInput(e.target.value)}
                  className="input-ranum w-full bg-card px-4 py-2.5 text-xl font-bold text-brand-navy tabular-nums"
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setPaidInput(String(totalAmount))}
                  className="rounded-lg border border-brand-navy/30 bg-brand-navy/5 px-3 py-1.5 text-xs font-semibold text-brand-navy hover:bg-brand-navy/10"
                >
                  Uang Pas
                </button>
                {QUICK_DENOMINATIONS.map((nominal) => (
                  <button
                    key={nominal}
                    type="button"
                    onClick={() => setPaidInput(String(nominal))}
                    className="rounded-lg border border-border-soft bg-subtle px-3 py-1.5 text-xs font-semibold text-text-primary tabular-nums hover:bg-border-soft/70"
                  >
                    {formatRupiah(nominal)}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between rounded-xl border border-border-soft bg-card px-4 py-3">
                <span className="text-xs font-semibold text-text-muted">Kembalian</span>
                <span
                  className={`text-xl font-extrabold tabular-nums ${
                    paymentCalc.isSufficient ? 'text-accent-teal' : 'text-danger'
                  }`}
                >
                  {paymentCalc.isSufficient
                    ? formatRupiah(paymentCalc.changeAmount)
                    : `Kurang ${formatRupiah(totalAmount - paidAmount)}`}
                </span>
              </div>
            </div>
          )}

          {/* Tombol Selesaikan */}
          <div className="grid grid-cols-1 gap-2.5 pt-2 sm:grid-cols-2">
            <button
              type="button"
              disabled={!canConfirm}
              onClick={() =>
                void onComplete({
                  paymentMethod,
                  paidAmount: paymentCalc.paidAmount,
                  shouldPrint: false
                })
              }
              className="btn-secondary inline-flex items-center justify-center gap-2 py-3 text-sm disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>Selesaikan Tanpa Cetak</span>
            </button>
            <button
              type="button"
              disabled={!canConfirm}
              onClick={() =>
                void onComplete({
                  paymentMethod,
                  paidAmount: paymentCalc.paidAmount,
                  shouldPrint: true
                })
              }
              className="btn-primary inline-flex items-center justify-center gap-2 py-3 text-sm"
            >
              <Printer className="h-4 w-4" />
              <span>{submitting ? 'Memproses...' : 'Selesaikan & Cetak'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
