import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AlertTriangle, Barcode, X } from 'lucide-react';
import type {
  Category,
  ItemType,
  MarginType,
  OwnerProduct,
  PriceRoundingStep,
  ProductCreateInput,
  ProductUpdateInput
} from '@/types/pos';
import { calculateMarginStats, calculateSellPrice } from '@/lib/calculations';
import { formatRupiah } from '@/lib/format';
import { ConfirmDialog, type ConfirmDetailRow } from '@/components/ui/ConfirmDialog';
import { NumberInput } from '@/components/ui/NumberInput';

interface ProductFormModalProps {
  isOpen: boolean;
  categories: Category[];
  roundingStep: PriceRoundingStep;
  editingProduct: OwnerProduct | null;
  onClose: () => void;
  onOpenCategoryManager?: () => void;
  onCreate: (input: ProductCreateInput) => Promise<void>;
  onUpdate: (input: ProductUpdateInput) => Promise<void>;
}

const ITEM_TYPE_OPTIONS: { value: ItemType; label: string }[] = [
  { value: 'PHYSICAL', label: 'Produk Fisik' },
  { value: 'DIGITAL', label: 'Produk Digital' },
  { value: 'SERVICE', label: 'Jasa' },
  { value: 'OTHER', label: 'Lainnya' }
];

const UNIT_PRESETS = [
  'pcs',
  'unit',
  'paket',
  'box',
  'lusin',
  'set',
  'pasang',
  'botol',
  'kg',
  'meter',
  'lembar',
  'kali',
  'sesi',
  'jam',
  'hari',
  'bulan'
];

function getDefaultUnitForItemType(type: ItemType): string {
  switch (type) {
    case 'DIGITAL':
      return 'unit';
    case 'SERVICE':
      return 'kali';
    default:
      return 'pcs';
  }
}

