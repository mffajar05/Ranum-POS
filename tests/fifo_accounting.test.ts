import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { OwnerProduct } from '../src/types/pos';
import { initDatabase } from '../electron/db/connection';
import { createUser, setupFirstOwner } from '../electron/services/auth.service';
import { createExpense, getFinanceReport } from '../electron/services/finance.service';
import { getTransactionDetail, voidTransaction } from '../electron/services/history.service';
import { createProduct, updateProduct } from '../electron/services/product.service';
import { ForbiddenError, listProductsForRole } from '../electron/services/rbac.service';
import {
  getStockSummary,
  listStockBatches,
  recordStockMovement
} from '../electron/services/stock.service';
import {
  createSupplier,
  getProductSupplierComparison
} from '../electron/services/supplier.service';
import { checkoutTransaction } from '../electron/services/transaction.service';

describe('Sistem Persediaan FIFO, Pemisahan Harga Beli & Jual, dan Akuntansi Bebas Double-Counting', () => {
  it('menjaga akurasi Rp0 selisih pada skenario Kertas HVS A4 & Pulpen (multi-supplier, split batch, void, dan RBAC)', async () => {
    const { db } = initDatabase(':memory:', { seedCategories: true });
    const owner = await setupFirstOwner(db, {
      storeName: 'Toko Ranum Ababil',
      fullName: 'Sri Ratna Sari',
      username: 'ratna',
      password: 'password123'
    });
    const cashier = await createUser(db, owner, {
      fullName: 'Kasir Toko',
      username: 'kasir1',
      password: 'password123',
      role: 'CASHIER'
    });

    const atkCat = db.prepare(`SELECT id FROM categories WHERE slug = 'atk'`).get() as {
      id: number;
    };
    const supPrega = createSupplier(db, owner, { name: 'Prega', phone: '08129405889' });
    const supSidodadi = createSupplier(db, owner, { name: 'Toko Sidodadi', phone: '081344556678' });

    // 1. Buat Kertas HVS A4 (15 pcs @ Rp1.000, margin 100% -> jual Rp2.000) & Pulpen (20 pcs @ Rp2.000 -> jual Rp4.000)
    const hvs = createProduct(db, owner, {
      name: 'Kertas HVS A4',
      categoryId: atkCat.id,
      itemType: 'PRODUCT',
      unit: 'pcs',
      costPrice: 1000,
      marginType: 'PERCENT',
      marginValue: 100,
      sellPrice: 2000,
      trackStock: true,
      stock: 15,
      minStock: 5
    });

    createProduct(db, owner, {
      name: 'Pulpen',
      categoryId: atkCat.id,
      itemType: 'PRODUCT',
      unit: 'pcs',
      costPrice: 2000,
      marginType: 'PERCENT',
      marginValue: 100,
      sellPrice: 4000,
      trackStock: true,
      stock: 20,
      minStock: 5
    });

    // Terjual 2 pcs Kertas HVS A4 -> sisa 13 pcs @ Rp1.000 (aset HVS Rp13.000 + Pulpen Rp40.000 = Rp53.000)
    checkoutTransaction(db, cashier, {
      items: [
        {
          productId: hvs.id,
          itemName: hvs.name,
          categoryName: 'ATK',
          itemType: 'PRODUCT',
          qty: 2,
          unitPrice: 2000
        }
      ],
      paymentMethod: 'CASH',
      discountAmount: 0,
      paidAmount: 4000
    });

    expect(getStockSummary(db, owner).totalInventoryAssetValue).toBe(53000);

    // 2. Restok Kertas HVS A4 dari Toko Sidodadi: +11 pcs @ Rp900 (lebih murah Rp100) + catat kas keluar Transfer
    recordStockMovement(db, owner, {
      productId: hvs.id,
      reason: 'RESTOCK',
      quantity: 11,
      supplierId: supSidodadi.id,
      buyPrice: 900,
      recordAsExpense: true,
      expensePaymentMethod: 'TRANSFER'
    });

    // Nilai Aset Stok WAJIB Rp53.000 + Rp9.900 = Rp62.900 (bukan Rp61.600!)
    const summaryAfterRestock = getStockSummary(db, owner);
    expect(summaryAfterRestock.totalInventoryAssetValue).toBe(62900);

    // Katalog OWNER: Harga Jual TETAP Rp2.000, active_batch_count = 2, avg_cost_price = ROUND(22900 / 24) = 954
    const ownerCatalog = listProductsForRole(db, owner) as OwnerProduct[];
    const hvsOwner = ownerCatalog.find((p) => p.id === hvs.id)!;
    expect(hvsOwner.stock).toBe(24);
    expect(hvsOwner.sell_price).toBe(2000);
    expect(hvsOwner.active_batch_count).toBe(2);
    expect(hvsOwner.stock_asset_value).toBe(22900);
    expect(hvsOwner.avg_cost_price).toBe(954);
    expect(hvsOwner.fifo_next_cost).toBe(1000);

    // RBAC CASHIER: tidak boleh menerima kolom modal/batch dan dilarang memanggil listStockBatches
    const cashierCatalog = listProductsForRole(db, cashier);
    const hvsCashier = cashierCatalog.find((p) => p.id === hvs.id)!;
    expect('cost_price' in hvsCashier).toBe(false);
    expect('avg_cost_price' in hvsCashier).toBe(false);
    expect('stock_asset_value' in hvsCashier).toBe(false);
    expect(() => listStockBatches(db, cashier, hvs.id)).toThrow(ForbiddenError);

    // Pembanding supplier otomatis mencatat Sidodadi Rp900 sebagai termurah
    const comp = getProductSupplierComparison(db, owner, hvs.id)[0];
    expect(comp.cheapest_supplier_name).toBe('Toko Sidodadi');
    expect(comp.cheapest_price).toBe(900);

    // 3. Penjualan lintas batch (split FIFO): jual 15 pcs HVS A4 @ Rp2.000 (omzet Rp30.000)
    //    Harus memotong 13 pcs dari Batch #1 (@1000 = 13.000) + 2 pcs dari Batch #2 (@900 = 1.800) => HPP eksak Rp14.800!
    const splitSale = checkoutTransaction(db, cashier, {
      items: [
        {
          productId: hvs.id,
          itemName: hvs.name,
          categoryName: 'ATK',
          itemType: 'PRODUCT',
          qty: 15,
          unitPrice: 2000
        }
      ],
      paymentMethod: 'CASH',
      discountAmount: 0,
      paidAmount: 30000
    });

    const txDetail = getTransactionDetail(db, owner, splitSale.transactionId);
    expect(txDetail.total_cost).toBe(14800);
    expect(txDetail.total_profit).toBe(15200);
    expect(txDetail.items[0].line_cost).toBe(14800);
    expect(txDetail.items[0].line_profit).toBe(15200);

    // Sisa stok HVS A4 = 9 pcs @ Rp900 = Rp8.100 (+ Pulpen Rp40.000 = Rp48.100)
    const activeBatchesAfterSale = listStockBatches(db, owner, hvs.id, false);
    expect(activeBatchesAfterSale).toHaveLength(1);
    expect(activeBatchesAfterSale[0].qty_remaining).toBe(9);
    expect(activeBatchesAfterSale[0].unit_cost).toBe(900);
    expect(getStockSummary(db, owner).totalInventoryAssetValue).toBe(48100);

    // 4. Laporan Keuangan: TIDAK double counting antara STOCK_PURCHASE (Rp9.900) dan totalCogs!
    const today = (db.prepare(`SELECT date('now', 'localtime') AS d`).get() as { d: string }).d;
    createExpense(db, owner, {
      expenseDate: today,
      category: 'UTILITIES',
      paymentMethod: 'CASH',
      amount: 5000,
      description: 'Token listrik toko'
    });

    const finance = getFinanceReport(db, owner, { startDate: today, endDate: today });
    // Total penjualan: 2 pcs (4.000, HPP 2.000) + 15 pcs (30.000, HPP 14.800) => Omzet 34.000, HPP 16.800, Laba Kotor 17.200
    expect(finance.netSalesRevenue).toBe(34000);
    expect(finance.totalCogs).toBe(16800);
    expect(finance.grossProfit).toBe(17200);
    // Pengeluaran operasional murni hanya Rp5.000 (bukan 5.000 + 9.900)
    expect(finance.totalExpenses).toBe(5000);
    expect(finance.stockPurchaseTotal).toBe(9900);
    expect(finance.netProfit).toBe(12200); // 17.200 - 5.000
    // Arus kas keluar tetap mencatat keduanya: 5.000 (CASH) + 9.900 (TRANSFER) = 14.900
    expect(finance.cashFlow.outCash).toBe(5000);
    expect(finance.cashFlow.outTransfer).toBe(9900);
    expect(finance.cashFlow.totalOut).toBe(14900);

    // 5. VOID transaksi lintas batch -> mengembalikan 13 pcs ke Batch #1 & 2 pcs ke Batch #2 secara presisi!
    voidTransaction(db, owner, splitSale.transactionId, 'Salah jumlah pesanan pelanggan');
    const restoredBatches = listStockBatches(db, owner, hvs.id, false);
    expect(restoredBatches).toHaveLength(2);
    expect(restoredBatches[0].qty_remaining).toBe(13);
    expect(restoredBatches[0].unit_cost).toBe(1000);
    expect(restoredBatches[1].qty_remaining).toBe(11);
    expect(restoredBatches[1].unit_cost).toBe(900);
    expect(getStockSummary(db, owner).totalInventoryAssetValue).toBe(62900);

    // Suppress unused variable warning for supPrega while verifying supplier override option
    recordStockMovement(db, owner, {
      productId: hvs.id,
      reason: 'RESTOCK',
      quantity: 5,
      supplierId: supPrega.id,
      buyPrice: 1200,
      updateSellPrice: false
    });
    const afterOptOut = listProductsForRole(db, owner) as OwnerProduct[];
    const hvsOptOut = afterOptOut.find((p) => p.id === hvs.id)!;
    // Owner memilih updateSellPrice: false walau harga naik -> sell_price tetap Rp2.000, aset bertambah 5 * 1200 = 6000
    expect(hvsOptOut.sell_price).toBe(2000);
    expect(hvsOptOut.stock_asset_value).toBe(22900 + 6000);

    db.close();
  });

  it('menangani Stok Keluar (DAMAGED_LOST), Opname (ADJUSTMENT), Edit Produk, dan Oversell (stok minus) tanpa merusak invariant FIFO', async () => {
    const { db } = initDatabase(':memory:', { seedCategories: true });
    const owner = await setupFirstOwner(db, {
      storeName: 'Toko Invariant',
      fullName: 'Owner',
      username: 'owner',
      password: 'password123'
    });
    const cat = db.prepare(`SELECT id FROM categories LIMIT 1`).get() as { id: number };
    const sup = createSupplier(db, owner, { name: 'Grosir Utama' });

    const prod = createProduct(db, owner, {
      name: 'Spidol Snowman',
      categoryId: cat.id,
      itemType: 'PRODUCT',
      unit: 'pcs',
      costPrice: 5000,
      marginType: 'FIXED',
      marginValue: 2000,
      sellPrice: 7000,
      trackStock: true,
      stock: 4,
      minStock: 2
    });

    // Restok batch ke-2: +6 pcs @ Rp6.000 (updateSellPrice default true -> sell_price jadi 8.000)
    recordStockMovement(db, owner, {
      productId: prod.id,
      reason: 'RESTOCK',
      quantity: 6,
      supplierId: sup.id,
      buyPrice: 6000
    });
    // Batch aktif: 4 @ 5.000 + 6 @ 6.000 = 56.000
    expect(getStockSummary(db, owner).totalInventoryAssetValue).toBe(56000);

    // Edit modal acuan produk ke Rp5.500 TIDAK menimpa nilai batch FIFO yang sudah ada di gudang
    updateProduct(db, owner, {
      id: prod.id,
      name: prod.name,
      categoryId: cat.id,
      itemType: 'PRODUCT',
      unit: 'pcs',
      costPrice: 5500,
      marginType: 'FIXED',
      marginValue: 2500,
      sellPrice: 8000,
      trackStock: true,
      minStock: 2
    });
    expect(getStockSummary(db, owner).totalInventoryAssetValue).toBe(56000);

    // Barang rusak 5 pcs -> memotong 4 @ 5.000 + 1 @ 6.000 = 26.000 -> sisa 5 @ 6.000 = 30.000
    recordStockMovement(db, owner, {
      productId: prod.id,
      reason: 'DAMAGED_LOST',
      quantity: 5,
      note: 'Tinta kering'
    });
    expect(getStockSummary(db, owner).totalInventoryAssetValue).toBe(30000);

    // Opname fisik surplus: tercatat 5 -> aktual di rak 7 (+2 pcs memakai modal batch terakhir Rp6.000 -> aset 42.000)
    recordStockMovement(db, owner, {
      productId: prod.id,
      reason: 'ADJUSTMENT',
      quantity: 7,
      note: 'Hitung ulang rak'
    });
    expect(getStockSummary(db, owner).totalInventoryAssetValue).toBe(42000);

    // Oversell di kasir: stok 7 pcs tetapi terjual 10 pcs -> stok menjadi -3
    // 7 pcs memakai batch Rp6.000 (42.000) + 3 pcs shortfall memakai fallback cost_price Rp5.500 (16.500) = HPP Rp58.500
    const oversellTx = checkoutTransaction(db, owner, {
      items: [
        {
          productId: prod.id,
          itemName: prod.name,
          categoryName: 'ATK',
          itemType: 'PRODUCT',
          qty: 10,
          unitPrice: 8000
        }
      ],
      paymentMethod: 'CASH',
      discountAmount: 0,
      paidAmount: 80000
    });
    const oversellDetail = getTransactionDetail(db, owner, oversellTx.transactionId);
    expect(oversellDetail.total_cost).toBe(58500);
    expect(getStockSummary(db, owner).totalInventoryAssetValue).toBe(0);

    // Restok +10 pcs @ Rp6.200 saat stok -3 -> stok akhir menjadi 7 pcs, sehingga sisa batch aktif WAJIB 7 pcs (Rp43.400)
    recordStockMovement(db, owner, {
      productId: prod.id,
      reason: 'RESTOCK',
      quantity: 10,
      supplierId: sup.id,
      buyPrice: 6200,
      updateSellPrice: false
    });
    const batchesAfterRecovery = listStockBatches(db, owner, prod.id, false);
    const sumRem = batchesAfterRecovery.reduce((acc, b) => acc + b.qty_remaining, 0);
    expect(sumRem).toBe(7);
    expect(getStockSummary(db, owner).totalInventoryAssetValue).toBe(7 * 6200);

    db.close();
  });

  it('merekonstruksi batch FIFO secara akurat saat memigrasi database lama (pra-FIFO) yang memiliki riwayat stock_logs', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ranumpos-fifo-mig-'));
    const legacyDbPath = path.join(tmpDir, 'legacy_fifo.db');
    try {
      // Buat DB simulasi versi lama tanpa tabel stock_batches namun sudah punya products & stock_logs
      const raw = new DatabaseSync(legacyDbPath);
      raw.exec(`
        CREATE TABLE categories (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE,
          slug TEXT NOT NULL UNIQUE,
          default_item_type TEXT NOT NULL,
          default_margin_type TEXT NOT NULL DEFAULT 'PERCENT',
          default_margin_value INTEGER NOT NULL DEFAULT 0,
          sort_order INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE products (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          sku TEXT UNIQUE,
          name TEXT NOT NULL,
          category_id INTEGER NOT NULL,
          item_type TEXT NOT NULL,
          unit TEXT NOT NULL DEFAULT 'pcs',
          cost_price INTEGER NOT NULL DEFAULT 0,
          margin_type TEXT NOT NULL DEFAULT 'MANUAL',
          margin_value INTEGER NOT NULL DEFAULT 0,
          sell_price INTEGER NOT NULL DEFAULT 0,
          track_stock INTEGER NOT NULL DEFAULT 0,
          stock INTEGER NOT NULL DEFAULT 0,
          min_stock INTEGER NOT NULL DEFAULT 5,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );
        CREATE TABLE stock_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          product_id INTEGER NOT NULL,
          user_id INTEGER,
          user_name TEXT NOT NULL,
          direction TEXT NOT NULL,
          stock_before INTEGER NOT NULL,
          change_qty INTEGER NOT NULL,
          stock_after INTEGER NOT NULL,
          unit_cost_snapshot INTEGER NOT NULL DEFAULT 0,
          reason TEXT NOT NULL,
          reference_id INTEGER,
          supplier_id INTEGER,
          supplier_name TEXT,
          note TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );
        INSERT INTO categories (id, name, slug, default_item_type) VALUES (1, 'ATK', 'atk', 'PRODUCT');
        -- Di DB lama, cost_price sempat tertimpa jadi 900 padahal stok 24 berasal dari (15 - 2) @ 1000 + 11 @ 900
        INSERT INTO products (id, name, category_id, item_type, unit, cost_price, sell_price, track_stock, stock, is_active)
        VALUES (1, 'Kertas HVS A4', 1, 'PRODUCT', 'pcs', 900, 1800, 1, 24, 1);

        INSERT INTO stock_logs (product_id, user_name, direction, stock_before, change_qty, stock_after, unit_cost_snapshot, reason)
        VALUES (1, 'Sri Ratna Sari', 'IN', 0, 15, 15, 1000, 'RESTOCK');
        INSERT INTO stock_logs (product_id, user_name, direction, stock_before, change_qty, stock_after, unit_cost_snapshot, reason)
        VALUES (1, 'Sri Ratna Sari', 'OUT', 15, -2, 13, 1000, 'SALE');
        INSERT INTO stock_logs (product_id, user_name, direction, stock_before, change_qty, stock_after, unit_cost_snapshot, reason, supplier_name)
        VALUES (1, 'Sri Ratna Sari', 'IN', 13, 11, 24, 900, 'RESTOCK', 'Toko Sidodadi');
      `);
      raw.close();

      const { db } = initDatabase(legacyDbPath);
      const owner = await setupFirstOwner(db, {
        storeName: 'Toko Migrasi',
        fullName: 'Sri Ratna Sari',
        username: 'ratna',
        password: 'password123'
      });

      const batches = listStockBatches(db, owner, 1, false);
      expect(batches).toHaveLength(2);
      expect(batches[0].qty_remaining).toBe(13);
      expect(batches[0].unit_cost).toBe(1000);
      expect(batches[1].qty_remaining).toBe(11);
      expect(batches[1].unit_cost).toBe(900);
      expect(batches[1].supplier_name).toBe('Toko Sidodadi');

      // Selisih Rp1.300 otomatis pulih kembali menjadi Rp22.900!
      expect(getStockSummary(db, owner).totalInventoryAssetValue).toBe(22900);
      db.close();
    } finally {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      } catch {
        // ignore Windows WAL temp lock
      }
    }
  });
});
