import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Edit3, Layers, Plus, Power, RotateCcw, Search } from 'lucide-react';
import type {
  Category,
  OwnerProduct,
  ProductCreateInput,
  ProductUpdateInput
} from '@/types/pos';
import { calculateMarginStats } from '@/lib/calculations';
import { formatRupiah } from '@/lib/format';
import { getPosApi, unwrapResult } from '@/lib/ipc';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useToastStore } from '@/store/useToastStore';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { CategoryManagerModal } from '@/components/products/CategoryManagerModal';
import { ProductFormModal } from '@/components/products/ProductFormModal';
import { StockBatchesModal } from '@/components/inventory/StockBatchesModal';
import { StockMovementTab } from '@/components/inventory/StockMovementTab';
import { SupplierTab } from '@/components/inventory/SupplierTab';

export function ProductsPage() {
  const settings = useSettingsStore((s) => s.settings);
  const showToast = useToastStore((s) => s.showToast);

  const [tab, setTab] = useState<'catalog' | 'stock' | 'suppliers'>('catalog');
  const [products, setProducts] = useState<OwnerProduct[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<number | 'ALL'>('ALL');
  const [showInactive, setShowInactive] = useState(false);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<OwnerProduct | null>(null);
  const [batchInspectorProduct, setBatchInspectorProduct] = useState<OwnerProduct | null>(null);
  const [toggleTarget, setToggleTarget] = useState<OwnerProduct | null>(null);
  const [toggling, setToggling] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const api = getPosApi();
      const [prodRes, catRes] = await Promise.all([api.listProducts(), api.listCategories()]);
      const loadedCategories = unwrapResult(catRes);
      setProducts(unwrapResult(prodRes) as OwnerProduct[]);
      setCategories(loadedCategories);
      setCategoryFilter((prev) =>
        prev === 'ALL' || loadedCategories.some((c) => c.id === prev) ? prev : 'ALL'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat katalog produk.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreate = async (input: ProductCreateInput) => {
    try {
      const created = unwrapResult(await getPosApi().createProduct(input));
      showToast(`Produk "${created.name}" berhasil ditambahkan.`, 'success');
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menambah produk.', 'error');
      throw err;
    }
  };

  const handleUpdate = async (input: ProductUpdateInput) => {
    try {
      const updated = unwrapResult(await getPosApi().updateProduct(input));
      showToast(`Produk "${updated.name}" berhasil diperbarui.`, 'success');
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui produk.', 'error');
      throw err;
    }
  };

  const handleConfirmToggleActive = async () => {
    if (!toggleTarget) return;
    setToggling(true);
    try {
      const nextActive = toggleTarget.is_active !== 1;
      unwrapResult(await getPosApi().toggleProductActive(toggleTarget.id, nextActive));
      showToast(
        `Produk "${toggleTarget.name}" berhasil ${nextActive ? 'diaktifkan kembali' : 'dinonaktifkan'}.`,
        'info'
      );
      setToggleTarget(null);
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengubah status produk.', 'error');
    } finally {
      setToggling(false);
    }
  };

  const hasFilter = Boolean(search.trim() || categoryFilter !== 'ALL' || showInactive);

  const filteredProducts = products.filter((p) => {
    if (!showInactive && p.is_active !== 1) return false;
    if (categoryFilter !== 'ALL' && p.category_id !== categoryFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      (p.sku ? p.sku.toLowerCase().includes(q) : false)
    );
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-brand-navy">Produk &amp; Stok</h2>
          <p className="text-sm text-text-muted">
            Kelola daftar barang &amp; layanan, harga jual, dan catatan keluar-masuk stok toko.
          </p>
        </div>

        {tab === 'catalog' && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsCategoryModalOpen(true)}
              className="btn-secondary inline-flex items-center gap-2 px-3.5 py-2 text-sm"
            >
              <Layers className="h-4 w-4" />
              <span>Kelola Kategori</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (categories.length === 0) {
                  showToast(
                    'Buat minimal 1 kategori terlebih dahulu sebelum menambahkan produk.',
                    'info'
                  );
                  setIsCategoryModalOpen(true);
                  return;
                }
                setEditingProduct(null);
                setIsModalOpen(true);
              }}
              className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm"
            >
              <Plus className="h-4 w-4" />
              <span>Tambah Produk / Jasa</span>
            </button>
          </div>
        )}
      </div>

      {/* Sub-Tab Produk & Stok */}
      <div className="flex flex-wrap gap-2 border-b border-border-soft pb-3">
        <button
          type="button"
          onClick={() => setTab('catalog')}
          className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
            tab === 'catalog'
              ? 'bg-brand-orange text-white'
              : 'bg-subtle text-text-primary hover:bg-border-soft/70'
          }`}
        >
          Daftar Produk &amp; Layanan
        </button>
        <button
          type="button"
          onClick={() => setTab('stock')}
          className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
            tab === 'stock'
              ? 'bg-brand-orange text-white'
              : 'bg-subtle text-text-primary hover:bg-border-soft/70'
          }`}
        >
          Keluar-Masuk Stok
        </button>
        <button
          type="button"
          onClick={() => setTab('suppliers')}
          className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
            tab === 'suppliers'
              ? 'bg-brand-orange text-white'
              : 'bg-subtle text-text-primary hover:bg-border-soft/70'
          }`}
        >
          Supplier &amp; Banding Harga
        </button>
      </div>

      {tab === 'catalog' ? (
        <div className="space-y-4">
          {/* Bar Pencarian & Filter */}
          <div className="card-ranum flex flex-wrap items-center gap-3 p-3.5">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama barang atau kode barcode..."
                className="input-ranum w-full py-2 pl-9 pr-3 text-sm"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))
              }
              className="input-ranum px-3 py-2 text-sm"
            >
              <option value="ALL">Semua Kategori</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>

            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-text-primary">
              <input
                type="checkbox"
                checked={showInactive}
                onChange={(e) => setShowInactive(e.target.checked)}
                className="h-4 w-4 accent-brand-orange"
              />
              <span>Tampilkan nonaktif</span>
            </label>

            {hasFilter && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setCategoryFilter('ALL');
                  setShowInactive(false);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-border-soft bg-card px-2.5 py-2 text-xs font-semibold text-text-muted hover:bg-subtle hover:text-text-primary"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset</span>
              </button>
            )}
          </div>

          {/* Tabel Katalog & Margin */}
          <div className="card-ranum overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border-soft bg-subtle text-xs font-semibold text-text-muted">
                    <th className="whitespace-nowrap px-4 py-3">Produk / Kode</th>
                    <th className="whitespace-nowrap px-4 py-3">Kategori</th>
                    <th className="whitespace-nowrap px-4 py-3 text-right">Harga Modal</th>
                    <th className="whitespace-nowrap px-4 py-3 text-right">Harga Jual</th>
                    <th className="whitespace-nowrap px-4 py-3 text-right">Untung / Satuan</th>
                    <th className="whitespace-nowrap px-4 py-3 text-right">Stok</th>
                    <th className="whitespace-nowrap px-4 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-soft">
                  {filteredProducts.map((p) => {
                    const effectiveCost =
                      p.track_stock === 1 && p.stock > 0
                        ? (p.avg_cost_price ?? p.cost_price)
                        : p.cost_price;
                    const stats = calculateMarginStats(effectiveCost, p.sell_price);
                    const activeBatches = p.active_batch_count ?? 0;
                    const hasHighCostBatchRisk =
                      p.track_stock === 1 && p.stock > 0 && (p.max_batch_cost ?? 0) > p.sell_price;
                    const isLowStock = p.track_stock === 1 && p.stock <= p.min_stock;
                    return (
                      <tr
                        key={p.id}
                        className={`hover:bg-subtle/40 ${p.is_active !== 1 ? 'opacity-60' : ''}`}
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-text-primary">{p.name}</span>
                            {p.is_active !== 1 && (
                              <span className="rounded-full bg-danger/10 px-2 py-0.5 text-[10px] font-semibold text-danger">
                                Nonaktif
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-text-muted">
                            {p.sku ? p.sku : 'Tanpa kode'} • Satuan: {p.unit}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <span className="rounded-full bg-subtle px-2.5 py-0.5 text-xs font-semibold text-brand-navy">
                            {p.category_name}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right text-xs tabular-nums">
                          <div className="flex flex-col items-end gap-1">
                            <span className="font-semibold text-text-primary">
                              {formatRupiah(effectiveCost)}
                            </span>
                            {p.track_stock === 1 && activeBatches > 0 && (
                              <button
                                type="button"
                                onClick={() => setBatchInspectorProduct(p)}
                                title="Klik untuk melihat rincian stok masuk & supplier"
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                                  activeBatches > 1
                                    ? 'bg-brand-orange/15 text-brand-orange hover:bg-brand-orange/25'
                                    : 'bg-subtle text-text-muted hover:bg-border-soft hover:text-text-primary'
                                }`}
                              >
                                <Layers className="h-3 w-3" />
                                <span>
                                  {activeBatches > 1
                                    ? `${activeBatches} harga beli (rata-rata)`
                                    : 'Rincian stok'}
                                </span>
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-bold text-brand-navy tabular-nums">
                          {formatRupiah(p.sell_price)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right text-xs tabular-nums">
                          <div className="flex flex-col items-end gap-0.5">
                            <span
                              className={`inline-flex items-center gap-1 font-semibold ${
                                stats.isBelowCost ? 'text-danger' : 'text-accent-teal'
                              }`}
                            >
                              {stats.isBelowCost && <AlertTriangle className="h-3.5 w-3.5" />}
                              {formatRupiah(stats.profit)} ({stats.percent}%)
                            </span>
                            {!stats.isBelowCost && hasHighCostBatchRisk && (
                              <span
                                className="inline-flex items-center gap-1 text-[10px] font-semibold text-danger"
                                title={`Ada stok aktif dengan harga beli ${formatRupiah(p.max_batch_cost ?? 0)} di atas harga jual`}
                              >
                                <AlertTriangle className="h-3 w-3" />
                                <span>Harga beli tertinggi {formatRupiah(p.max_batch_cost ?? 0)}</span>
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right text-xs tabular-nums">
                          {p.track_stock === 1 ? (
                            <span
                              className={`rounded-full px-2.5 py-0.5 font-semibold ${
                                isLowStock
                                  ? 'bg-danger/10 text-danger'
                                  : 'bg-accent-teal/15 text-accent-teal'
                              }`}
                            >
                              {p.stock} {p.unit}
                            </span>
                          ) : (
                            <span className="text-text-muted">—</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingProduct(p);
                                setIsModalOpen(true);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-border-soft bg-card px-2.5 py-1.5 text-xs font-semibold text-brand-navy transition-colors hover:bg-subtle"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setToggleTarget(p)}
                              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                                p.is_active === 1
                                  ? 'border-danger/30 bg-card text-danger hover:bg-danger/10'
                                  : 'border-accent-teal/30 bg-card text-accent-teal hover:bg-accent-teal/10'
                              }`}
                            >
                              <Power className="h-3.5 w-3.5" />
                              <span>{p.is_active === 1 ? 'Nonaktifkan' : 'Aktifkan'}</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {loading && filteredProducts.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-sm text-text-muted">
                        Memuat katalog produk...
                      </td>
                    </tr>
                  )}
                  {!loading && filteredProducts.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-sm text-text-muted">
                        {categories.length === 0 ? (
                          <div className="mx-auto flex max-w-md flex-col items-center gap-3">
                            <p className="font-semibold text-text-primary">
                              Katalog Masih Kosong (0 Kategori &amp; 0 Produk)
                            </p>
                            <p className="text-xs leading-relaxed text-text-muted">
                              Mulai dengan membuat kategori pertama toko Anda (misalnya Pakaian,
                              Elektronik, Produk Digital, atau Jasa Servis), lalu tambahkan
                              produk/jasa.
                            </p>
                            <button
                              type="button"
                              onClick={() => setIsCategoryModalOpen(true)}
                              className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs"
                            >
                              <Layers className="h-4 w-4" />
                              <span>Buat Kategori Pertama</span>
                            </button>
                          </div>
                        ) : products.length === 0 ? (
                          <div className="mx-auto flex max-w-md flex-col items-center gap-3">
                            <p className="font-semibold text-text-primary">
                              Belum ada produk atau layanan terdaftar
                            </p>
                            <p className="text-xs text-text-muted">
                              Tambahkan produk atau jasa pertama Anda agar langsung muncul di layar
                              Kasir.
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingProduct(null);
                                setIsModalOpen(true);
                              }}
                              className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs"
                            >
                              <Plus className="h-4 w-4" />
                              <span>Tambah Produk / Jasa Pertama</span>
                            </button>
                          </div>
                        ) : (
                          <span>Tidak ada produk yang cocok dengan pencarian Anda.</span>
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : tab === 'stock' ? (
        <StockMovementTab
          products={products}
          onStockChanged={loadData}
          onOpenSuppliers={() => setTab('suppliers')}
        />
      ) : (
        <SupplierTab products={products} />
      )}

      <ProductFormModal
        isOpen={isModalOpen}
        categories={categories}
        roundingStep={settings?.price_rounding_step ?? 100}
        editingProduct={editingProduct}
        onClose={() => setIsModalOpen(false)}
        onOpenCategoryManager={() => {
          setIsModalOpen(false);
          setIsCategoryModalOpen(true);
        }}
        onCreate={handleCreate}
        onUpdate={handleUpdate}
      />

      <CategoryManagerModal
        isOpen={isCategoryModalOpen}
        categories={categories}
        onClose={() => setIsCategoryModalOpen(false)}
        onChanged={loadData}
      />

      <StockBatchesModal
        isOpen={Boolean(batchInspectorProduct)}
        product={batchInspectorProduct}
        onClose={() => setBatchInspectorProduct(null)}
      />

      {/* Konfirmasi Nonaktifkan / Aktifkan Produk */}
      <ConfirmDialog
        isOpen={Boolean(toggleTarget)}
        title={
          toggleTarget?.is_active === 1
            ? 'Nonaktifkan Produk dari Katalog?'
            : 'Aktifkan Kembali Produk?'
        }
        description={
          toggleTarget?.is_active === 1
            ? 'Produk yang dinonaktifkan tidak akan muncul di layar Kasir, tetapi seluruh riwayat transaksi lama tetap tersimpan aman.'
            : 'Produk akan muncul kembali di layar Kasir dan dapat dijual seperti biasa.'
        }
        details={
          toggleTarget
            ? [
                { label: 'Nama Produk', value: toggleTarget.name },
                { label: 'Kode / Barcode', value: toggleTarget.sku || 'Tanpa kode' },
                { label: 'Harga Jual', value: formatRupiah(toggleTarget.sell_price) }
              ]
            : undefined
        }
        tone={toggleTarget?.is_active === 1 ? 'danger' : 'primary'}
        confirmLabel={toggleTarget?.is_active === 1 ? 'Ya, Nonaktifkan' : 'Ya, Aktifkan'}
        loading={toggling}
        onCancel={() => setToggleTarget(null)}
        onConfirm={handleConfirmToggleActive}
      />
    </div>
  );
}
