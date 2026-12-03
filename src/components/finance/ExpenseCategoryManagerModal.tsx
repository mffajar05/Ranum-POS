import { useEffect, useState, type FormEvent } from 'react';
import { Edit3, FolderPlus, Plus, Tags, Trash2, X } from 'lucide-react';
import type {
  ExpenseCategoryCreateInput,
  ExpenseCategoryRecord,
  ExpenseCategoryUpdateInput
} from '@/types/pos';
import { getPosApi, unwrapResult } from '@/lib/ipc';
import { useToastStore } from '@/store/useToastStore';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { NumberInput } from '@/components/ui/NumberInput';

interface ExpenseCategoryManagerModalProps {
  isOpen: boolean;
  categories: ExpenseCategoryRecord[];
  onClose: () => void;
  onChanged: (selectedCategoryId?: number) => Promise<void>;
}

export const QUICK_EXPENSE_CATEGORY_SUGGESTIONS = [
  'Listrik & Air',
  'Internet & Telepon',
  'Gaji Karyawan',
  'Sewa Tempat',
  'Perlengkapan Operasional',
  'Kemasan & Pengiriman',
  'Perawatan & Servis Alat',
  'Promosi & Iklan',
  'Biaya Lainnya'
];

function getNextSortOrder(list: ExpenseCategoryRecord[]): number {
  return list.reduce((max, c) => Math.max(max, c.sort_order), 0) + 1;
}

