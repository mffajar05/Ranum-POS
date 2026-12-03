import type { DatabaseSync } from 'node:sqlite';
import type {
  Category,
  CategoryCreateInput,
  CategoryUpdateInput,
  ItemType,
  MarginType,
  UserPublic
} from '../../src/types/pos';
import { toIntRupiah } from '../../src/lib/calculations';
import { logActivity } from './audit.service';
import { requireOwner } from './rbac.service';

const VALID_ITEM_TYPES = new Set<ItemType>(['PHYSICAL', 'DIGITAL', 'SERVICE', 'OTHER']);
const VALID_MARGIN_TYPES = new Set<MarginType>(['MANUAL', 'PERCENT', 'FIXED']);

function slugifyCategoryName(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || 'kategori';
}

function generateUniqueSlug(db: DatabaseSync, name: string, excludeId?: number): string {
  const base = slugifyCategoryName(name);
  let candidate = base;
  let counter = 2;

  while (true) {
    const existing = excludeId
      ? db.prepare(`SELECT id FROM categories WHERE slug = ? AND id != ?`).get(candidate, excludeId)
      : db.prepare(`SELECT id FROM categories WHERE slug = ?`).get(candidate);
    if (!existing) return candidate;
    candidate = `${base}-${counter}`;
    counter += 1;
  }
}

function getCategoryById(db: DatabaseSync, id: number): Category | undefined {
  return db
    .prepare(
      `SELECT
        c.id, c.name, c.slug, c.default_item_type, c.default_margin_type,
        c.default_margin_value, c.sort_order,
        COUNT(p.id) AS product_count
      FROM categories c
      LEFT JOIN products p ON p.category_id = c.id
      WHERE c.id = ?
      GROUP BY c.id`
    )
    .get(id) as unknown as Category | undefined;
}

