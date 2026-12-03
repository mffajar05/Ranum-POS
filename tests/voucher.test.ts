import { describe, expect, it } from 'vitest';
import { initDatabase } from '../electron/db/connection';
import { createUser, setupFirstOwner } from '../electron/services/auth.service';
import { getTransactionDetail, voidTransaction } from '../electron/services/history.service';
import { buildReceiptHtml } from '../electron/services/printer.service';
import { ForbiddenError } from '../electron/services/rbac.service';
import { checkoutTransaction } from '../electron/services/transaction.service';
import {
  createVoucher,
  deleteVoucher,
  listVouchers,
  toggleVoucherActive,
  updateVoucher,
  validateVoucherCode
} from '../electron/services/voucher.service';
import { calculateVoucherDiscount } from '../src/lib/calculations';
import { getStoreSettings } from '../electron/services/auth.service';

async function setupVoucherTestEnv() {
  const { db } = initDatabase(':memory:', { seedCategories: true, seedProducts: true });
  const owner = await setupFirstOwner(db, {
    storeName: 'Toko Voucher Test',
    fullName: 'Pemilik Toko',
    username: 'owner',
    password: 'password123'
  });
  const cashier = await createUser(db, owner, {
    fullName: 'Kasir Satu',
    username: 'kasir1',
    password: 'password123',
    role: 'CASHIER'
  });
  return { db, owner, cashier };
}

describe('Diskon & Voucher', () => {
  it('menghitung potongan voucher PERCENT, max_discount, dan FIXED dengan integer Rupiah', () => {
    expect(
      calculateVoucherDiscount(50000, {
        discount_type: 'PERCENT',
        discount_value: 15,
        max_discount: null
      })
    ).toBe(7500);

    expect(
      calculateVoucherDiscount(100000, {
        discount_type: 'PERCENT',
        discount_value: 20,
        max_discount: 10000
      })
    ).toBe(10000);

    expect(
      calculateVoucherDiscount(12000, {
        discount_type: 'FIXED',
        discount_value: 5000,
        max_discount: null
      })
    ).toBe(5000);

    // Tidak boleh melebihi subtotal
    expect(
      calculateVoucherDiscount(3000, {
        discount_type: 'FIXED',
        discount_value: 10000,
        max_discount: null
      })
    ).toBe(3000);
  });

  it('menegakkan RBAC CRUD voucher khusus OWNER dan memvalidasi syarat voucher', async () => {
    const { db, owner, cashier } = await setupVoucherTestEnv();

    // CASHIER tidak boleh membuat / melihat daftar manajemen voucher
    expect(() => listVouchers(db, cashier)).toThrow(ForbiddenError);
    expect(() =>
      createVoucher(db, cashier, {
        code: 'KASIR10',
        name: 'Tidak boleh',
        discountType: 'PERCENT',
        discountValue: 10
      })
    ).toThrow(ForbiddenError);

    // OWNER membuat voucher
    const v = createVoucher(db, owner, {
      code: 'hemat10',
      name: 'Promo Pelanggan Tetap',
      discountType: 'PERCENT',
      discountValue: 10,
      minPurchase: 20000,
      maxDiscount: 5000,
      usageLimit: 2
    });
    expect(v.code).toBe('HEMAT10');
    expect(listVouchers(db, owner)).toHaveLength(1);

    // Update voucher
    const updated = updateVoucher(db, owner, {
      id: v.id,
      code: 'HEMAT10',
      name: 'Promo Pelanggan VIP',
      discountType: 'PERCENT',
      discountValue: 10,
      minPurchase: 20000,
      maxDiscount: 5000,
      usageLimit: 2
    });
    expect(updated.name).toBe('Promo Pelanggan VIP');

    // Validasi gagal bila subtotal < minPurchase
    expect(() => validateVoucherCode(db, cashier, 'hemat10', 10000)).toThrow(/Minimal belanja/);

    // Validasi berhasil oleh CASHIER (case-insensitive)
    const valid = validateVoucherCode(db, cashier, '  hemat10 ', 80000);
    expect(valid.voucher.code).toBe('HEMAT10');
    expect(valid.discountAmount).toBe(5000); // 10% of 80000 = 8000, capped at 5000

    // Nonaktifkan -> gagal divalidasi
    toggleVoucherActive(db, owner, v.id, false);
    expect(() => validateVoucherCode(db, cashier, 'HEMAT10', 50000)).toThrow(/tidak aktif/);

    // Hapus voucher
    deleteVoucher(db, owner, v.id);
    expect(listVouchers(db, owner)).toHaveLength(0);
    db.close();
  });

  it('menjalankan checkout dengan voucher oleh CASHIER, menghitung kuota, struk, dan mengembalikan kuota saat VOID', async () => {
    const { db, owner, cashier } = await setupVoucherTestEnv();

    const v = createVoucher(db, owner, {
      code: 'POTONG5K',
      name: 'Potongan Langsung 5 Ribu',
      discountType: 'FIXED',
      discountValue: 5000,
      minPurchase: 10000,
      usageLimit: 1
    });

    // Diskon manual tetap ditolak untuk CASHIER saat allow_cashier_discount = 0
    expect(() =>
      checkoutTransaction(db, cashier, {
        items: [
          {
            productId: null,
            itemName: 'Layanan Servis',
            categoryName: 'Jasa',
            itemType: 'OTHER',
            qty: 1,
            unitPrice: 20000
          }
        ],
        paymentMethod: 'CASH',
        discountAmount: 2000,
        paidAmount: 20000
      })
    ).toThrow(/Kasir tidak diizinkan/);

    // Tetapi kode voucher resmi OWNER dapat ditebus oleh CASHIER
    const res = checkoutTransaction(db, cashier, {
      items: [
        {
          productId: null,
          itemName: 'Layanan Servis',
          categoryName: 'Jasa',
          itemType: 'OTHER',
          qty: 1,
          unitPrice: 20000
        }
      ],
      paymentMethod: 'CASH',
      discountAmount: 0,
      voucherCode: 'potong5k',
      paidAmount: 20000
    });

    expect(res.discountAmount).toBe(5000);
    expect(res.voucherCode).toBe('POTONG5K');
    expect(res.totalAmount).toBe(15000);
    expect(res.changeAmount).toBe(5000);

    // Kuota 1 sudah terpakai -> transaksi kedua harus ditolak
    expect(() => validateVoucherCode(db, cashier, 'POTONG5K', 20000)).toThrow(/Kuota/);

    // Detail transaksi & HTML struk menampilkan kode voucher
    const detail = getTransactionDetail(db, owner, res.transactionId);
    expect(detail.voucher_code).toBe('POTONG5K');
    const html = buildReceiptHtml(detail, getStoreSettings(db));
    expect(html).toContain('Diskon (POTONG5K)');

    // Void transaksi -> kuota voucher kembali 0 dan bisa dipakai lagi
    voidTransaction(db, owner, res.transactionId, 'Salah input pesanan');
    const afterVoid = listVouchers(db, owner).find((item) => item.id === v.id);
    expect(afterVoid?.used_count).toBe(0);
    expect(validateVoucherCode(db, cashier, 'POTONG5K', 20000).discountAmount).toBe(5000);

    db.close();
  });
});