export function ExpenseCategoryManagerModal({
  isOpen,
  categories,
  onClose,
  onChanged
}: ExpenseCategoryManagerModalProps) {
  const showToast = useToastStore((s) => s.showToast);

  const [editing, setEditing] = useState<ExpenseCategoryRecord | null>(null);
  const [name, setName] = useState('');
  const [sortOrder, setSortOrder] = useState<number>(() => getNextSortOrder(categories));
  const [submitting, setSubmitting] = useState(false);

  const [pendingUpdate, setPendingUpdate] = useState<ExpenseCategoryUpdateInput | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ExpenseCategoryRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const resetForm = (nextOrder = getNextSortOrder(categories)) => {
    setEditing(null);
    setName('');
    setSortOrder(nextOrder);
  };

  useEffect(() => {
    if (!isOpen) return;
    resetForm(getNextSortOrder(categories));
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || editing) return;
    setSortOrder(getNextSortOrder(categories));
  }, [isOpen, editing, categories]);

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

  const existingNamesLower = new Set(categories.map((c) => c.name.trim().toLowerCase()));
  const availableSuggestions = QUICK_EXPENSE_CATEGORY_SUGGESTIONS.filter(
    (s) => !existingNamesLower.has(s.toLowerCase())
  );

  const startEdit = (cat: ExpenseCategoryRecord) => {
    setEditing(cat);
    setName(cat.name);
    setSortOrder(cat.sort_order);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const payload: ExpenseCategoryCreateInput = {
      name: name.trim(),
      sortOrder
    };

    if (editing) {
      setPendingUpdate({ ...payload, id: editing.id });
      return;
    }

    setSubmitting(true);
    try {
      const created = unwrapResult(await getPosApi().createExpenseCategory(payload));
      showToast(`Kategori biaya "${created.name}" berhasil ditambahkan.`, 'success');
      await onChanged(created.id);
      resetForm();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menambahkan kategori biaya.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickAddSuggestion = async (suggestionName: string) => {
    setSubmitting(true);
    try {
      const created = unwrapResult(
        await getPosApi().createExpenseCategory({
          name: suggestionName
        })
      );
      showToast(`Kategori biaya "${created.name}" ditambahkan.`, 'success');
      await onChanged(created.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menambahkan kategori biaya.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmUpdate = async () => {
    if (!pendingUpdate) return;
    setSubmitting(true);
    try {
      const updated = unwrapResult(await getPosApi().updateExpenseCategory(pendingUpdate));
      showToast(`Kategori biaya "${updated.name}" berhasil diperbarui.`, 'success');
      setPendingUpdate(null);
      await onChanged(updated.id);
      resetForm();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui kategori biaya.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      unwrapResult(await getPosApi().deleteExpenseCategory(deleteTarget.id));
      showToast(`Kategori biaya "${deleteTarget.name}" berhasil dihapus.`, 'info');
      if (editing?.id === deleteTarget.id) {
        resetForm();
      }
      setDeleteTarget(null);
      await onChanged();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus kategori biaya.', 'error');
    } finally {
      setDeleting(false);
    }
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
              <Tags className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-brand-navy">Kelola Kategori Biaya Toko</h3>
              <p className="text-xs text-text-muted">
                Sesuaikan jenis pengeluaran rutin berdasarkan kebutuhan operasional toko/usaha Anda.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-text-muted hover:bg-subtle hover:text-text-primary"
            aria-label="Tutup modal kategori biaya"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body Split */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 overflow-y-auto p-6 lg:grid-cols-12">
          {/* Kiri: Form Tambah/Edit + Saran Cepat */}
          <div className="space-y-4 lg:col-span-5">
            <form
              onSubmit={handleSubmit}
              className="h-fit space-y-3.5 rounded-xl border border-border-soft bg-subtle/50 p-4"
            >
              <div className="flex items-center justify-between border-b border-border-soft pb-2.5">
                <div className="flex items-center gap-2">
                  <FolderPlus className="h-4 w-4 text-brand-orange" />
                  <h4 className="text-sm font-bold text-brand-navy">
                    {editing ? 'Edit Kategori Biaya' : 'Tambah Kategori Biaya Baru'}
                  </h4>
                </div>
                {editing && (
                  <button
                    type="button"
                    onClick={() => resetForm()}
                    className="text-xs font-semibold text-text-muted hover:text-text-primary"
                  >
                    Batal Edit
                  </button>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-text-primary">
                  Nama Kategori Biaya *
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={60}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Contoh: Listrik & Internet, Kemasan, Sewa Ruko"
                  className="input-ranum w-full bg-card px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-text-primary">
                  Urutan Tampil
                </label>
                <NumberInput
                  min={0}
                  emptyWhenZero
                  value={sortOrder}
                  onValueChange={setSortOrder}
                  placeholder="1"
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
                    ? 'Simpan Perubahan'
                    : 'Tambah Kategori Biaya'}
              </button>
            </form>

            {availableSuggestions.length > 0 && (
              <div className="rounded-xl border border-border-soft bg-card p-3.5">
                <p className="text-xs font-bold text-brand-navy">
                  Saran Cepat (Klik 1x untuk Menambahkan)
                </p>
                <p className="mt-0.5 text-[11px] text-text-muted">
                  Pilih kategori umum di bawah atau ketik sendiri sesuai jenis pengeluaran toko Anda.
                </p>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {availableSuggestions.map((sug) => (
                    <button
                      key={sug}
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleQuickAddSuggestion(sug)}
                      className="inline-flex items-center gap-1 rounded-full border border-border-soft bg-subtle px-2.5 py-1 text-xs font-semibold text-text-primary transition-colors hover:border-brand-orange hover:bg-brand-orange/10 hover:text-brand-navy disabled:opacity-50"
                    >
                      <Plus className="h-3 w-3 text-brand-orange" />
                      <span>{sug}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Kanan: Daftar Kategori Biaya Aktif */}
          <div className="space-y-2.5 lg:col-span-7">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-brand-navy">
                Daftar Kategori Biaya ({categories.length})
              </h4>
              <span className="text-[11px] text-text-muted">
                Kategori yang memiliki catatan pengeluaran tidak dapat dihapus
              </span>
            </div>

            <div className="divide-y divide-border-soft rounded-xl border border-border-soft bg-card">
              {categories.map((cat) => {
                const count = Number(cat.expense_count ?? 0);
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
                          {count} catatan
                        </span>
                      </div>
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
                        title={count > 0 ? `Masih digunakan ${count} catatan pengeluaran` : 'Hapus kategori biaya'}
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
                  <p className="text-sm font-semibold text-text-primary">
                    Belum ada kategori biaya
                  </p>
                  <p className="mt-1">
                    Ketik nama kategori pengeluaran toko Anda di formulir sebelah kiri atau klik
                    salah satu tombol Saran Cepat.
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

      {/* Konfirmasi Edit Kategori Biaya */}
      <ConfirmDialog
        isOpen={Boolean(pendingUpdate)}
        title="Simpan Perubahan Kategori Biaya?"
        description="Perubahan nama kategori biaya akan otomatis diperbarui pada seluruh catatan pengeluaran terkait dan Laporan Keuangan."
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
                  label: 'Catatan Terkait',
                  value: `${Number(editing.expense_count ?? 0)} catatan pengeluaran`
                }
              ]
            : undefined
        }
        tone="warning"
        confirmLabel="Ya, Simpan Perubahan"
        loading={submitting}
        onCancel={() => setPendingUpdate(null)}
        onConfirm={() => void handleConfirmUpdate()}
      />

      {/* Konfirmasi Hapus Kategori Biaya */}
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Hapus Kategori Biaya?"
        description="Kategori biaya yang dihapus tidak dapat dikembalikan dan penghapusannya tercatat di Log Aktivitas."
        details={
          deleteTarget
            ? [{ label: 'Nama Kategori Biaya', value: deleteTarget.name }]
            : undefined
        }
        tone="danger"
        confirmLabel="Ya, Hapus Kategori"
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
