import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { initDatabase } from '../electron/db/connection';
import { listActivityLogs } from '../electron/services/audit.service';
import { setupFirstOwner } from '../electron/services/auth.service';
import { backupDatabase } from '../electron/services/backup.service';
import { createExpense, listExpenses, updateExpense } from '../electron/services/finance.service';
import { voidTransaction } from '../electron/services/history.service';
import { createProduct, updateProduct } from '../electron/services/product.service';
import { recordStockMovement } from '../electron/services/stock.service';
import { createSupplier } from '../electron/services/supplier.service';
import { checkoutTransaction } from '../electron/services/transaction.service';
import { createVoucher } from '../electron/services/voucher.service';
import { getAuditActionMeta } from '../src/lib/audit';
import { calculateCartTotals } from '../src/lib/calculations';

describe('Regresi Audit Menyeluruh (PPOB Diskon, Restok Margin, Void Ledger, Backup Aman & Audit Labels)', () => {
  it('mencegah diskon manual maupun voucher memotong pokok tagihan PPOB', async () => {
    // 1. Kalkulasi murni: pokok PPOB Rp500.000 + admin Rp2.500 -> maksimal diskon hanya Rp2.500
    const totals = calculateCartTotals(
      [{ itemType: 'PPOB', qty: 1, unitCost: 0, unitPrice: 500000, adminFee: 2500 }],
      50000
    );
    expect(totals.subtotal).toBe(502500);
    expect(totals.discountableSubtotal).toBe(2500);
    expect(totals.discountAmount).toBe(2500);
    expect(totals.totalAmount).toBe(500000);
    expect(totals.totalProfit).toBe(0);

    // 2. Validasi server-side saat checkout dengan voucher
    const { db } = initDatabase(':memory:');
    const owner = await setupFirstOwner(db, {
      storeName: 'Toko Audit',
      fullName: 'Pemilik',
      username: 'owner',
      password: 'password123'
    });

    createVoucher(db, owner, {
      code: 'MIN50K',
      name: 'Minimal Belanja 50 Ribu',
      discountType: 'PERCENT',
      discountValue: 10,
      minPurchase: 50000
    });

    // Tagihan PPOB Rp500.000 + admin Rp2.500 TIDAK boleh lolos syarat minPurchase Rp50.000!
    expect(() =>
      checkoutTransaction(db, owner, {
        items: [
          {
            productId: null,
            itemName: 'Token PLN 500K',
            categoryName: 'PPOB',
            itemType: 'PPOB',
            qty: 1,
            unitPrice: 500000,
            adminFee: 2500
          }
        ],
        paymentMethod: 'CASH',
        discountAmount: 0,
        voucherCode: 'MIN50K',
        paidAmount: 505000
      })
    ).toThrow(/Minimal belanja/);

    db.close();
  });

  it('mewajibkan Asal Supplier pada Restok dan menghitung ulang sell_price otomatis saat cost_price diperbarui', async () => {
    const { db } = initDatabase(':memory:', { seedCategories: true });
    const owner = await setupFirstOwner(db, {
      storeName: 'Toko Margin',
      fullName: 'Pemilik',
      username: 'owner',
      password: 'password123'
    });
    const cat = db.prepare(`SELECT id FROM categories LIMIT 1`).get() as { id: number };

    // Produk margin 25% (rounding 100): modal 2000 -> jual 2500
    const prod = createProduct(db, owner, {
      name: 'Buku Gambar A4',
      categoryId: cat.id,
      itemType: 'PRODUCT',
      unit: 'pcs',
      costPrice: 2000,
      marginType: 'PERCENT',
      marginValue: 25,
      sellPrice: 2500,
      trackStock: true,
      stock: 5,
      minStock: 2
    });

    // Stok keluar melebihi stok saat ini ditolak
    expect(() =>
      recordStockMovement(db, owner, {
        productId: prod.id,
        reason: 'DAMAGED_LOST',
        quantity: 10,
        note: 'Rusak'
      })
    ).toThrow(/melebihi sisa stok/);

    // Restok TANPA supplier wajib ditolak
    expect(() =>
      recordStockMovement(db, owner, {
        productId: prod.id,
        reason: 'RESTOCK',
        quantity: 10,
        newCostPrice: 3000
      })
    ).toThrow(/Asal supplier wajib/);

    const sup = createSupplier(db, owner, { name: 'PT Sumber Kertas' });

    // Restok dengan supplier + harga modal naik jadi Rp3.000 -> sell_price otomatis naik ke ceilToStep(3000 * 1.25, 100) = 3800!
    const movement = recordStockMovement(db, owner, {
      productId: prod.id,
      reason: 'RESTOCK',
      quantity: 10,
      supplierId: sup.id,
      newCostPrice: 3000
    });
    expect(movement.supplier_id).toBe(sup.id);
    expect(movement.supplier_name).toBe('PT Sumber Kertas');

    const updated = db
      .prepare(`SELECT stock, cost_price, sell_price FROM products WHERE id = ?`)
      .get(prod.id) as { stock: number; cost_price: number; sell_price: number };
    expect(updated.stock).toBe(15);
    expect(updated.cost_price).toBe(3000);
    expect(updated.sell_price).toBe(3800);

    db.close();
  });

  it('menolak pencatatan manual STOCK_PURCHASE dan mendukung updateExpense (edit typo nominal/keterangan)', async () => {
    const { db } = initDatabase(':memory:', { seedCategories: true });
    const owner = await setupFirstOwner(db, {
      storeName: 'Toko Pengeluaran',
      fullName: 'Pemilik',
      username: 'owner',
      password: 'password123'
    });
    const cat = db.prepare(`SELECT id FROM categories LIMIT 1`).get() as { id: number };

    // 1. Kategori Belanja / Kulakan Stok tidak boleh dibuat manual
    expect(() =>
      createExpense(db, owner, {
        category: 'STOCK_PURCHASE',
        description: 'Beli stok manual',
        amount: 50000,
        paymentMethod: 'CASH',
        expenseDate: '2026-11-29'
      })
    ).toThrow(/Restok Masuk/);

    // 2. Buat pengeluaran operasional normal lalu edit karena typo nominal & keterangan
    const exp = createExpense(db, owner, {
      category: 'OPERATIONAL_PRINT',
      description: 'Beli tinta htm',
      amount: 7500,
      paymentMethod: 'CASH',
      expenseDate: '2026-11-29'
    });

    // Tidak boleh mengubah kategori pengeluaran biasa menjadi STOCK_PURCHASE
    expect(() =>
      updateExpense(db, owner, {
        id: exp.id,
        category: 'STOCK_PURCHASE',
        description: 'Ubah ke kulakan',
        amount: 75000,
        paymentMethod: 'CASH',
        expenseDate: '2026-11-29'
      })
    ).toThrow(/Restok Masuk/);

    const edited = updateExpense(db, owner, {
      id: exp.id,
      category: 'OPERATIONAL_PRINT',
      description: 'Beli tinta hitam Epson 2 botol',
      amount: 75000,
      paymentMethod: 'TRANSFER',
      expenseDate: '2026-11-29'
    });
    expect(edited.description).toBe('Beli tinta hitam Epson 2 botol');
    expect(edited.amount).toBe(75000);
    expect(edited.payment_method).toBe('TRANSFER');

    // 3. Pengeluaran hasil Restok Masuk (STOCK_PURCHASE) tetap boleh diedit typo nominal/keterangannya
    const prod = createProduct(db, owner, {
      name: 'Pulpen Hitam',
      categoryId: cat.id,
      itemType: 'PRODUCT',
      unit: 'pcs',
      costPrice: 2000,
      marginType: 'FIXED',
      marginValue: 1000,
      sellPrice: 3000,
      trackStock: true,
      stock: 0,
      minStock: 5
    });
    const sup = createSupplier(db, owner, { name: 'Prega Grosir' });

    recordStockMovement(db, owner, {
      productId: prod.id,
      reason: 'RESTOCK',
      quantity: 20,
      supplierId: sup.id,
      recordAsExpense: true,
      expensePaymentMethod: 'CASH'
    });

    const stockExp = listExpenses(db, owner, { category: 'STOCK_PURCHASE' })[0];
    expect(stockExp).toBeDefined();
    expect(stockExp.amount).toBe(40000);

    const fixedStockExp = updateExpense(db, owner, {
      id: stockExp.id,
      category: 'STOCK_PURCHASE',
      description: 'Restok Pulpen Hitam (20 pcs) — Nota #INV-09',
      amount: 39000,
      paymentMethod: 'TRANSFER',
      expenseDate: stockExp.expense_date
    });
    expect(fixedStockExp.category).toBe('STOCK_PURCHASE');
    expect(fixedStockExp.amount).toBe(39000);
    expect(fixedStockExp.description).toContain('Nota #INV-09');

    const logs = listActivityLogs(db, owner, { actionType: 'EXPENSE_UPDATE' });
    expect(logs.length).toBe(2);

    db.close();
  });

  it('mengembalikan stok saat Void berdasarkan catatan stock_logs SALE aktual (tahan perubahan track_stock)', async () => {
    const { db } = initDatabase(':memory:', { seedCategories: true });
    const owner = await setupFirstOwner(db, {
      storeName: 'Toko Void',
      fullName: 'Pemilik',
      username: 'owner',
      password: 'password123'
    });
    const cat = db.prepare(`SELECT id FROM categories LIMIT 1`).get() as { id: number };

    // Buat produk tanpa lacak stok saat transaksi terjadi
    const prod = createProduct(db, owner, {
      name: 'Map Plastik',
      categoryId: cat.id,
      itemType: 'PRODUCT',
      unit: 'pcs',
      costPrice: 1000,
      marginType: 'FIXED',
      marginValue: 500,
      sellPrice: 1500,
      trackStock: false,
      stock: 0,
      minStock: 0
    });

    const tx = checkoutTransaction(db, owner, {
      items: [
        {
          productId: prod.id,
          itemName: prod.name,
          categoryName: 'ATK',
          itemType: 'PRODUCT',
          qty: 3,
          unitPrice: 1500
        }
      ],
      paymentMethod: 'CASH',
      discountAmount: 0,
      paidAmount: 5000
    });

    // Setelah transaksi, pemilik menyalakan trackStock pada produk tersebut
    updateProduct(db, owner, {
      id: prod.id,
      name: prod.name,
      categoryId: cat.id,
      itemType: 'PRODUCT',
      unit: 'pcs',
      costPrice: 1000,
      marginType: 'FIXED',
      marginValue: 500,
      sellPrice: 1500,
      trackStock: true,
      minStock: 2
    });

    // Void transaksi lama TIDAK boleh menambah stok fiktif +3 karena saat dijual stok tidak dipotong
    voidTransaction(db, owner, tx.transactionId, 'Tes batal setelah ubah trackStock');
    const row = db.prepare(`SELECT stock FROM products WHERE id = ?`).get(prod.id) as {
      stock: number;
    };
    expect(row.stock).toBe(0);

    db.close();
  });

  it('menolak backup menimpa pos.db aktif dan menyediakan label Bahasa Indonesia untuk seluruh aksi Voucher, Supplier & Pengeluaran', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ranumpos-bak-guard-'));
    const dbPath = path.join(tmpDir, 'pos.db');
    try {
      const { db } = initDatabase(dbPath);
      const owner = await setupFirstOwner(db, {
        storeName: 'Toko Backup',
        fullName: 'Pemilik',
        username: 'owner',
        password: 'password123'
      });

      expect(() => backupDatabase(db, owner, dbPath, dbPath)).toThrow(/menimpa file database/);

      const safeDest = path.join(tmpDir, 'cadangan.db');
      const res = backupDatabase(db, owner, safeDest, dbPath);
      expect(fs.existsSync(res.filePath)).toBe(true);
      db.close();
    } finally {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      } catch {
        // ignore temp lock
      }
    }

    const requiredActions = [
      'EXPENSE_UPDATE',
      'VOUCHER_CREATE',
      'VOUCHER_UPDATE',
      'VOUCHER_DELETE',
      'SUPPLIER_CREATE',
      'SUPPLIER_UPDATE',
      'SUPPLIER_DELETE',
      'SUPPLIER_PRICE_UPSERT',
      'SUPPLIER_PRICE_DELETE'
    ];
    for (const act of requiredActions) {
      expect(getAuditActionMeta(act).label).not.toBe(act);
    }
    expect(getAuditActionMeta('EXPENSE_UPDATE').label).toBe('Ubah Pengeluaran');
  });
});
