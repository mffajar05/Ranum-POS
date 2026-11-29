import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Calendar,
  Edit3,
  Power,
  Plus,
  Search,
  Ticket,
  Trash2,
  X
} from 'lucide-react';
import type { Voucher, VoucherDiscountType } from '@/types/pos';
import { formatDateId, formatRupiah } from '@/lib/format';
import { getPosApi, unwrapResult } from '@/lib/ipc';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { NumberInput } from '@/components/ui/NumberInput';
import { useToastStore } from '@/store/useToastStore';

function getTodayLocalIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function getVoucherStatusBadge(v: Voucher, today: string): {
  label: string;
  className: string;
} {
  if (v.is_active !== 1) {
    return {
      label: 'Nonaktif',
      className: 'bg-subtle text-text-muted border border-border-soft'
    };
  }
  if (v.valid_until && today > v.valid_until) {
    return {
      label: 'Kedaluwarsa',
      className: 'bg-danger/10 text-danger border border-danger/20'
    };
  }
  if (v.usage_limit !== null && v.used_count >= v.usage_limit) {
    return {
      label: 'Kuota Habis',
      className: 'bg-danger/10 text-danger border border-danger/20'
    };
  }
  if (v.valid_from && today < v.valid_from) {
    return {
      label: 'Terjadwal',
      className: 'bg-accent-mustard/20 text-brand-navy border border-accent-mustard/40'
    };
  }
  return {
    label: 'Aktif',
    className: 'bg-accent-teal/15 text-accent-teal border border-accent-teal/30'
  };
}