export function ProductFormModal({
  isOpen,
  categories,
  roundingStep,
  editingProduct,
  onClose,
  onOpenCategoryManager,
  onCreate,
  onUpdate
}: ProductFormModalProps) {
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [categoryId, setCategoryId] = useState<number>(categories[0]?.id ?? 0);
  const [itemType, setItemType] = useState<ItemType>('PHYSICAL');
  const [unit, setUnit] = useState('pcs');
  const [costPrice, setCostPrice] = useState<number>(0);
  const [marginType, setMarginType] = useState<MarginType>('PERCENT');
  const [marginValue, setMarginValue] = useState<number>(25);
  const [manualSellPrice, setManualSellPrice] = useState<number>(0);
  const [trackStock, setTrackStock] = useState<boolean>(true);
  const [stock, setStock] = useState<number>(0);
  const [minStock, setMinStock] = useState<number>(5);
  const [submitting, setSubmitting] = useState(false);
  const [pendingUpdate, setPendingUpdate] = useState<ProductUpdateInput | null>(null);
  const initializedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      initializedKeyRef.current = null;
      return;
    }

    const modalKey = editingProduct ? `edit-${editingProduct.id}` : 'create';
    if (initializedKeyRef.current !== modalKey) {
      initializedKeyRef.current = modalKey;
      setPendingUpdate(null);

      if (editingProduct) {
        setName(editingProduct.name);
        setSku(editingProduct.sku ?? '');
        setCategoryId(editingProduct.category_id);
        setItemType(editingProduct.item_type);
        setUnit(editingProduct.unit);
        setCostPrice(editingProduct.cost_price);
        setMarginType(editingProduct.margin_type);
        setMarginValue(editingProduct.margin_value);
        setManualSellPrice(editingProduct.sell_price);
        setTrackStock(editingProduct.track_stock === 1);
        setStock(editingProduct.stock);
        setMinStock(editingProduct.min_stock);
      } else {
        const firstCat = categories[0];
        const initialType = firstCat?.default_item_type ?? 'PHYSICAL';
        setName('');
        setSku('');
        setCategoryId(firstCat?.id ?? 0);
        setItemType(initialType);
        setUnit(getDefaultUnitForItemType(initialType));
        setCostPrice(0);
        setMarginType(firstCat?.default_margin_type ?? 'PERCENT');
        setMarginValue(firstCat?.default_margin_value ?? 25);
        setManualSellPrice(0);
        setTrackStock(initialType === 'PHYSICAL');
        setStock(0);
        setMinStock(5);
      }
      return;
    }

    // Jika daftar kategori baru selesai dimuat saat form tambah terbuka dan belum ada kategori terpilih
    if (!editingProduct && categoryId === 0 && categories.length > 0) {
      const firstCat = categories[0];
      setCategoryId(firstCat.id);
      setItemType(firstCat.default_item_type);
      setUnit(getDefaultUnitForItemType(firstCat.default_item_type));
      setMarginType(firstCat.default_margin_type);
      setMarginValue(firstCat.default_margin_value);
      setTrackStock(firstCat.default_item_type === 'PHYSICAL');
    }
  }, [isOpen, editingProduct, categories, categoryId]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !pendingUpdate) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, pendingUpdate, onClose]);

  if (!isOpen) return null;

  const computedSellPrice = calculateSellPrice(
    costPrice,
    marginType,
    marginValue,
    roundingStep,
    manualSellPrice
  );
  const marginStats = calculateMarginStats(costPrice, computedSellPrice);

  const canTrackStock = itemType === 'PHYSICAL' || itemType === 'DIGITAL';

  const handleCategoryChange = (nextCategoryId: number) => {
    setCategoryId(nextCategoryId);
    if (!editingProduct) {
      const cat = categories.find((c) => c.id === nextCategoryId);
      if (cat) {
        setItemType(cat.default_item_type);
        setMarginType(cat.default_margin_type);
        setMarginValue(cat.default_margin_value);
        setTrackStock(cat.default_item_type === 'PHYSICAL');
        setUnit(getDefaultUnitForItemType(cat.default_item_type));
      }
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const effectiveTrackStock = canTrackStock && trackStock;
    const basePayload = {
      sku: sku.trim() || null,
      name: name.trim(),
      categoryId,
      itemType,
      unit: unit.trim() || 'pcs',
      costPrice,
      marginType,
      marginValue: marginType === 'MANUAL' ? 0 : marginValue,
      sellPrice: computedSellPrice,
      trackStock: effectiveTrackStock,
      minStock: effectiveTrackStock ? minStock : 0
    };

    if (editingProduct) {
      // Minta konfirmasi sebelum menimpa data/harga produk yang sudah ada
      setPendingUpdate({ ...basePayload, id: editingProduct.id });
      return;
    }

    setSubmitting(true);
    try {
      await onCreate({
        ...basePayload,
        stock: effectiveTrackStock ? stock : 0
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmUpdate = async () => {
    if (!pendingUpdate) return;
    setSubmitting(true);
    try {
      await onUpdate(pendingUpdate);
      setPendingUpdate(null);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const willDisableTrackedStock = Boolean(
    editingProduct &&
      pendingUpdate &&
      editingProduct.track_stock === 1 &&
      !pendingUpdate.trackStock &&
      editingProduct.stock !== 0
  );

  const updateDiffDetails: ConfirmDetailRow[] =
    editingProduct && pendingUpdate
      ? [
          {
            label: 'Nama Produk',
            value:
              editingProduct.name === pendingUpdate.name
                ? pendingUpdate.name
                : `${editingProduct.name} → ${pendingUpdate.name}`
          },
          {
            label: 'Harga Modal',
            value:
              editingProduct.cost_price === pendingUpdate.costPrice
                ? formatRupiah(pendingUpdate.costPrice)
                : `${formatRupiah(editingProduct.cost_price)} → ${formatRupiah(pendingUpdate.costPrice)}`
          },
          {
            label: 'Harga Jual',
            value:
              editingProduct.sell_price === pendingUpdate.sellPrice
                ? formatRupiah(pendingUpdate.sellPrice)
                : `${formatRupiah(editingProduct.sell_price)} → ${formatRupiah(pendingUpdate.sellPrice)}`
          },
          ...(editingProduct.track_stock !== (pendingUpdate.trackStock ? 1 : 0)
            ? [
                {
                  label: 'Pelacakan Stok',
                  value: willDisableTrackedStock
                    ? `Aktif → Nonaktif (sisa ${editingProduct.stock} ${editingProduct.unit} akan dinolkan di Kartu Stok)`
                    : `${editingProduct.track_stock === 1 ? 'Aktif' : 'Nonaktif'} → ${
                        pendingUpdate.trackStock ? 'Aktif' : 'Nonaktif'
                      }`
                }
              ]
            : [])
        ]
      : [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4"
    >
      <div className="card-ranum max-h-[90vh] w-full max-w-2xl overflow-y-auto p-6">
        <div className="mb-5 flex items-center justify-between border-b border-border-soft pb-3">
          <div>
            <h3 className="text-lg font-bold text-brand-navy">
              {editingProduct ? 'Edit Produk / Layanan' : 'Tambah Produk / Layanan Baru'}
            </h3>
            <p className="text-xs text-text-muted">
              Atur harga modal, keuntungan otomatis, dan pencatatan stok barang.
            </p>
          </div>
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
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-text-primary">
                Nama Produk / Layanan *
              </label>
              <input
                type="text"
                required
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Contoh: Kabel Data Type-C, Lisensi Software, atau Jasa Servis"
                className="input-ranum w-full px-3.5 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-text-primary">
                Kode Barang / Barcode (Opsional)
              </label>
              <div className="relative">
                <Barcode className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
                <input
                  type="text"
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.preventDefault();
                  }}
                  placeholder="Ketik atau pindai barcode..."
                  className="input-ranum w-full py-2 pl-9 pr-3 text-sm"
                />
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="block text-xs font-semibold text-text-primary">
                  Kategori *
                </label>
                {onOpenCategoryManager && (
                  <button
                    type="button"
                    onClick={onOpenCategoryManager}
                    className="text-[11px] font-semibold text-brand-orange hover:underline"
                  >
                    + Kelola Kategori
                  </button>
                )}
              </div>
              {categories.length === 0 ? (
                <div className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-xs text-danger">
                  Belum ada kategori. Tutup modal ini dan buat kategori terlebih dahulu.
                </div>
              ) : (
                <select
                  value={categoryId}
                  onChange={(e) => handleCategoryChange(Number(e.target.value))}
                  className="input-ranum w-full px-3 py-2 text-sm"
                >
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-text-primary">
                Tipe Item *
              </label>
              <select
                value={itemType}
                onChange={(e) => {
                  const nextType = e.target.value as ItemType;
                  setItemType(nextType);
                  if (nextType === 'SERVICE' || nextType === 'OTHER') {
                    setTrackStock(false);
                  } else if (!editingProduct) {
                    setTrackStock(nextType === 'PHYSICAL');
                    setUnit(getDefaultUnitForItemType(nextType));
                  } else if (itemType === 'SERVICE' || itemType === 'OTHER') {
                    setTrackStock(nextType === 'PHYSICAL');
                  }
                }}
                className="input-ranum w-full px-3 py-2 text-sm"
              >
                {ITEM_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-text-primary">Satuan *</label>
              <input
                type="text"
                list="unit-presets"
                required
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="input-ranum w-full px-3 py-2 text-sm"
              />
              <datalist id="unit-presets">
                {UNIT_PRESETS.map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </div>
          </div>

          {/* Blok Harga Modal & Kalkulator Margin */}
          <div className="rounded-xl border border-border-soft bg-subtle/60 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wide text-brand-navy">
                Pengaturan Harga &amp; Keuntungan
              </p>
              <div className="flex gap-1.5">
                {(
                  [
                    { key: 'PERCENT', label: 'Untung %' },
                    { key: 'FIXED', label: 'Untung Rp' },
                    { key: 'MANUAL', label: 'Harga Manual' }
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.key}
                    type="button"
                    onClick={() => {
                      setMarginType(mode.key);
                      if (mode.key === 'MANUAL') {
                        setManualSellPrice(computedSellPrice);
                      }
                    }}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                      marginType === mode.key
                        ? 'bg-brand-orange text-white'
                        : 'bg-card text-text-primary hover:bg-border-soft/50'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-text-primary">
                  {editingProduct && trackStock ? 'Harga Modal Acuan (Rp)' : 'Harga Modal (Rp)'}
                </label>
                <NumberInput
                  min={0}
                  emptyWhenZero
                  value={costPrice}
                  onValueChange={setCostPrice}
                  placeholder="0"
                  className="input-ranum w-full bg-card px-3 py-2 text-sm tabular-nums"
                />
              </div>

              {marginType !== 'MANUAL' ? (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-text-primary">
                    {marginType === 'PERCENT' ? 'Target Untung (%)' : 'Untung per Barang (Rp)'}
                  </label>
                  <NumberInput
                    min={0}
                    emptyWhenZero
                    value={marginValue}
                    onValueChange={setMarginValue}
                    placeholder="0"
                    className="input-ranum w-full bg-card px-3 py-2 text-sm tabular-nums"
                  />
                </div>
              ) : (
                <div className="flex items-end pb-2 text-xs text-text-muted">
                  Mode bebas: ketik harga jual langsung.
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-text-primary">
                  Harga Jual (Rp)
                </label>
                {marginType === 'MANUAL' ? (
                  <NumberInput
                    min={0}
                    emptyWhenZero
                    value={manualSellPrice}
                    onValueChange={setManualSellPrice}
                    placeholder="0"
                    className="input-ranum w-full bg-card px-3 py-2 text-sm font-bold text-brand-navy tabular-nums"
                  />
                ) : (
                  <div className="flex h-[38px] items-center rounded-lg border border-border-soft bg-card px-3 text-sm font-bold text-brand-navy tabular-nums">
                    {formatRupiah(computedSellPrice)}
                  </div>
                )}
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border-soft/70 pt-2.5 text-xs">
              <span className="text-text-muted">
                Estimasi Untung:{' '}
                <strong
                  className={`tabular-nums ${
                    marginStats.isBelowCost ? 'text-danger' : 'text-accent-teal'
                  }`}
                >
                  {formatRupiah(marginStats.profit)} ({marginStats.percent}%)
                </strong>
                {marginType === 'PERCENT' && roundingStep > 0 && (
                  <span className="ml-1.5 text-text-muted">
                    • Dibulatkan ke atas kelipatan {formatRupiah(roundingStep)}
                  </span>
                )}
              </span>

              {marginStats.isBelowCost && (
                <span className="inline-flex items-center gap-1 rounded-full bg-danger/10 px-2.5 py-0.5 font-semibold text-danger">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Harga jual lebih rendah dari modal
                </span>
              )}
            </div>

            {editingProduct && trackStock && editingProduct.stock > 0 && (
              <p className="mt-2.5 rounded-lg border border-border-soft bg-card px-3 py-2 text-[11px] leading-relaxed text-text-muted tabular-nums">
                Stok tersedia saat ini:{' '}
                <strong className="text-brand-navy">
                  {editingProduct.stock} {unit}
                </strong>{' '}
                dengan nilai aset barang{' '}
                <strong className="text-accent-teal">
                  {formatRupiah(
                    editingProduct.stock_asset_value ??
                      editingProduct.stock * editingProduct.cost_price
                  )}
                </strong>{' '}
                (rata-rata{' '}
                {formatRupiah(editingProduct.avg_cost_price ?? editingProduct.cost_price)}/{unit}).
                Mengubah harga modal di atas hanya mengatur harga jual berikutnya dan tidak mengubah
                harga beli stok yang sudah ada.
              </p>
            )}
          </div>

          {/* Pelacakan Stok untuk Produk Fisik & Produk Digital (opsional) */}
          {canTrackStock && (
            <div className="rounded-xl border border-border-soft bg-card p-4">
              <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-text-primary">
                <input
                  type="checkbox"
                  checked={trackStock}
                  onChange={(e) => setTrackStock(e.target.checked)}
                  className="h-4 w-4 accent-brand-orange"
                />
                <span>Lacak stok item ini di Kartu Stok</span>
              </label>

              {trackStock && (
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {!editingProduct && (
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-text-primary">
                        Stok Awal ({unit})
                      </label>
                      <NumberInput
                        min={0}
                        emptyWhenZero
                        value={stock}
                        onValueChange={setStock}
                        placeholder="0"
                        className="input-ranum w-full px-3 py-2 text-sm tabular-nums"
                      />
                    </div>
                  )}
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-text-primary">
                      Batas Stok Menipis ({unit})
                    </label>
                    <NumberInput
                      min={0}
                      emptyWhenZero
                      value={minStock}
                      onValueChange={setMinStock}
                      placeholder="0"
                      className="input-ranum w-full px-3 py-2 text-sm tabular-nums"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2.5 border-t border-border-soft pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-border-soft px-4 py-2 text-sm font-semibold text-text-primary hover:bg-subtle"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting || categories.length === 0}
              className="btn-primary px-5 py-2 text-sm"
            >
              {submitting ? 'Menyimpan...' : editingProduct ? 'Simpan Perubahan' : 'Tambah Produk'}
            </button>
          </div>
        </form>
      </div>

      <ConfirmDialog
        isOpen={Boolean(pendingUpdate)}
        title="Konfirmasi Perubahan Produk"
        description={
          willDisableTrackedStock
            ? 'PERHATIAN: Mematikan pelacakan stok akan menolkan sisa stok tercatat dan batch FIFO produk ini dengan catatan di Kartu Stok.'
            : 'Pastikan perubahan nama, harga modal, dan harga jual sudah benar. Transaksi lama tidak akan berubah dan perubahan ini dicatat di Log Aktivitas.'
        }
        details={updateDiffDetails}
        tone={willDisableTrackedStock ? 'danger' : 'warning'}
        confirmLabel="Ya, Simpan Perubahan"
        loading={submitting}
        onCancel={() => setPendingUpdate(null)}
        onConfirm={handleConfirmUpdate}
      />
    </div>
  );
}
