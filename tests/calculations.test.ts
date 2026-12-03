import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { initDatabase } from '../electron/db/connection';
import { listActivityLogs } from '../electron/services/audit.service';
import { createUser, getStoreSettings, setupFirstOwner } from '../electron/services/auth.service';
import { buildStockLogsWorkbook } from '../electron/services/excel.service';
import {
  createProduct,
  toggleProductActive,
  updateProduct
} from '../electron/services/product.service';
import { ForbiddenError } from '../electron/services/rbac.service';
import {
  getStockSummary,
  listStockLogs,
  recordStockMovement
} from '../electron/services/stock.service';
import { createSupplier } from '../electron/services/supplier.service';
import {
  checkoutTransaction,
  findProductBySku,
  setBarcodeScannerEnabled
} from '../electron/services/transaction.service';
import {
  BarcodeBufferDetector,
  calculateCartTotals,
  calculateChange,
  calculateMarginStats,
  calculateSellPrice,
  ceilToStep
} from '../src/lib/calculations';
import { formatRupiah, formatThousandId } from '../src/lib/format';

describe('Kalkulasi Margin, Pembulatan, Laba & Kembalian (Integer Rupiah)', () => {
  it('memformat pemisah ribuan Indonesia (titik) pada angka dan Rupiah', () => {
    expect(formatThousandId(0)).toBe('0');
    expect(formatThousandId(950)).toBe('950');
    expect(formatThousandId(12000)).toBe('12.000');
    expect(formatThousandId(1500000)).toBe('1.500.000');
    expect(formatRupiah(12000)).toBe('Rp12.000');
  });

  it('membulatkan harga ke atas sesuai price_rounding_step (0, 100, 500)', () => {
    expect(ceilToStep(2345, 0)).toBe(2345);
    expect(ceilToStep(2345, 100)).toBe(2400);
    expect(ceilToStep(2400, 100)).toBe(2400);
    expect(ceilToStep(2345, 500)).toBe(2500);
    expect(ceilToStep(2500, 500)).toBe(2500);
  });

  it('menghitung harga jual untuk mode PERCENT, FIXED, dan MANUAL + deteksi jual < modal', () => {
    // Modal 3200 + 25% = 4000
    expect(calculateSellPrice(3200, 'PERCENT', 25, 100)).toBe(4000);
    // Modal 1350 + 25% = 1687.5 -> ceil 1688 -> kelipatan 100 = 1700
    expect(calculateSellPrice(1350, 'PERCENT', 25, 100)).toBe(1700);
    // Modal 1350 + 25% -> kelipatan 500 = 2000
    expect(calculateSellPrice(1350, 'PERCENT', 25, 500)).toBe(2000);
    // Mode FIXED
    expect(calculateSellPrice(2000, 'FIXED', 1000, 100)).toBe(3000);
    // Mode MANUAL
    expect(calculateSellPrice(2000, 'MANUAL', 0, 100, 1800)).toBe(1800);

    const lossStats = calculateMarginStats(2000, 1800);
    expect(lossStats.profit).toBe(-200);
    expect(lossStats.isBelowCost).toBe(true);

    const gainStats = calculateMarginStats(2000, 3000);
    expect(gainStats.profit).toBe(1000);
    expect(gainStats.percent).toBe(50);
    expect(gainStats.isBelowCost).toBe(false);
  });

  it('menghitung subtotal, diskon, laba Produk Fisik/Digital/Jasa/Lainnya dan kembalian dengan akurat', () => {
    const totals = calculateCartTotals(
      [
        // Produk Fisik: 2 x Rp3.000 (modal Rp2.000) -> total 6.000, laba 2.000
        { itemType: 'PHYSICAL', qty: 2, unitCost: 2000, unitPrice: 3000 },
        // Jasa: 10 x Rp500 (modal Rp150) -> total 5.000, laba 3.500
        { itemType: 'SERVICE', qty: 10, unitCost: 150, unitPrice: 500 },
        // Kompatibilitas historis adminFee: pokok Rp100.000 + admin Rp2.500 -> total 102.500, laba 2.500
        { itemType: 'DIGITAL', qty: 1, unitCost: 0, unitPrice: 100000, adminFee: 2500 },
        // Lainnya: 1 x Rp4.000 (modal 0) -> total 4.000, laba 4.000
        { itemType: 'OTHER', qty: 1, unitCost: 0, unitPrice: 4000 }
      ],
      1000
    );

    expect(totals.subtotal).toBe(117500);
    expect(totals.discountAmount).toBe(1000);
    expect(totals.totalAmount).toBe(116500);
    expect(totals.totalCost).toBe(5500); // 4000 + 1500
    expect(totals.totalProfit).toBe(11000); // (2000 + 3500 + 2500 + 4000) - 1000
    expect(totals.ppobPrincipalTotal).toBe(100000);
    expect(totals.ppobAdminFeeTotal).toBe(2500);

    const cashOk = calculateChange(116500, 120000, 'CASH');
    expect(cashOk.isSufficient).toBe(true);
    expect(cashOk.changeAmount).toBe(3500);

    const cashShort = calculateChange(116500, 100000, 'CASH');
    expect(cashShort.isSufficient).toBe(false);

    const transfer = calculateChange(116500, 0, 'TRANSFER');
    expect(transfer.isSufficient).toBe(true);
    expect(transfer.paidAmount).toBe(116500);
    expect(transfer.changeAmount).toBe(0);
  });

  it('mendeteksi input cepat scanner barcode HID (< 50ms + Enter) dan mengabaikan ketikan manual lambat', () => {
    const detector = new BarcodeBufferDetector(50, 3);

    // Simulasi scanner cepat (jeda 10ms)
    let t = 1000;
    for (const ch of 'ATK-PEN-AE7') {
      expect(detector.feedKey(ch, t)).toBeNull();
      t += 10;
    }
    expect(detector.feedKey('Enter', t)).toBe('ATK-PEN-AE7');

    // Simulasi ketikan manual lambat (jeda 150ms) -> harus diabaikan
    t = 2000;
    for (const ch of 'ABC123') {
      expect(detector.feedKey(ch, t)).toBeNull();
      t += 150;
    }
    expect(detector.feedKey('Enter', t + 150)).toBeNull();
  });
});

