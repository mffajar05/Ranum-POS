import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Lock,
  MessageSquarePlus,
  Minus,
  Plus,
  ShoppingBag,
  Ticket,
  Trash2,
  X
} from 'lucide-react';
import type { UserRole } from '@/types/pos';
import {
  calculateCartTotals,
  calculateLineAmounts,
  calculateVoucherDiscount
} from '@/lib/calculations';
import { formatRupiah } from '@/lib/format';
import { getPosApi, unwrapResult } from '@/lib/ipc';
import { useCartStore } from '@/store/useCartStore';
import { useToastStore } from '@/store/useToastStore';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';

interface CartPanelProps {
  userRole: UserRole;
  allowCashierDiscount: boolean;
  onOpenPayment: () => void;
}

export function CartPanel({
  userRole,
  allowCashierDiscount,
  onOpenPayment
}: CartPanelProps) {
  const items = useCartStore((s) => s.items);
  const discountMode = useCartStore((s) => s.discountMode);
  const discountAmount = useCartStore((s) => s.discountAmount);
  const appliedVoucher = useCartStore((s) => s.appliedVoucher);
  const lastHighlightedKey = useCartStore((s) => s.lastHighlightedKey);
  const updateQty = useCartStore((s) => s.updateQty);
  const incrementQty = useCartStore((s) => s.incrementQty);
  const updateUnitPrice = useCartStore((s) => s.updateUnitPrice);
  const updateItemNote = useCartStore((s) => s.updateItemNote);
  const removeItem = useCartStore((s) => s.removeItem);
  const setDiscountMode = useCartStore((s) => s.setDiscountMode);
  const setDiscountAmount = useCartStore((s) => s.setDiscountAmount);
  const applyVoucher = useCartStore((s) => s.applyVoucher);
  const clearVoucher = useCartStore((s) => s.clearVoucher);
  const clearCart = useCartStore((s) => s.clearCart);
  const showToast = useToastStore((s) => s.showToast);

  const [expandedNoteKey, setExpandedNoteKey] = useState<string | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});
  const [voucherCodeInput, setVoucherCodeInput] = useState('');
  const [applyingVoucher, setApplyingVoucher] = useState(false);

  const canGiveManualDiscount = userRole === 'OWNER' || allowCashierDiscount;
  const activeMode = canGiveManualDiscount ? discountMode : 'VOUCHER';

  const lineInputs = items.map((i) => ({
    itemType: i.itemType,
    qty: i.qty,
    unitCost: 0,
    unitPrice: i.unitPrice,
    adminFee: i.adminFee
  }));

  const preTotals = calculateCartTotals(lineInputs, 0);
  const discountableSubtotal = preTotals.discountableSubtotal;
  const voucherMinNotMet = Boolean(
    activeMode === 'VOUCHER' &&
      appliedVoucher &&
      appliedVoucher.min_purchase > 0 &&
      discountableSubtotal < appliedVoucher.min_purchase
  );

  const effectiveDiscount =
    activeMode === 'VOUCHER'
      ? appliedVoucher && !voucherMinNotMet
        ? calculateVoucherDiscount(discountableSubtotal, appliedVoucher)
        : 0
      : canGiveManualDiscount
        ? discountAmount
        : 0;

  const totals = calculateCartTotals(lineInputs, effectiveDiscount);

  const totalItemCount = items.reduce((sum, i) => sum + i.qty, 0);

  const handleApplyVoucher = async (e: FormEvent) => {
    e.preventDefault();
    const code = voucherCodeInput.trim().toUpperCase();
    if (!code) {
      showToast('Masukkan kode voucher terlebih dahulu.', 'warning');
      return;
    }
    if (discountableSubtotal <= 0 && preTotals.ppobPrincipalTotal > 0) {
      showToast(
        'Voucher tidak dapat memotong pokok tagihan pembayaran online (PPOB).',
        'warning'
      );
      return;
    }
    setApplyingVoucher(true);
    try {
      const res = unwrapResult(await getPosApi().validateVoucherCode(code, discountableSubtotal));
      applyVoucher(res.voucher);
      setVoucherCodeInput('');
      showToast(
        `Voucher "${res.voucher.code}" diterapkan — hemat ${formatRupiah(res.discountAmount)}`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Kode voucher tidak valid.', 'error');
    } finally {
      setApplyingVoucher(false);
    }
  };

  return (
    <div className="card-ranum flex h-full min-h-0 flex-col overflow-hidden">
      {/* Header Keranjang */}
      <div className="flex items-center justify-between border-b border-border-soft px-4 py-3.5">
        <div className="flex items-center gap-2">
          <ShoppingBag className="h-5 w-5 text-brand-navy" />
          <h3 className="text-base font-bold text-brand-navy">Keranjang</h3>
          {totalItemCount > 0 && (
            <span className="rounded-full bg-brand-orange px-2 py-0.5 text-xs font-bold text-white tabular-nums">
              {totalItemCount}
            </span>
          )}
        </div>

        {items.length > 0 && (
          <button
            type="button"
            onClick={() => setConfirmClearOpen(true)}
            className="text-xs font-semibold text-danger hover:underline"
          >
            Kosongkan
          </button>
        )}
      </div>

      {/* Daftar Item Keranjang */}
      <div className="min-h-0 flex-1 divide-y divide-border-soft overflow-y-auto px-4">
        {items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center py-12 text-center text-text-muted">
            <ShoppingBag className="mb-2 h-9 w-9 opacity-30" />
            <p className="text-sm font-semibold text-text-primary">Keranjang masih kosong</p>
            <p className="mt-1 max-w-[220px] text-xs">
              Klik kartu produk di sebelah kiri atau scan barcode untuk mulai transaksi.
            </p>
          </div>
        ) : (
          items.map((item) => {
            const line = calculateLineAmounts({
              itemType: item.itemType,
              qty: item.qty,
              unitCost: 0,
              unitPrice: item.unitPrice,
              adminFee: item.adminFee
            });
            // Harga ATK (PRODUCT) terkunci untuk CASHIER; SERVICE/CUSTOM boleh disesuaikan
            const isPriceLocked = item.itemType === 'PRODUCT' && userRole === 'CASHIER';
            const canEditPrice =
              item.itemType === 'SERVICE' ||
              item.itemType === 'CUSTOM' ||
              (item.itemType === 'PRODUCT' && userRole === 'OWNER');
            const isHighlighted = lastHighlightedKey === item.key;
            const exceedsStock =
              Boolean(item.trackStock) &&
              item.availableStock !== undefined &&
              item.qty > item.availableStock;

            return (
              <div
                key={item.key}
                className={`py-3 transition-colors ${
                  isHighlighted ? '-mx-4 bg-accent-mustard/20 px-4' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-text-primary">{item.itemName}</p>
                    {item.itemType === 'PPOB' ? (
                      <p className="mt-0.5 text-[11px] text-text-muted tabular-nums">
                        Tagihan {formatRupiah(item.unitPrice)} + Admin{' '}
                        {formatRupiah(item.adminFee)}
                      </p>
                    ) : (
                      <div className="mt-1 flex items-center gap-1.5">
                        {canEditPrice ? (
                          <div className="flex items-center gap-1">
                            <span className="text-[11px] text-text-muted">Rp</span>
                            <input
                              type="number"
                              min={0}
                              step={1}
                              value={item.unitPrice === 0 ? '' : item.unitPrice}
                              placeholder="0"
                              onFocus={(e) => e.currentTarget.select()}
                              onChange={(e) =>
                                updateUnitPrice(
                                  item.key,
                                  Math.max(0, parseInt(e.target.value || '0', 10))
                                )
                              }
                              aria-label={`Harga satuan ${item.itemName}`}
                              className="w-24 rounded border border-border-soft bg-subtle px-1.5 py-0.5 text-xs font-semibold text-brand-navy tabular-nums focus:border-brand-navy focus:bg-card focus:outline-none"
                            />
                            <span className="text-[11px] text-text-muted">/{item.unit}</span>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs text-text-muted tabular-nums">
                            {formatRupiah(item.unitPrice)}/{item.unit}
                            {isPriceLocked && (
                              <Lock
                                className="h-3 w-3 text-text-muted/70"
                                aria-label="Harga ATK terkunci"
                              />
                            )}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <p className="shrink-0 text-sm font-bold text-brand-navy tabular-nums">
                    {formatRupiah(line.lineTotal)}
                  </p>
                </div>

                {exceedsStock && (
                  <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-brand-orange-hover">
                    <AlertTriangle className="h-3 w-3" />
                    Melebihi stok tercatat ({item.availableStock} {item.unit}) — tetap bisa lanjut
                  </p>
                )}

                {/* Baris Kontrol Qty, Catatan & Hapus */}
                <div className="mt-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        if (item.qty <= 1) {
                          removeItem(item.key);
                          showToast(`"${item.itemName}" dihapus dari keranjang.`, 'info');
                        } else {
                          incrementQty(item.key, -1);
                        }
                      }}
                      className="flex h-7 w-7 items-center justify-center rounded-md border border-border-soft bg-subtle text-text-primary hover:bg-border-soft/70"
                      aria-label="Kurangi jumlah"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={qtyDrafts[item.key] ?? item.qty}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setQtyDrafts((prev) => ({ ...prev, [item.key]: raw }));
                        const parsed = Number.parseInt(raw, 10);
                        if (Number.isFinite(parsed) && parsed >= 1) {
                          updateQty(item.key, parsed);
                        }
                      }}
                      onBlur={() => {
                        setQtyDrafts((prev) => {
                          const next = { ...prev };
                          delete next[item.key];
                          return next;
                        });
                      }}
                      aria-label={`Jumlah ${item.itemName}`}
                      className="h-7 w-14 rounded-md border border-border-soft bg-card text-center text-xs font-bold text-text-primary tabular-nums focus:border-brand-navy focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => incrementQty(item.key, 1)}
                      className="flex h-7 w-7 items-center justify-center rounded-md border border-border-soft bg-subtle text-text-primary hover:bg-border-soft/70"
                      aria-label="Tambah jumlah"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedNoteKey(expandedNoteKey === item.key ? null : item.key)
                      }
                      className={`rounded-md p-1.5 transition-colors ${
                        item.itemNote
                          ? 'bg-accent-teal/15 text-accent-teal'
                          : 'text-text-muted hover:bg-subtle hover:text-text-primary'
                      }`}
                      title="Tambah / ubah catatan item"
                    >
                      <MessageSquarePlus className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        removeItem(item.key);
                        showToast(`"${item.itemName}" dihapus dari keranjang.`, 'info');
                      }}
                      className="rounded-md p-1.5 text-text-muted transition-colors hover:bg-danger/10 hover:text-danger"
                      title="Hapus item"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {(expandedNoteKey === item.key || item.itemNote) && (
                  <input
                    type="text"
                    value={item.itemNote}
                    onChange={(e) => updateItemNote(item.key, e.target.value)}
                    placeholder="Catatan item (misal: no. tujuan / cetak bolak-balik)..."
                    className="input-ranum mt-2 w-full px-2.5 py-1.5 text-xs"
                  />
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Ringkasan Total & Tombol Bayar */}
      <div className="space-y-3 border-t border-border-soft bg-subtle/40 p-4">
        <div className="flex items-center justify-between text-xs text-text-muted">
          <span>Subtotal</span>
          <span className="font-semibold text-text-primary tabular-nums">
            {formatRupiah(totals.subtotal)}
          </span>
        </div>

        {/* Bagian Diskon: Potongan Langsung (Rp) atau Kode Voucher */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-text-muted">
              {canGiveManualDiscount ? 'Diskon' : 'Kode Voucher'}
            </span>
            {canGiveManualDiscount && (
              <div className="inline-flex rounded-lg border border-border-soft bg-card p-0.5">
                <button
                  type="button"
                  onClick={() => setDiscountMode('MANUAL')}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                    activeMode === 'MANUAL'
                      ? 'bg-brand-navy text-white'
                      : 'text-text-muted hover:text-text-primary'
                  }`}
                >
                  Potongan (Rp)
                </button>
                <button
                  type="button"
                  onClick={() => setDiscountMode('VOUCHER')}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                    activeMode === 'VOUCHER'
                      ? 'bg-brand-orange text-white'
                      : 'text-text-muted hover:text-text-primary'
                  }`}
                >
                  <Ticket className="h-3 w-3" />
                  <span>Voucher</span>
                </button>
              </div>
            )}
          </div>

          {activeMode === 'MANUAL' && canGiveManualDiscount ? (
            <div className="flex items-center justify-between gap-3 text-xs">
              <label htmlFor="cart-discount" className="text-[11px] text-text-muted">
                Potongan langsung
              </label>
              <input
                id="cart-discount"
                type="number"
                min={0}
                max={discountableSubtotal}
                step={1}
                value={discountAmount === 0 ? '' : discountAmount}
                placeholder="0"
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => {
                  const parsed = Number.parseInt(e.target.value, 10);
                  const safe = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
                  setDiscountAmount(Math.min(discountableSubtotal, safe));
                }}
                className="input-ranum w-32 bg-card px-2.5 py-1 text-right text-xs font-semibold tabular-nums"
              />
            </div>
          ) : appliedVoucher ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 rounded-lg border border-accent-teal/30 bg-accent-teal/10 px-2.5 py-1.5 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <Ticket className="h-3.5 w-3.5 shrink-0 text-accent-teal" />
                    <span className="truncate font-mono font-bold text-accent-teal">
                      {appliedVoucher.code}
                    </span>
                    <span className="text-[10px] text-text-muted">
                      (
                      {appliedVoucher.discount_type === 'PERCENT'
                        ? `${appliedVoucher.discount_value}%`
                        : formatRupiah(appliedVoucher.discount_value)}
                      )
                    </span>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="font-bold text-accent-teal tabular-nums">
                    -{formatRupiah(totals.discountAmount)}
                  </span>
                  <button
                    type="button"
                    onClick={() => clearVoucher()}
                    className="rounded p-0.5 text-text-muted hover:bg-danger/10 hover:text-danger"
                    title="Hapus voucher"
                    aria-label="Hapus voucher"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              {voucherMinNotMet && (
                <p className="inline-flex items-center gap-1 text-[11px] font-medium text-brand-orange-hover">
                  <AlertTriangle className="h-3 w-3 shrink-0" />
                  Min. belanja {formatRupiah(appliedVoucher.min_purchase)} belum terpenuhi
                </p>
              )}
            </div>
          ) : (
            <form onSubmit={(e) => void handleApplyVoucher(e)} className="flex items-center gap-1.5">
              <input
                type="text"
                value={voucherCodeInput}
                onChange={(e) =>
                  setVoucherCodeInput(e.target.value.toUpperCase().replace(/\s+/g, ''))
                }
                placeholder="Masukkan kode voucher..."
                maxLength={30}
                disabled={items.length === 0 || applyingVoucher}
                className="input-ranum min-w-0 flex-1 bg-card px-2.5 py-1.5 font-mono text-xs uppercase tracking-wide disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={items.length === 0 || applyingVoucher || !voucherCodeInput.trim()}
                className="btn-secondary shrink-0 px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
              >
                {applyingVoucher ? '...' : 'Pakai'}
              </button>
            </form>
          )}
        </div>

        <div className="flex items-baseline justify-between border-t border-border-soft pt-2.5">
          <span className="text-sm font-bold text-text-primary">Total Bayar</span>
          <span className="text-2xl font-extrabold text-brand-navy tabular-nums">
            {formatRupiah(totals.totalAmount)}
          </span>
        </div>

        <button
          type="button"
          disabled={items.length === 0}
          onClick={onOpenPayment}
          className="btn-primary w-full py-3 text-base shadow-soft"
        >
          Bayar (F2)
        </button>
      </div>

      {/* Konfirmasi Kosongkan Keranjang */}
      <ConfirmDialog
        isOpen={confirmClearOpen}
        title="Kosongkan Keranjang?"
        description="Seluruh item di keranjang saat ini akan dihapus dan tidak dapat dikembalikan."
        details={[
          { label: 'Jumlah Item', value: `${totalItemCount} item (${items.length} baris)` },
          { label: 'Total Sementara', value: formatRupiah(totals.totalAmount) }
        ]}
        tone="danger"
        confirmLabel="Ya, Kosongkan"
        onCancel={() => setConfirmClearOpen(false)}
        onConfirm={() => {
          clearCart();
          setConfirmClearOpen(false);
        }}
      />
    </div>
  );
}
