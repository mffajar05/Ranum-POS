import type { RefObject } from 'react';
import {
  AlertTriangle,
  Barcode,
  FileText,
  Package,
  Plus,
  Printer,
  Search,
  Sparkles,
  Wifi
} from 'lucide-react';
import type { Category, ItemType, OwnerProduct, PublicProduct } from '@/types/pos';
import { formatRupiah } from '@/lib/format';

interface ProductGridProps {
  products: Array<PublicProduct | OwnerProduct>;
  categories: Category[];
  loading?: boolean;
  activeCategory: number | 'ALL';
  searchQuery: string;
  scannerEnabled: boolean;
  searchInputRef: RefObject<HTMLInputElement>;
  onSearchChange: (q: string) => void;
  onCategoryChange: (cat: number | 'ALL') => void;
  onToggleScanner: () => void;
  onOpenCustomItem: () => void;
  onSelectProduct: (product: PublicProduct | OwnerProduct) => void;
}

function CategoryBadgeIcon({ type }: { type: ItemType }) {
  switch (type) {
    case 'PRODUCT':
      return <Package className="h-3.5 w-3.5" />;
    case 'SERVICE':
      return <Printer className="h-3.5 w-3.5" />;
    case 'PPOB':
      return <Wifi className="h-3.5 w-3.5" />;
    default:
      return <Sparkles className="h-3.5 w-3.5" />;
  }
}

function getBadgeColor(type: ItemType): string {
  switch (type) {
    case 'PRODUCT':
      return 'bg-accent-periwinkle/20 text-brand-navy';
    case 'SERVICE':
      return 'bg-accent-teal/15 text-accent-teal';
    case 'PPOB':
      return 'bg-accent-mustard/30 text-text-primary';
    default:
      return 'bg-subtle text-text-muted';
  }
}

export function ProductGrid({
  products,
  categories,
  loading = false,
  activeCategory,
  searchQuery,
  scannerEnabled,
  searchInputRef,
  onSearchChange,
  onCategoryChange,
  onToggleScanner,
  onOpenCustomItem,
  onSelectProduct
}: ProductGridProps) {
  return (
    <div className="flex h-full min-h-0 flex-col gap-3.5">
      {/* Bar Atas: Pencarian + Pil Scanner + Item Cepat */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Cari nama barang, layanan, atau barcode... (F1)"
            className="input-ranum w-full bg-card py-2.5 pl-9 pr-3 text-sm"
          />
        </div>

        {/* Pil Toggle Cepat Scanner Barcode */}
        <button
          type="button"
          onClick={onToggleScanner}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors ${
            scannerEnabled
              ? 'border-accent-teal/40 bg-accent-teal/15 text-accent-teal'
              : 'border-border-soft bg-card text-text-muted hover:border-brand-navy/40 hover:text-text-primary'
          }`}
          title="Aktifkan atau matikan pemindai barcode USB / Bluetooth"
        >
          <Barcode className="h-4 w-4" />
          <span>{scannerEnabled ? 'Scanner Aktif' : 'Mode Manual'}</span>
        </button>

        {/* Tombol + Item Cepat */}
        <button
          type="button"
          onClick={onOpenCustomItem}
          className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
        >
          <Plus className="h-4 w-4" />
          <span>Item Cepat</span>
        </button>
      </div>

      {/* Pil Filter Kategori */}
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => onCategoryChange('ALL')}
          className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
            activeCategory === 'ALL'
              ? 'bg-brand-orange text-white'
              : 'bg-subtle text-text-primary hover:bg-border-soft/70'
          }`}
        >
          Semua
        </button>
        {categories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => onCategoryChange(cat.id)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              activeCategory === cat.id
                ? 'bg-brand-orange text-white'
                : 'bg-subtle text-text-primary hover:bg-border-soft/70'
            }`}
          >
            {cat.name}
          </button>
        ))}
      </div>

      {/* Grid Kartu Produk / Jasa */}
      <div className="min-h-0 flex-1 overflow-y-auto pr-1">
        {loading ? (
          <div className="card-ranum flex flex-col items-center justify-center px-6 py-12 text-center text-xs text-text-muted">
            Memuat katalog produk...
          </div>
        ) : products.length > 0 ? (
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
            {products.map((item) => {
              const isTracked = item.track_stock === 1;
              const isZeroOrMinus = isTracked && item.stock <= 0;
              const isLow = isTracked && item.stock > 0 && item.stock <= item.min_stock;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectProduct(item)}
                  className="card-ranum group flex flex-col justify-between p-3.5 text-left transition-all hover:border-brand-orange hover:shadow-md active:scale-[0.99]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${getBadgeColor(
                          item.item_type
                        )}`}
                      >
                        <CategoryBadgeIcon type={item.item_type} />
                        <span className="truncate">{item.category_name || item.item_type}</span>
                      </span>

                      {isTracked && (
                        <span
                          className={`inline-flex items-center gap-0.5 text-[11px] font-semibold tabular-nums ${
                            isZeroOrMinus
                              ? 'text-danger'
                              : isLow
                                ? 'text-brand-orange-hover'
                                : 'text-accent-teal'
                          }`}
                        >
                          {(isZeroOrMinus || isLow) && <AlertTriangle className="h-3 w-3" />}
                          {item.stock} {item.unit}
                        </span>
                      )}
                    </div>

                    <h3 className="mt-2 line-clamp-2 text-sm font-bold leading-snug text-text-primary group-hover:text-brand-navy">
                      {item.name}
                    </h3>
                    {item.sku && (
                      <p className="mt-0.5 truncate text-[11px] text-text-muted">{item.sku}</p>
                    )}
                  </div>

                  <div className="mt-3 flex items-baseline justify-between border-t border-border-soft/70 pt-2.5">
                    <span className="text-base font-bold text-brand-navy tabular-nums">
                      {item.item_type === 'PPOB'
                        ? `Admin ${formatRupiah(item.sell_price)}`
                        : formatRupiah(item.sell_price)}
                    </span>
                    <span className="text-[11px] text-text-muted">/{item.unit}</span>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="card-ranum flex flex-col items-center justify-center px-6 py-12 text-center text-text-muted">
            <FileText className="mb-2 h-8 w-8 opacity-40" />
            <p className="text-sm font-semibold text-text-primary">
              {searchQuery.trim() || activeCategory !== 'ALL'
                ? 'Produk tidak ditemukan'
                : 'Belum ada produk di katalog'}
            </p>
            <p className="mt-1 max-w-sm text-xs leading-relaxed">
              {searchQuery.trim() || activeCategory !== 'ALL' ? (
                <>
                  Coba kata kunci lain atau gunakan tombol <strong>+ Item Cepat</strong>.
                </>
              ) : (
                <>
                  Pemilik Toko dapat menambahkan kategori &amp; produk di menu{' '}
                  <strong>Produk &amp; Stok</strong>, atau transaksi langsung memakai tombol{' '}
                  <strong>+ Item Cepat</strong>.
                </>
              )}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
