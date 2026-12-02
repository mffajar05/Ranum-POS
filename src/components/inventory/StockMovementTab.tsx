import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Boxes,
  ClipboardCheck,
  FileSpreadsheet,
  Layers,
  RotateCcw,
  Wallet
} from 'lucide-react';
import type {
  OwnerProduct,
  ProductSupplierComparison,
  StockDirection,
  StockLogItem,
  StockMovementInput,
  StockSummary,
  Supplier
} from '@/types/pos';
import { formatDateTimeId, formatRupiah } from '@/lib/format';
import { getPosApi, unwrapResult } from '@/lib/ipc';
import { useToastStore } from '@/store/useToastStore';
import { StockBatchesModal } from './StockBatchesModal';
import { StockMovementModal, type MovementModalMode } from './StockMovementModal';

interface StockMovementTabProps {
  products: OwnerProduct[];
  onStockChanged: () => Promise<void>;
  onOpenSuppliers?: () => void;
}

const REASON_LABELS: Record<string, string> = {
  SALE: 'Terjual di Kasir',
  VOID_RETURN: 'Kembali (Batal)',
  RESTOCK: 'Stok Masuk',
  INTERNAL_USE: 'Dipakai Sendiri',
  DAMAGED_LOST: 'Rusak / Hilang',
  ADJUSTMENT: 'Penyesuaian Stok'
};

