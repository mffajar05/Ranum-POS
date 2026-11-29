import { useEffect, useState, type FormEvent } from 'react';
import { Wifi, X } from 'lucide-react';
import type { OwnerProduct, PublicProduct } from '@/types/pos';
import { formatRupiah } from '@/lib/format';

interface PpobModalProps {
  product: PublicProduct | OwnerProduct | null;
  onClose: () => void;
  onConfirm: (params: {
    productId: number | null;
    itemName: string;
    categoryName: string;
    baseAmount: number;
    adminFee: number;
    itemNote: string;
  }) => void;
}

export function PpobModal({ product, onClose, onConfirm }: PpobModalProps) {
  const [baseInput, setBaseInput] = useState<string>('');
  const [adminInput, setAdminInput] = useState<string>('2500');
  const [itemNote, setItemNote] = useState('');

  useEffect(() => {
    if (!product) return;
    setBaseInput('');
    setAdminInput(String(product.sell_price > 0 ? product.sell_price : 2500));
    setItemNote('');
  }, [product]);

  useEffect(() => {
    if (!product) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [product, onClose]);

  if (!product) return null;

  const parsedBase = Number.parseInt(baseInput, 10);
  const parsedAdmin = Number.parseInt(adminInput, 10);
  const baseAmount = Number.isFinite(parsedBase) && parsedBase >= 0 ? parsedBase : 0;
  const adminFee = Number.isFinite(parsedAdmin) && parsedAdmin >= 0 ? parsedAdmin : 0;
  const totalCustomerPay = baseAmount + adminFee;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (baseAmount <= 0 && adminFee <= 0) return;
    onConfirm({
      productId: product.id,
      itemName: product.name,
      categoryName: product.category_name || 'Pembayaran Online',
      baseAmount,
      adminFee,
      itemNote
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4"
    >
      <div className="card-ranum max-h-[90vh] w-full max-w-md overflow-y-auto p-6">
        <div className="mb-4 flex items-center justify-between border-b border-border-soft pb-3">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-mustard/30 text-brand-navy">
              <Wifi className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-brand-navy">{product.name}</h3>
              <p className="text-xs text-text-muted">Pokok tagihan dipisahkan dari laba admin</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-text-muted hover:bg-subtle"
            aria-label="Tutup modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-text-primary">
              Nominal Tagihan / Transfer (Rp) *
            </label>
            <input
              type="number"
              required
              autoFocus
              min={0}
              step={1}
              value={baseInput}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setBaseInput(e.target.value)}
              placeholder="Contoh: 150000"
              className="input-ranum w-full px-3.5 py-2.5 text-base font-bold text-brand-navy tabular-nums"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-text-primary">
              Biaya Admin / Jasa Toko (Rp) *
            </label>
            <input
              type="number"
              required
              min={0}
              step={1}
              value={adminInput}
              placeholder="0"
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setAdminInput(e.target.value)}
              className="input-ranum w-full px-3.5 py-2 text-sm font-semibold tabular-nums"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-text-primary">
              Catatan / No. Tujuan / ID Pelanggan (Opsional)
            </label>
            <input
              type="text"
              value={itemNote}
              onChange={(e) => setItemNote(e.target.value)}
              placeholder="Contoh: PLN 531234567890 / BRI a.n. Andi"
              className="input-ranum w-full px-3.5 py-2 text-sm"
            />
          </div>

          <div className="flex items-center justify-between rounded-xl bg-subtle px-4 py-3">
            <span className="text-xs font-semibold text-text-muted">Total Bayar Pelanggan</span>
            <span className="text-lg font-extrabold text-brand-navy tabular-nums">
              {formatRupiah(totalCustomerPay)}
            </span>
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
              disabled={totalCustomerPay <= 0}
              className="btn-primary px-5 py-2 text-sm"
            >
              Tambah ke Keranjang
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
