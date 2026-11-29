import type { DatabaseSync } from 'node:sqlite';
import type {
  AppliedVoucher,
  UserPublic,
  Voucher,
  VoucherCreateInput,
  VoucherDiscountType,
  VoucherUpdateInput,
  VoucherValidationResult
} from '../../src/types/pos';
import { calculateVoucherDiscount, toIntRupiah } from '../../src/lib/calculations';
import { formatRupiah } from '../../src/lib/format';
import { logActivity } from './audit.service';
import { requireAuthenticated, requireOwner } from './rbac.service';

const CODE_REGEX = /^[A-Z0-9_-]{3,30}$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function normalizeVoucherCode(raw: string): string {
  return raw.trim().toUpperCase();
}

function normalizeOptionalDate(raw: string | null | undefined, label: string): string | null {
  const val = raw?.trim() || '';
  if (!val) return null;
  if (!DATE_REGEX.test(val)) {
    throw new Error(`Format tanggal ${label} tidak valid (gunakan YYYY-MM-DD).`);
  }
  return val;
}

function validateVoucherInput(input: VoucherCreateInput): {
  code: string;
  name: string;
  discountType: VoucherDiscountType;
  discountValue: number;
  minPurchase: number;
  maxDiscount: number | null;
  usageLimit: number | null;
  validFrom: string | null;
  validUntil: string | null;
} {
  const code = normalizeVoucherCode(input.code);
  if (!CODE_REGEX.test(code)) {
    throw new Error(
      'Kode voucher wajib 3–30 karakter dan hanya boleh huruf, angka, tanda hubung (-), atau garis bawah (_).'
    );
  }

  const name = input.name.trim();
  if (name.length < 2) {
    throw new Error('Nama / keterangan voucher minimal 2 karakter.');
  }

  const discountType: VoucherDiscountType = input.discountType;
  if (discountType !== 'PERCENT' && discountType !== 'FIXED') {
    throw new Error('Tipe diskon voucher tidak valid.');
  }

  const discountValue = toIntRupiah(input.discountValue);
  if (discountValue <= 0) {
    throw new Error('Nilai diskon voucher harus lebih dari 0.');
  }
  if (discountType === 'PERCENT' && discountValue > 100) {
    throw new Error('Nilai diskon persentase maksimal 100%.');
  }

  const minPurchase = Math.max(0, toIntRupiah(input.minPurchase ?? 0));

  let maxDiscount: number | null = null;
  if (discountType === 'PERCENT' && input.maxDiscount !== null && input.maxDiscount !== undefined) {
    const parsedMax = toIntRupiah(input.maxDiscount);
    if (parsedMax > 0) {
      maxDiscount = parsedMax;
    }
  }

  let usageLimit: number | null = null;
  if (input.usageLimit !== null && input.usageLimit !== undefined) {
    const parsedLimit = toIntRupiah(input.usageLimit);
    if (parsedLimit <= 0) {
      throw new Error('Batas kuota penggunaan harus lebih dari 0 (atau kosongkan jika tanpa batas).');
    }
    usageLimit = parsedLimit;
  }

  const validFrom = normalizeOptionalDate(input.validFrom, 'mulai berlaku');
  const validUntil = normalizeOptionalDate(input.validUntil, 'berakhir');
  if (validFrom && validUntil && validFrom > validUntil) {
    throw new Error('Tanggal mulai berlaku tidak boleh lebih besar dari tanggal berakhir.');
  }

  return {
    code,
    name,
    discountType,
    discountValue,
    minPurchase,
    maxDiscount,
    usageLimit,
    validFrom,
    validUntil
  };
}

function getLocalTodayIso(db: DatabaseSync): string {
  const row = db
    .prepare(`SELECT date('now', 'localtime') AS today`)
    .get() as { today: string };
  return row.today;
}

export function listVouchers(db: DatabaseSync, actor: UserPublic | null): Voucher[] {
  requireOwner(actor);
  return db
    .prepare(
      `SELECT id, code, name, discount_type, discount_value, min_purchase, max_discount,
              usage_limit, used_count, valid_from, valid_until, is_active, created_at, updated_at
       FROM vouchers
       ORDER BY is_active DESC, id DESC`
    )
    .all() as unknown as Voucher[];
}

