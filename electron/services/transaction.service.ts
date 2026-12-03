import type { DatabaseSync } from 'node:sqlite';
import type {
  CheckoutInput,
  CheckoutResult,
  ItemType,
  OwnerProduct,
  PublicProduct,
  StoreSettings,
  UserPublic
} from '../../src/types/pos';
import {
  calculateCartTotals,
  calculateChange,
  calculateLineAmounts,
  toIntRupiah
} from '../../src/lib/calculations';
import { logActivity } from './audit.service';
import { getStoreSettings } from './auth.service';
import {
  consumeStockFifo,
  OWNER_PRODUCT_FIFO_SELECT,
  recordTransactionItemBatches,
  type FifoAllocation
} from './fifo.service';
import { requireAuthenticated } from './rbac.service';
import { resolveAndValidateVoucher } from './voucher.service';

const VALID_ITEM_TYPES = new Set<ItemType>(['PHYSICAL', 'DIGITAL', 'SERVICE', 'OTHER']);

interface ProductDbRow {
  id: number;
  sku: string | null;
  name: string;
  category_id: number;
  category_name: string;
  item_type: ItemType;
  unit: string;
  cost_price: number;
  margin_type: 'MANUAL' | 'PERCENT' | 'FIXED';
  margin_value: number;
  sell_price: number;
  track_stock: number;
  stock: number;
  min_stock: number;
  is_active: number;
  created_at: string;
  updated_at: string;
}

/**
 * Menghasilkan nomor struk unik format INV-YYYYMMDD-0001 berdasarkan tanggal lokal PC.
 * Direset setiap hari dan tidak pernah memakai ulang nomor (termasuk transaksi VOID).
 */
export function generateInvoiceNumber(db: DatabaseSync): string {
  const dateRow = db
    .prepare(`SELECT strftime('%Y%m%d', 'now', 'localtime') AS ymd`)
    .get() as { ymd: string };
  const prefix = `INV-${dateRow.ymd}-`;

  const lastRow = db
    .prepare(
      `SELECT invoice_number FROM transactions
       WHERE invoice_number LIKE ?
       ORDER BY id DESC
       LIMIT 1`
    )
    .get(`${prefix}%`) as { invoice_number: string } | undefined;

  let nextSeq = 1;
  if (lastRow?.invoice_number) {
    const seqPart = lastRow.invoice_number.slice(prefix.length);
    const parsed = Number.parseInt(seqPart, 10);
    if (Number.isFinite(parsed) && parsed >= 1) {
      nextSeq = parsed + 1;
    }
  }

  return `${prefix}${String(nextSeq).padStart(4, '0')}`;
}

/**
 * Mencari produk berdasarkan exact match SKU (digunakan oleh scanner barcode HID).
 * Mengisolasi kolom cost_price & margin_value bila dipanggil oleh CASHIER.
 */
export function findProductBySku(
  db: DatabaseSync,
  actor: UserPublic | null,
  rawSku: string
): PublicProduct | OwnerProduct | null {
  const authed = requireAuthenticated(actor);
  const sku = rawSku.trim();
  if (!sku) return null;

  if (authed.role === 'OWNER') {
    const row = db
      .prepare(
        `${OWNER_PRODUCT_FIFO_SELECT}
         WHERE p.sku = ? AND p.is_active = 1
         LIMIT 1`
      )
      .get(sku) as unknown as OwnerProduct | undefined;
    return row ?? null;
  }

  const row = db
    .prepare(
      `SELECT
        p.id, p.sku, p.name, p.category_id, c.name AS category_name,
        p.item_type, p.unit, p.sell_price, p.track_stock, p.stock, p.min_stock, p.is_active
      FROM products p
      JOIN categories c ON c.id = p.category_id
      WHERE p.sku = ? AND p.is_active = 1
      LIMIT 1`
    )
    .get(sku) as unknown as PublicProduct | undefined;
  return row ?? null;
}

/**
 * Toggle cepat Scanner Barcode di layar kasir (diizinkan untuk OWNER maupun CASHIER sesuai PRD Bagian 2.1).
 */
