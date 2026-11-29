import { useEffect, useState, type FormEvent } from 'react';
import { Edit3, FolderPlus, Layers, Trash2, X } from 'lucide-react';
import type {
  Category,
  CategoryCreateInput,
  CategoryUpdateInput,
  ItemType,
  MarginType
} from '@/types/pos';
import { formatRupiah } from '@/lib/format';
import { getPosApi, unwrapResult } from '@/lib/ipc';
import { useToastStore } from '@/store/useToastStore';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';

interface CategoryManagerModalProps {
  isOpen: boolean;
  categories: Category[];
  onClose: () => void;
  onChanged: () => Promise<void>;
}

const ITEM_TYPE_OPTIONS: { value: ItemType; label: string }[] = [
  { value: 'PRODUCT', label: 'Barang Fisik (Lacak Stok)' },
  { value: 'SERVICE', label: 'Jasa (Print / Fotokopi / dll.)' },
  { value: 'PPOB', label: 'Pembayaran Online (PPOB)' },
  { value: 'CUSTOM', label: 'Lainnya' }
];

const ITEM_TYPE_LABEL_MAP: Record<ItemType, string> = Object.fromEntries(
  ITEM_TYPE_OPTIONS.map((o) => [o.value, o.label])
) as Record<ItemType, string>;

