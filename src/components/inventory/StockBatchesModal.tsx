import { useCallback, useEffect, useState } from 'react';
import { Layers, Truck, X } from 'lucide-react';
import type { OwnerProduct, StockBatchItem } from '@/types/pos';
import { formatDateTimeId, formatRupiah } from '@/lib/format';
import { getPosApi, unwrapResult } from '@/lib/ipc';
import { useToastStore } from '@/store/useToastStore';

interface StockBatchesModalProps {
  isOpen: boolean;
  product: OwnerProduct | null;
  onClose: () => void;
}

const SOURCE_LABELS: Record<string, string> = {
  INITIAL: 'Stok Awal',
  RESTOCK: 'Belanja Supplier',
  ADJUSTMENT: 'Penyesuaian Stok',
  MIGRATION: 'Stok Awal',
  VOID_RETURN: 'Kembali dari Transaksi Batal'
};

export function StockBatchesModal({ isOpen, product, onClose }: StockBatchesModalProps) {
  const showToast = useToastStore((s) => s.showToast);
  const [batches, setBatches] = useState<StockBatchItem[]>([]);
  const [includeExhausted, setIncludeExhausted] = useState(false);
  const [loading, setLoading] = useState(false);

  const loadBatches = useCallback(async () => {
    if (!isOpen) return;
    setLoading(true);
    try {
      const data = unwrapResult(
        await getPosApi().listStockBatches(product?.id ?? null, includeExhausted)
      );
      setBatches(data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat rincian aset stok.', 'error');
    } finally {
      setLoading(false);
    }
  }, [isOpen, product?.id, includeExhausted, showToast]);

  useEffect(() => {
    if (!isOpen) return;
    setIncludeExhausted(false);
  }, [isOpen, product?.id]);

  useEffect(() => {
    void loadBatches();
  }, [loadBatches]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const activeBatches = batches.filter((b) => b.qty_remaining > 0);
  const totalRemainingQty = activeBatches.reduce((sum, b) => sum + b.qty_remaining, 0);
  const totalAssetValue = activeBatches.reduce((sum, b) => sum + b.batch_asset_value, 0);
  const weightedAvgCost =
    totalRemainingQty > 0 ? Math.round(totalAssetValue / totalRemainingQty) : 0;

  // Tandai stok masuk paling awal per produk sebagai urutan terjual pertama
  const firstActiveBatchByProduct = new Set<number>();
  const seenProducts = new Set<number>();
  for (const b of batches) {
    if (b.qty_remaining > 0 && !seenProducts.has(b.product_id)) {
      seenProducts.add(b.product_id);
      firstActiveBatchByProduct.add(b.id);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4"
    >
      <div className="card-ranum max-h-[90vh] w-full max-w-4xl overflow-y-auto p-6">
        <div className="mb-4 flex items-start justify-between gap-3 border-b border-border-soft pb-3">
          <div>
            <div className="flex items-center gap-2">
              <Layers className="h-5 w-5 text-brand-orange" />
              <h3 className="text-base font-bold text-brand-navy">
                {product
                  ? `Rincian Stok & Harga Beli — ${product.name}`
                  : 'Rincian Aset Stok Aktif di Toko'}
              </h3>
            </div>
            <p className="mt-0.5 text-xs text-text-muted">
              Stok yang masuk lebih dulu otomatis terjual lebih dulu agar hitungan modal &amp; keuntungan selalu tepat.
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

        {/* Kartu Ringkasan Stok */}
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-border-soft bg-subtle/50 p-3">
            <p className="text-[11px] font-medium text-text-muted">Kedatangan Stok Aktif</p>
            <p className="mt-1 text-lg font-bold text-brand-navy tabular-nums">
              {activeBatches.length} kali masuk
            </p>
          </div>
          <div className="rounded-xl border border-border-soft bg-subtle/50 p-3">
            <p className="text-[11px] font-medium text-text-muted">Total Barang Tersedia</p>
            <p className="mt-1 text-lg font-bold text-brand-navy tabular-nums">
              {totalRemainingQty} {product ? product.unit : 'unit'}
            </p>
          </div>
          <div className="rounded-xl border border-border-soft bg-subtle/50 p-3">
            <p className="text-[11px] font-medium text-text-muted">Total Nilai Aset</p>
            <p className="mt-1 text-lg font-bold text-accent-teal tabular-nums">
              {formatRupiah(totalAssetValue)}
            </p>
          </div>
          <div className="rounded-xl border border-border-soft bg-subtle/50 p-3">
            <p className="text-[11px] font-medium text-text-muted">
              {product ? 'Modal Rata-Rata' : 'Rata-Rata Modal'}
            </p>
            <p className="mt-1 text-lg font-bold text-brand-navy tabular-nums">
              {product
                ? `${formatRupiah(weightedAvgCost)}/${product.unit}`
                : weightedAvgCost > 0
                  ? `~${formatRupiah(weightedAvgCost)}`
                  : '—'}
            </p>
          </div>
        </div>

        <div className="mb-3 flex items-center justify-between gap-2">
          {product ? (
            <p className="text-xs text-text-muted tabular-nums">
              Harga Jual saat ini:{' '}
              <strong className="text-brand-navy">{formatRupiah(product.sell_price)}</strong>/
              {product.unit}
            </p>
          ) : (
            <span />
          )}

          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-text-primary">
            <input
              type="checkbox"
              checked={includeExhausted}
              onChange={(e) => setIncludeExhausted(e.target.checked)}
              className="h-4 w-4 accent-brand-orange"
            />
            <span>Tampilkan stok lama yang sudah habis</span>
          </label>
        </div>

        <div className="overflow-x-auto rounded-xl border border-border-soft">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border-soft bg-subtle font-semibold text-text-muted">
                {!product && <th className="whitespace-nowrap px-3.5 py-2.5">Barang</th>}
                <th className="whitespace-nowrap px-3.5 py-2.5">Urutan Terjual</th>
                <th className="whitespace-nowrap px-3.5 py-2.5">Waktu Masuk</th>
                <th className="whitespace-nowrap px-3.5 py-2.5">Asal / Supplier</th>
                <th className="whitespace-nowrap px-3.5 py-2.5 text-right">Sisa / Awal</th>
                <th className="whitespace-nowrap px-3.5 py-2.5 text-right">Harga Beli</th>
                <th className="whitespace-nowrap px-3.5 py-2.5 text-right">Nilai Aset Sisa</th>
                <th className="whitespace-nowrap px-3.5 py-2.5">Catatan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-soft">
              {batches.map((b) => {
                const isNextOut = firstActiveBatchByProduct.has(b.id);
                const isExhausted = b.qty_remaining <= 0;
                return (
                  <tr
                    key={b.id}
                    className={`hover:bg-subtle/40 ${isExhausted ? 'opacity-55' : ''}`}
                  >
                    {!product && (
                      <td className="px-3.5 py-2.5 font-semibold text-text-primary">
                        {b.product_name}
                      </td>
                    )}
                    <td className="whitespace-nowrap px-3.5 py-2.5">
                      {isExhausted ? (
                        <span className="rounded-full bg-subtle px-2 py-0.5 text-[10px] font-semibold text-text-muted">
                          Sudah Habis
                        </span>
                      ) : isNextOut ? (
                        <span className="rounded-full bg-accent-teal/15 px-2 py-0.5 text-[10px] font-bold text-accent-teal">
                          Terjual Duluan
                        </span>
                      ) : (
                        <span className="rounded-full bg-brand-navy/10 px-2 py-0.5 text-[10px] font-semibold text-brand-navy">
                          Urutan Berikutnya
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5 text-text-muted tabular-nums">
                      {formatDateTimeId(b.created_at)}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5">
                      {b.supplier_name ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-brand-orange/15 px-2 py-0.5 font-semibold text-brand-orange">
                          <Truck className="h-3 w-3" />
                          {b.supplier_name}
                        </span>
                      ) : (
                        <span className="text-text-muted">
                          {SOURCE_LABELS[b.source_reason] ?? b.source_reason}
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-semibold tabular-nums">
                      <span className={isExhausted ? 'text-text-muted' : 'text-brand-navy'}>
                        {b.qty_remaining}
                      </span>
                      <span className="text-text-muted">
                        {' '}
                        / {b.qty_initial} {b.product_unit}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-semibold text-text-primary tabular-nums">
                      {formatRupiah(b.unit_cost)}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-bold text-accent-teal tabular-nums">
                      {formatRupiah(b.batch_asset_value)}
                    </td>
                    <td
                      className="max-w-[200px] truncate px-3.5 py-2.5 text-text-muted"
                      title={b.note ?? ''}
                    >
                      {b.note || '-'}
                    </td>
                  </tr>
                );
              })}

              {loading && batches.length === 0 && (
                <tr>
                  <td
                    colSpan={product ? 7 : 8}
                    className="px-4 py-8 text-center text-sm text-text-muted"
                  >
                    Memuat rincian aset stok...
                  </td>
                </tr>
              )}

              {!loading && batches.length === 0 && (
                <tr>
                  <td
                    colSpan={product ? 7 : 8}
                    className="px-4 py-8 text-center text-sm text-text-muted"
                  >
                    Belum ada aset stok aktif untuk ditampilkan.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary px-5 py-2 text-xs font-semibold"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}
