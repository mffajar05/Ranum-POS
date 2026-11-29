import type {
  ItemType,
  MarginType,
  PaymentMethod,
  PriceRoundingStep,
  VoucherDiscountType
} from '../types/pos';

/**
 * Memastikan nilai uang selalu bilangan bulat Rupiah (INTEGER).
 */
export function toIntRupiah(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.trunc(value);
}

/**
 * Pembulatan ke atas ke kelipatan tertentu (0 = tanpa pembulatan, 100, atau 500).
 * Menggunakan aritmatika integer agar harga jual rapi & tidak menggerus target margin.
 */
export function ceilToStep(amount: number, step: PriceRoundingStep): number {
  const safe = Math.max(0, toIntRupiah(amount));
  if (step === 0 || safe === 0) return safe;
  const remainder = safe % step;
  return remainder === 0 ? safe : safe + (step - remainder);
}

/**
 * Menghitung harga jual otomatis dari harga modal dan mode margin:
 * - PERCENT: ceilToStep(ceil(cost * (100 + margin) / 100), roundingStep)
 * - FIXED: cost + margin
 * - MANUAL: manualSellPrice
 */
export function calculateSellPrice(
  costPrice: number,
  marginType: MarginType,
  marginValue: number,
  roundingStep: PriceRoundingStep,
  manualSellPrice = 0
): number {
  const safeCost = Math.max(0, toIntRupiah(costPrice));
  const safeMargin = Math.max(0, toIntRupiah(marginValue));

  if (marginType === 'MANUAL') {
    return Math.max(0, toIntRupiah(manualSellPrice));
  }
  if (marginType === 'FIXED') {
    return safeCost + safeMargin;
  }
  // PERCENT dengan aritmatika integer: ceil((cost * (100 + margin)) / 100)
  const numerator = safeCost * (100 + safeMargin);
  const rawPrice = Math.ceil(numerator / 100);
  return ceilToStep(rawPrice, roundingStep);
}

export interface MarginStats {
  profit: number;
  percent: number;
  isBelowCost: boolean;
}

/**
 * Menghitung keuntungan per unit, persentase margin (dibulatkan 1 desimal untuk tampilan),
 * serta flag peringatan bila harga jual lebih kecil dari harga modal.
 */
export function calculateMarginStats(costPrice: number, sellPrice: number): MarginStats {
  const cost = Math.max(0, toIntRupiah(costPrice));
  const sell = Math.max(0, toIntRupiah(sellPrice));
  const profit = sell - cost;
  const percent = cost > 0 ? Math.round((profit / cost) * 1000) / 10 : sell > 0 ? 100 : 0;
  return {
    profit,
    percent,
    isBelowCost: cost > 0 && sell < cost
  };
}

export interface LineCalcInput {
  itemType: ItemType;
  qty: number;
  unitCost: number;
  /** Opsional: total modal baris eksak (digunakan saat pemotongan stok lintas batch FIFO) */
  exactLineCost?: number;
  /** Untuk PRODUCT/SERVICE/CUSTOM: harga satuan. Untuk PPOB: nominal tagihan (base_amount) */
  unitPrice: number;
  /** Khusus PPOB: biaya admin/jasa */
  adminFee?: number;
}

export interface LineCalcResult {
  lineTotal: number;
  lineCost: number;
  lineProfit: number;
}

/**
 * Menghitung total baris, modal baris, dan laba baris sesuai aturan bisnis PRD Bagian 5:
 * - PRODUCT / SERVICE / CUSTOM: lineTotal = unitPrice * qty, lineProfit = (unitPrice - unitCost) * qty
 * - PPOB: lineTotal = (unitPrice + adminFee) * qty, lineProfit = adminFee * qty (pokok PPOB tidak dihitung sebagai laba)
 */
export function calculateLineAmounts(input: LineCalcInput): LineCalcResult {
  const qty = Math.max(1, toIntRupiah(input.qty));
  const unitPrice = Math.max(0, toIntRupiah(input.unitPrice));
  const unitCost = Math.max(0, toIntRupiah(input.unitCost));
  const adminFee = Math.max(0, toIntRupiah(input.adminFee ?? 0));

  if (input.itemType === 'PPOB') {
    return {
      lineTotal: (unitPrice + adminFee) * qty,
      lineCost: 0,
      lineProfit: adminFee * qty
    };
  }

  const lineTotal = unitPrice * qty;
  const lineCost =
    input.exactLineCost !== undefined
      ? Math.max(0, toIntRupiah(input.exactLineCost))
      : unitCost * qty;

  return {
    lineTotal,
    lineCost,
    lineProfit: lineTotal - lineCost
  };
}

export interface CartTotalsResult {
  subtotal: number;
  /** Bagian subtotal yang boleh dikenai diskon/voucher (tanpa pokok tagihan titipan PPOB) */
  discountableSubtotal: number;
  discountAmount: number;
  totalAmount: number;
  totalCost: number;
  totalProfit: number;
  ppobPrincipalTotal: number;
  ppobAdminFeeTotal: number;
}

