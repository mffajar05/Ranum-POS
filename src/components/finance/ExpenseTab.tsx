import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Edit3, PlusCircle, RotateCcw, Trash2, X } from 'lucide-react';
import type {
  ExpenseCategory,
  ExpenseItem,
  ExpensePaymentMethod,
  ExpenseUpdateInput
} from '@/types/pos';
import { formatDateId, formatRupiah } from '@/lib/format';
import { getPosApi, unwrapResult } from '@/lib/ipc';
import { useToastStore } from '@/store/useToastStore';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { NumberInput } from '@/components/ui/NumberInput';

interface ExpenseTabProps {
  onExpenseChanged?: () => Promise<void>;
}

type ExpensePreset = 'TODAY' | 'WEEK' | 'MONTH' | 'ALL' | 'CUSTOM';

const EXPENSE_CATEGORIES: { value: ExpenseCategory; label: string }[] = [
  { value: 'OPERATIONAL_PRINT', label: 'Kebutuhan Cetak & Fotokopi' },
  { value: 'UTILITIES', label: 'Listrik & Internet' },
  { value: 'SALARY', label: 'Gaji Karyawan' },
  { value: 'RENT_MAINTENANCE', label: 'Sewa & Perawatan Toko' },
  { value: 'OTHER', label: 'Biaya Lainnya' }
];

const CATEGORY_LABEL_MAP: Record<ExpenseCategory, string> = Object.fromEntries(
  EXPENSE_CATEGORIES.map((c) => [c.value, c.label])
) as Record<ExpenseCategory, string>;

function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function getExpensePresetRange(preset: Exclude<ExpensePreset, 'CUSTOM'>): {
  start: string;
  end: string;
} {
  if (preset === 'ALL') return { start: '', end: '' };
  const now = new Date();
  const end = toIsoDate(now);
  if (preset === 'TODAY') return { start: end, end };
  if (preset === 'WEEK') {
    const startDate = new Date(now);
    const day = startDate.getDay();
    const diff = day === 0 ? 6 : day - 1;
    startDate.setDate(startDate.getDate() - diff);
    return { start: toIsoDate(startDate), end };
  }
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  return { start: toIsoDate(monthStart), end };
}