describe('Integrasi Fase 2 — Produk, Kartu Stok, Checkout Atomik & RBAC Kasir', () => {
  it('menjalankan CRUD produk, mutasi keluar-masuk stok + auto-expense, dan ekspor Excel (khusus OWNER)', async () => {
    const { db } = initDatabase(':memory:', { seedCategories: true, seedProducts: true });
    const owner = await setupFirstOwner(db, {
      storeName: 'Toko Ranum',
      fullName: 'Budi',
      username: 'owner',
      password: 'password123'
    });
    const cashier = await createUser(db, owner, {
      fullName: 'Rina',
      username: 'kasir1',
      password: 'pin1234',
      role: 'CASHIER'
    });

    const physCat = db.prepare(`SELECT id FROM categories WHERE slug = 'produk-fisik'`).get() as {
      id: number;
    };

    // CASHIER tidak boleh create product
    expect(() =>
      createProduct(db, cashier, {
        name: 'Ilegal',
        categoryId: physCat.id,
        itemType: 'PHYSICAL',
        unit: 'pcs',
        costPrice: 1000,
        marginType: 'FIXED',
        marginValue: 500,
        sellPrice: 1500,
        trackStock: true,
        stock: 10,
        minStock: 2
      })
    ).toThrow(ForbiddenError);

    // OWNER membuat produk baru dengan stok awal 20
    const created = createProduct(db, owner, {
      sku: '8991234567890',
      name: 'Kabel Data Fast Charging',
      categoryId: physCat.id,
      itemType: 'PHYSICAL',
      unit: 'pcs',
      costPrice: 3000,
      marginType: 'PERCENT',
      marginValue: 25,
      sellPrice: 3800,
      trackStock: true,
      stock: 20,
      minStock: 5
    });
    expect(created.stock).toBe(20);
    expect(created.sku).toBe('8991234567890');

    // Update harga modal & jual tercatat di activity_logs
    const updated = updateProduct(db, owner, {
      id: created.id,
      sku: created.sku,
      name: created.name,
      categoryId: physCat.id,
      itemType: 'PHYSICAL',
      unit: 'pcs',
      costPrice: 3200,
      marginType: 'FIXED',
      marginValue: 800,
      sellPrice: 4000,
      trackStock: true,
      minStock: 5
    });
    expect(updated.sell_price).toBe(4000);

    // Restok +10 dengan supplier wajib -> menambah nilai aset barang (bukan dicatat sebagai pengeluaran)
    const supA = createSupplier(db, owner, { name: 'Supplier A' });
    const restockLog = recordStockMovement(db, owner, {
      productId: created.id,
      reason: 'RESTOCK',
      quantity: 10,
      supplierId: supA.id,
      note: 'Kulakan Supplier A',
      newCostPrice: 3100
    });
    expect(restockLog.stock_before).toBe(20);
    expect(restockLog.stock_after).toBe(30);
    expect(restockLog.supplier_id).toBe(supA.id);

    const expCount = (
      db.prepare(`SELECT COUNT(*) AS cnt FROM expenses`).get() as { cnt: number }
    ).cnt;
    expect(expCount).toBe(0);

    // Pakai sendiri -2 & Opname ke 25
    const internalUse = recordStockMovement(db, owner, {
      productId: created.id,
      reason: 'INTERNAL_USE',
      quantity: 2,
      note: 'Dipakai meja kasir'
    });
    expect(internalUse.stock_after).toBe(28);

    const opname = recordStockMovement(db, owner, {
      productId: created.id,
      reason: 'ADJUSTMENT',
      quantity: 25,
      note: 'Selisih hitung fisik rak'
    });
    expect(opname.change_qty).toBe(-3);
    expect(opname.stock_after).toBe(25);

    // Ringkasan & Excel (.xlsx)
    const summary = getStockSummary(db, owner);
    expect(summary.totalTrackedProducts).toBeGreaterThanOrEqual(5);
    expect(summary.totalInventoryAssetValue).toBeGreaterThan(0);

    const logs = listStockLogs(db, owner, { productId: created.id });
    expect(logs.length).toBe(4); // stok awal + restock + internal_use + adjustment
    const xlsxBuf = await buildStockLogsWorkbook(logs, getStoreSettings(db));
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxBuf as unknown as ArrayBuffer);
    const sheet = wb.getWorksheet('Kartu Stok');
    expect(sheet).toBeDefined();
    const allText = JSON.stringify(sheet?.getSheetValues() ?? []);
    expect(allText).toContain('Kabel Data Fast Charging');

    // Nonaktifkan produk
    const deactivated = toggleProductActive(db, owner, created.id, false);
    expect(deactivated.is_active).toBe(0);

    db.close();
  });

  it('menjalankan checkout atomik, menegakkan kunci harga ATK & diskon untuk CASHIER, serta mengisolasi SKU lookup', async () => {
    const { db } = initDatabase(':memory:', { seedCategories: true, seedProducts: true });
    const owner = await setupFirstOwner(db, {
      storeName: 'Toko Ranum',
      fullName: 'Pemilik',
      username: 'owner',
      password: 'password123'
    });
    const cashier = await createUser(db, owner, {
      fullName: 'Kasir Shift 1',
      username: 'kasir1',
      password: 'pin1234',
      role: 'CASHIER'
    });

    // Toggle scanner diizinkan untuk kasir
    const updatedSettings = setBarcodeScannerEnabled(db, cashier, true);
    expect(updatedSettings.barcode_scanner_enabled).toBe(1);

    // Lookup SKU oleh kasir tidak boleh mengandung cost_price
    const foundProd = findProductBySku(db, cashier, 'PRD-FSK-001');
    expect(foundProd).not.toBeNull();
    expect('cost_price' in foundProd!).toBe(false);
    expect(foundProd!.sell_price).toBe(15000);
    const initialStock = foundProd!.stock;

    // 1) Kasir mencoba memberi diskon saat allow_cashier_discount = 0 -> DITOLAK
    expect(() =>
      checkoutTransaction(db, cashier, {
        items: [
          {
            productId: foundProd!.id,
            itemName: foundProd!.name,
            categoryName: 'Produk Fisik',
            itemType: 'PHYSICAL',
            qty: 1,
            unitPrice: 15000
          }
        ],
        paymentMethod: 'CASH',
        discountAmount: 500,
        paidAmount: 20000
      })
    ).toThrow(/Kasir tidak diizinkan/);

    // 2) Kasir mencoba menurunkan harga Produk Fisik menjadi Rp100 -> SERVER MEMAKSA HARGA KATALOG Rp15.000!
    const tx1 = checkoutTransaction(db, cashier, {
      items: [
        {
          productId: foundProd!.id,
          itemName: foundProd!.name,
          categoryName: 'Produk Fisik',
          itemType: 'PHYSICAL',
          qty: 2,
          unitPrice: 100 // manipulasi harga -> harus diabaikan oleh server
        },
        {
          productId: null,
          itemName: 'Voucher Digital',
          categoryName: 'Produk Digital',
          itemType: 'DIGITAL',
          qty: 1,
          unitPrice: 50000,
          adminFee: 3000,
          itemNote: 'ID 123456'
        }
      ],
      paymentMethod: 'CASH',
      discountAmount: 0,
      paidAmount: 85000
    });

    expect(tx1.invoiceNumber).toMatch(/^INV-\d{8}-0001$/);
    expect(tx1.totalAmount).toBe(83000); // (2 * 15000) + (50000 + 3000)
    expect(tx1.changeAmount).toBe(2000);
    expect(tx1.cashierName).toBe('Kasir Shift 1');

    // Verifikasi stok berkurang 2 & stock_logs tercatat SALE
    const prodAfter = db.prepare(`SELECT stock FROM products WHERE id = ?`).get(foundProd!.id) as {
      stock: number;
    };
    expect(prodAfter.stock).toBe(initialStock - 2);

    const txRow = db
      .prepare(`SELECT total_cost, total_profit FROM transactions WHERE id = ?`)
      .get(tx1.transactionId) as { total_cost: number; total_profit: number };
    // Laba = 2 * (15000 - 10000) + 3000 = 13000
    expect(txRow.total_cost).toBe(20000);
    expect(txRow.total_profit).toBe(13000);

    // Transaksi kedua mendapat urutan 0002
    const tx2 = checkoutTransaction(db, owner, {
      items: [
        {
          productId: null,
          itemName: 'Biaya Tambahan',
          categoryName: 'Lainnya',
          itemType: 'OTHER',
          qty: 1,
          unitPrice: 10000
        }
      ],
      paymentMethod: 'TRANSFER',
      discountAmount: 1000,
      paidAmount: 9000
    });
    expect(tx2.invoiceNumber).toMatch(/^INV-\d{8}-0002$/);
    expect(tx2.totalAmount).toBe(9000);

    // Audit log mencatat TX_CREATE
    const logs = listActivityLogs(db, owner, 20);
    const txLogs = logs.filter((l) => l.action_type === 'TX_CREATE');
    expect(txLogs.length).toBe(2);

    db.close();
  });
});