export function VoucherManagerTab() {
  const showToast = useToastStore((s) => s.showToast);

  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  // Form state (tambah / edit)
  const [editingId, setEditingId] = useState<number | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [discountType, setDiscountType] = useState<VoucherDiscountType>('PERCENT');
  const [discountValue, setDiscountValue] = useState('10');
  const [minPurchase, setMinPurchase] = useState('0');
  const [maxDiscount, setMaxDiscount] = useState('');
  const [usageLimit, setUsageLimit] = useState('');
  const [validFrom, setValidFrom] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [saving, setSaving] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  // Confirm dialogs
  const [toggleTarget, setToggleTarget] = useState<Voucher | null>(null);
  const [toggling, setToggling] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Voucher | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadVouchers = useCallback(async () => {
    setLoading(true);
    try {
      const list = unwrapResult(await getPosApi().listVouchers());
      setVouchers(list);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat daftar voucher.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadVouchers();
  }, [loadVouchers]);

  const resetForm = () => {
    setEditingId(null);
    setCode('');
    setName('');
    setDiscountType('PERCENT');
    setDiscountValue('10');
    setMinPurchase('0');
    setMaxDiscount('');
    setUsageLimit('');
    setValidFrom('');
    setValidUntil('');
  };

  const startEdit = (v: Voucher) => {
    setEditingId(v.id);
    setCode(v.code);
    setName(v.name);
    setDiscountType(v.discount_type);
    setDiscountValue(String(v.discount_value));
    setMinPurchase(String(v.min_purchase));
    setMaxDiscount(v.max_discount !== null ? String(v.max_discount) : '');
    setUsageLimit(v.usage_limit !== null ? String(v.usage_limit) : '');
    setValidFrom(v.valid_from ?? '');
    setValidUntil(v.valid_until ?? '');
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const parsedValue = Number.parseInt(discountValue || '0', 10);
      const parsedMin = Number.parseInt(minPurchase || '0', 10);
      const parsedMax = maxDiscount.trim() ? Number.parseInt(maxDiscount.trim(), 10) : null;
      const parsedLimit = usageLimit.trim() ? Number.parseInt(usageLimit.trim(), 10) : null;

      const payload = {
        code: code.trim().toUpperCase(),
        name: name.trim(),
        discountType,
        discountValue: Number.isFinite(parsedValue) ? parsedValue : 0,
        minPurchase: Number.isFinite(parsedMin) ? parsedMin : 0,
        maxDiscount: discountType === 'PERCENT' && parsedMax && parsedMax > 0 ? parsedMax : null,
        usageLimit: parsedLimit && parsedLimit > 0 ? parsedLimit : null,
        validFrom: validFrom.trim() || null,
        validUntil: validUntil.trim() || null
      };

      if (editingId !== null) {
        const updated = unwrapResult(
          await getPosApi().updateVoucher({ id: editingId, ...payload })
        );
        showToast(`Voucher "${updated.code}" berhasil diperbarui.`, 'success');
      } else {
        const created = unwrapResult(await getPosApi().createVoucher(payload));
        showToast(`Voucher "${created.code}" berhasil dibuat.`, 'success');
      }

      resetForm();
      await loadVouchers();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan voucher.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmToggle = async () => {
    if (!toggleTarget) return;
    setToggling(true);
    try {
      const nextActive = toggleTarget.is_active !== 1;
      unwrapResult(await getPosApi().toggleVoucherActive(toggleTarget.id, nextActive));
      showToast(
        `Voucher "${toggleTarget.code}" berhasil ${nextActive ? 'diaktifkan' : 'dinonaktifkan'}.`,
        'info'
      );
      setToggleTarget(null);
      await loadVouchers();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengubah status voucher.', 'error');
    } finally {
      setToggling(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      unwrapResult(await getPosApi().deleteVoucher(deleteTarget.id));
      showToast(`Voucher "${deleteTarget.code}" berhasil dihapus.`, 'info');
      if (editingId === deleteTarget.id) {
        resetForm();
      }
      setDeleteTarget(null);
      await loadVouchers();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus voucher.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const today = getTodayLocalIso();
  const filteredVouchers = vouchers.filter((v) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return v.code.toLowerCase().includes(q) || v.name.toLowerCase().includes(q);
  });

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Kolom Kiri: Form Buat / Edit Voucher */}
      <form
        ref={formRef}
        onSubmit={(e) => void handleSubmit(e)}
        className="card-ranum h-fit space-y-4 p-5 lg:col-span-5"
      >
        <div className="flex items-center justify-between border-b border-border-soft pb-3">
          <div className="flex items-center gap-2">
            <Ticket className="h-5 w-5 text-brand-orange" />
            <h3 className="text-base font-bold text-brand-navy">
              {editingId !== null ? 'Edit Voucher Diskon' : 'Buat Voucher Baru'}
            </h3>
          </div>
          {editingId !== null && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-text-muted hover:bg-subtle hover:text-text-primary"
            >
              <X className="h-3.5 w-3.5" />
              <span>Batal Edit</span>
            </button>
          )}
        </div>

        <div className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-text-primary">
              Kode Voucher *
            </label>
            <input
              type="text"
              required
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/\s+/g, ''))}
              placeholder="Contoh: HEMAT10, DISKON5K"
              maxLength={30}
              className="input-ranum w-full px-3.5 py-2 font-mono text-sm font-bold uppercase tracking-wider"
            />
            <p className="mt-1 text-[11px] text-text-muted">
              3–30 karakter (huruf, angka, tanda hubung `-` atau `_`, tanpa spasi).
            </p>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-text-primary">
              Nama / Keterangan Promo *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Diskon Pelanggan Tetap"
              className="input-ranum w-full px-3.5 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-text-primary">
                Tipe Potongan *
              </label>
              <select
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value as VoucherDiscountType)}
                className="input-ranum w-full px-3 py-2 text-sm"
              >
                <option value="PERCENT">Persentase (%)</option>
                <option value="FIXED">Nominal Tetap (Rp)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-text-primary">
                {discountType === 'PERCENT' ? 'Nilai Diskon (%) *' : 'Potongan (Rp) *'}
              </label>
              <NumberInput
                required
                min={1}
                max={discountType === 'PERCENT' ? 100 : undefined}
                emptyWhenZero
                value={discountValue === '' ? 0 : Number.parseInt(discountValue, 10) || 0}
                onValueChange={(v) => setDiscountValue(v > 0 ? String(v) : '')}
                placeholder={discountType === 'PERCENT' ? '10' : 'Contoh: 5.000'}
                className="input-ranum w-full px-3 py-2 text-sm font-semibold tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-text-primary">
                Minimal Belanja (Rp)
              </label>
              <NumberInput
                min={0}
                emptyWhenZero
                value={Number.parseInt(minPurchase || '0', 10) || 0}
                onValueChange={(v) => setMinPurchase(String(v))}
                placeholder="0"
                className="input-ranum w-full px-3 py-2 text-sm tabular-nums"
              />
            </div>

            {discountType === 'PERCENT' ? (
              <div>
                <label className="mb-1 block text-xs font-semibold text-text-primary">
                  Maks. Potongan (Rp)
                </label>
                <NumberInput
                  allowNull
                  min={1}
                  value={
                    maxDiscount.trim() === ''
                      ? null
                      : Number.parseInt(maxDiscount, 10) || null
                  }
                  onValueChange={() => {}}
                  onNullableChange={(v) =>
                    setMaxDiscount(v !== null && v > 0 ? String(v) : '')
                  }
                  placeholder="Tanpa batas"
                  className="input-ranum w-full px-3 py-2 text-sm tabular-nums"
                />
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-semibold text-text-primary">
                  Batas Kuota Pakai
                </label>
                <NumberInput
                  allowNull
                  min={1}
                  value={
                    usageLimit.trim() === ''
                      ? null
                      : Number.parseInt(usageLimit, 10) || null
                  }
                  onValueChange={() => {}}
                  onNullableChange={(v) =>
                    setUsageLimit(v !== null && v > 0 ? String(v) : '')
                  }
                  placeholder="Tanpa batas"
                  className="input-ranum w-full px-3 py-2 text-sm tabular-nums"
                />
              </div>
            )}
          </div>

          {discountType === 'PERCENT' && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-text-primary">
                Batas Kuota Penggunaan (Opsional)
              </label>
              <NumberInput
                allowNull
                min={1}
                value={
                  usageLimit.trim() === '' ? null : Number.parseInt(usageLimit, 10) || null
                }
                onValueChange={() => {}}
                onNullableChange={(v) => setUsageLimit(v !== null && v > 0 ? String(v) : '')}
                placeholder="Kosongkan jika tidak dibatasi"
                className="input-ranum w-full px-3 py-2 text-sm tabular-nums"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-text-primary">
                Berlaku Dari (Opsional)
              </label>
              <input
                type="date"
                value={validFrom}
                onChange={(e) => {
                  const v = e.target.value;
                  setValidFrom(v);
                  if (v && validUntil && v > validUntil) setValidUntil(v);
                }}
                className="input-ranum w-full px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-text-primary">
                Berlaku Sampai (Opsional)
              </label>
              <input
                type="date"
                value={validUntil}
                onChange={(e) => {
                  const v = e.target.value;
                  setValidUntil(v);
                  if (v && validFrom && v < validFrom) setValidFrom(v);
                }}
                className="input-ranum w-full px-3 py-2 text-xs"
              />
            </div>
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="btn-primary inline-flex w-full items-center justify-center gap-2 py-2.5 text-sm"
        >
          <Plus className="h-4 w-4" />
          <span>
            {saving
              ? 'Menyimpan...'
              : editingId !== null
                ? 'Simpan Perubahan Voucher'
                : 'Simpan Voucher Baru'}
          </span>
        </button>
      </form>

      {/* Kolom Kanan: Daftar Voucher */}
      <div className="card-ranum flex flex-col p-5 lg:col-span-7">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-border-soft pb-3">
          <div>
            <h3 className="text-base font-bold text-brand-navy">
              Daftar Voucher ({vouchers.length})
            </h3>
            <p className="text-xs text-text-muted">
              Kode voucher aktif dapat langsung digunakan oleh Pemilik maupun Kasir di layar Kasir.
            </p>
          </div>
          <div className="relative w-full sm:w-56">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari kode atau nama..."
              className="input-ranum w-full py-1.5 pl-9 pr-3 text-xs"
            />
          </div>
        </div>

        {loading ? (
          <div className="py-12 text-center text-xs text-text-muted">Memuat daftar voucher...</div>
        ) : filteredVouchers.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center py-12 text-center text-text-muted">
            <Ticket className="mb-2 h-9 w-9 opacity-30" />
            <p className="text-sm font-semibold text-text-primary">
              {vouchers.length === 0 ? 'Belum ada voucher diskon' : 'Voucher tidak ditemukan'}
            </p>
            <p className="mt-1 max-w-xs text-xs">
              {vouchers.length === 0
                ? 'Buat kode voucher pertama di formulir sebelah kiri agar pelanggan bisa menukarkan potongan harga di kasir.'
                : 'Coba ubah kata kunci pencarian Anda.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredVouchers.map((v) => {
              const badge = getVoucherStatusBadge(v, today);
              const discountText =
                v.discount_type === 'PERCENT'
                  ? `${v.discount_value}%${
                      v.max_discount ? ` (Maks. ${formatRupiah(v.max_discount)})` : ''
                    }`
                  : formatRupiah(v.discount_value);

              return (
                <div
                  key={v.id}
                  className={`rounded-xl border p-4 transition-colors ${
                    editingId === v.id
                      ? 'border-brand-orange bg-brand-orange/5'
                      : 'border-border-soft bg-subtle/40'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-brand-navy px-2.5 py-0.5 font-mono text-xs font-bold tracking-wider text-white">
                          {v.code}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                        <span className="text-sm font-bold text-brand-orange tabular-nums">
                          {discountText}
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm font-semibold text-text-primary">{v.name}</p>

                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-text-muted">
                        <span>
                          Min. belanja:{' '}
                          <strong className="text-text-primary tabular-nums">
                            {v.min_purchase > 0 ? formatRupiah(v.min_purchase) : 'Tanpa minimal'}
                          </strong>
                        </span>
                        <span>
                          Terpakai:{' '}
                          <strong className="text-text-primary tabular-nums">
                            {v.used_count} / {v.usage_limit ?? '∞'}
                          </strong>
                        </span>
                        {(v.valid_from || v.valid_until) && (
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="h-3 w-3" />
                            {v.valid_from ? formatDateId(v.valid_from) : '...'} s/d{' '}
                            {v.valid_until ? formatDateId(v.valid_until) : '...'}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => startEdit(v)}
                        className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs"
                        title="Edit voucher"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setToggleTarget(v)}
                        className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs"
                        title={v.is_active === 1 ? 'Nonaktifkan voucher' : 'Aktifkan voucher'}
                      >
                        <Power className="h-3.5 w-3.5" />
                        <span>{v.is_active === 1 ? 'Nonaktifkan' : 'Aktifkan'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(v)}
                        className="rounded-lg border border-danger/30 bg-danger/10 p-1.5 text-danger hover:bg-danger/20"
                        title="Hapus voucher"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Konfirmasi Aktifkan / Nonaktifkan Voucher */}
      <ConfirmDialog
        isOpen={Boolean(toggleTarget)}
        title={
          toggleTarget?.is_active === 1 ? 'Nonaktifkan Voucher?' : 'Aktifkan Kembali Voucher?'
        }
        description={
          toggleTarget?.is_active === 1
            ? 'Voucher yang dinonaktifkan tidak dapat digunakan di layar Kasir sampai diaktifkan kembali.'
            : 'Voucher ini akan kembali dapat ditebus di layar Kasir sesuai syarat berlakunya.'
        }
        details={
          toggleTarget
            ? [
                { label: 'Kode Voucher', value: toggleTarget.code },
                { label: 'Nama Promo', value: toggleTarget.name }
              ]
            : undefined
        }
        tone={toggleTarget?.is_active === 1 ? 'warning' : 'primary'}
        confirmLabel={toggleTarget?.is_active === 1 ? 'Ya, Nonaktifkan' : 'Ya, Aktifkan'}
        loading={toggling}
        onCancel={() => setToggleTarget(null)}
        onConfirm={() => void handleConfirmToggle()}
      />

      {/* Konfirmasi Hapus Voucher */}
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Hapus Voucher Diskon?"
        description="Voucher akan dihapus permanen dari daftar. Riwayat transaksi lama yang pernah memakai kode ini tetap tercatat aman."
        details={
          deleteTarget
            ? [
                { label: 'Kode Voucher', value: deleteTarget.code },
                { label: 'Nama Promo', value: deleteTarget.name },
                { label: 'Sudah Dipakai', value: `${deleteTarget.used_count} kali` }
              ]
            : undefined
        }
        tone="danger"
        confirmLabel="Ya, Hapus Permanen"
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
