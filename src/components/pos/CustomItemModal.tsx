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
  const [qty, setQty] = useState<number>(1);
  const [unitPrice, setUnitPrice] = useState<number>(0);
  const [itemNote, setItemNote] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setItemName('');
    setQty(1);
    setUnitPrice(0);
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

  const subtotal = Math.max(1, qty) * Math.max(0, unitPrice);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!itemName.trim() || unitPrice <= 0) return;
    onConfirm({ itemName, qty, unitPrice, itemNote });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4">
      <div className="card-ranum w-full max-w-md p-6">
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
                value={qty}
                onChange={(e) => setQty(Math.max(1, parseInt(e.target.value || '1', 10)))}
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
                step={100}
                value={unitPrice || ''}
                onChange={(e) => setUnitPrice(Math.max(0, parseInt(e.target.value || '0', 10)))}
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
