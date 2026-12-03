import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Award,
  Edit3,
  MapPin,
  Phone,
  Plus,
  Power,
  Scale,
  Search,
  Trash2,
  Truck,
  User,
  X
} from 'lucide-react';
import type {
  OwnerProduct,
  ProductSupplierComparison,
  Supplier,
  SupplierPriceEntry
} from '@/types/pos';
import { formatDateTimeId, formatRupiah } from '@/lib/format';
import { getPosApi, unwrapResult } from '@/lib/ipc';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { NumberInput } from '@/components/ui/NumberInput';
import { useToastStore } from '@/store/useToastStore';

interface SupplierTabProps {
  products: OwnerProduct[];
}

export function SupplierTab({ products }: SupplierTabProps) {
  const showToast = useToastStore((s) => s.showToast);

  const [section, setSection] = useState<'compare' | 'master'>('compare');
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [comparisons, setComparisons] = useState<ProductSupplierComparison[]>([]);
  const [loading, setLoading] = useState(true);

  // Filter Pembanding Harga
  const [compareSearch, setCompareSearch] = useState('');
  const [compareProductId, setCompareProductId] = useState<string>('ALL');

  // Form Catat / Edit Harga Supplier
  const [editingPriceOffer, setEditingPriceOffer] = useState<SupplierPriceEntry | null>(null);
  const [priceProductId, setPriceProductId] = useState<number>(0);
  const [priceSupplierId, setPriceSupplierId] = useState<number>(0);
  const [priceBuyValue, setPriceBuyValue] = useState('');
  const [priceNote, setPriceNote] = useState('');
  const [savingPrice, setSavingPrice] = useState(false);

  const priceFormRef = useRef<HTMLFormElement>(null);
  const supplierFormRef = useRef<HTMLFormElement>(null);

  // Form Master Supplier
  const [supplierSearch, setSupplierSearch] = useState('');
  const [editingSupplierId, setEditingSupplierId] = useState<number | null>(null);
  const [supName, setSupName] = useState('');
  const [supContact, setSupContact] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supAddress, setSupAddress] = useState('');
  const [supNotes, setSupNotes] = useState('');
  const [savingSupplier, setSavingSupplier] = useState(false);

  // Dialog Konfirmasi
  const [toggleTarget, setToggleTarget] = useState<Supplier | null>(null);
  const [togglingSupplier, setTogglingSupplier] = useState(false);
  const [deleteSupplierTarget, setDeleteSupplierTarget] = useState<Supplier | null>(null);
  const [deletingSupplier, setDeletingSupplier] = useState(false);
  const [deletePriceTarget, setDeletePriceTarget] = useState<SupplierPriceEntry | null>(null);
  const [deletingPrice, setDeletingPrice] = useState(false);

  const activeProducts = useMemo(() => products.filter((p) => p.is_active === 1), [products]);
  const activeSuppliers = useMemo(() => suppliers.filter((s) => s.is_active === 1), [suppliers]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const api = getPosApi();
      const [supRes, compRes] = await Promise.all([
        api.listSuppliers(),
        api.getProductSupplierComparison()
      ]);
      const loadedSuppliers = unwrapResult(supRes);
      setSuppliers(loadedSuppliers);
      setComparisons(unwrapResult(compRes));

      setPriceSupplierId((prev) => {
        if (prev && loadedSuppliers.some((s) => s.id === prev && s.is_active === 1)) return prev;
        return loadedSuppliers.find((s) => s.is_active === 1)?.id ?? 0;
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat data supplier.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    setPriceProductId((prev) => {
      if (prev && activeProducts.some((p) => p.id === prev)) return prev;
      return activeProducts[0]?.id ?? 0;
    });
  }, [activeProducts]);

  const resetSupplierForm = () => {
    setEditingSupplierId(null);
    setSupName('');
    setSupContact('');
    setSupPhone('');
    setSupAddress('');
    setSupNotes('');
  };

  const startEditSupplier = (s: Supplier) => {
    setEditingSupplierId(s.id);
    setSupName(s.name);
    setSupContact(s.contact_person ?? '');
    setSupPhone(s.phone ?? '');
    setSupAddress(s.address ?? '');
    setSupNotes(s.notes ?? '');
    supplierFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSubmitSupplier = async (e: FormEvent) => {
    e.preventDefault();
    setSavingSupplier(true);
    try {
      const payload = {
        name: supName.trim(),
        contactPerson: supContact.trim() || null,
        phone: supPhone.trim() || null,
        address: supAddress.trim() || null,
        notes: supNotes.trim() || null
      };

      if (editingSupplierId !== null) {
        const updated = unwrapResult(
          await getPosApi().updateSupplier({ id: editingSupplierId, ...payload })
        );
        showToast(`Data supplier "${updated.name}" berhasil diperbarui.`, 'success');
      } else {
        const created = unwrapResult(await getPosApi().createSupplier(payload));
        showToast(`Supplier "${created.name}" berhasil ditambahkan.`, 'success');
      }

      resetSupplierForm();
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan supplier.', 'error');
    } finally {
      setSavingSupplier(false);
    }
  };

  const handleConfirmToggleSupplier = async () => {
    if (!toggleTarget) return;
    setTogglingSupplier(true);
    try {
      const nextActive = toggleTarget.is_active !== 1;
      unwrapResult(await getPosApi().toggleSupplierActive(toggleTarget.id, nextActive));
      showToast(
        `Supplier "${toggleTarget.name}" berhasil ${nextActive ? 'diaktifkan' : 'dinonaktifkan'}.`,
        'info'
      );
      setToggleTarget(null);
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengubah status supplier.', 'error');
    } finally {
      setTogglingSupplier(false);
    }
  };

  const handleConfirmDeleteSupplier = async () => {
    if (!deleteSupplierTarget) return;
    setDeletingSupplier(true);
    try {
      unwrapResult(await getPosApi().deleteSupplier(deleteSupplierTarget.id));
      showToast(`Supplier "${deleteSupplierTarget.name}" berhasil dihapus.`, 'info');
      if (editingSupplierId === deleteSupplierTarget.id) {
        resetSupplierForm();
      }
      setDeleteSupplierTarget(null);
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus supplier.', 'error');
    } finally {
      setDeletingSupplier(false);
    }
  };

  const handleSubmitPrice = async (e: FormEvent) => {
    e.preventDefault();
    if (!priceProductId || !priceSupplierId) {
      showToast('Pilih produk dan supplier terlebih dahulu.', 'warning');
      return;
    }
    const parsedPrice = Number.parseInt(priceBuyValue || '0', 10);
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      showToast('Masukkan harga beli supplier yang valid (> Rp0).', 'warning');
      return;
    }

    setSavingPrice(true);
    try {
      const saved = unwrapResult(
        await getPosApi().upsertSupplierPrice({
          supplierId: priceSupplierId,
          productId: priceProductId,
          buyPrice: parsedPrice,
          note: priceNote.trim() || null
        })
      );
      showToast(
        `Harga "${saved.product_name}" dari ${saved.supplier_name} disimpan (${formatRupiah(saved.buy_price)}).`,
        'success'
      );
      setEditingPriceOffer(null);
      setPriceBuyValue('');
      setPriceNote('');
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan harga supplier.', 'error');
    } finally {
      setSavingPrice(false);
    }
  };

  const handleConfirmDeletePrice = async () => {
    if (!deletePriceTarget) return;
    setDeletingPrice(true);
    try {
      unwrapResult(await getPosApi().deleteSupplierPrice(deletePriceTarget.id));
      showToast(
        `Catatan harga ${deletePriceTarget.supplier_name} untuk "${deletePriceTarget.product_name}" dihapus.`,
        'info'
      );
      setDeletePriceTarget(null);
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus harga supplier.', 'error');
    } finally {
      setDeletingPrice(false);
    }
  };

  const filteredComparisons = comparisons.filter((c) => {
    if (compareProductId !== 'ALL' && c.product_id !== Number(compareProductId)) return false;
    const q = compareSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      c.product_name.toLowerCase().includes(q) ||
      (c.product_sku ? c.product_sku.toLowerCase().includes(q) : false) ||
      c.offers.some((o) => o.supplier_name.toLowerCase().includes(q))
    );
  });

  const filteredSuppliers = suppliers.filter((s) => {
    const q = supplierSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      s.name.toLowerCase().includes(q) ||
      (s.contact_person ? s.contact_person.toLowerCase().includes(q) : false) ||
      (s.phone ? s.phone.toLowerCase().includes(q) : false)
    );
  });

  return (
    <div className="space-y-5">
      {/* Switcher Internal: Pembanding Harga vs Daftar Supplier */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-border-soft bg-card p-1">
          <button
            type="button"
            onClick={() => setSection('compare')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              section === 'compare'
                ? 'bg-brand-navy text-white'
                : 'text-text-muted hover:text-text-primary'
            }`}
          >
            <Scale className="h-4 w-4" />
            <span>Pembanding Harga ({comparisons.length} Produk)</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('master')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              section === 'master'
                ? 'bg-brand-navy text-white'
                : 'text-text-muted hover:text-text-primary'
            }`}
          >
            <Truck className="h-4 w-4" />
            <span>Daftar Supplier ({suppliers.length})</span>
          </button>
        </div>

        {suppliers.length === 0 && section === 'compare' && (
          <button
            type="button"
            onClick={() => setSection('master')}
            className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
          >
            <Plus className="h-4 w-4" />
            <span>Tambah Supplier Pertama</span>
          </button>
        )}
      </div>

      {/* BAGIAN 1: PEMBANDING HARGA ANTAR SUPPLIER */}
      {section === 'compare' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Form Catat / Perbarui Harga Penawaran Supplier */}
          <form
            ref={priceFormRef}
            onSubmit={(e) => void handleSubmitPrice(e)}
            className="card-ranum h-fit space-y-4 p-5 lg:col-span-4"
          >
            <div className="border-b border-border-soft pb-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Scale className="h-5 w-5 text-brand-orange" />
                  <h3 className="text-base font-bold text-brand-navy">
                    {editingPriceOffer ? 'Edit Harga Penawaran' : 'Catat Harga Supplier'}
                  </h3>
                </div>
                {editingPriceOffer && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPriceOffer(null);
                      setPriceBuyValue('');
                      setPriceNote('');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-text-muted hover:bg-subtle hover:text-text-primary"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Batal</span>
                  </button>
                )}
              </div>
              <p className="mt-1 text-xs text-text-muted">
                Input harga penawaran dari beberapa supplier untuk membandingkan yang termurah.
                Harga juga otomatis terisi saat Anda melakukan <strong>Restok Masuk</strong>.
              </p>
            </div>

            {activeSuppliers.length === 0 || activeProducts.length === 0 ? (
              <div className="rounded-xl border border-border-soft bg-subtle/60 p-4 text-center text-xs text-text-muted">
                <p className="font-semibold text-text-primary">
                  {activeSuppliers.length === 0
                    ? 'Belum ada supplier aktif'
                    : 'Belum ada produk di katalog'}
                </p>
                <p className="mt-1">
                  {activeSuppliers.length === 0
                    ? 'Tambahkan minimal 1 supplier di tab Daftar Supplier terlebih dahulu.'
                    : 'Tambahkan produk di tab Katalog & Margin terlebih dahulu.'}
                </p>
                {activeSuppliers.length === 0 && (
                  <button
                    type="button"
                    onClick={() => setSection('master')}
                    className="btn-primary mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Buka Daftar Supplier</span>
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className="space-y-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-text-primary">
                      Pilih Produk *
                    </label>
                    <select
                      required
                      value={priceProductId}
                      onChange={(e) => setPriceProductId(Number(e.target.value))}
                      className="input-ranum w-full px-3 py-2 text-sm"
                    >
                      {activeProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.unit})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-text-primary">
                      Pilih Supplier *
                    </label>
                    <select
                      required
                      value={priceSupplierId}
                      onChange={(e) => setPriceSupplierId(Number(e.target.value))}
                      className="input-ranum w-full px-3 py-2 text-sm"
                    >
                      {activeSuppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-text-primary">
                      Harga Beli per Satuan (Rp) *
                    </label>
                    <NumberInput
                      required
                      min={1}
                      emptyWhenZero
                      value={
                        priceBuyValue === '' ? 0 : Number.parseInt(priceBuyValue, 10) || 0
                      }
                      onValueChange={(v) => setPriceBuyValue(v > 0 ? String(v) : '')}
                      placeholder="Contoh: 1.000"
                      className="input-ranum w-full px-3 py-2 text-sm font-semibold tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-text-primary">
                      Catatan Penawaran (Opsional)
                    </label>
                    <input
                      type="text"
                      value={priceNote}
                      onChange={(e) => setPriceNote(e.target.value)}
                      placeholder="Contoh: Min. beli 1 dus / gratis ongkir"
                      className="input-ranum w-full px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={savingPrice}
                  className="btn-primary inline-flex w-full items-center justify-center gap-2 py-2.5 text-sm"
                >
                  <Plus className="h-4 w-4" />
                  <span>
                    {savingPrice
                      ? 'Menyimpan...'
                      : editingPriceOffer
                        ? 'Perbarui Harga Pembanding'
                        : 'Simpan Harga Pembanding'}
                  </span>
                </button>
              </>
            )}
          </form>

          {/* Daftar Perbandingan Harga per Produk */}
          <div className="space-y-4 lg:col-span-8">
            <div className="card-ranum flex flex-wrap items-center gap-2.5 p-3.5">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
                <input
                  type="text"
                  value={compareSearch}
                  onChange={(e) => setCompareSearch(e.target.value)}
                  placeholder="Cari nama produk, kode barang, atau supplier..."
                  className="input-ranum w-full py-1.5 pl-9 pr-3 text-xs"
                />
              </div>
              <select
                value={compareProductId}
                onChange={(e) => setCompareProductId(e.target.value)}
                className="input-ranum px-3 py-1.5 text-xs"
              >
                <option value="ALL">Semua Produk ({comparisons.length})</option>
                {comparisons.map((c) => (
                  <option key={c.product_id} value={c.product_id}>
                    {c.product_name}
                  </option>
                ))}
              </select>
            </div>

            {loading ? (
              <div className="card-ranum py-12 text-center text-xs text-text-muted">
                Memuat data perbandingan harga supplier...
              </div>
            ) : filteredComparisons.length === 0 ? (
              <div className="card-ranum flex flex-col items-center justify-center py-12 text-center text-text-muted">
                <Scale className="mb-2 h-9 w-9 opacity-30" />
                <p className="text-sm font-semibold text-text-primary">
                  {comparisons.length === 0
                    ? 'Belum ada data perbandingan harga supplier'
                    : 'Tidak ada produk yang cocok dengan pencarian'}
                </p>
                <p className="mt-1 max-w-sm text-xs">
                  {comparisons.length === 0
                    ? 'Catat harga penawaran di formulir sebelah kiri atau pilih Supplier saat melakukan Restok Masuk agar sistem otomatis membandingkan yang termurah.'
                    : 'Coba ubah kata kunci atau filter produk.'}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {filteredComparisons.map((group) => (
                  <div key={group.product_id} className="card-ranum overflow-hidden">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-soft bg-subtle/60 px-4 py-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-bold text-brand-navy">
                            {group.product_name}
                          </h4>
                          {group.product_sku && (
                            <span className="rounded bg-card px-1.5 py-0.5 font-mono text-[10px] text-text-muted">
                              {group.product_sku}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] text-text-muted">
                          Harga modal katalog saat ini:{' '}
                          <strong className="text-text-primary tabular-nums">
                            {formatRupiah(group.current_cost_price)}/{group.product_unit}
                          </strong>
                        </p>
                      </div>

                      <div className="inline-flex items-center gap-1.5 rounded-full border border-accent-teal/30 bg-accent-teal/15 px-3 py-1 text-xs font-bold text-accent-teal">
                        <Award className="h-3.5 w-3.5" />
                        <span>
                          Termurah: {group.cheapest_supplier_name} (
                          {formatRupiah(group.cheapest_price)}/{group.product_unit})
                        </span>
                      </div>
                    </div>

                    <div className="divide-y divide-border-soft">
                      {group.offers.map((offer) => {
                        const pctMore =
                          group.cheapest_price > 0 && offer.diff_from_cheapest > 0
                            ? Math.round((offer.diff_from_cheapest / group.cheapest_price) * 1000) /
                              10
                            : 0;

                        return (
                          <div
                            key={offer.id}
                            className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 ${
                              offer.is_cheapest ? 'bg-accent-teal/5' : ''
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-bold text-text-primary">
                                  {offer.supplier_name}
                                </span>
                                {offer.is_cheapest && (
                                  <span className="rounded-full border border-accent-teal/40 bg-accent-teal/15 px-2 py-0.5 text-[10px] font-bold text-accent-teal">
                                    Termurah
                                  </span>
                                )}
                                {offer.supplier_is_active !== 1 && (
                                  <span className="rounded-full bg-subtle px-2 py-0.5 text-[10px] font-semibold text-text-muted">
                                    Supplier Nonaktif
                                  </span>
                                )}
                                {offer.diff_from_cheapest > 0 && (
                                  <span className="rounded-full bg-brand-orange/15 px-2 py-0.5 text-[10px] font-semibold text-brand-orange-hover tabular-nums">
                                    +{formatRupiah(offer.diff_from_cheapest)} (+{pctMore}%)
                                  </span>
                                )}
                              </div>

                              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-text-muted">
                                <span>
                                  {offer.last_restock_at
                                    ? `Restok terakhir: ${formatDateTimeId(offer.last_restock_at)}`
                                    : `Penawaran dicatat: ${formatDateTimeId(offer.updated_at)}`}
                                </span>
                                {offer.supplier_phone && <span>WA/Telp: {offer.supplier_phone}</span>}
                                {offer.note && <span>Catatan: {offer.note}</span>}
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-2">
                              <div className="text-right">
                                <p
                                  className={`text-base font-extrabold tabular-nums ${
                                    offer.is_cheapest ? 'text-accent-teal' : 'text-brand-navy'
                                  }`}
                                >
                                  {formatRupiah(offer.buy_price)}
                                </p>
                                <p className="text-[10px] text-text-muted">/{offer.product_unit}</p>
                              </div>

                              <button
                                type="button"
                                onClick={() => {
                                  setEditingPriceOffer(offer);
                                  setPriceProductId(offer.product_id);
                                  setPriceSupplierId(offer.supplier_id);
                                  setPriceBuyValue(String(offer.buy_price));
                                  setPriceNote(offer.note ?? '');
                                  priceFormRef.current?.scrollIntoView({
                                    behavior: 'smooth',
                                    block: 'start'
                                  });
                                }}
                                className="rounded-lg border border-border-soft bg-card p-1.5 text-text-muted hover:bg-subtle hover:text-text-primary"
                                title="Ubah harga penawaran"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletePriceTarget(offer)}
                                className="rounded-lg border border-danger/30 bg-danger/10 p-1.5 text-danger hover:bg-danger/20"
                                title="Hapus catatan harga"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* BAGIAN 2: MASTER DATA SUPPLIER */}
      {section === 'master' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Form Tambah / Edit Supplier */}
          <form
            ref={supplierFormRef}
            onSubmit={(e) => void handleSubmitSupplier(e)}
            className="card-ranum h-fit space-y-4 p-5 lg:col-span-5"
          >
            <div className="flex items-center justify-between border-b border-border-soft pb-3">
              <div className="flex items-center gap-2">
                <Truck className="h-5 w-5 text-brand-orange" />
                <h3 className="text-base font-bold text-brand-navy">
                  {editingSupplierId !== null ? 'Edit Data Supplier' : 'Tambah Supplier Baru'}
                </h3>
              </div>
              {editingSupplierId !== null && (
                <button
                  type="button"
                  onClick={resetSupplierForm}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-text-muted hover:bg-subtle hover:text-text-primary"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Batal</span>
                </button>
              )}
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-text-primary">
                  Nama Supplier / Grosir *
                </label>
                <input
                  type="text"
                  required
                  value={supName}
                  onChange={(e) => setSupName(e.target.value)}
                  placeholder="Contoh: PT Sumber Makmur Jaya / Distributor Utama"
                  className="input-ranum w-full px-3.5 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-text-primary">
                    Nama Kontak / Sales
                  </label>
                  <input
                    type="text"
                    value={supContact}
                    onChange={(e) => setSupContact(e.target.value)}
                    placeholder="Contoh: Pak Budi"
                    className="input-ranum w-full px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-text-primary">
                    No. HP / WhatsApp
                  </label>
                  <input
                    type="text"
                    value={supPhone}
                    onChange={(e) => setSupPhone(e.target.value)}
                    placeholder="0812-3456-7890"
                    className="input-ranum w-full px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-text-primary">
                  Alamat / Lokasi
                </label>
                <input
                  type="text"
                  value={supAddress}
                  onChange={(e) => setSupAddress(e.target.value)}
                  placeholder="Contoh: Pasar Pagi Blok B No. 14"
                  className="input-ranum w-full px-3.5 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-text-primary">
                  Catatan (Tempo / Min. Order / Jadwal Kirim)
                </label>
                <textarea
                  rows={2}
                  value={supNotes}
                  onChange={(e) => setSupNotes(e.target.value)}
                  placeholder="Contoh: Pengiriman setiap Selasa & Jumat, gratis ongkir min. Rp500.000"
                  className="input-ranum w-full px-3.5 py-2 text-sm"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingSupplier}
              className="btn-primary inline-flex w-full items-center justify-center gap-2 py-2.5 text-sm"
            >
              <Plus className="h-4 w-4" />
              <span>
                {savingSupplier
                  ? 'Menyimpan...'
                  : editingSupplierId !== null
                    ? 'Simpan Perubahan Supplier'
                    : 'Simpan Supplier Baru'}
              </span>
            </button>
          </form>

          {/* Daftar Master Supplier */}
          <div className="card-ranum flex flex-col p-5 lg:col-span-7">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-border-soft pb-3">
              <div>
                <h3 className="text-base font-bold text-brand-navy">
                  Daftar Supplier ({suppliers.length})
                </h3>
                <p className="text-xs text-text-muted">
                  Supplier aktif muncul di pilihan Restok Masuk &amp; Pembanding Harga.
                </p>
              </div>
              <div className="relative w-full sm:w-56">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
                <input
                  type="text"
                  value={supplierSearch}
                  onChange={(e) => setSupplierSearch(e.target.value)}
                  placeholder="Cari nama atau kontak..."
                  className="input-ranum w-full py-1.5 pl-9 pr-3 text-xs"
                />
              </div>
            </div>

            {loading ? (
              <div className="py-12 text-center text-xs text-text-muted">
                Memuat daftar supplier...
              </div>
            ) : filteredSuppliers.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center py-12 text-center text-text-muted">
                <Truck className="mb-2 h-9 w-9 opacity-30" />
                <p className="text-sm font-semibold text-text-primary">
                  {suppliers.length === 0 ? 'Belum ada supplier terdaftar' : 'Supplier tidak ditemukan'}
                </p>
                <p className="mt-1 max-w-xs text-xs">
                  {suppliers.length === 0
                    ? 'Tambahkan supplier pertama Anda di formulir sebelah kiri untuk mulai melacak asal barang & membandingkan harga.'
                    : 'Coba ubah kata kunci pencarian.'}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredSuppliers.map((s) => (
                  <div
                    key={s.id}
                    className={`rounded-xl border p-4 transition-colors ${
                      editingSupplierId === s.id
                        ? 'border-brand-orange bg-brand-orange/5'
                        : 'border-border-soft bg-subtle/40'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-bold text-text-primary">{s.name}</h4>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              s.is_active === 1
                                ? 'border border-accent-teal/30 bg-accent-teal/15 text-accent-teal'
                                : 'border border-border-soft bg-subtle text-text-muted'
                            }`}
                          >
                            {s.is_active === 1 ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </div>

                        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-muted">
                          {s.contact_person && (
                            <span className="inline-flex items-center gap-1">
                              <User className="h-3.5 w-3.5" />
                              {s.contact_person}
                            </span>
                          )}
                          {s.phone && (
                            <span className="inline-flex items-center gap-1">
                              <Phone className="h-3.5 w-3.5" />
                              {s.phone}
                            </span>
                          )}
                          {s.address && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3.5 w-3.5" />
                              {s.address}
                            </span>
                          )}
                        </div>

                        {s.notes && (
                          <p className="mt-1.5 text-xs text-text-muted">Catatan: {s.notes}</p>
                        )}

                        <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-text-muted">
                          <span>
                            Harga produk tercatat:{' '}
                            <strong className="text-text-primary tabular-nums">
                              {s.product_count} produk
                            </strong>
                          </span>
                          <span>
                            Riwayat restok:{' '}
                            <strong className="text-text-primary tabular-nums">
                              {s.restock_count} kali
                            </strong>
                          </span>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => startEditSupplier(s)}
                          className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setToggleTarget(s)}
                          className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs"
                        >
                          <Power className="h-3.5 w-3.5" />
                          <span>{s.is_active === 1 ? 'Nonaktifkan' : 'Aktifkan'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteSupplierTarget(s)}
                          className="rounded-lg border border-danger/30 bg-danger/10 p-1.5 text-danger hover:bg-danger/20"
                          title="Hapus supplier"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Konfirmasi Aktifkan / Nonaktifkan Supplier */}
      <ConfirmDialog
        isOpen={Boolean(toggleTarget)}
        title={
          toggleTarget?.is_active === 1 ? 'Nonaktifkan Supplier?' : 'Aktifkan Kembali Supplier?'
        }
        description={
          toggleTarget?.is_active === 1
            ? 'Supplier yang dinonaktifkan tidak akan muncul pada pilihan Restok Masuk, tetapi data riwayat tetap tersimpan.'
            : 'Supplier ini akan kembali muncul pada pilihan Restok Masuk dan Pembanding Harga.'
        }
        details={
          toggleTarget ? [{ label: 'Nama Supplier', value: toggleTarget.name }] : undefined
        }
        tone={toggleTarget?.is_active === 1 ? 'warning' : 'primary'}
        confirmLabel={toggleTarget?.is_active === 1 ? 'Ya, Nonaktifkan' : 'Ya, Aktifkan'}
        loading={togglingSupplier}
        onCancel={() => setToggleTarget(null)}
        onConfirm={() => void handleConfirmToggleSupplier()}
      />

      {/* Konfirmasi Hapus Supplier */}
      <ConfirmDialog
        isOpen={Boolean(deleteSupplierTarget)}
        title="Hapus Supplier?"
        description="Data supplier beserta daftar harga penawarannya akan dihapus permanen. Nama supplier pada riwayat Kartu Stok lama tetap tersimpan sebagai arsip."
        details={
          deleteSupplierTarget
            ? [
                { label: 'Nama Supplier', value: deleteSupplierTarget.name },
                { label: 'Produk Tercatat', value: `${deleteSupplierTarget.product_count} produk` },
                { label: 'Riwayat Restok', value: `${deleteSupplierTarget.restock_count} kali` }
              ]
            : undefined
        }
        tone="danger"
        confirmLabel="Ya, Hapus Supplier"
        loading={deletingSupplier}
        onCancel={() => setDeleteSupplierTarget(null)}
        onConfirm={() => void handleConfirmDeleteSupplier()}
      />

      {/* Konfirmasi Hapus Catatan Harga */}
      <ConfirmDialog
        isOpen={Boolean(deletePriceTarget)}
        title="Hapus Catatan Harga Supplier?"
        description="Entri harga beli ini akan dihapus dari daftar pembanding harga."
        details={
          deletePriceTarget
            ? [
                { label: 'Produk', value: deletePriceTarget.product_name },
                { label: 'Supplier', value: deletePriceTarget.supplier_name },
                { label: 'Harga Beli', value: formatRupiah(deletePriceTarget.buy_price) }
              ]
            : undefined
        }
        tone="danger"
        confirmLabel="Ya, Hapus"
        loading={deletingPrice}
        onCancel={() => setDeletePriceTarget(null)}
        onConfirm={() => void handleConfirmDeletePrice()}
      />
    </div>
  );
}
