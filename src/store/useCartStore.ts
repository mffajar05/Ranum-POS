import { create } from 'zustand';
import type { AppliedVoucher, ItemType, OwnerProduct, PublicProduct } from '@/types/pos';
import { toIntRupiah } from '@/lib/calculations';

export type DiscountMode = 'MANUAL' | 'VOUCHER';

export interface CartItem {
  key: string;
  productId: number | null;
  itemName: string;
  categoryName: string;
  itemType: ItemType;
  unit: string;
  qty: number;
  /** Harga satuan untuk PRODUCT/SERVICE/CUSTOM; Nominal tagihan untuk PPOB */
  unitPrice: number;
  /** Biaya admin khusus PPOB */
  adminFee: number;
  itemNote: string;
  /** Stok saat ini untuk peringatan visual ATK */
  availableStock?: number;
  trackStock?: boolean;
}

interface CartState {
  items: CartItem[];
  discountMode: DiscountMode;
  discountAmount: number;
  appliedVoucher: AppliedVoucher | null;
  lastHighlightedKey: string | null;
  addCatalogProduct: (product: PublicProduct | OwnerProduct) => string;
  addPpobItem: (params: {
    productId: number | null;
    itemName: string;
    categoryName: string;
    baseAmount: number;
    adminFee: number;
    itemNote: string;
  }) => string;
  addCustomItem: (params: {
    itemName: string;
    qty: number;
    unitPrice: number;
    itemNote: string;
  }) => string;
  updateQty: (key: string, qty: number) => void;
  incrementQty: (key: string, delta: number) => void;
  updateUnitPrice: (key: string, unitPrice: number) => void;
  updateItemNote: (key: string, note: string) => void;
  removeItem: (key: string) => void;
  setDiscountMode: (mode: DiscountMode) => void;
  setDiscountAmount: (amount: number) => void;
  applyVoucher: (voucher: AppliedVoucher) => void;
  clearVoucher: () => void;
  highlightItem: (key: string) => void;
  clearCart: () => void;
}

function computeCartSubtotal(items: CartItem[]): number {
  return items.reduce((sum, item) => {
    const unit = item.itemType === 'PPOB' ? item.adminFee : item.unitPrice;
    return sum + unit * item.qty;
  }, 0);
}

export const useCartStore = create<CartState>((set) => ({
  items: [],
  discountMode: 'MANUAL',
  discountAmount: 0,
  appliedVoucher: null,
  lastHighlightedKey: null,

  addCatalogProduct: (product) => {
    const key = `prod-${product.id}`;
    set((state) => {
      const existing = state.items.find((item) => item.key === key);
      if (existing) {
        return {
          items: state.items.map((item) =>
            item.key === key
              ? {
                  ...item,
                  qty: item.qty + 1,
                  availableStock: product.stock,
                  trackStock: product.track_stock === 1
                }
              : item
          )
        };
      }
      const nextItem: CartItem = {
        key,
        productId: product.id,
        itemName: product.name,
        categoryName: product.category_name || 'ATK',
        itemType: product.item_type,
        unit: product.unit,
        qty: 1,
        unitPrice: product.sell_price,
        adminFee: 0,
        itemNote: '',
        availableStock: product.stock,
        trackStock: product.track_stock === 1
      };
      return { items: [...state.items, nextItem] };
    });
    return key;
  },

  addPpobItem: ({ productId, itemName, categoryName, baseAmount, adminFee, itemNote }) => {
    const key = `ppob-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    set((state) => ({
      items: [
        ...state.items,
        {
          key,
          productId,
          itemName,
          categoryName,
          itemType: 'PPOB',
          unit: 'transaksi',
          qty: 1,
          unitPrice: Math.max(0, toIntRupiah(baseAmount)),
          adminFee: Math.max(0, toIntRupiah(adminFee)),
          itemNote: itemNote.trim()
        }
      ]
    }));
    return key;
  },

  addCustomItem: ({ itemName, qty, unitPrice, itemNote }) => {
    const key = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    set((state) => ({
      items: [
        ...state.items,
        {
          key,
          productId: null,
          itemName: itemName.trim(),
          categoryName: 'Lainnya',
          itemType: 'CUSTOM',
          unit: 'pcs',
          qty: Math.max(1, toIntRupiah(qty)),
          unitPrice: Math.max(0, toIntRupiah(unitPrice)),
          adminFee: 0,
          itemNote: itemNote.trim()
        }
      ]
    }));
    return key;
  },

  updateQty: (key, qty) =>
    set((state) => {
      const safeQty = toIntRupiah(qty);
      const nextItems =
        safeQty <= 0
          ? state.items.filter((i) => i.key !== key)
          : state.items.map((i) => (i.key === key ? { ...i, qty: safeQty } : i));
      const nextSubtotal = computeCartSubtotal(nextItems);
      return {
        items: nextItems,
        discountAmount: Math.min(state.discountAmount, nextSubtotal)
      };
    }),

  incrementQty: (key, delta) =>
    set((state) => {
      const target = state.items.find((i) => i.key === key);
      if (!target) return state;
      const nextQty = target.qty + delta;
      const nextItems =
        nextQty <= 0
          ? state.items.filter((i) => i.key !== key)
          : state.items.map((i) => (i.key === key ? { ...i, qty: nextQty } : i));
      const nextSubtotal = computeCartSubtotal(nextItems);
      return {
        items: nextItems,
        discountAmount: Math.min(state.discountAmount, nextSubtotal)
      };
    }),

  updateUnitPrice: (key, unitPrice) =>
    set((state) => {
      const nextItems = state.items.map((i) =>
        i.key === key ? { ...i, unitPrice: Math.max(0, toIntRupiah(unitPrice)) } : i
      );
      const nextSubtotal = computeCartSubtotal(nextItems);
      return {
        items: nextItems,
        discountAmount: Math.min(state.discountAmount, nextSubtotal)
      };
    }),

  updateItemNote: (key, note) =>
    set((state) => ({
      items: state.items.map((i) => (i.key === key ? { ...i, itemNote: note } : i))
    })),

  removeItem: (key) =>
    set((state) => {
      const nextItems = state.items.filter((i) => i.key !== key);
      const nextSubtotal = computeCartSubtotal(nextItems);
      return {
        items: nextItems,
        discountAmount: Math.min(state.discountAmount, nextSubtotal)
      };
    }),

  setDiscountMode: (mode) =>
    set((state) =>
      mode === 'MANUAL'
        ? { discountMode: 'MANUAL', appliedVoucher: null }
        : { discountMode: 'VOUCHER', discountAmount: 0, appliedVoucher: state.appliedVoucher }
    ),

  setDiscountAmount: (amount) =>
    set({
      discountMode: 'MANUAL',
      appliedVoucher: null,
      discountAmount: Math.max(0, toIntRupiah(amount))
    }),

  applyVoucher: (voucher) =>
    set({
      discountMode: 'VOUCHER',
      discountAmount: 0,
      appliedVoucher: voucher
    }),

  clearVoucher: () => set({ appliedVoucher: null }),

  highlightItem: (key) => {
    set({ lastHighlightedKey: key });
    setTimeout(() => {
      set((state) =>
        state.lastHighlightedKey === key ? { lastHighlightedKey: null } : state
      );
    }, 900);
  },

  clearCart: () =>
    set({
      items: [],
      discountMode: 'MANUAL',
      discountAmount: 0,
      appliedVoucher: null,
      lastHighlightedKey: null
    })
}));