export function CategoryManagerModal({
  isOpen,
  categories,
  onClose,
  onChanged
}: CategoryManagerModalProps) {
  const showToast = useToastStore((s) => s.showToast);

  const [editing, setEditing] = useState<Category | null>(null);
  const [name, setName] = useState('');
  const [defaultItemType, setDefaultItemType] = useState<ItemType>('PRODUCT');
  const [defaultMarginType, setDefaultMarginType] = useState<MarginType>('PERCENT');
  const [defaultMarginValue, setDefaultMarginValue] = useState<number>(25);
  const [sortOrder, setSortOrder] = useState<number>(categories.length + 1);
  const [submitting, setSubmitting] = useState(false);

  const [pendingUpdate, setPendingUpdate] = useState<CategoryUpdateInput | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Category | null>(null);
  const [deleting, setDeleting] = useState(false);

  const resetForm = (nextOrder = categories.length + 1) => {
    setEditing(null);
    setName('');
    setDefaultItemType('PRODUCT');
    setDefaultMarginType('PERCENT');
    setDefaultMarginValue(25);
    setSortOrder(nextOrder);
  };

  useEffect(() => {
    if (!isOpen) return;
    resetForm(categories.length + 1);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !pendingUpdate && !deleteTarget) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, pendingUpdate, deleteTarget, onClose]);

  if (!isOpen) return null;

  const startEdit = (cat: Category) => {
    setEditing(cat);
    setName(cat.name);
    setDefaultItemType(cat.default_item_type);
    setDefaultMarginType(cat.default_margin_type);
    setDefaultMarginValue(cat.default_margin_value);
    setSortOrder(cat.sort_order);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const payload: CategoryCreateInput = {
      name: name.trim(),
      defaultItemType,
      defaultMarginType,
      defaultMarginValue: defaultMarginType === 'MANUAL' ? 0 : defaultMarginValue,
      sortOrder
    };

    if (editing) {
      setPendingUpdate({ ...payload, id: editing.id });
      return;
    }

    setSubmitting(true);
    try {
      const created = unwrapResult(await getPosApi().createCategory(payload));
      showToast(`Kategori "${created.name}" berhasil ditambahkan.`, 'success');
      await onChanged();
      resetForm(categories.length + 2);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menambahkan kategori.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmUpdate = async () => {
    if (!pendingUpdate) return;
    setSubmitting(true);
    try {
      const updated = unwrapResult(await getPosApi().updateCategory(pendingUpdate));
      showToast(`Kategori "${updated.name}" berhasil diperbarui.`, 'success');
      setPendingUpdate(null);
      await onChanged();
      resetForm(categories.length + 1);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui kategori.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      unwrapResult(await getPosApi().deleteCategory(deleteTarget.id));
      showToast(`Kategori "${deleteTarget.name}" berhasil dihapus.`, 'info');
      if (editing?.id === deleteTarget.id) {
        resetForm(categories.length);
      }
      setDeleteTarget(null);
      await onChanged();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus kategori.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const formatMarginLabel = (cat: Category) => {
    if (cat.default_margin_type === 'MANUAL') return 'Harga Manual';
    if (cat.default_margin_type === 'PERCENT') return `Margin ${cat.default_margin_value}%`;
    return `Margin ${formatRupiah(cat.default_margin_value)}`;
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/45 p-4"
    >
      <div className="card-ranum flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border-soft px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-navy/10 text-brand-navy">
              <Layers className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-brand-navy">Kelola Kategori Produk</h3>
              <p className="text-xs text-text-muted">
                Tambah, ubah, atur urutan, atau hapus kategori produk &amp; layanan toko Anda.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-text-muted hover:bg-subtle hover:text-text-primary"
            aria-label="Tutup modal kategori"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body Split */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 overflow-y-auto p-6 lg:grid-cols-12">
          {/* Form Tambah / Edit Kategori */}
          <form
            onSubmit={handleSubmit}
            className="h-fit space-y-3.5 rounded-xl border border-border-soft bg-subtle/50 p-4 lg:col-span-5"
          >
            <div className="flex items-center justify-between border-b border-border-soft pb-2.5">
              <div className="flex items-center gap-2">
                <FolderPlus className="h-4 w-4 text-brand-orange" />
                <h4 className="text-sm font-bold text-brand-navy">
                  {editing ? 'Edit Kategori' : 'Tambah Kategori Baru'}
                </h4>
              </div>
              {editing && (
                <button
                  type="button"
                  onClick={() => resetForm(categories.length + 1)}
                  className="text-xs font-semibold text-text-muted hover:text-text-primary"
                >
                  Batal Edit
                </button>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-text-primary">
                Nama Kategori *
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Contoh: Kertas & Buku, Aksesoris, Jasa Desain"
                className="input-ranum w-full bg-card px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-text-primary">
                Tipe Item Bawaan *
              </label>
              <select
                value={defaultItemType}
                onChange={(e) => setDefaultItemType(e.target.value as ItemType)}
                className="input-ranum w-full bg-card px-3 py-2 text-sm"
              >
                {ITEM_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-text-primary">
                  Mode Margin Bawaan
                </label>
                <select
                  value={defaultMarginType}
                  onChange={(e) => {
                    const next = e.target.value as MarginType;
                    setDefaultMarginType(next);
                    if (next === 'MANUAL') setDefaultMarginValue(0);
                  }}
                  className="input-ranum w-full bg-card px-2.5 py-2 text-xs"
                >
                  <option value="PERCENT">Margin Persen (%)</option>
                  <option value="FIXED">Margin Nominal (Rp)</option>
                  <option value="MANUAL">Harga Manual</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-text-primary">
                  {defaultMarginType === 'PERCENT'
                    ? 'Nilai (%)'
                    : defaultMarginType === 'FIXED'
                      ? 'Nominal (Rp)'
                      : 'Nilai'}
                </label>
                <input
                  type="number"
                  min={0}
                  step={1}
                  disabled={defaultMarginType === 'MANUAL'}
                  value={defaultMarginValue === 0 ? '' : defaultMarginValue}
                  placeholder="0"
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) =>
                    setDefaultMarginValue(Math.max(0, parseInt(e.target.value || '0', 10)))
                  }
                  className="input-ranum w-full bg-card px-2.5 py-2 text-right text-xs font-semibold tabular-nums disabled:opacity-45"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-text-primary">
                Urutan Tampil di Kasir
              </label>
              <input
                type="number"
                min={0}
                step={1}
                value={sortOrder === 0 ? '' : sortOrder}
                placeholder="1"
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setSortOrder(Math.max(0, parseInt(e.target.value || '0', 10)))}
                className="input-ranum w-full bg-card px-3 py-2 text-sm tabular-nums"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || name.trim().length < 2}
              className="btn-primary w-full py-2.5 text-sm"
            >
              {submitting
                ? 'Menyimpan...'
                : editing
                  ? 'Simpan Perubahan Kategori'
                  : 'Tambah Kategori'}
            </button>
          </form>

          {/* Daftar Kategori Aktif */}
          <div className="space-y-2.5 lg:col-span-7">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-brand-navy">
                Daftar Kategori ({categories.length})
              </h4>
              <span className="text-[11px] text-text-muted">
                Kategori yang masih berisi produk tidak dapat dihapus
              </span>
            </div>

            <div className="divide-y divide-border-soft rounded-xl border border-border-soft bg-card">
              {categories.map((cat) => {
                const count = Number(cat.product_count ?? 0);
                const isSelected = editing?.id === cat.id;
                const canDelete = count === 0;
                return (
                  <div
                    key={cat.id}
                    className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 ${
                      isSelected ? 'bg-canvas/70' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-subtle text-[10px] font-bold text-text-muted tabular-nums">
                          {cat.sort_order}
                        </span>
                        <p className="truncate text-sm font-bold text-text-primary">{cat.name}</p>
                        <span className="rounded-full bg-subtle px-2 py-0.5 text-[10px] font-semibold text-brand-navy tabular-nums">
                          {count} produk
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-text-muted">
                        {ITEM_TYPE_LABEL_MAP[cat.default_item_type]} • {formatMarginLabel(cat)}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => startEdit(cat)}
                        className="inline-flex items-center gap-1 rounded-lg border border-border-soft bg-card px-2.5 py-1.5 text-xs font-semibold text-brand-navy hover:bg-subtle"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        disabled={!canDelete}
                        onClick={() => setDeleteTarget(cat)}
                        title={count > 0 ? `Masih digunakan ${count} produk` : 'Hapus kategori'}
                        className="inline-flex items-center gap-1 rounded-lg border border-danger/30 bg-card px-2.5 py-1.5 text-xs font-semibold text-danger hover:bg-danger/10 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Hapus</span>
                      </button>
                    </div>
                  </div>
                );
              })}
              {categories.length === 0 && (
                <div className="px-4 py-10 text-center text-xs text-text-muted">
                  <p className="text-sm font-semibold text-text-primary">Belum ada kategori</p>
                  <p className="mt-1">
                    Tambahkan kategori pertama Anda melalui formulir di sebelah kiri (misal: ATK,
                    Print, Fotokopi, Minuman, atau Aksesoris).
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex justify-end border-t border-border-soft bg-card px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-border-soft px-4 py-2 text-sm font-semibold text-text-primary hover:bg-subtle"
          >
            Selesai
          </button>
        </div>
      </div>

      {/* Konfirmasi Edit Kategori */}
      <ConfirmDialog
        isOpen={Boolean(pendingUpdate)}
        title="Konfirmasi Perubahan Kategori"
        description="Perubahan nama dan pengaturan kategori akan langsung tampil di halaman Produk & Kasir serta tercatat di Log Aktivitas."
        details={
          editing && pendingUpdate
            ? [
                {
                  label: 'Nama Kategori',
                  value:
                    editing.name === pendingUpdate.name
                      ? pendingUpdate.name
                      : `${editing.name} → ${pendingUpdate.name}`
                },
                {
                  label: 'Tipe Item Bawaan',
                  value: ITEM_TYPE_LABEL_MAP[pendingUpdate.defaultItemType]
                },
                {
                  label: 'Urutan Tampil',
                  value: String(pendingUpdate.sortOrder ?? editing.sort_order)
                }
              ]
            : undefined
        }
        tone="warning"
        confirmLabel="Ya, Simpan Perubahan"
        loading={submitting}
        onCancel={() => setPendingUpdate(null)}
        onConfirm={handleConfirmUpdate}
      />

      {/* Konfirmasi Hapus Kategori */}
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Hapus Kategori Produk?"
        description="Kategori yang dihapus tidak dapat dikembalikan dan penghapusannya akan dicatat di Log Aktivitas."
        details={
          deleteTarget
            ? [
                { label: 'Nama Kategori', value: deleteTarget.name },
                {
                  label: 'Tipe Bawaan',
                  value: ITEM_TYPE_LABEL_MAP[deleteTarget.default_item_type]
                }
              ]
            : undefined
        }
        tone="danger"
        confirmLabel="Ya, Hapus Kategori"
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
