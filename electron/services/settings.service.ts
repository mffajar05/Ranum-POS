import type { DatabaseSync } from 'node:sqlite';
import type {
  Category,
  CategoryDefaultUpdateItem,
  StoreSettings,
  StoreSettingsUpdateInput,
  UserPublic
} from '../../src/types/pos';
import { toIntRupiah } from '../../src/lib/calculations';
import { logActivity } from './audit.service';
import { getStoreSettings } from './auth.service';
import { requireOwner } from './rbac.service';

const VALID_ROUNDING_STEPS = new Set([0, 100, 500]);
const VALID_MARGIN_TYPES = new Set(['MANUAL', 'PERCENT', 'FIXED']);

export function updateStoreSettings(
  db: DatabaseSync,
  actor: UserPublic | null,
  input: StoreSettingsUpdateInput
): StoreSettings {
  const owner = requireOwner(actor);

  const storeName = input.store_name.trim();
  if (storeName.length < 2) {
    throw new Error('Nama toko minimal 2 karakter.');
  }

  const paperWidth = input.paper_width === '80mm' ? '80mm' : '58mm';
  const roundingStep = VALID_ROUNDING_STEPS.has(input.price_rounding_step)
    ? input.price_rounding_step
    : 100;

  const currentSettings = getStoreSettings(db);
  const allowRememberLogin =
    input.allow_remember_login !== undefined
      ? input.allow_remember_login
        ? 1
        : 0
      : currentSettings.allow_remember_login;
  const allowCashierPriceEdit =
    input.allow_cashier_price_edit !== undefined
      ? input.allow_cashier_price_edit
        ? 1
        : 0
      : currentSettings.allow_cashier_price_edit;

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      `UPDATE store_settings
       SET store_name = ?,
           store_address = ?,
           store_phone = ?,
           receipt_footer = ?,
           paper_width = ?,
           printer_name = ?,
           price_rounding_step = ?,
           allow_cashier_discount = ?,
           allow_cashier_price_edit = ?,
           barcode_scanner_enabled = ?,
           barcode_beep_enabled = ?,
           allow_remember_login = ?,
           remembered_user_id = CASE WHEN ? = 1 THEN remembered_user_id ELSE NULL END
       WHERE id = 1`
    ).run(
      storeName,
      input.store_address.trim(),
      input.store_phone.trim(),
      input.receipt_footer.trim() || 'Terima kasih telah berbelanja!',
      paperWidth,
      input.printer_name.trim(),
      roundingStep,
      input.allow_cashier_discount ? 1 : 0,
      allowCashierPriceEdit,
      input.barcode_scanner_enabled ? 1 : 0,
      input.barcode_beep_enabled ? 1 : 0,
      allowRememberLogin,
      allowRememberLogin
    );

    logActivity(db, {
      userId: owner.id,
      userName: owner.full_name,
      userRole: 'OWNER',
      actionType: 'SETTINGS_UPDATE',
      entityType: 'store_settings',
      entityId: 1,
      summary: `Memperbarui pengaturan toko "${storeName}" (kertas ${paperWidth}, diskon kasir: ${
        input.allow_cashier_discount ? 'Aktif' : 'Nonaktif'
      }, pembulatan Rp${roundingStep})`,
      metadata: {
        paperWidth,
        roundingStep,
        allowCashierDiscount: input.allow_cashier_discount,
        allowCashierPriceEdit: allowCashierPriceEdit === 1,
        barcodeScannerEnabled: input.barcode_scanner_enabled,
        barcodeBeepEnabled: input.barcode_beep_enabled
      }
    });

    db.exec('COMMIT');
    return getStoreSettings(db);
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function updateCategoryDefaults(
  db: DatabaseSync,
  actor: UserPublic | null,
  items: CategoryDefaultUpdateItem[]
): Category[] {
  const owner = requireOwner(actor);

  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('Daftar pengaturan margin kategori tidak boleh kosong.');
  }

  const updateStmt = db.prepare(
    `UPDATE categories
     SET default_margin_type = ?, default_margin_value = ?
     WHERE id = ?`
  );

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const item of items) {
      if (!VALID_MARGIN_TYPES.has(item.default_margin_type)) {
        throw new Error(`Tipe margin "${item.default_margin_type}" tidak valid.`);
      }
      const val =
        item.default_margin_type === 'MANUAL'
          ? 0
          : Math.max(0, toIntRupiah(item.default_margin_value));
      updateStmt.run(item.default_margin_type, val, item.id);
    }

    logActivity(db, {
      userId: owner.id,
      userName: owner.full_name,
      userRole: 'OWNER',
      actionType: 'SETTINGS_UPDATE',
      entityType: 'categories',
      entityId: 'defaults',
      summary: `Memperbarui pengaturan margin default untuk ${items.length} kategori`,
      metadata: { items }
    });

    db.exec('COMMIT');
    return db
      .prepare(
        `SELECT id, name, slug, default_item_type, default_margin_type, default_margin_value, sort_order
         FROM categories
         ORDER BY sort_order ASC, id ASC`
      )
      .all() as unknown as Category[];
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
