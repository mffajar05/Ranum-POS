import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { ExpensePaymentMethod, OwnerProduct, StockMovementInput } from '@/types/pos';
import { formatRupiah } from '@/lib/format';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';

export type MovementModalMode = 'RESTOCK' | 'OUT' | 'ADJUSTMENT';

interface StockMovementModalProps {
  isOpen: boolean;
  mode: MovementModalMode;
  trackedProducts: OwnerProduct[];
  onClose: () => void;
  onSubmit: (input: StockMovementInput) => Promise<void>;
}

export function StockMovementModal({
  isOpen,
  mode,
  trackedProducts,
  onClose,
  onSubmit
}: StockMovementModalProps) {
  const [productId, setProductId] = useState<number>(trackedProducts[0]?.id ?? 0);
  const [outReason, setOutReason] = useState<'INTERNAL_USE' | 'DAMAGED_LOST'>('INTERNAL_USE');
  const [quantity, setQuantity] = useState<number>(1);
  const [note, setNote] = useState('');
  const [updateCost, setUpdateCost] = useState(false);
  const [newCostPrice, setNewCostPrice] = useState<number>(0);
  const [recordAsExpense, setRecordAsExpense] = useState(false);
  const [expensePaymentMethod, setExpensePaymentMethod] = useState<ExpensePaymentMethod>('CASH');
  const [submitting, setSubmitting] = useState(false);
  const [pendingInput, setPendingInput] = useState<StockMovementInput | null>(null);

  const selectedProduct = trackedProducts.find((p) => p.id === productId);

  useEffect(() => {
    if (!isOpen) return;
    setPendingInput(null);
    const first = trackedProducts[0];
    setProductId(first?.id ?? 0);
    setOutReason('INTERNAL_USE');
    setQuantity(mode === 'ADJUSTMENT' ? Math.max(0, first?.stock ?? 0) : 1);
    setNote('');
    setUpdateCost(false);
    setNewCostPrice(first?.cost_price ?? 0);
    setRecordAsExpense(false);
    setExpensePaymentMethod('CASH');
  }, [isOpen, mode, trackedProducts]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !pendingInput) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, pendingInput, onClose]);

  if (!isOpen) return null;

  const title =
    mode === 'RESTOCK'
      ? 'Catat Stok Masuk (Restok / Kulakan)'
      : mode === 'OUT'
        ? 'Catat Stok Keluar Non-Penjualan'
        : 'Opname / Penyesuaian Stok Fisik';

  const handleProductChange = (id: number) => {
    setProductId(id);
    const prod = trackedProducts.find((p) => p.id === id);
    if (prod) {
      setNewCostPrice(prod.cost_price);
      if (mode === 'ADJUSTMENT') {
        setQuantity(Math.max(0, prod.stock));
      }
    }
  };

  const effectiveUnitCost = updateCost ? newCostPrice : (selectedProduct?.cost_price ?? 0);
  const estimatedExpense = mode === 'RESTOCK' ? Math.max(0, quantity * effectiveUnitCost) : 0;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!productId) return;
    const reason =
      mode === 'RESTOCK' ? 'RESTOCK' : mode === 'OUT' ? outReason : 'ADJUSTMENT';
    setPendingInput({
      productId,
      reason,
      quantity,
      note: note.trim(),
      newCostPrice: mode === 'RESTOCK' && updateCost ? newCostPrice : null,
      recordAsExpense: mode === 'RESTOCK' ? recordAsExpense : false,
      expensePaymentMethod
    });
  };

  const handleConfirmMovement = async () => {
    if (!pendingInput) return;
    setSubmitting(true);
    try {
      await onSubmit(pendingInput);
      setPendingInput(null);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const projectedAfter = selectedProduct
    ? mode === 'RESTOCK'
      ? selectedProduct.stock + quantity
      : mode === 'OUT'
        ? selectedProduct.stock - quantity
        : quantity
    : 0;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4">
      <div className="card-ranum w-full max-w-lg p-6">
        <div className="mb-4 flex items-center justify-between border-b border-border-soft pb-3">
          <h3 className="text-base font-bold text-brand-navy">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-text-muted hover:bg-subtle hover:text-text-primary"
            aria-label="Tutup modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-text-primary">
              Pilih Produk ATK *
            </label>
            <select
              required
              value={productId}
              onChange={(e) => handleProductChange(Number(e.target.value))}
              className="input-ranum w-full px-3 py-2 text-sm"
            >
              {trackedProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (Stok saat ini: {p.stock} {p.unit})
                </option>
              ))}
            </select>
          </div>

          {mode === 'OUT' && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-text-primary">
                Alasan Stok Keluar *
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setOutReason('INTERNAL_USE')}
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
                    outReason === 'INTERNAL_USE'
                      ? 'border-brand-orange bg-canvas text-brand-navy'
                      : 'border-border-soft bg-subtle text-text-primary'
                  }`}
                >
                  Pakai Sendiri (Operasional)
                </button>
                <button
                  type="button"
                  onClick={() => setOutReason('DAMAGED_LOST')}
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
                    outReason === 'DAMAGED_LOST'
                      ? 'border-danger bg-danger/5 text-danger'
                      : 'border-border-soft bg-subtle text-text-primary'
                  }`}
                >
                  Barang Rusak / Hilang
                </button>
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-text-primary">
              {mode === 'ADJUSTMENT'
                ? `Jumlah Stok Fisik Aktual di Rak (${selectedProduct?.unit ?? 'pcs'}) *`
                : `Jumlah (${selectedProduct?.unit ?? 'pcs'}) *`}
            </label>
            <input
              type="number"
              required
              min={mode === 'ADJUSTMENT' ? 0 : 1}
              step={1}
              value={quantity}
              onChange={(e) => setQuantity(parseInt(e.target.value || '0', 10))}
              className="input-ranum w-full px-3 py-2 text-sm font-semibold tabular-nums"
            />
            {selectedProduct && mode === 'ADJUSTMENT' && (
              <p className="mt-1 text-xs text-text-muted tabular-nums">
                Stok tercatat: {selectedProduct.stock} → Selisih:{' '}
                <strong>
                  {quantity - selectedProduct.stock >= 0
                    ? `+${quantity - selectedProduct.stock}`
                    : quantity - selectedProduct.stock}
                </strong>
              </p>
            )}
          </div>

          {mode === 'RESTOCK' && (
            <div className="space-y-3 rounded-xl border border-border-soft bg-subtle/60 p-3.5">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-text-primary">
                <input
                  type="checkbox"
                  checked={updateCost}
                  onChange={(e) => setUpdateCost(e.target.checked)}
                  className="h-4 w-4 accent-brand-orange"
                />
                <span>Perbarui Harga Modal terbaru</span>
              </label>

              {updateCost && (
                <div>
                  <label className="mb-1 block text-xs text-text-muted">Harga Modal Baru (Rp)</label>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={newCostPrice}
                    onChange={(e) =>
                      setNewCostPrice(Math.max(0, parseInt(e.target.value || '0', 10)))
                    }
                    className="input-ranum w-full bg-card px-3 py-1.5 text-sm tabular-nums"
                  />
                </div>
              )}

              <div className="border-t border-border-soft pt-2.5">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-text-primary">
                  <input
                    type="checkbox"
                    checked={recordAsExpense}
                    onChange={(e) => setRecordAsExpense(e.target.checked)}
                    className="h-4 w-4 accent-brand-orange"
                  />
                  <span>
                    Catat otomatis sebagai Pengeluaran Belanja Stok (
                    <span className="tabular-nums text-brand-navy">
                      {formatRupiah(estimatedExpense)}
                    </span>
                    )
                  </span>
                </label>

                {recordAsExpense && (
                  <div className="mt-2 flex gap-2">
                    {(['CASH', 'TRANSFER'] as const).map((method) => (
                      <button
                        key={method}
                        type="button"
                        onClick={() => setExpensePaymentMethod(method)}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                          expensePaymentMethod === method
                            ? 'border-brand-navy bg-brand-navy text-white'
                            : 'border-border-soft bg-card text-text-primary'
                        }`}
                      >
                        {method === 'CASH' ? 'Bayar Tunai' : 'Bayar Transfer'}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-text-primary">
              Catatan {mode === 'ADJUSTMENT' ? '(Wajib diisi) *' : '(Supplier / Nota / Keterangan)'}
            </label>
            <input
              type="text"
              required={mode === 'ADJUSTMENT'}
              minLength={mode === 'ADJUSTMENT' ? 3 : undefined}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={
                mode === 'RESTOCK'
                  ? 'Contoh: Nota Supplier Mitra ATK #12'
                  : mode === 'OUT'
                    ? 'Contoh: 1 rim HVS dipakai mesin print'
                    : 'Contoh: Hasil hitung fisik rak bulanan'
              }
              className="input-ranum w-full px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-border-soft pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-border-soft px-4 py-2 text-sm font-semibold text-text-primary hover:bg-subtle"
            >
              Batal
            </button>
            <button type="submit" disabled={submitting} className="btn-primary px-5 py-2 text-sm">
              {submitting ? 'Menyimpan...' : 'Simpan Mutasi'}
            </button>
          </div>
        </form>
      </div>

      <ConfirmDialog
        isOpen={Boolean(pendingInput)}
        title="Konfirmasi Mutasi Stok"
        description="Perubahan jumlah stok akan langsung diperbarui dan tercatat permanen di Kartu Stok serta Log Aktivitas."
        details={
          selectedProduct && pendingInput
            ? [
                { label: 'Produk', value: selectedProduct.name },
                {
                  label: 'Perubahan Stok',
                  value: `${selectedProduct.stock} → ${projectedAfter} ${selectedProduct.unit}`
                },
                ...(pendingInput.recordAsExpense
                  ? [{ label: 'Pengeluaran Belanja', value: formatRupiah(estimatedExpense) }]
                  : []),
                ...(pendingInput.note ? [{ label: 'Catatan', value: pendingInput.note }] : [])
              ]
            : undefined
        }
        tone={mode === 'OUT' ? 'danger' : mode === 'ADJUSTMENT' ? 'warning' : 'primary'}
        confirmLabel="Ya, Simpan Mutasi"
        loading={submitting}
        onCancel={() => setPendingInput(null)}
        onConfirm={handleConfirmMovement}
      />
    </div>
  );
}