export function setBarcodeScannerEnabled(
  db: DatabaseSync,
  actor: UserPublic | null,
  enabled: boolean
): StoreSettings {
  requireAuthenticated(actor);
  db.prepare(`UPDATE store_settings SET barcode_scanner_enabled = ? WHERE id = 1`).run(
    enabled ? 1 : 0
  );
  return getStoreSettings(db);
}

/**
 * Menyelesaikan transaksi kasir secara atomik (BEGIN IMMEDIATE ... COMMIT):
 * - Menegakkan RBAC server-side (harga Produk Fisik & Digital terkunci untuk CASHIER; Jasa/Lainnya & diskon mengikuti kebijakan toko)
 * - Mengambil unit_cost dari DB untuk kalkulasi laba tanpa mengekspos modal ke CASHIER
 * - Mengurangi stok produk lacak stok & mencatat stock_logs (OUT/SALE)
 * - Mencatat TX_CREATE di activity_logs
 */
export function checkoutTransaction(
  db: DatabaseSync,
  actor: UserPublic | null,
  input: CheckoutInput
): CheckoutResult {
  const authed = requireAuthenticated(actor);

  if (!input.items || input.items.length === 0) {
    throw new Error('Keranjang belanja masih kosong.');
  }

  if (input.paymentMethod !== 'CASH' && input.paymentMethod !== 'TRANSFER') {
    throw new Error('Metode pembayaran tidak valid. Gunakan Tunai atau Transfer Bank.');
  }

  const settings = getStoreSettings(db);
  const rawVoucherCode = input.voucherCode?.trim() || '';
  const requestedDiscount = Math.max(0, toIntRupiah(input.discountAmount));

  // Diskon manual oleh kasir tetap tunduk pada kebijakan allow_cashier_discount;
  // sedangkan voucher resmi yang dibuat OWNER dapat ditebus oleh kasir maupun OWNER.
  if (
    !rawVoucherCode &&
    authed.role === 'CASHIER' &&
    requestedDiscount > 0 &&
    settings.allow_cashier_discount !== 1
  ) {
    throw new Error('Akses ditolak: Kasir tidak diizinkan memberikan diskon transaksi.');
  }

  const getProductStmt = db.prepare(
    `SELECT
      p.id, p.sku, p.name, p.category_id, c.name AS category_name,
      p.item_type, p.unit, p.cost_price, p.margin_type, p.margin_value,
      p.sell_price, p.track_stock, p.stock, p.min_stock, p.is_active
    FROM products p
    JOIN categories c ON c.id = p.category_id
    WHERE p.id = ?`
  );

  interface PreparedLine {
    productId: number | null;
    itemName: string;
    categoryName: string;
    itemType: ItemType;
    qty: number;
    unitCost: number;
    lineCost: number;
    unitPrice: number;
    adminFee: number;
    isPassthrough: boolean;
    lineTotal: number;
    lineProfit: number;
    itemNote: string | null;
    trackStock: boolean;
    stockBefore: number;
    priceAdjusted: boolean;
    fifoAllocations: FifoAllocation[];
  }

  const allowCashierPriceEdit = settings.allow_cashier_price_edit !== 0;

  db.exec('BEGIN IMMEDIATE');
  try {
    const preparedLines: PreparedLine[] = [];

    for (const rawItem of input.items) {
      const qty = toIntRupiah(rawItem.qty);
      if (qty <= 0) {
        throw new Error(`Kuantitas untuk "${rawItem.itemName}" harus minimal 1.`);
      }

      let dbProd: ProductDbRow | undefined;
      if (rawItem.productId !== null) {
        dbProd = getProductStmt.get(rawItem.productId) as unknown as ProductDbRow | undefined;
        if (!dbProd) {
          throw new Error(`Produk "${rawItem.itemName}" tidak ditemukan di database.`);
        }
        if (dbProd.is_active !== 1) {
          throw new Error(
            `Produk "${dbProd.name}" sudah dinonaktifkan dan tidak dapat ditransaksikan.`
          );
        }
      }

      const itemType = dbProd ? dbProd.item_type : rawItem.itemType;
      if (!VALID_ITEM_TYPES.has(itemType)) {
        throw new Error(`Tipe item untuk "${rawItem.itemName}" tidak valid.`);
      }
      const itemName = (rawItem.itemName || dbProd?.name || 'Item').trim();
      const categoryName = (rawItem.categoryName || dbProd?.category_name || 'Lainnya').trim();
      const trackStock = Boolean(dbProd && dbProd.track_stock === 1);

      let unitCost = dbProd ? dbProd.cost_price : 0;
      let exactLineCost: number | undefined;
      let fifoAllocations: FifoAllocation[] = [];

      if (trackStock && dbProd) {
        const fifoRes = consumeStockFifo(db, dbProd.id, qty, dbProd.cost_price);
        unitCost = fifoRes.weightedUnitCost;
        exactLineCost = fifoRes.totalCost;
        fifoAllocations = fifoRes.allocations;
      }

      let unitPrice = Math.max(0, toIntRupiah(rawItem.unitPrice));
      let adminFee = Math.max(0, toIntRupiah(rawItem.adminFee ?? 0));
      let priceAdjusted = false;

      if (dbProd) {
        const isLockedCatalogType = itemType === 'PHYSICAL' || itemType === 'DIGITAL';
        const lockedForCashier =
          authed.role === 'CASHIER' && (isLockedCatalogType || !allowCashierPriceEdit);

        if (lockedForCashier) {
          unitPrice = dbProd.sell_price;
        } else if (unitPrice !== dbProd.sell_price) {
          priceAdjusted = true;
        }
        adminFee = 0;
      } else if (unitPrice <= 0 && adminFee <= 0) {
        throw new Error(`Harga satuan untuk item cepat "${itemName}" harus lebih dari Rp0.`);
      }

      const isPassthrough = !dbProd && adminFee > 0;

      const calc = calculateLineAmounts({
        itemType,
        qty,
        unitCost,
        exactLineCost,
        unitPrice,
        adminFee
      });

      preparedLines.push({
        productId: dbProd ? dbProd.id : null,
        itemName,
        categoryName,
        itemType,
        qty,
        unitCost,
        lineCost: calc.lineCost,
        unitPrice,
        adminFee,
        isPassthrough,
        lineTotal: calc.lineTotal,
        lineProfit: calc.lineProfit,
        itemNote: rawItem.itemNote?.trim() || null,
        trackStock,
        stockBefore: dbProd ? dbProd.stock : 0,
        priceAdjusted,
        fifoAllocations
      });
    }

    const preTotals = calculateCartTotals(
      preparedLines.map((l) => ({
        itemType: l.itemType,
        qty: l.qty,
        unitCost: l.unitCost,
        exactLineCost: l.lineCost,
        unitPrice: l.unitPrice,
        adminFee: l.adminFee
      })),
      0
    );

    let appliedVoucherId: number | null = null;
    let appliedVoucherCode: string | null = null;
    let effectiveDiscount = requestedDiscount;

    if (rawVoucherCode) {
      if (preTotals.discountableSubtotal <= 0 && preTotals.ppobPrincipalTotal > 0) {
        throw new Error(
          'Voucher diskon tidak dapat digunakan hanya untuk pokok transaksi titipan tanpa biaya layanan atau produk.'
        );
      }
      const validated = resolveAndValidateVoucher(
        db,
        rawVoucherCode,
        preTotals.discountableSubtotal
      );
      appliedVoucherId = validated.voucher.id;
      appliedVoucherCode = validated.voucher.code;
      effectiveDiscount = validated.discountAmount;
    }

    const totals = calculateCartTotals(
      preparedLines.map((l) => ({
        itemType: l.itemType,
        qty: l.qty,
        unitCost: l.unitCost,
        exactLineCost: l.lineCost,
        unitPrice: l.unitPrice,
        adminFee: l.adminFee
      })),
      effectiveDiscount
    );

    const payment = calculateChange(totals.totalAmount, input.paidAmount, input.paymentMethod);
    if (!payment.isSufficient) {
      throw new Error('Uang tunai yang diterima kurang dari total pembayaran.');
    }

    const invoiceNumber = generateInvoiceNumber(db);

    const txRes = db
      .prepare(
        `INSERT INTO transactions
          (invoice_number, user_id, cashier_name, status, payment_method, subtotal, discount_amount,
           voucher_id, voucher_code, total_amount, paid_amount, change_amount, total_cost, total_profit, notes)
         VALUES (?, ?, ?, 'COMPLETED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        invoiceNumber,
        authed.id,
        authed.full_name,
        input.paymentMethod,
        totals.subtotal,
        totals.discountAmount,
        appliedVoucherId,
        appliedVoucherCode,
        totals.totalAmount,
        payment.paidAmount,
        payment.changeAmount,
        totals.totalCost,
        totals.totalProfit,
        input.notes?.trim() || null
      );

    if (appliedVoucherId !== null) {
      db.prepare(
        `UPDATE vouchers
         SET used_count = used_count + 1, updated_at = datetime('now', 'localtime')
         WHERE id = ?`
      ).run(appliedVoucherId);
    }

    const transactionId = Number(txRes.lastInsertRowid);

    const insertItemStmt = db.prepare(
      `INSERT INTO transaction_items
        (transaction_id, product_id, item_name, category_name, item_type, qty, unit_cost, line_cost,
         unit_price, admin_fee, is_passthrough, line_total, line_profit, item_note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const updateStockStmt = db.prepare(
      `UPDATE products SET stock = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`
    );

    const insertStockLogStmt = db.prepare(
      `INSERT INTO stock_logs
        (product_id, user_id, user_name, direction, stock_before, change_qty, stock_after,
         unit_cost_snapshot, reason, reference_id, note)
       VALUES (?, ?, ?, 'OUT', ?, ?, ?, ?, 'SALE', ?, ?)`
    );

    // Lacak stok terbaru per product_id jika produk yang sama muncul di lebih dari satu baris
    const runningStockMap = new Map<number, number>();
    const adjustedPriceItems: string[] = [];

    for (const line of preparedLines) {
      const itemRes = insertItemStmt.run(
        transactionId,
        line.productId,
        line.itemName,
        line.categoryName,
        line.itemType,
        line.qty,
        line.unitCost,
        line.lineCost,
        line.unitPrice,
        line.adminFee,
        line.isPassthrough ? 1 : 0,
        line.lineTotal,
        line.lineProfit,
        line.itemNote
      );

      const transactionItemId = Number(itemRes.lastInsertRowid);

      if (line.priceAdjusted) {
        adjustedPriceItems.push(`${line.itemName} (Rp${line.unitPrice.toLocaleString('id-ID')})`);
      }

      if (line.trackStock && line.productId !== null) {
        if (line.fifoAllocations.length > 0) {
          recordTransactionItemBatches(
            db,
            transactionId,
            transactionItemId,
            line.productId,
            line.fifoAllocations
          );
        }

        const before = runningStockMap.has(line.productId)
          ? runningStockMap.get(line.productId)!
          : line.stockBefore;
        const after = before - line.qty;
        runningStockMap.set(line.productId, after);

        updateStockStmt.run(after, line.productId);
        insertStockLogStmt.run(
          line.productId,
          authed.id,
          authed.full_name,
          before,
          -line.qty,
          after,
          line.unitCost,
          transactionId,
          `Penjualan ${invoiceNumber}`
        );
      }
    }

    logActivity(db, {
      userId: authed.id,
      userName: authed.full_name,
      userRole: authed.role,
      actionType: 'TX_CREATE',
      entityType: 'transaction',
      entityId: transactionId,
      summary: `Transaksi ${invoiceNumber} (${input.paymentMethod}) sebesar Rp${totals.totalAmount.toLocaleString('id-ID')}`,
      metadata: {
        invoiceNumber,
        itemCount: preparedLines.length,
        discountAmount: totals.discountAmount,
        voucherCode: appliedVoucherCode ?? undefined,
        paymentMethod: input.paymentMethod,
        adjustedPriceItems: adjustedPriceItems.length > 0 ? adjustedPriceItems : undefined
      }
    });

    const createdRow = db
      .prepare(`SELECT created_at FROM transactions WHERE id = ?`)
      .get(transactionId) as { created_at: string };

    db.exec('COMMIT');

    return {
      transactionId,
      invoiceNumber,
      cashierName: authed.full_name,
      paymentMethod: input.paymentMethod,
      subtotal: totals.subtotal,
      discountAmount: totals.discountAmount,
      voucherCode: appliedVoucherCode,
      totalAmount: totals.totalAmount,
      paidAmount: payment.paidAmount,
      changeAmount: payment.changeAmount,
      createdAt: createdRow.created_at
    };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