export function createVoucher(
  db: DatabaseSync,
  actor: UserPublic | null,
  input: VoucherCreateInput
): Voucher {
  const owner = requireOwner(actor);
  const v = validateVoucherInput(input);

  const dup = db.prepare(`SELECT id FROM vouchers WHERE code = ?`).get(v.code) as
    | { id: number }
    | undefined;
  if (dup) {
    throw new Error(`Kode voucher "${v.code}" sudah digunakan.`);
  }

  const res = db
    .prepare(
      `INSERT INTO vouchers
        (code, name, discount_type, discount_value, min_purchase, max_discount,
         usage_limit, valid_from, valid_until, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
    )
    .run(
      v.code,
      v.name,
      v.discountType,
      v.discountValue,
      v.minPurchase,
      v.maxDiscount,
      v.usageLimit,
      v.validFrom,
      v.validUntil
    );

  const id = Number(res.lastInsertRowid);
  const created = db.prepare(`SELECT * FROM vouchers WHERE id = ?`).get(id) as unknown as Voucher;

  logActivity(db, {
    userId: owner.id,
    userName: owner.full_name,
    userRole: 'OWNER',
    actionType: 'VOUCHER_CREATE',
    entityType: 'voucher',
    entityId: id,
    summary: `Membuat voucher "${v.code}" (${v.discountType === 'PERCENT' ? `${v.discountValue}%` : formatRupiah(v.discountValue)})`,
    metadata: {
      code: v.code,
      name: v.name,
      discountType: v.discountType,
      discountValue: v.discountValue,
      minPurchase: v.minPurchase,
      maxDiscount: v.maxDiscount,
      usageLimit: v.usageLimit
    }
  });

  return created;
}

export function updateVoucher(
  db: DatabaseSync,
  actor: UserPublic | null,
  input: VoucherUpdateInput
): Voucher {
  const owner = requireOwner(actor);
  const existing = db.prepare(`SELECT * FROM vouchers WHERE id = ?`).get(input.id) as unknown as
    | Voucher
    | undefined;
  if (!existing) {
    throw new Error('Voucher tidak ditemukan.');
  }

  const v = validateVoucherInput(input);
  const dup = db
    .prepare(`SELECT id FROM vouchers WHERE code = ? AND id != ?`)
    .get(v.code, input.id) as { id: number } | undefined;
  if (dup) {
    throw new Error(`Kode voucher "${v.code}" sudah digunakan oleh voucher lain.`);
  }

  db.prepare(
    `UPDATE vouchers
     SET code = ?, name = ?, discount_type = ?, discount_value = ?,
         min_purchase = ?, max_discount = ?, usage_limit = ?,
         valid_from = ?, valid_until = ?, updated_at = datetime('now', 'localtime')
     WHERE id = ?`
  ).run(
    v.code,
    v.name,
    v.discountType,
    v.discountValue,
    v.minPurchase,
    v.maxDiscount,
    v.usageLimit,
    v.validFrom,
    v.validUntil,
    input.id
  );

  const updated = db
    .prepare(`SELECT * FROM vouchers WHERE id = ?`)
    .get(input.id) as unknown as Voucher;

  logActivity(db, {
    userId: owner.id,
    userName: owner.full_name,
    userRole: 'OWNER',
    actionType: 'VOUCHER_UPDATE',
    entityType: 'voucher',
    entityId: input.id,
    summary: `Memperbarui voucher "${v.code}"`,
    metadata: {
      code: v.code,
      discountType: v.discountType,
      discountValue: v.discountValue,
      minPurchase: v.minPurchase,
      maxDiscount: v.maxDiscount,
      usageLimit: v.usageLimit
    }
  });

  return updated;
}

export function toggleVoucherActive(
  db: DatabaseSync,
  actor: UserPublic | null,
  voucherId: number,
  isActive: boolean
): Voucher {
  const owner = requireOwner(actor);
  const existing = db.prepare(`SELECT * FROM vouchers WHERE id = ?`).get(voucherId) as unknown as
    | Voucher
    | undefined;
  if (!existing) {
    throw new Error('Voucher tidak ditemukan.');
  }

  db.prepare(
    `UPDATE vouchers SET is_active = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`
  ).run(isActive ? 1 : 0, voucherId);

  const updated = db
    .prepare(`SELECT * FROM vouchers WHERE id = ?`)
    .get(voucherId) as unknown as Voucher;

  logActivity(db, {
    userId: owner.id,
    userName: owner.full_name,
    userRole: 'OWNER',
    actionType: 'VOUCHER_UPDATE',
    entityType: 'voucher',
    entityId: voucherId,
    summary: `${isActive ? 'Mengaktifkan' : 'Menonaktifkan'} voucher "${existing.code}"`
  });

  return updated;
}

export function deleteVoucher(
  db: DatabaseSync,
  actor: UserPublic | null,
  voucherId: number
): void {
  const owner = requireOwner(actor);
  const existing = db.prepare(`SELECT * FROM vouchers WHERE id = ?`).get(voucherId) as unknown as
    | Voucher
    | undefined;
  if (!existing) {
    throw new Error('Voucher tidak ditemukan.');
  }

  db.prepare(`DELETE FROM vouchers WHERE id = ?`).run(voucherId);

  logActivity(db, {
    userId: owner.id,
    userName: owner.full_name,
    userRole: 'OWNER',
    actionType: 'VOUCHER_DELETE',
    entityType: 'voucher',
    entityId: voucherId,
    summary: `Menghapus voucher "${existing.code}" (${existing.name})`
  });
}

/**
 * Validasi kode voucher secara server-side (diizinkan untuk OWNER & CASHIER).
 * Digunakan saat kasir menekan "Pakai" di keranjang DAN diverifikasi ulang saat checkout atomik.
 */
export function resolveAndValidateVoucher(
  db: DatabaseSync,
  rawCode: string,
  subtotal: number
): VoucherValidationResult {
  const code = normalizeVoucherCode(rawCode);
  if (!code) {
    throw new Error('Masukkan kode voucher terlebih dahulu.');
  }

  const voucher = db.prepare(`SELECT * FROM vouchers WHERE code = ?`).get(code) as unknown as
    | Voucher
    | undefined;

  if (!voucher) {
    throw new Error(`Kode voucher "${code}" tidak ditemukan.`);
  }

  if (voucher.is_active !== 1) {
    throw new Error(`Voucher "${code}" sedang tidak aktif.`);
  }

  const today = getLocalTodayIso(db);
  if (voucher.valid_from && today < voucher.valid_from) {
    throw new Error(`Voucher "${code}" belum berlaku (mulai ${voucher.valid_from}).`);
  }
  if (voucher.valid_until && today > voucher.valid_until) {
    throw new Error(`Voucher "${code}" sudah kedaluwarsa (berakhir ${voucher.valid_until}).`);
  }

  if (voucher.usage_limit !== null && voucher.used_count >= voucher.usage_limit) {
    throw new Error(`Kuota penggunaan voucher "${code}" sudah habis.`);
  }

  const safeSubtotal = Math.max(0, toIntRupiah(subtotal));
  if (safeSubtotal <= 0) {
    throw new Error('Tambahkan item ke keranjang terlebih dahulu sebelum memakai voucher.');
  }

  if (voucher.min_purchase > 0 && safeSubtotal < voucher.min_purchase) {
    throw new Error(
      `Minimal belanja untuk voucher "${code}" adalah ${formatRupiah(voucher.min_purchase)}.`
    );
  }

  const discountAmount = calculateVoucherDiscount(safeSubtotal, voucher);
  const applied: AppliedVoucher = {
    id: voucher.id,
    code: voucher.code,
    name: voucher.name,
    discount_type: voucher.discount_type,
    discount_value: voucher.discount_value,
    min_purchase: voucher.min_purchase,
    max_discount: voucher.max_discount
  };

  return {
    voucher: applied,
    discountAmount
  };
}

export function validateVoucherCode(
  db: DatabaseSync,
  actor: UserPublic | null,
  rawCode: string,
  subtotal: number
): VoucherValidationResult {
  requireAuthenticated(actor);
  return resolveAndValidateVoucher(db, rawCode, subtotal);
}