export function StockMovementTab({
  products,
  onStockChanged,
  onOpenSuppliers
}: StockMovementTabProps) {
  const showToast = useToastStore((s) => s.showToast);

  const [summary, setSummary] = useState<StockSummary>({
    totalTrackedProducts: 0,
    lowStockCount: 0,
    totalInventoryAssetValue: 0
  });
  const [logs, setLogs] = useState<StockLogItem[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [comparisons, setComparisons] = useState<ProductSupplierComparison[]>([]);
  const [loading, setLoading] = useState(false);

  // Filter Kartu Stok
  const [filterProductId, setFilterProductId] = useState<string>('ALL');
  const [filterSupplierId, setFilterSupplierId] = useState<string>('ALL');
  const [filterDirection, setFilterDirection] = useState<StockDirection | 'ALL'>('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Modal mutasi stok & rincian batch FIFO
  const [modalMode, setModalMode] = useState<MovementModalMode | null>(null);
  const [showAllBatchesModal, setShowAllBatchesModal] = useState(false);

  const trackedProducts = products.filter((p) => p.track_stock === 1 && p.is_active === 1);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const api = getPosApi();
      const [sumRes, logsRes, supRes, compRes] = await Promise.all([
        api.getStockSummary(),
        api.listStockLogs({
          productId: filterProductId === 'ALL' ? null : Number(filterProductId),
          supplierId: filterSupplierId === 'ALL' ? null : Number(filterSupplierId),
          direction: filterDirection,
          startDate: startDate || undefined,
          endDate: endDate || undefined
        }),
        api.listSuppliers(),
        api.getProductSupplierComparison()
      ]);
      setSummary(unwrapResult(sumRes));
      setLogs(unwrapResult(logsRes));
      setSuppliers(unwrapResult(supRes));
      setComparisons(unwrapResult(compRes));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat Kartu Stok.', 'error');
    } finally {
      setLoading(false);
    }
  }, [filterProductId, filterSupplierId, filterDirection, startDate, endDate, showToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleRecordMovement = async (input: StockMovementInput) => {
    try {
      const saved = unwrapResult(await getPosApi().recordStockMovement(input));
      showToast(
        `Mutasi stok "${saved.product_name}" berhasil (${saved.stock_before} → ${saved.stock_after}).`,
        'success'
      );
      await Promise.all([loadData(), onStockChanged()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan perubahan stok.', 'error');
      throw err;
    }
  };

  const handleExportExcel = async () => {
    try {
      const result = unwrapResult(
        await getPosApi().exportStockLogsExcel({
          productId: filterProductId === 'ALL' ? null : Number(filterProductId),
          supplierId: filterSupplierId === 'ALL' ? null : Number(filterSupplierId),
          direction: filterDirection,
          startDate: startDate || undefined,
          endDate: endDate || undefined
        })
      );
      if (result) {
        showToast(`Kartu Stok berhasil diekspor ke Excel (${result.rowCount} baris).`, 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengekspor Excel.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      {/* 3 Kartu Ringkasan Stok */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="card-ranum flex items-center gap-3.5 p-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-navy/10 text-brand-navy">
            <Boxes className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-text-muted">Produk Lacak Stok</p>
            <p className="text-xl font-bold text-brand-navy tabular-nums">
              {summary.totalTrackedProducts}
            </p>
          </div>
        </div>

        <div className="card-ranum flex items-center gap-3.5 p-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent-mustard/25 text-text-primary">
            <AlertTriangle className="h-5 w-5 text-brand-orange-hover" />
          </div>
          <div>
            <p className="text-xs font-medium text-text-muted">Barang Stok Menipis</p>
            <p
              className={`text-xl font-bold tabular-nums ${
                summary.lowStockCount > 0 ? 'text-danger' : 'text-accent-teal'
              }`}
            >
              {summary.lowStockCount}
            </p>
          </div>
        </div>

        <div className="card-ranum flex items-center gap-3.5 p-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent-teal/15 text-accent-teal">
            <Wallet className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-text-muted">Nilai Aset Stok (Harga Modal)</p>
            <p className="text-xl font-bold text-brand-navy tabular-nums">
              {formatRupiah(summary.totalInventoryAssetValue)}
            </p>
          </div>
        </div>
      </div>

      {/* Bar Aksi & Filter */}
      <div className="card-ranum space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={trackedProducts.length === 0}
              onClick={() => setModalMode('RESTOCK')}
              className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
            >
              <ArrowDownLeft className="h-4 w-4" />
              <span>Tambah Stok Masuk</span>
            </button>
            <button
              type="button"
              disabled={trackedProducts.length === 0}
              onClick={() => setModalMode('OUT')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-danger/30 bg-card px-3.5 py-2 text-xs font-semibold text-danger hover:bg-danger/5 disabled:opacity-50"
            >
              <ArrowUpRight className="h-4 w-4" />
              <span>Stok Keluar</span>
            </button>
            <button
              type="button"
              disabled={trackedProducts.length === 0}
              onClick={() => setModalMode('ADJUSTMENT')}
              className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
            >
              <ClipboardCheck className="h-4 w-4" />
              <span>Sesuaikan Stok</span>
            </button>
            <button
              type="button"
              disabled={trackedProducts.length === 0}
              onClick={() => setShowAllBatchesModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border-soft bg-card px-3.5 py-2 text-xs font-semibold text-brand-navy hover:bg-subtle disabled:opacity-50"
            >
              <Layers className="h-4 w-4 text-brand-orange" />
              <span>Rincian Aset Stok</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border-soft bg-card px-3.5 py-2 text-xs font-semibold text-brand-navy hover:bg-subtle"
          >
            <FileSpreadsheet className="h-4 w-4 text-accent-teal" />
            <span>Ekspor Excel (.xlsx)</span>
          </button>
        </div>

        <div className="flex flex-wrap items-end gap-2.5 border-t border-border-soft pt-3">
          <div className="min-w-[155px] flex-1">
            <label className="mb-1 block text-[11px] font-semibold text-text-muted">Produk</label>
            <select
              value={filterProductId}
              onChange={(e) => setFilterProductId(e.target.value)}
              className="input-ranum w-full px-3 py-2 text-xs"
            >
              <option value="ALL">Semua Produk</option>
              {trackedProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="min-w-[150px] flex-1">
            <label className="mb-1 block text-[11px] font-semibold text-text-muted">Supplier</label>
            <select
              value={filterSupplierId}
              onChange={(e) => setFilterSupplierId(e.target.value)}
              className="input-ranum w-full px-3 py-2 text-xs"
            >
              <option value="ALL">Semua Supplier</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="min-w-[150px] flex-1">
            <label className="mb-1 block text-[11px] font-semibold text-text-muted">
              Jenis Perubahan
            </label>
            <select
              value={filterDirection}
              onChange={(e) => setFilterDirection(e.target.value as StockDirection | 'ALL')}
              className="input-ranum w-full px-3 py-2 text-xs"
            >
              <option value="ALL">Semua Perubahan</option>
              <option value="IN">Stok Masuk</option>
              <option value="OUT">Stok Keluar</option>
              <option value="ADJUST">Penyesuaian Stok</option>
            </select>
          </div>

          <div className="min-w-[140px] flex-1">
            <label className="mb-1 block text-[11px] font-semibold text-text-muted">
              Dari Tanggal
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                const v = e.target.value;
                setStartDate(v);
                if (v && endDate && v > endDate) setEndDate(v);
              }}
              className="input-ranum w-full px-3 py-2 text-xs"
              aria-label="Tanggal mulai"
            />
          </div>

          <div className="min-w-[140px] flex-1">
            <label className="mb-1 block text-[11px] font-semibold text-text-muted">
              Sampai Tanggal
            </label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                const v = e.target.value;
                setEndDate(v);
                if (v && startDate && v < startDate) setStartDate(v);
              }}
              className="input-ranum w-full px-3 py-2 text-xs"
              aria-label="Tanggal akhir"
            />
          </div>

          {(filterProductId !== 'ALL' ||
            filterSupplierId !== 'ALL' ||
            filterDirection !== 'ALL' ||
            startDate ||
            endDate) && (
            <button
              type="button"
              onClick={() => {
                setFilterProductId('ALL');
                setFilterSupplierId('ALL');
                setFilterDirection('ALL');
                setStartDate('');
                setEndDate('');
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-border-soft bg-card px-2.5 py-2 text-xs font-semibold text-text-muted hover:bg-subtle hover:text-text-primary"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* Tabel Kartu Stok */}
      <div className="card-ranum overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border-soft bg-subtle text-xs font-semibold text-text-muted">
                <th className="px-4 py-3">Waktu</th>
                <th className="px-4 py-3">Produk</th>
                <th className="px-4 py-3">Alasan</th>
                <th className="px-4 py-3 text-right">Sebelum</th>
                <th className="px-4 py-3 text-right">Perubahan</th>
                <th className="px-4 py-3 text-right">Sesudah</th>
                <th className="px-4 py-3 text-right">Modal/Unit</th>
                <th className="px-4 py-3">Supplier</th>
                <th className="px-4 py-3">Petugas</th>
                <th className="px-4 py-3">Catatan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-soft">
              {logs.map((log) => (
                <tr key={log.id} className="hover:bg-subtle/50">
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-text-muted tabular-nums">
                    {formatDateTimeId(log.created_at)}
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-text-primary">{log.product_name}</p>
                    {log.product_sku && (
                      <p className="text-[11px] text-text-muted">{log.product_sku}</p>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <span
                      className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        log.direction === 'IN'
                          ? 'bg-accent-teal/15 text-accent-teal'
                          : log.direction === 'OUT'
                            ? 'bg-danger/10 text-danger'
                            : 'bg-brand-navy/10 text-brand-navy'
                      }`}
                    >
                      {REASON_LABELS[log.reason] ?? log.reason}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right text-xs text-text-muted tabular-nums">
                    {log.stock_before}
                  </td>
                  <td
                    className={`whitespace-nowrap px-4 py-3 text-right text-xs font-bold tabular-nums ${
                      log.change_qty > 0
                        ? 'text-accent-teal'
                        : log.change_qty < 0
                          ? 'text-danger'
                          : 'text-text-muted'
                    }`}
                  >
                    {log.change_qty > 0 ? `+${log.change_qty}` : log.change_qty} {log.product_unit}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right text-xs font-bold text-brand-navy tabular-nums">
                    {log.stock_after}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right text-xs text-text-primary tabular-nums">
                    {formatRupiah(log.unit_cost_snapshot)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs">
                    {log.supplier_name ? (
                      <span className="inline-block rounded-md bg-brand-orange/15 px-2 py-0.5 font-semibold text-brand-orange">
                        {log.supplier_name}
                      </span>
                    ) : (
                      <span className="text-text-muted">-</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-text-primary">
                    {log.user_name}
                  </td>
                  <td className="max-w-xs truncate px-4 py-3 text-xs text-text-muted" title={log.note ?? ''}>
                    {log.note || '-'}
                  </td>
                </tr>
              ))}
              {loading && logs.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-sm text-text-muted">
                    Memuat riwayat kartu stok...
                  </td>
                </tr>
              )}
              {!loading && logs.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-sm text-text-muted">
                    Belum ada catatan perubahan stok sesuai filter yang dipilih.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <StockBatchesModal
        isOpen={showAllBatchesModal}
        product={
          filterProductId !== 'ALL'
            ? (trackedProducts.find((p) => p.id === Number(filterProductId)) ?? null)
            : null
        }
        onClose={() => setShowAllBatchesModal(false)}
      />

      <StockMovementModal
        isOpen={modalMode !== null}
        mode={modalMode ?? 'RESTOCK'}
        trackedProducts={trackedProducts}
        suppliers={suppliers}
        comparisons={comparisons}
        onClose={() => setModalMode(null)}
        onJumpToSuppliers={
          onOpenSuppliers
            ? () => {
                setModalMode(null);
                onOpenSuppliers();
              }
            : undefined
        }
        onSubmit={handleRecordMovement}
      />
    </div>
  );
}
