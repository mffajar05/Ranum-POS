import { useState } from 'react';
import {
  AlertTriangle,
  Lock,
  MessageSquarePlus,
  Minus,
  Plus,
  ShoppingBag,
  Trash2
} from 'lucide-react';
import type { UserRole } from '@/types/pos';
import { calculateCartTotals, calculateLineAmounts } from '@/lib/calculations';
import { formatRupiah } from '@/lib/format';
import { useCartStore, type CartItem } from '@/store/useCartStore';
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
  const discountAmount = useCartStore((s) => s.discountAmount);
  const lastHighlightedKey = useCartStore((s) => s.lastHighlightedKey);
  const updateQty = useCartStore((s) => s.updateQty);
  const incrementQty = useCartStore((s) => s.incrementQty);
  const updateUnitPrice = useCartStore((s) => s.updateUnitPrice);
  const updateItemNote = useCartStore((s) => s.updateItemNote);
  const removeItem = useCartStore((s) => s.removeItem);
  const setDiscountAmount = useCartStore((s) => s.setDiscountAmount);
  const clearCart = useCartStore((s) => s.clearCart);

  const [expandedNoteKey, setExpandedNoteKey] = useState<string | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [itemToDelete, setItemToDelete] = useState<CartItem | null>(null);

  const canGiveDiscount = userRole === 'OWNER' || allowCashierDiscount;

  const totals = calculateCartTotals(
    items.map((i) => ({
      itemType: i.itemType,
      qty: i.qty,
      unitCost: 0,
      unitPrice: i.unitPrice,
      adminFee: i.adminFee
    })),
    canGiveDiscount ? discountAmount : 0
  );

  const totalItemCount = items.reduce((sum, i) => sum + i.qty, 0);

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
                              value={item.unitPrice}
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
                          setItemToDelete(item);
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
                      value={item.qty}
                      onChange={(e) =>
                        updateQty(item.key, Math.max(1, parseInt(e.target.value || '1', 10)))
                      }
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
                      onClick={() => setItemToDelete(item)}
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

        {canGiveDiscount && (
          <div className="flex items-center justify-between gap-3 text-xs">
            <label htmlFor="cart-discount" className="text-text-muted">
              Diskon (Rp)
            </label>
            <input
              id="cart-discount"
              type="number"
              min={0}
              max={totals.subtotal}
              step={100}
              value={discountAmount}
              onChange={(e) => {
                const parsed = Number.parseInt(e.target.value, 10);
                const safe = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
                setDiscountAmount(Math.min(totals.subtotal, safe));
              }}
              className="input-ranum w-28 bg-card px-2.5 py-1 text-right text-xs font-semibold tabular-nums"
            />
          </div>
        )}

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

      {/* Konfirmasi Hapus 1 Item */}
      <ConfirmDialog
        isOpen={Boolean(itemToDelete)}
        title="Hapus Item dari Keranjang?"
        description="Item ini akan dihapus dari daftar belanja saat ini."
        details={
          itemToDelete
            ? [
                { label: 'Nama Item', value: itemToDelete.itemName },
                { label: 'Jumlah', value: `${itemToDelete.qty} ${itemToDelete.unit}` }
              ]
            : undefined
        }
        tone="danger"
        confirmLabel="Ya, Hapus Item"
        onCancel={() => setItemToDelete(null)}
        onConfirm={() => {
          if (itemToDelete) removeItem(itemToDelete.key);
          setItemToDelete(null);
        }}
      />
    </div>
  );
}
