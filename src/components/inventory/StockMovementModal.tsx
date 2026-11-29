import { useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, Layers, Sparkles, Truck, X } from 'lucide-react';
import type {
  ExpensePaymentMethod,
  OwnerProduct,
  ProductSupplierComparison,
  StockMovementInput,
  Supplier
} from '@/types/pos';
import { calculateSellPrice } from '@/lib/calculations';
import { formatRupiah } from '@/lib/format';
import { useSettingsStore } from '@/store/useSettingsStore';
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
  const roundingStep = useSettingsStore((s) => s.settings?.price_rounding_step ?? 100);

  const [productId, setProductId] = useState<number>(trackedProducts[0]?.id ?? 0);
  const [supplierId, setSupplierId] = useState<number | ''>('');
  const [outReason, setOutReason] = useState<'INTERNAL_USE' | 'DAMAGED_LOST'>('INTERNAL_USE');
  const [quantity, setQuantity] = useState<number>(1);
  const [note, setNote] = useState('');
  const [buyPrice, setBuyPrice] = useState<number>(0);
  const [updateSellPrice, setUpdateSellPrice] = useState(false);
  const [userTouchedSellToggle, setUserTouchedSellToggle] = useState(false);
  const [manualNewSellPrice, setManualNewSellPrice] = useState<number>(0);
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

  const computeAutoSellFlag = (prod: OwnerProduct | undefined, nextBuy: number): boolean => {
    if (!prod) return false;
    return prod.margin_type !== 'MANUAL' && nextBuy > prod.cost_price;
  };

  useEffect(() => {
    if (!isOpen) return;
    setPendingInput(null);
    const first = trackedProducts[0];
    const firstSup = suppliers.find((s) => s.is_active === 1);
    const initialSupId = mode === 'RESTOCK' && firstSup ? firstSup.id : '';
    const firstComp = first ? comparisons.find((c) => c.product_id === first.id) : undefined;
    const firstOffer =
      initialSupId !== ''
        ? firstComp?.offers.find((o) => o.supplier_id === initialSupId)
        : undefined;
    const initialBuyPrice = firstOffer
      ? firstOffer.buy_price
      : (first?.avg_cost_price ?? first?.cost_price ?? 0);

    setProductId(first?.id ?? 0);
    setSupplierId(initialSupId);
    setOutReason('INTERNAL_USE');
    setQuantity(mode === 'ADJUSTMENT' ? Math.max(0, first?.stock ?? 0) : 1);
    setNote('');
    setBuyPrice(initialBuyPrice);
    setUserTouchedSellToggle(false);
    setUpdateSellPrice(computeAutoSellFlag(first, initialBuyPrice));
    setManualNewSellPrice(first?.sell_price ?? 0);
    setRecordAsExpense(false);
    setExpensePaymentMethod('CASH');
  }, [isOpen, mode, trackedProducts, suppliers, comparisons]);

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
      ? 'Catat Stok Masuk (Restok / Batch FIFO)'
      : mode === 'OUT'
        ? 'Catat Stok Keluar Non-Penjualan'
        : 'Opname / Penyesuaian Stok Fisik';

  const handleProductChange = (id: number) => {
    setProductId(id);
    const prod = trackedProducts.find((p) => p.id === id);
    if (!prod) return;

    const comp = comparisons.find((c) => c.product_id === id);
    const offer =
      supplierId !== '' ? comp?.offers.find((o) => o.supplier_id === supplierId) : undefined;
    const nextBuy = offer ? offer.buy_price : (prod.avg_cost_price ?? prod.cost_price);

    setBuyPrice(nextBuy);
    setManualNewSellPrice(prod.sell_price);
    setUserTouchedSellToggle(false);
    setUpdateSellPrice(computeAutoSellFlag(prod, nextBuy));
    if (mode === 'ADJUSTMENT') {
      setQuantity(Math.max(0, prod.stock));
    }
  };

  const handleBuyPriceChange = (nextVal: number) => {
    setBuyPrice(nextVal);
    if (!userTouchedSellToggle) {
      setUpdateSellPrice(computeAutoSellFlag(selectedProduct, nextVal));
    }
  };

  const nextAutoSellPrice = selectedProduct
    ? calculateSellPrice(
        buyPrice,
        selectedProduct.margin_type,
        selectedProduct.margin_value,
        roundingStep,
        manualNewSellPrice
      )
    : 0;

  const projectedSellPrice = selectedProduct
    ? updateSellPrice
      ? selectedProduct.margin_type === 'MANUAL'
        ? manualNewSellPrice
        : nextAutoSellPrice
      : selectedProduct.sell_price
    : 0;

  const estimatedExpense = mode === 'RESTOCK' ? Math.max(0, quantity * buyPrice) : 0;
  const restockMissingSupplier =
    mode === 'RESTOCK' && (activeSuppliers.length === 0 || supplierId === '');

  const projectedAfter = selectedProduct
    ? mode === 'RESTOCK'
      ? selectedProduct.stock + quantity
      : mode === 'OUT'
        ? selectedProduct.stock - quantity
        : quantity
    : 0;

  // Simulasi nilai aset FIFO sesudah restok
  const currentAssetValue = selectedProduct
    ? (selectedProduct.stock_asset_value ??
      Math.max(0, selectedProduct.stock) * selectedProduct.cost_price)
    : 0;
  const addedBatchRemainingQty =
    selectedProduct && selectedProduct.stock < 0
      ? Math.max(0, selectedProduct.stock + quantity)
      : Math.max(0, quantity);
  const projectedAssetValue = currentAssetValue + addedBatchRemainingQty * Math.max(0, buyPrice);
  const projectedAvgCost =
    projectedAfter > 0 ? Math.round(projectedAssetValue / projectedAfter) : buyPrice;

  const refCost = selectedProduct?.cost_price ?? 0;
  const isCheaperThanRef = selectedProduct ? buyPrice > 0 && buyPrice < refCost : false;
  const isHigherThanRef = selectedProduct ? buyPrice > refCost : false;
  const isBuyAboveCurrentSell = selectedProduct ? buyPrice >= selectedProduct.sell_price : false;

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
      buyPrice: mode === 'RESTOCK' ? buyPrice : null,
      newCostPrice: mode === 'RESTOCK' ? buyPrice : null,
      updateSellPrice: mode === 'RESTOCK' ? updateSellPrice : false,
      newSellPrice: mode === 'RESTOCK' && updateSellPrice ? projectedSellPrice : null,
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
                          setUserTouchedSellToggle(false);
                          setBuyPrice(offer.buy_price);
                          setUpdateSellPrice(computeAutoSellFlag(selectedProduct, offer.buy_price));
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
                            Harga terakhir di{' '}
                            <strong>{selectedSupplierOffer.supplier_name}</strong>:{' '}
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
                          {buyPrice !== selectedSupplierOffer.buy_price && (
                            <button
                              type="button"
                              onClick={() => {
                                setUserTouchedSellToggle(false);
                                setBuyPrice(selectedSupplierOffer.buy_price);
                                setUpdateSellPrice(
                                  computeAutoSellFlag(selectedProduct, selectedSupplierOffer.buy_price)
                                );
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

          <div className={mode === 'RESTOCK' ? 'grid grid-cols-1 gap-3 sm:grid-cols-2' : ''}>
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
              <div>
                <label className="mb-1 block text-xs font-semibold text-text-primary">
                  Harga Beli Satuan Nota (Rp) *
                </label>
                <NumberInput
                  required
                  min={0}
                  emptyWhenZero
                  value={buyPrice}
                  onValueChange={handleBuyPriceChange}
                  placeholder="Contoh: 900"
                  className="input-ranum w-full px-3 py-2 text-sm font-bold text-brand-navy tabular-nums"
                />
              </div>
            )}
          </div>

          {mode === 'RESTOCK' && selectedProduct && (
            <div className="space-y-3 rounded-xl border border-border-soft bg-subtle/60 p-3.5">
              {/* Preview Lapisan Batch FIFO */}
              <div className="rounded-lg border border-border-soft bg-card p-3 text-xs">
                <div className="flex items-center gap-1.5 font-bold text-brand-navy">
                  <Layers className="h-3.5 w-3.5 text-brand-orange" />
                  <span>Simulasi Batch Stok FIFO</span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-text-muted tabular-nums">
                  Batch baru:{' '}
                  <strong className="text-text-primary">
                    +{quantity} {selectedProduct.unit} × {formatRupiah(buyPrice)} ={' '}
                    {formatRupiah(estimatedExpense)}
                  </strong>
                  . Nilai aset produk:{' '}
                  <strong className="text-accent-teal">
                    {formatRupiah(currentAssetValue)} → {formatRupiah(projectedAssetValue)}
                  </strong>{' '}
                  (rata-rata {formatRupiah(projectedAvgCost)}/{selectedProduct.unit}). Stok lama (
                  {Math.max(0, selectedProduct.stock)} {selectedProduct.unit}) tidak ditimpa dan
                  dipotong lebih dulu saat terjual.
                </p>
              </div>

              {/* Kebijakan Harga Jual Katalog */}
              <div className="space-y-2 border-t border-border-soft pt-2.5">
                {isCheaperThanRef && (
                  <p className="rounded-lg bg-accent-teal/10 px-2.5 py-1.5 text-[11px] text-accent-teal">
                    Harga beli lebih hemat{' '}
                    <strong>{formatRupiah(refCost - buyPrice)}</strong>/{selectedProduct.unit} dari
                    modal acuan ({formatRupiah(refCost)}). Harga jual katalog tetap dipertahankan di{' '}
                    <strong>{formatRupiah(selectedProduct.sell_price)}</strong> agar stabil &amp;
                    menambah margin.
                  </p>
                )}

                {isHigherThanRef && (
                  <p
                    className={`rounded-lg px-2.5 py-1.5 text-[11px] ${
                      isBuyAboveCurrentSell
                        ? 'bg-danger/10 font-semibold text-danger'
                        : 'bg-brand-orange/10 text-brand-orange-hover'
                    }`}
                  >
                    {isBuyAboveCurrentSell
                      ? `Perhatian: Harga beli nota (${formatRupiah(buyPrice)}) mencapai/melebihi Harga Jual saat ini (${formatRupiah(selectedProduct.sell_price)})!`
                      : `Harga beli naik dari modal acuan (${formatRupiah(refCost)} → ${formatRupiah(buyPrice)}).`}
                  </p>
                )}

                <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-text-primary">
                  <input
                    type="checkbox"
                    checked={updateSellPrice}
                    onChange={(e) => {
                      setUserTouchedSellToggle(true);
                      setUpdateSellPrice(e.target.checked);
                    }}
                    className="h-4 w-4 accent-brand-orange"
                  />
                  <span>
                    Sesuaikan Harga Jual Katalog
                    {selectedProduct.margin_type !== 'MANUAL' && (
                      <span className="ml-1 font-bold text-brand-navy tabular-nums">
                        ({formatRupiah(selectedProduct.sell_price)} →{' '}
                        {formatRupiah(nextAutoSellPrice)})
                      </span>
                    )}
                  </span>
                </label>

                {updateSellPrice && selectedProduct.margin_type === 'MANUAL' && (
                  <div>
                    <label className="mb-1 block text-xs text-text-muted">
                      Harga Jual Katalog Baru (Rp)
                    </label>
                    <NumberInput
                      min={0}
                      emptyWhenZero
                      value={manualNewSellPrice}
                      onValueChange={setManualNewSellPrice}
                      placeholder="0"
                      className="input-ranum w-full bg-card px-3 py-1.5 text-sm font-semibold tabular-nums"
                    />
                  </div>
                )}
              </div>

              {/* Opsi Kas Keluar Belanja Stok */}
              <div className="border-t border-border-soft pt-2.5">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-text-primary">
                  <input
                    type="checkbox"
                    checked={recordAsExpense}
                    onChange={(e) => setRecordAsExpense(e.target.checked)}
                    className="h-4 w-4 accent-brand-orange"
                  />
                  <span>
                    Catat otomatis ke Arus Kas Belanja Stok (
                    <span className="tabular-nums text-brand-navy">
                      {formatRupiah(estimatedExpense)}
                    </span>
                    )
                  </span>
                </label>
                <p className="ml-6 mt-0.5 text-[11px] text-text-muted">
                  Memotong Arus Kas sesuai metode bayar tanpa memotong Laba Bersih dua kali.
                </p>

                {recordAsExpense && (
                  <div className="ml-6 mt-2 flex gap-2">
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
        description="Perubahan jumlah stok & lapisan batch FIFO akan langsung disimpan dan tercatat di Kartu Stok serta Log Aktivitas."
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
                ...(mode === 'RESTOCK'
                  ? [
                      {
                        label: 'Batch FIFO Baru',
                        value: `+${quantity} ${selectedProduct.unit} × ${formatRupiah(buyPrice)} (${formatRupiah(estimatedExpense)})`
                      },
                      {
                        label: 'Harga Jual Katalog',
                        value: pendingInput.updateSellPrice
                          ? `${formatRupiah(selectedProduct.sell_price)} → ${formatRupiah(projectedSellPrice)}`
                          : `Tetap ${formatRupiah(selectedProduct.sell_price)}`
                      }
                    ]
                  : []),
                ...(pendingInput.recordAsExpense
                  ? [{ label: 'Kas Keluar Belanja', value: formatRupiah(estimatedExpense) }]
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
