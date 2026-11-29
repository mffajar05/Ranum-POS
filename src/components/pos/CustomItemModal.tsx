import { useEffect, useState, type FormEvent } from 'react';
import { Sparkles, X } from 'lucide-react';
import { formatRupiah } from '@/lib/format';

interface CustomItemModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (params: {
    itemName: string;
    qty: number;
    unitPrice: number;
    itemNote: string;
  }) => void;
}

export function CustomItemModal({ isOpen, onClose, onConfirm }: CustomItemModalProps) {
  const [itemName, setItemName] = useState('');
  const [qtyInput, setQtyInput] = useState<string>('1');
  const [priceInput, setPriceInput] = useState<string>('');
  const [itemNote, setItemNote] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setItemName('');
    setQtyInput('1');
    setPriceInput('');
    setItemNote('');
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const parsedQty = Number.parseInt(qtyInput, 10);
  const parsedPrice = Number.parseInt(priceInput, 10);
  const qty = Number.isFinite(parsedQty) && parsedQty >= 1 ? parsedQty : 1;
  const unitPrice = Number.isFinite(parsedPrice) && parsedPrice >= 0 ? parsedPrice : 0;
  const subtotal = qty * unitPrice;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!itemName.trim() || unitPrice <= 0) return;
    onConfirm({ itemName, qty, unitPrice, itemNote });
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
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-navy/10 text-brand-navy">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-brand-navy">Tambah Item Cepat</h3>
              <p className="text-xs text-text-muted">Barang atau layanan dadakan tanpa katalog</p>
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
              Nama Layanan / Barang *
            </label>
            <input
              type="text"
              required
              autoFocus
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              placeholder="Contoh: Jasa Ketik Dokumen / Scan KTP"
              className="input-ranum w-full px-3.5 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-text-primary">Jumlah *</label>
              <input
                type="number"
                required
                min={1}
                step={1}
                value={qtyInput}
                placeholder="1"
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setQtyInput(e.target.value)}
                onBlur={() => {
                  if (!Number.isFinite(parsedQty) || parsedQty < 1) setQtyInput('1');
                }}
                className="input-ranum w-full px-3 py-2 text-sm font-semibold tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-text-primary">
                Harga Satuan (Rp) *
              </label>
              <input
                type="number"
                required
                min={1}
                step={1}
                value={priceInput}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setPriceInput(e.target.value)}
                placeholder="5000"
                className="input-ranum w-full px-3 py-2 text-sm font-bold text-brand-navy tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-text-primary">
              Catatan (Opsional)
            </label>
            <input
              type="text"
              value={itemNote}
              onChange={(e) => setItemNote(e.target.value)}
              placeholder="Keterangan tambahan"
              className="input-ranum w-full px-3.5 py-2 text-sm"
            />
          </div>

          <div className="flex items-center justify-between rounded-xl bg-subtle px-4 py-3">
            <span className="text-xs font-semibold text-text-muted">Subtotal</span>
            <span className="text-lg font-extrabold text-brand-navy tabular-nums">
              {formatRupiah(subtotal)}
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
              disabled={!itemName.trim() || unitPrice <= 0}
              className="btn-primary px-5 py-2 text-sm"
            >
              Masukkan Keranjang
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