/**
 * Menghitung ringkasan keranjang & laba transaksi (integer Rupiah).
 * Pokok tagihan PPOB adalah uang titipan pelanggan sehingga tidak dapat dipotong diskon/voucher.
 */
export function calculateCartTotals(
  items: LineCalcInput[],
  discountAmount: number
): CartTotalsResult {
  let subtotal = 0;
  let totalCost = 0;
  let grossProfit = 0;
  let ppobPrincipalTotal = 0;
  let ppobAdminFeeTotal = 0;

  for (const item of items) {
    const qty = Math.max(1, toIntRupiah(item.qty));
    const line = calculateLineAmounts(item);
    subtotal += line.lineTotal;
    totalCost += line.lineCost;
    grossProfit += line.lineProfit;

    if (item.itemType === 'PPOB') {
      ppobPrincipalTotal += Math.max(0, toIntRupiah(item.unitPrice)) * qty;
      ppobAdminFeeTotal += Math.max(0, toIntRupiah(item.adminFee ?? 0)) * qty;
    }
  }

  const discountableSubtotal = Math.max(0, subtotal - ppobPrincipalTotal);
  const safeDiscount = Math.min(discountableSubtotal, Math.max(0, toIntRupiah(discountAmount)));
  const totalAmount = subtotal - safeDiscount;
  const totalProfit = grossProfit - safeDiscount;

  return {
    subtotal,
    discountableSubtotal,
    discountAmount: safeDiscount,
    totalAmount,
    totalCost,
    totalProfit,
    ppobPrincipalTotal,
    ppobAdminFeeTotal
  };
}

/**
 * Menghitung nominal potongan Rupiah (integer) dari sebuah voucher berdasarkan subtotal.
 */
export function calculateVoucherDiscount(
  subtotal: number,
  voucher: {
    discount_type: VoucherDiscountType;
    discount_value: number;
    max_discount: number | null;
  }
): number {
  const safeSubtotal = Math.max(0, toIntRupiah(subtotal));
  const safeValue = Math.max(0, toIntRupiah(voucher.discount_value));
  if (safeSubtotal === 0 || safeValue === 0) return 0;

  if (voucher.discount_type === 'FIXED') {
    return Math.min(safeSubtotal, safeValue);
  }

  const clampedPct = Math.min(100, safeValue);
  let rawDiscount = Math.floor((safeSubtotal * clampedPct) / 100);
  if (voucher.max_discount !== null && voucher.max_discount > 0) {
    rawDiscount = Math.min(rawDiscount, toIntRupiah(voucher.max_discount));
  }
  return Math.min(safeSubtotal, Math.max(0, rawDiscount));
}

export function calculateChange(
  totalAmount: number,
  paidAmount: number,
  paymentMethod: PaymentMethod
): { paidAmount: number; changeAmount: number; isSufficient: boolean } {
  const total = Math.max(0, toIntRupiah(totalAmount));
  if (paymentMethod !== 'CASH') {
    return { paidAmount: total, changeAmount: 0, isSufficient: true };
  }
  const paid = Math.max(0, toIntRupiah(paidAmount));
  return {
    paidAmount: paid,
    changeAmount: Math.max(0, paid - total),
    isSufficient: paid >= total
  };
}

/**
 * Detektor buffer scanner barcode HID (Keyboard Wedge) murni:
 * Menganggap rangkaian karakter sebagai hasil scan jika jeda antar karakter < maxIntervalMs (default 50ms)
 * dan diakhiri 'Enter' dengan panjang minimal minLength (default 3).
 */
export class BarcodeBufferDetector {
  private buffer = '';
  private lastKeyTime = 0;
  private readonly maxIntervalMs: number;
  private readonly minLength: number;

  constructor(maxIntervalMs = 50, minLength = 3) {
    this.maxIntervalMs = maxIntervalMs;
    this.minLength = minLength;
  }

  reset(): void {
    this.buffer = '';
    this.lastKeyTime = 0;
  }

  feedKey(key: string, timestampMs: number): string | null {
    if (key === 'Enter') {
      const code = this.buffer.trim();
      const withinWindow =
        this.lastKeyTime > 0 && timestampMs - this.lastKeyTime <= this.maxIntervalMs * 2;
      this.reset();
      if (code.length >= this.minLength && withinWindow) {
        return code;
      }
      return null;
    }

    // Abaikan tombol kontrol/modifier (Shift, Control, Arrow, dll.)
    if (key.length !== 1) {
      return null;
    }

    if (this.lastKeyTime > 0 && timestampMs - this.lastKeyTime > this.maxIntervalMs) {
      this.buffer = '';
    }

    this.buffer += key;
    this.lastKeyTime = timestampMs;
    return null;
  }
}
