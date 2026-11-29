import { useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, Sparkles, Truck, X } from 'lucide-react';
import type {
  ExpensePaymentMethod,
  OwnerProduct,
  ProductSupplierComparison,
  StockMovementInput,
  Supplier
} from '@/types/pos';
import { formatRupiah } from '@/lib/format';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { NumberInput } from '@/components/ui/NumberInput';

export type MovementModalMode = 'RESTOCK' | 'OUT' | 'ADJUSTMENT';

interface StockMovementModalProps {
  isOpen: boolean;
  mode: MovementModalMode;
  trackedProducts: OwnerProduct[];
  suppliers: Supplier[];
  comparisons: ProductSupplierComparison[];
  onClose: () => void;
  onJumpToSuppliers?: () => void;
  onSubmit: (input: StockMovementInput) => Promise<void>;
}

export function StockMovementModal({
  isOpen,
  mode,
  trackedProducts,
  suppliers,
  comparisons,
  onClose,
  onJumpToSuppliers,
  onSubmit
}: StockMovementModalProps) {
  const [productId, setProductId] = useState<number>(trackedProducts[0]?.id ?? 0);
  const [supplierId, setSupplierId] = useState<number | ''>('');
  const [outReason, setOutReason] = useState<'INTERNAL_USE' | 'DAMAGED_LOST'>('INTERNAL_USE');
  const [quantity, setQuantity] = useState<number>(1);
  const [note, setNote] = useState('');
  const [updateCost, setUpdateCost] = useState(false);
  const [newCostPrice, setNewCostPrice] = useState<number>(0);
  const [recordAsExpense, setRecordAsExpense] = useState(false);
  const [expensePaymentMethod, setExpensePaymentMethod] = useState<ExpensePaymentMethod>('CASH');
  const [submitting, setSubmitting] = useState(false);
  const [pendingInput, setPendingInput] = useState<StockMovementInput | null>(null);

  const activeSuppliers = suppliers.filter((s) => s.is_active === 1);
  const selectedProduct = trackedProducts.find((p) => p.id === productId);
  const selectedSupplier =
    supplierId !== '' ? activeSuppliers.find((s) => s.id === supplierId) : undefined;
  const productComparison = comparisons.find((c) => c.product_id === productId);
  const selectedSupplierOffer =
    supplierId !== ''
      ? productComparison?.offers.find((o) => o.supplier_id === supplierId)
      : undefined;

  useEffect(() => {
    if (!isOpen) return;
    setPendingInput(null);
    const first = trackedProducts[0];
    const firstSup = suppliers.find((s) => s.is_active === 1);
    setProductId(first?.id ?? 0);
    setSupplierId(mode === 'RESTOCK' && firstSup ? firstSup.id : '');
    setOutReason('INTERNAL_USE');
    setQuantity(mode === 'ADJUSTMENT' ? Math.max(0, first?.stock ?? 0) : 1);
    setNote('');
    setUpdateCost(false);
    setNewCostPrice(first?.cost_price ?? 0);
    setRecordAsExpense(false);
    setExpensePaymentMethod('CASH');
  }, [isOpen, mode, trackedProducts, suppliers]);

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
  const restockMissingSupplier = mode === 'RESTOCK' && (activeSuppliers.length === 0 || supplierId === '');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!productId || restockMissingSupplier) return;
    const reason =
      mode === 'RESTOCK' ? 'RESTOCK' : mode === 'OUT' ? outReason : 'ADJUSTMENT';
    setPendingInput({
      productId,
      reason,
      quantity,
      note: note.trim(),
      supplierId: mode === 'RESTOCK' && supplierId !== '' ? supplierId : null,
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
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4"
    >
      <div className="card-ranum max-h-[90vh] w-full max-w-lg overflow-y-auto p-6">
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
              Pilih Produk / Barang *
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

          {mode === 'RESTOCK' && (
            <div className="space-y-2">
              <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-text-primary">
                <Truck className="h-3.5 w-3.5 text-brand-orange" />
                <span>Asal Supplier *</span>
              </label>

              {activeSuppliers.length === 0 ? (
                <div className="rounded-xl border border-brand-orange/40 bg-brand-orange/10 p-3 text-xs text-text-primary">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-brand-orange" />
                    <div className="flex-1">
                      <p className="font-bold text-brand-navy">
                        Supplier Wajib Diisi untuk Restok Masuk
                      </p>
                      <p className="mt-0.5 text-text-muted">
                        Belum ada supplier aktif yang terdaftar. Tambahkan data supplier terlebih
                        dahulu agar asal belanja &amp; perbandingan harga tercatat.
                      </p>
                      {onJumpToSuppliers && (
                        <button
                          type="button"
                          onClick={onJumpToSuppliers}
                          className="btn-primary mt-2.5 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                        >
                          <span>+ Tambah Supplier Sekarang</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  <select
                    required
                    value={supplierId}
                    onChange={(e) => {
                      const val = e.target.value ? Number(e.target.value) : '';
                      setSupplierId(val);
                      if (val !== '' && productComparison) {
                        const offer = productComparison.offers.find((o) => o.supplier_id === val);
                        if (offer) {
                          setNewCostPrice(offer.buy_price);
                        }
                      }
                    }}
                    className="input-ranum w-full px-3 py-2 text-sm"
                  >
                    {activeSuppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                        {s.phone ? ` (${s.phone})` : ''}
                      </option>
                    ))}
                  </select>

                  {productComparison && (
                    <div className="rounded-lg border border-accent-teal/30 bg-accent-teal/10 px-3 py-2 text-[11px] text-text-primary">
                      <div className="flex items-center gap-1.5 font-semibold text-accent-teal">
                        <Sparkles className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          Termurah: {productComparison.cheapest_supplier_name} (
                          {formatRupiah(productComparison.cheapest_price)}/
                          {selectedProduct?.unit ?? 'pcs'})
                        </span>
                      </div>
                      {selectedSupplierOffer && (
                        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-text-muted">
                          <span>
                            Harga di <strong>{selectedSupplierOffer.supplier_name}</strong>:{' '}
                            <span className="font-semibold text-text-primary tabular-nums">
                              {formatRupiah(selectedSupplierOffer.buy_price)}
                            </span>
                            {selectedSupplierOffer.diff_from_cheapest > 0 && (
                              <span className="text-brand-orange-hover">
                                {' '}
                                (+{formatRupiah(selectedSupplierOffer.diff_from_cheapest)} lebih
                                mahal)
                              </span>
                            )}
                          </span>
                          {(!updateCost || newCostPrice !== selectedSupplierOffer.buy_price) && (
                            <button
                              type="button"
                              onClick={() => {
                                setUpdateCost(true);
                                setNewCostPrice(selectedSupplierOffer.buy_price);
                              }}
                              className="rounded-md bg-accent-teal/20 px-2 py-0.5 font-semibold text-accent-teal hover:bg-accent-teal/30"
                            >
                              Gunakan Harga Ini
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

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
            <NumberInput
              required
              min={mode === 'ADJUSTMENT' ? 0 : 1}
              max={
                mode === 'OUT' && selectedProduct
                  ? Math.max(1, selectedProduct.stock)
                  : undefined
              }
              value={quantity}
              onValueChange={setQuantity}
              placeholder={mode === 'ADJUSTMENT' ? '0' : '1'}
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
                  <label className="mb-1 block text-xs text-text-muted">
                    Harga Modal Baru (Rp)
                    {selectedProduct && selectedProduct.margin_type !== 'MANUAL' && (
                      <span className="ml-1 text-[11px] text-accent-teal">
                        • Harga jual otomatis menyesuaikan margin
                      </span>
                    )}
                  </label>
                  <NumberInput
                    min={0}
                    emptyWhenZero
                    value={newCostPrice}
                    onValueChange={setNewCostPrice}
                    placeholder="0"
                    className="input-ranum w-full bg-card px-3 py-1.5 text-sm font-semibold tabular-nums"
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
              Catatan {mode === 'ADJUSTMENT' ? '(Wajib diisi) *' : '(No. Nota / Keterangan)'}
            </label>
            <input
              type="text"
              required={mode === 'ADJUSTMENT'}
              minLength={mode === 'ADJUSTMENT' ? 3 : undefined}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={
                mode === 'RESTOCK'
                  ? 'Contoh: No. Nota #INV-012 / beli 1 dus'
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
            <button
              type="submit"
              disabled={submitting || restockMissingSupplier}
              className="btn-primary px-5 py-2 text-sm"
            >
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
                ...(selectedSupplier
                  ? [{ label: 'Asal Supplier', value: selectedSupplier.name }]
                  : []),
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