export function createCategory(
  db: DatabaseSync,
  actor: UserPublic | null,
  input: CategoryCreateInput
): Category {
  const owner = requireOwner(actor);

  const name = input.name.trim();
  if (name.length < 2) {
    throw new Error('Nama kategori minimal 2 karakter.');
  }
  if (!VALID_ITEM_TYPES.has(input.defaultItemType)) {
    throw new Error('Tipe item default tidak valid.');
  }
  if (!VALID_MARGIN_TYPES.has(input.defaultMarginType)) {
    throw new Error('Tipe margin default tidak valid.');
  }

  const dupName = db
    .prepare(`SELECT id FROM categories WHERE lower(name) = lower(?)`)
    .get(name);
  if (dupName) {
    throw new Error(`Kategori "${name}" sudah ada.`);
  }

  const marginValue =
    input.defaultMarginType === 'MANUAL' ? 0 : Math.max(0, toIntRupiah(input.defaultMarginValue));

  const maxOrderRow = db
    .prepare(`SELECT COALESCE(MAX(sort_order), 0) AS maxOrder FROM categories`)
    .get() as { maxOrder: number };
  const sortOrder =
    input.sortOrder !== undefined && Number.isFinite(input.sortOrder)
      ? Math.max(0, toIntRupiah(input.sortOrder))
      : Number(maxOrderRow.maxOrder) + 1;

  const slug = generateUniqueSlug(db, name);

  db.exec('BEGIN IMMEDIATE');
  try {
    const res = db
      .prepare(
        `INSERT INTO categories
          (name, slug, default_item_type, default_margin_type, default_margin_value, sort_order)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(name, slug, input.defaultItemType, input.defaultMarginType, marginValue, sortOrder);

    const newId = Number(res.lastInsertRowid);

    logActivity(db, {
      userId: owner.id,
      userName: owner.full_name,
      userRole: 'OWNER',
      actionType: 'CATEGORY_CREATE',
      entityType: 'category',
      entityId: newId,
      summary: `Menambahkan kategori "${name}" (${input.defaultItemType})`,
      metadata: {
        name,
        slug,
        defaultItemType: input.defaultItemType,
        defaultMarginType: input.defaultMarginType,
        defaultMarginValue: marginValue,
        sortOrder
      }
    });

    db.exec('COMMIT');
    return getCategoryById(db, newId)!;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function updateCategory(
  db: DatabaseSync,
  actor: UserPublic | null,
  input: CategoryUpdateInput
): Category {
  const owner = requireOwner(actor);

  const existing = getCategoryById(db, input.id);
  if (!existing) {
    throw new Error('Kategori tidak ditemukan.');
  }

  const name = input.name.trim();
  if (name.length < 2) {
    throw new Error('Nama kategori minimal 2 karakter.');
  }
  if (!VALID_ITEM_TYPES.has(input.defaultItemType)) {
    throw new Error('Tipe item default tidak valid.');
  }
  if (!VALID_MARGIN_TYPES.has(input.defaultMarginType)) {
    throw new Error('Tipe margin default tidak valid.');
  }

  const dupName = db
    .prepare(`SELECT id FROM categories WHERE lower(name) = lower(?) AND id != ?`)
    .get(name, input.id);
  if (dupName) {
    throw new Error(`Nama kategori "${name}" sudah digunakan kategori lain.`);
  }

  const marginValue =
    input.defaultMarginType === 'MANUAL' ? 0 : Math.max(0, toIntRupiah(input.defaultMarginValue));
  const sortOrder =
    input.sortOrder !== undefined && Number.isFinite(input.sortOrder)
      ? Math.max(0, toIntRupiah(input.sortOrder))
      : existing.sort_order;
  const slug =
    name.toLowerCase() === existing.name.toLowerCase()
      ? existing.slug
      : generateUniqueSlug(db, name, input.id);

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      `UPDATE categories
       SET name = ?, slug = ?, default_item_type = ?, default_margin_type = ?,
           default_margin_value = ?, sort_order = ?
       WHERE id = ?`
    ).run(name, slug, input.defaultItemType, input.defaultMarginType, marginValue, sortOrder, input.id);

    logActivity(db, {
      userId: owner.id,
      userName: owner.full_name,
      userRole: 'OWNER',
      actionType: 'CATEGORY_UPDATE',
      entityType: 'category',
      entityId: input.id,
      summary: `Memperbarui kategori "${existing.name}"${existing.name !== name ? ` → "${name}"` : ''}`,
      metadata: {
        before: {
          name: existing.name,
          default_item_type: existing.default_item_type,
          default_margin_type: existing.default_margin_type,
          default_margin_value: existing.default_margin_value,
          sort_order: existing.sort_order
        },
        after: {
          name,
          default_item_type: input.defaultItemType,
          default_margin_type: input.defaultMarginType,
          default_margin_value: marginValue,
          sort_order: sortOrder
        }
      }
    });

    db.exec('COMMIT');
    return getCategoryById(db, input.id)!;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function deleteCategory(
  db: DatabaseSync,
  actor: UserPublic | null,
  categoryId: number
): void {
  const owner = requireOwner(actor);

  const existing = getCategoryById(db, categoryId);
  if (!existing) {
    throw new Error('Kategori tidak ditemukan.');
  }

  const usedRow = db
    .prepare(`SELECT COUNT(*) AS total FROM products WHERE category_id = ?`)
    .get(categoryId) as { total: number };
  if (Number(usedRow.total) > 0) {
    throw new Error(
      `Kategori "${existing.name}" masih digunakan oleh ${usedRow.total} produk. Pindahkan produk tersebut ke kategori lain terlebih dahulu.`
    );
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(`DELETE FROM categories WHERE id = ?`).run(categoryId);

    logActivity(db, {
      userId: owner.id,
      userName: owner.full_name,
      userRole: 'OWNER',
      actionType: 'CATEGORY_DELETE',
      entityType: 'category',
      entityId: categoryId,
      summary: `Menghapus kategori "${existing.name}"`,
      metadata: { name: existing.name, slug: existing.slug }
    });

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
