import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  Category,
  OwnerProduct,
  PaymentMethod,
  PublicProduct,
  TransactionDetail
} from '@/types/pos';
import { calculateCartTotals, calculateVoucherDiscount } from '@/lib/calculations';
import { formatRupiah } from '@/lib/format';
import { getPosApi, unwrapResult } from '@/lib/ipc';
import { playScanBeep } from '@/lib/sound';
import { useBarcodeScanner } from '@/hooks/useBarcodeScanner';
import { useAuthStore } from '@/store/useAuthStore';
import { useCartStore } from '@/store/useCartStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useToastStore } from '@/store/useToastStore';
import { CartPanel } from '@/components/pos/CartPanel';
import { CustomItemModal } from '@/components/pos/CustomItemModal';
import { PaymentModal } from '@/components/pos/PaymentModal';
import { ProductGrid } from '@/components/pos/ProductGrid';
import { ReceiptPreviewModal } from '@/components/receipt/ReceiptPreviewModal';

export function CashierPage() {
  const currentUser = useAuthStore((s) => s.currentUser);
  const settings = useSettingsStore((s) => s.settings);
  const setSettings = useSettingsStore((s) => s.setSettings);
  const showToast = useToastStore((s) => s.showToast);

  const items = useCartStore((s) => s.items);
  const discountMode = useCartStore((s) => s.discountMode);
  const discountAmount = useCartStore((s) => s.discountAmount);
  const appliedVoucher = useCartStore((s) => s.appliedVoucher);
  const addCatalogProduct = useCartStore((s) => s.addCatalogProduct);
  const addCustomItem = useCartStore((s) => s.addCustomItem);
  const syncWithCatalog = useCartStore((s) => s.syncWithCatalog);
  const highlightItem = useCartStore((s) => s.highlightItem);
  const clearCart = useCartStore((s) => s.clearCart);

  const [products, setProducts] = useState<Array<PublicProduct | OwnerProduct>>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [activeCategory, setActiveCategory] = useState<number | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const [isCustomModalOpen, setIsCustomModalOpen] = useState(false);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [receiptPreview, setReceiptPreview] = useState<TransactionDetail | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const checkoutLockRef = useRef(false);

  const scannerEnabled = settings?.barcode_scanner_enabled === 1;
  const beepEnabled = settings?.barcode_beep_enabled !== 0;
  const allowCashierDiscount = settings?.allow_cashier_discount === 1;
  const allowCashierPriceEdit = settings?.allow_cashier_price_edit !== 0;
  const anyModalOpen = isCustomModalOpen || isPaymentModalOpen || Boolean(receiptPreview);

  const notifyCartSync = useCallback(
    (res: { removedNames: string[]; updatedPriceNames: string[] }) => {
      if (res.removedNames.length > 0) {
        showToast(
          `Item dihapus dari keranjang karena sudah nonaktif: ${res.removedNames.join(', ')}.`,
          'warning'
        );
      } else if (res.updatedPriceNames.length > 0) {
        showToast(
          `Harga di keranjang disesuaikan dengan katalog terbaru: ${res.updatedPriceNames.join(', ')}.`,
          'info'
        );
      }
    },
    [showToast]
  );

  const loadCatalog = useCallback(async () => {
    try {
      const api = getPosApi();
      const [prodRes, catRes] = await Promise.all([api.listProducts(), api.listCategories()]);
      const activeOnly = unwrapResult(prodRes).filter((p) => p.is_active === 1);
      const loadedCategories = unwrapResult(catRes);
      setProducts(activeOnly);
      setCategories(loadedCategories);
      setActiveCategory((prev) =>
        prev === 'ALL' || loadedCategories.some((c) => c.id === prev) ? prev : 'ALL'
      );
      const role = useAuthStore.getState().currentUser?.role ?? 'CASHIER';
      const allowEdit = useSettingsStore.getState().settings?.allow_cashier_price_edit !== 0;
      notifyCartSync(
        syncWithCatalog(activeOnly, { userRole: role, allowCashierPriceEdit: allowEdit })
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat katalog kasir.', 'error');
    } finally {
      setLoadingCatalog(false);
    }
  }, [showToast, syncWithCatalog, notifyCartSync]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    if (loadingCatalog || !currentUser) return;
    notifyCartSync(
      syncWithCatalog(products, {
        userRole: currentUser.role,
        allowCashierPriceEdit
      })
    );
  }, [
    products,
    currentUser,
    allowCashierPriceEdit,
    loadingCatalog,
    syncWithCatalog,
    notifyCartSync
  ]);

  const handleSelectProduct = useCallback(
    (product: PublicProduct | OwnerProduct) => {
      const key = addCatalogProduct(product);
      highlightItem(key);
      if (product.track_stock === 1 && product.stock <= 0) {
        showToast(
          `Perhatian: Stok "${product.name}" saat ini ${product.stock} ${product.unit}. Transaksi tetap bisa dilanjutkan.`,
          'warning'
        );
      }
    },
    [addCatalogProduct, highlightItem, showToast]
  );

  // Listener Barcode Scanner HID Opsional (aktif hanya saat scannerEnabled === true)
  const handleBarcodeScan = useCallback(
    async (code: string) => {
      if (document.querySelector('[role="dialog"]')) return;
      try {
        const found = unwrapResult(await getPosApi().findProductBySku(code));
        if (!found) {
          if (beepEnabled) playScanBeep(false);
          showToast(`Barcode ${code} belum terdaftar`, 'warning');
          return;
        }
        if (beepEnabled) playScanBeep(true);
        handleSelectProduct(found);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal memproses scan barcode.', 'error');
      }
    },
    [beepEnabled, handleSelectProduct, showToast]
  );

  useBarcodeScanner({
    enabled: scannerEnabled,
    paused: anyModalOpen,
    onScan: (code) => {
      void handleBarcodeScan(code);
    }
  });

  const canGiveDiscount = currentUser?.role === 'OWNER' || allowCashierDiscount;
  const activeDiscountMode = canGiveDiscount ? discountMode : 'VOUCHER';
  const cartLineInputs = items.map((i) => ({
    itemType: i.itemType,
    qty: i.qty,
    unitCost: 0,
    unitPrice: i.unitPrice,
    adminFee: i.adminFee
  }));
  const preTotals = calculateCartTotals(cartLineInputs, 0);
  const discountableSubtotal = preTotals.discountableSubtotal;
  const voucherMinNotMet = Boolean(
    activeDiscountMode === 'VOUCHER' &&
      appliedVoucher &&
      appliedVoucher.min_purchase > 0 &&
      discountableSubtotal < appliedVoucher.min_purchase
  );
  const effectiveDiscount =
    activeDiscountMode === 'VOUCHER'
      ? appliedVoucher && !voucherMinNotMet
        ? calculateVoucherDiscount(discountableSubtotal, appliedVoucher)
        : 0
      : canGiveDiscount
        ? discountAmount
        : 0;
  const cartTotals = calculateCartTotals(cartLineInputs, effectiveDiscount);

  const handleOpenPayment = useCallback(() => {
    if (voucherMinNotMet && appliedVoucher) {
      showToast(
        `Voucher "${appliedVoucher.code}" memerlukan minimal belanja ${formatRupiah(
          appliedVoucher.min_purchase
        )}.`,
        'warning'
      );
      return;
    }
    setIsPaymentModalOpen(true);
  }, [voucherMinNotMet, appliedVoucher, showToast]);

  // Pintasan Keyboard Kasir: F1 fokus pencarian, F2 buka modal pembayaran
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (anyModalOpen || document.querySelector('[role="dialog"]')) return;
      if (e.key === 'F1') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if (e.key === 'F2') {
        e.preventDefault();
        if (items.length > 0) {
          handleOpenPayment();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [anyModalOpen, items.length, handleOpenPayment]);

  const handleToggleScanner = async () => {
    try {
      const updated = unwrapResult(
        await getPosApi().setBarcodeScannerEnabled(!scannerEnabled)
      );
      setSettings(updated);
      showToast(
        updated.barcode_scanner_enabled === 1
          ? 'Mode Scanner Barcode diaktifkan.'
          : 'Mode Manual aktif (Scanner Barcode dinonaktifkan).',
        'info'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengubah mode scanner.', 'error');
    }
  };

  const handleCompleteCheckout = async ({
    paymentMethod,
    paidAmount,
    shouldPrint
  }: {
    paymentMethod: PaymentMethod;
    paidAmount: number;
    shouldPrint: boolean;
  }) => {
    if (checkoutLockRef.current) return;
    checkoutLockRef.current = true;
    setIsCheckingOut(true);
    try {
      const result = unwrapResult(
        await getPosApi().checkoutTransaction({
          items: items.map((i) => ({
            productId: i.productId,
            itemName: i.itemName,
            categoryName: i.categoryName,
            itemType: i.itemType,
            qty: i.qty,
            unitPrice: i.unitPrice,
            adminFee: i.adminFee,
            itemNote: i.itemNote || null
          })),
          paymentMethod,
          discountAmount: activeDiscountMode === 'MANUAL' && canGiveDiscount ? discountAmount : 0,
          voucherCode:
            activeDiscountMode === 'VOUCHER' && appliedVoucher && !voucherMinNotMet
              ? appliedVoucher.code
              : null,
          paidAmount
        })
      );

      clearCart();
      setIsPaymentModalOpen(false);
      await loadCatalog();

      const changeMsg =
        result.paymentMethod === 'CASH' && result.changeAmount > 0
          ? ` • Kembalian ${formatRupiah(result.changeAmount)}`
          : '';
      showToast(
        `Transaksi ${result.invoiceNumber} berhasil (${formatRupiah(result.totalAmount)}${changeMsg})`,
        'success'
      );

      if (shouldPrint) {
        try {
          const detail = unwrapResult(await getPosApi().getTransactionDetail(result.transactionId));
          setReceiptPreview(detail);
        } catch {
          // Abaikan jika gagal memuat preview
        }
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyelesaikan transaksi.', 'error');
    } finally {
      checkoutLockRef.current = false;
      setIsCheckingOut(false);
    }
  };

  const filteredProducts = products.filter((p) => {
    if (activeCategory !== 'ALL' && p.category_id !== activeCategory) return false;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      (p.sku ? p.sku.toLowerCase().includes(q) : false)
    );
  });

  if (!currentUser) return null;

  return (
    <div className="flex h-[calc(100vh-2.5rem)] flex-col gap-4 lg:flex-row">
      {/* Kolom Kiri (~65%): Pencarian, Kategori & Grid Produk */}
      <section className="min-h-0 flex-1 lg:w-[65%]">
        <ProductGrid
          products={filteredProducts}
          categories={categories}
          loading={loadingCatalog}
          activeCategory={activeCategory}
          searchQuery={searchQuery}
          scannerEnabled={scannerEnabled}
          searchInputRef={searchInputRef}
          onSearchChange={setSearchQuery}
          onCategoryChange={setActiveCategory}
          onToggleScanner={handleToggleScanner}
          onOpenCustomItem={() => setIsCustomModalOpen(true)}
          onSelectProduct={handleSelectProduct}
        />
      </section>

      {/* Kolom Kanan (~35%, Sticky): Panel Keranjang */}
      <section className="h-full min-h-0 w-full shrink-0 lg:w-[35%] lg:min-w-[340px] lg:max-w-[420px]">
        <CartPanel
          userRole={currentUser.role}
          allowCashierDiscount={allowCashierDiscount}
          allowCashierPriceEdit={allowCashierPriceEdit}
          onOpenPayment={handleOpenPayment}
        />
      </section>

      {/* Modal Item Cepat */}
      <CustomItemModal
        isOpen={isCustomModalOpen}
        onClose={() => setIsCustomModalOpen(false)}
        onConfirm={(params) => {
          const key = addCustomItem(params);
          highlightItem(key);
        }}
      />

      {/* Modal Pembayaran */}
      <PaymentModal
        isOpen={isPaymentModalOpen}
        totalAmount={cartTotals.totalAmount}
        submitting={isCheckingOut}
        onClose={() => setIsPaymentModalOpen(false)}
        onComplete={handleCompleteCheckout}
      />

      {/* Modal Preview & Cetak Struk */}
      <ReceiptPreviewModal
        transaction={receiptPreview}
        settings={settings}
        isReprint={false}
        onClose={() => setReceiptPreview(null)}
      />
    </div>
  );
}
