import { create } from 'zustand';
import type {
  AppliedVoucher,
  ItemType,
  OwnerProduct,
  PublicProduct,
  UserRole
} from '../types/pos';
import { toIntRupiah } from '../lib/calculations';

export type DiscountMode = 'MANUAL' | 'VOUCHER';

export interface CartItem {
  key: string;
  productId: number | null;
  itemName: string;
  categoryName: string;
  itemType: ItemType;
  unit: string;
  qty: number;
  unitPrice: number;
  /** Harga jual katalog terakhir untuk mendeteksi apakah harga item pernah diubah manual */
  catalogSellPrice?: number;
  adminFee: number;
  itemNote: string;
  /** Stok saat ini untuk peringatan visual produk lacak stok */
  availableStock?: number;
  trackStock?: boolean;
}

export interface CartSyncResult {
  removedNames: string[];
  updatedPriceNames: string[];
}

interface CartState {
  items: CartItem[];
  discountMode: DiscountMode;
  discountAmount: number;
  appliedVoucher: AppliedVoucher | null;
  lastHighlightedKey: string | null;
  addCatalogProduct: (product: PublicProduct | OwnerProduct) => string;
  addCustomItem: (params: {
    itemName: string;
    qty: number;
    unitPrice: number;
    itemNote: string;
  }) => string;
  syncWithCatalog: (
    products: Array<PublicProduct | OwnerProduct>,
    options: { userRole: UserRole; allowCashierPriceEdit: boolean }
  ) => CartSyncResult;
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
    const unit = item.adminFee > 0 ? item.adminFee : item.unitPrice;
    return sum + unit * item.qty;
  }, 0);
}

export const useCartStore = create<CartState>((set, get) => ({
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
        const wasUnedited =
          existing.catalogSellPrice === undefined ||
          existing.unitPrice === existing.catalogSellPrice;
        const nextItems = state.items.map((item) =>
          item.key === key
            ? {
                ...item,
                itemName: product.name,
                categoryName: product.category_name || 'Lainnya',
                itemType: product.item_type,
                unit: product.unit,
                qty: item.qty + 1,
                unitPrice: wasUnedited ? product.sell_price : item.unitPrice,
                catalogSellPrice: product.sell_price,
                availableStock: product.stock,
                trackStock: product.track_stock === 1
              }
            : item
        );
        const nextSubtotal = computeCartSubtotal(nextItems);
        return {
          items: nextItems,
          discountAmount: Math.min(state.discountAmount, nextSubtotal)
        };
      }
      const nextItem: CartItem = {
        key,
        productId: product.id,
        itemName: product.name,
        categoryName: product.category_name || 'Lainnya',
        itemType: product.item_type,
        unit: product.unit,
        qty: 1,
        unitPrice: product.sell_price,
        catalogSellPrice: product.sell_price,
        adminFee: 0,
        itemNote: '',
        availableStock: product.stock,
        trackStock: product.track_stock === 1
      };
      return { items: [...state.items, nextItem] };
    });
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
          itemType: 'OTHER',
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

  syncWithCatalog: (products, { userRole, allowCashierPriceEdit }) => {
    const currentItems = get().items;
    if (currentItems.length === 0) {
      return { removedNames: [], updatedPriceNames: [] };
    }

    const activeMap = new Map<number, PublicProduct | OwnerProduct>();
    for (const p of products) {
      activeMap.set(p.id, p);
    }

    const removedNames: string[] = [];
    const updatedPriceNames: string[] = [];
    const nextItems: CartItem[] = [];
    let anyChanged = false;

    for (const item of currentItems) {
      if (item.productId === null) {
        nextItems.push(item);
        continue;
      }

      const latest = activeMap.get(item.productId);
      if (!latest || latest.is_active !== 1) {
        removedNames.push(item.itemName);
        anyChanged = true;
        continue;
      }

      const isLockedForCashier =
        userRole === 'CASHIER' &&
        (latest.item_type === 'PHYSICAL' ||
          latest.item_type === 'DIGITAL' ||
          !allowCashierPriceEdit);
      const wasUnedited =
        item.catalogSellPrice === undefined || item.unitPrice === item.catalogSellPrice;
      const nextUnitPrice =
        isLockedForCashier || wasUnedited ? latest.sell_price : item.unitPrice;

      if (nextUnitPrice !== item.unitPrice) {
        updatedPriceNames.push(latest.name);
      }

      const nextCategoryName = latest.category_name || 'Lainnya';
      const nextTrackStock = latest.track_stock === 1;

      if (
        nextUnitPrice !== item.unitPrice ||
        item.catalogSellPrice !== latest.sell_price ||
        item.itemName !== latest.name ||
        item.categoryName !== nextCategoryName ||
        item.itemType !== latest.item_type ||
        item.unit !== latest.unit ||
        item.availableStock !== latest.stock ||
        item.trackStock !== nextTrackStock
      ) {
        anyChanged = true;
        nextItems.push({
          ...item,
          itemName: latest.name,
          categoryName: nextCategoryName,
          itemType: latest.item_type,
          unit: latest.unit,
          unitPrice: nextUnitPrice,
          catalogSellPrice: latest.sell_price,
          availableStock: latest.stock,
          trackStock: nextTrackStock
        });
      } else {
        nextItems.push(item);
      }
    }

    if (anyChanged) {
      set((state) => {
        const nextSubtotal = computeCartSubtotal(nextItems);
        return {
          items: nextItems,
          discountAmount: Math.min(state.discountAmount, nextSubtotal)
        };
      });
    }

    return { removedNames, updatedPriceNames };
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