export function ExpenseTab({ onExpenseChanged }: ExpenseTabProps) {
  const showToast = useToastStore((s) => s.showToast);
  const formCardRef = useRef<HTMLDivElement>(null);

  const [expenses, setExpenses] = useState<ExpenseItem[]>([]);
  const [loading, setLoading] = useState(false);

  // Form tambah / edit pengeluaran rutin
  const [editingExpense, setEditingExpense] = useState<ExpenseItem | null>(null);
  const [expenseDate, setExpenseDate] = useState(() => toIsoDate(new Date()));
  const [category, setCategory] = useState<ExpenseCategory>('OPERATIONAL_PRINT');
  const [paymentMethod, setPaymentMethod] = useState<ExpensePaymentMethod>('CASH');
  const [amount, setAmount] = useState<number>(0);
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [pendingUpdate, setPendingUpdate] = useState<ExpenseUpdateInput | null>(null);

  // Filter daftar (default Bulan Ini agar mudah dipantau)
  const initialRange = getExpensePresetRange('MONTH');
  const [preset, setPreset] = useState<ExpensePreset>('MONTH');
  const [filterStart, setFilterStart] = useState(initialRange.start);
  const [filterEnd, setFilterEnd] = useState(initialRange.end);
  const [filterCategory, setFilterCategory] = useState<ExpenseCategory | 'ALL'>('ALL');
  const [deleteTarget, setDeleteTarget] = useState<ExpenseItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadExpenses = useCallback(async () => {
    setLoading(true);
    try {
      const data = unwrapResult(
        await getPosApi().listExpenses({
          startDate: filterStart || undefined,
          endDate: filterEnd || undefined,
          category: filterCategory
        })
      );
      setExpenses(data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat daftar pengeluaran.', 'error');
    } finally {
      setLoading(false);
    }
  }, [filterStart, filterEnd, filterCategory, showToast]);

  useEffect(() => {
    void loadExpenses();
  }, [loadExpenses]);

  const resetForm = () => {
    setEditingExpense(null);
    setExpenseDate(toIsoDate(new Date()));
    setCategory('OPERATIONAL_PRINT');
    setPaymentMethod('CASH');
    setAmount(0);
    setDescription('');
  };

  const startEdit = (exp: ExpenseItem) => {
    setEditingExpense(exp);
    setExpenseDate(exp.expense_date);
    setCategory(exp.category);
    setPaymentMethod(exp.payment_method);
    setAmount(exp.amount);
    setDescription(exp.description);
    formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSelectPreset = (next: Exclude<ExpensePreset, 'CUSTOM'>) => {
    setPreset(next);
    const range = getExpensePresetRange(next);
    setFilterStart(range.start);
    setFilterEnd(range.end);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (editingExpense) {
      setPendingUpdate({
        id: editingExpense.id,
        expenseDate,
        category,
        paymentMethod,
        amount,
        description: description.trim()
      });
      return;
    }

    setSubmitting(true);
    try {
      await getPosApi()
        .createExpense({
          expenseDate,
          category,
          paymentMethod,
          amount,
          description
        })
        .then(unwrapResult);

      showToast('Pengeluaran toko berhasil dicatat.', 'success');
      setAmount(0);
      setDescription('');
      await Promise.all([loadExpenses(), onExpenseChanged?.()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan pengeluaran.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmUpdate = async () => {
    if (!pendingUpdate) return;
    setSubmitting(true);
    try {
      unwrapResult(await getPosApi().updateExpense(pendingUpdate));
      showToast('Catatan pengeluaran berhasil diperbarui.', 'success');
      setPendingUpdate(null);
      resetForm();
      await Promise.all([loadExpenses(), onExpenseChanged?.()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui pengeluaran.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      unwrapResult(await getPosApi().deleteExpense(deleteTarget.id));
      if (editingExpense?.id === deleteTarget.id) {
        resetForm();
      }
      setDeleteTarget(null);
      showToast('Catatan pengeluaran berhasil dihapus.', 'info');
      await Promise.all([loadExpenses(), onExpenseChanged?.()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus pengeluaran.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const totalFiltered = useMemo(
    () => expenses.reduce((sum, e) => sum + e.amount, 0),
    [expenses]
  );

  const categoryTotals = useMemo(() => {
    const map = new Map<ExpenseCategory, number>();
    for (const exp of expenses) {
      map.set(exp.category, (map.get(exp.category) ?? 0) + exp.amount);
    }
    return Array.from(map.entries())
      .map(([cat, total]) => ({
        category: cat,
        label: CATEGORY_LABEL_MAP[cat] ?? cat,
        total
      }))
      .sort((a, b) => b.total - a.total);
  }, [expenses]);

  const hasCustomFilter = preset !== 'MONTH' || filterCategory !== 'ALL';

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Form Catat / Edit Pengeluaran Rutin */}
      <div ref={formCardRef} className="card-ranum h-fit p-5 lg:col-span-4">
        <div className="mb-4 flex items-center justify-between gap-2 border-b border-border-soft pb-3">
          <div className="flex items-center gap-2">
            {editingExpense ? (
              <Edit3 className="h-5 w-5 text-brand-orange" />
            ) : (
              <PlusCircle className="h-5 w-5 text-brand-orange" />
            )}
            <h3 className="text-base font-bold text-brand-navy">
              {editingExpense ? 'Edit Pengeluaran Toko' : 'Catat Pengeluaran Toko'}
            </h3>
          </div>
          {editingExpense && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-text-muted hover:bg-subtle hover:text-text-primary"
            >
              <X className="h-3.5 w-3.5" />
              <span>Batal</span>
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-text-primary">Tanggal *</label>
            <input
              type="date"
              required
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
              className="input-ranum w-full px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-text-primary">
              Kategori Biaya *
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
              className="input-ranum w-full px-3 py-2 text-sm"
            >
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-text-muted">
              Belanja stok barang dagangan merupakan aset dan dicatat di menu{' '}
              <strong>Produk &amp; Stok</strong>.
            </p>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-text-primary">
              Dibayar Pakai *
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(['CASH', 'TRANSFER'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPaymentMethod(m)}
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
                    paymentMethod === m
                      ? 'border-brand-navy bg-brand-navy text-white'
                      : 'border-border-soft bg-subtle text-text-primary'
                  }`}
                >
                  {m === 'CASH' ? 'Tunai' : 'Transfer Bank'}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-text-primary">
              Jumlah Uang (Rp) *
            </label>
            <NumberInput
              required
              min={1}
              emptyWhenZero
              value={amount}
              onValueChange={setAmount}
              placeholder="Contoh: 75.000"
              className="input-ranum w-full px-3 py-2 text-sm font-bold text-brand-navy tabular-nums"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-text-primary">
              Keterangan *
            </label>
            <input
              type="text"
              required
              minLength={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Contoh: Beli tinta printer hitam 2 botol"
              className="input-ranum w-full px-3 py-2 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || amount <= 0 || description.trim().length < 3}
            className="btn-primary w-full py-2.5 text-sm"
          >
            {submitting
              ? 'Menyimpan...'
              : editingExpense
                ? 'Simpan Perubahan'
                : 'Simpan Pengeluaran'}
          </button>
        </form>
      </div>

      {/* Daftar Riwayat Pengeluaran */}
      <div className="space-y-4 lg:col-span-8">
        <div className="card-ranum space-y-3 p-3.5">
          {/* Baris Preset Periode & Total */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { key: 'TODAY', label: 'Hari Ini' },
                  { key: 'WEEK', label: 'Minggu Ini' },
                  { key: 'MONTH', label: 'Bulan Ini' },
                  { key: 'ALL', label: 'Semua' }
                ] as const
              ).map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => handleSelectPreset(p.key)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                    preset === p.key
                      ? 'bg-brand-orange text-white'
                      : 'bg-subtle text-text-primary hover:bg-border-soft/70'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="text-right text-xs">
              <span className="text-text-muted">Total Pengeluaran: </span>
              <strong className="text-base text-danger tabular-nums">
                {formatRupiah(totalFiltered)}
              </strong>
            </div>
          </div>

          {/* Filter Kategori & Tanggal */}
          <div className="flex flex-wrap items-end gap-2 border-t border-border-soft pt-2.5">
            <div className="min-w-[170px] flex-1">
              <label className="mb-1 block text-[11px] font-semibold text-text-muted">
                Kategori
              </label>
              <select
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value as ExpenseCategory | 'ALL')}
                className="input-ranum w-full px-3 py-1.5 text-xs"
              >
                <option value="ALL">Semua Kategori</option>
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-text-muted">
                Dari Tanggal
              </label>
              <input
                type="date"
                value={filterStart}
                onChange={(e) => {
                  const v = e.target.value;
                  setPreset('CUSTOM');
                  setFilterStart(v);
                  if (v && filterEnd && v > filterEnd) setFilterEnd(v);
                }}
                className="input-ranum px-2.5 py-1.5 text-xs"
                aria-label="Dari tanggal"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-text-muted">
                Sampai Tanggal
              </label>
              <input
                type="date"
                value={filterEnd}
                onChange={(e) => {
                  const v = e.target.value;
                  setPreset('CUSTOM');
                  setFilterEnd(v);
                  if (v && filterStart && v < filterStart) setFilterStart(v);
                }}
                className="input-ranum px-2.5 py-1.5 text-xs"
                aria-label="Sampai tanggal"
              />
            </div>
            {hasCustomFilter && (
              <button
                type="button"
                onClick={() => {
                  handleSelectPreset('MONTH');
                  setFilterCategory('ALL');
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-border-soft bg-card px-2.5 py-1.5 text-xs font-semibold text-text-muted hover:bg-subtle hover:text-text-primary"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset</span>
              </button>
            )}
          </div>

          {/* Ringkasan Cepat per Kategori */}
          {categoryTotals.length > 0 && filterCategory === 'ALL' && (
            <div className="flex flex-wrap gap-1.5 border-t border-border-soft pt-2.5">
              {categoryTotals.map((ct) => (
                <button
                  key={ct.category}
                  type="button"
                  onClick={() => setFilterCategory(ct.category)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border-soft bg-subtle/60 px-2.5 py-1 text-[11px] transition-colors hover:bg-subtle"
                >
                  <span className="font-medium text-text-muted">{ct.label}:</span>
                  <strong className="text-brand-navy tabular-nums">
                    {formatRupiah(ct.total)}
                  </strong>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="card-ranum overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border-soft bg-subtle text-xs font-semibold text-text-muted">
                  <th className="px-4 py-3">Tanggal</th>
                  <th className="px-4 py-3">Kategori</th>
                  <th className="px-4 py-3">Keterangan</th>
                  <th className="px-4 py-3">Pembayaran</th>
                  <th className="px-4 py-3 text-right">Jumlah</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-soft">
                {expenses.map((exp) => (
                  <tr
                    key={exp.id}
                    className={`hover:bg-subtle/40 ${
                      editingExpense?.id === exp.id ? 'bg-brand-orange/5' : ''
                    }`}
                  >
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-text-muted tabular-nums">
                      {formatDateId(exp.expense_date)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span className="rounded-full bg-subtle px-2.5 py-0.5 text-xs font-semibold text-brand-navy">
                        {CATEGORY_LABEL_MAP[exp.category] ?? exp.category}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-text-primary">
                      <p className="font-medium">{exp.description}</p>
                      <p className="text-[11px] text-text-muted">oleh {exp.user_name}</p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-text-muted">
                      {exp.payment_method === 'CASH' ? 'Tunai' : 'Transfer Bank'}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-bold text-danger tabular-nums">
                      {formatRupiah(exp.amount)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => startEdit(exp)}
                          className="inline-flex items-center gap-1 rounded-lg border border-border-soft bg-card px-2.5 py-1.5 text-xs font-semibold text-brand-navy transition-colors hover:bg-subtle"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(exp)}
                          className="inline-flex items-center gap-1 rounded-lg border border-danger/30 bg-card px-2.5 py-1.5 text-xs font-semibold text-danger transition-colors hover:bg-danger/10"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Hapus</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {loading && expenses.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-sm text-text-muted">
                      Memuat daftar pengeluaran...
                    </td>
                  </tr>
                )}
                {!loading && expenses.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-sm text-text-muted">
                      Belum ada pengeluaran tercatat pada periode ini.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Konfirmasi Edit Pengeluaran */}
      <ConfirmDialog
        isOpen={Boolean(pendingUpdate)}
        title="Simpan Perubahan Pengeluaran?"
        description="Perubahan ini akan langsung memperbarui Laporan Keuangan dan tercatat di Log Aktivitas."
        details={
          editingExpense && pendingUpdate
            ? [
                { label: 'Tanggal', value: formatDateId(pendingUpdate.expenseDate) },
                { label: 'Kategori', value: CATEGORY_LABEL_MAP[pendingUpdate.category] },
                {
                  label: 'Jumlah',
                  value:
                    editingExpense.amount === pendingUpdate.amount
                      ? formatRupiah(pendingUpdate.amount)
                      : `${formatRupiah(editingExpense.amount)} → ${formatRupiah(pendingUpdate.amount)}`
                },
                { label: 'Keterangan', value: pendingUpdate.description }
              ]
            : undefined
        }
        tone="warning"
        confirmLabel="Ya, Simpan Perubahan"
        loading={submitting}
        onCancel={() => setPendingUpdate(null)}
        onConfirm={() => void handleConfirmUpdate()}
      />

      {/* Konfirmasi Hapus Pengeluaran */}
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Hapus Catatan Pengeluaran?"
        description="Catatan yang dihapus akan dikeluarkan dari Laporan Keuangan dan tetap tercatat di Log Aktivitas."
        details={
          deleteTarget
            ? [
                { label: 'Tanggal', value: formatDateId(deleteTarget.expense_date) },
                { label: 'Kategori', value: CATEGORY_LABEL_MAP[deleteTarget.category] },
                { label: 'Keterangan', value: deleteTarget.description },
                { label: 'Jumlah', value: formatRupiah(deleteTarget.amount) }
              ]
            : undefined
        }
        tone="danger"
        confirmLabel="Ya, Hapus"
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
