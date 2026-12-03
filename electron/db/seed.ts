import type { DatabaseSync } from 'node:sqlite';
import type { ItemType, MarginType } from '../../src/types/pos';

interface SeedCategory {
  name: string;
  slug: string;
  default_item_type: ItemType;
  default_margin_type: MarginType;
  default_margin_value: number;
  sort_order: number;
}

interface SeedProduct {
  sku: string | null;
  name: string;
  category_slug: string;
  item_type: ItemType;
  unit: string;
  cost_price: number;
  margin_type: MarginType;
  margin_value: number;
  sell_price: number;
  track_stock: number;
  stock: number;
  min_stock: number;
}

const DEFAULT_CATEGORIES: SeedCategory[] = [
  {
    name: 'Produk Fisik',
    slug: 'produk-fisik',
    default_item_type: 'PHYSICAL',
    default_margin_type: 'PERCENT',
    default_margin_value: 25,
    sort_order: 1
  },
  {
    name: 'Produk Digital',
    slug: 'produk-digital',
    default_item_type: 'DIGITAL',
    default_margin_type: 'MANUAL',
    default_margin_value: 0,
    sort_order: 2
  },
  {
    name: 'Jasa',
    slug: 'jasa',
    default_item_type: 'SERVICE',
    default_margin_type: 'MANUAL',
    default_margin_value: 0,
    sort_order: 3
  },
  {
    name: 'Lainnya',
    slug: 'lainnya',
    default_item_type: 'OTHER',
    default_margin_type: 'MANUAL',
    default_margin_value: 0,
    sort_order: 4
  }
];

const DEFAULT_PRODUCTS: SeedProduct[] = [
  {
    sku: 'PRD-FSK-001',
    name: 'Produk Ritel Reguler',
    category_slug: 'produk-fisik',
    item_type: 'PHYSICAL',
    unit: 'pcs',
    cost_price: 10000,
    margin_type: 'MANUAL',
    margin_value: 0,
    sell_price: 15000,
    track_stock: 1,
    stock: 50,
    min_stock: 10
  },
  {
    sku: 'PRD-FSK-002',
    name: 'Aksesoris / Barang Kemasan',
    category_slug: 'produk-fisik',
    item_type: 'PHYSICAL',
    unit: 'pcs',
    cost_price: 20000,
    margin_type: 'MANUAL',
    margin_value: 0,
    sell_price: 25000,
    track_stock: 1,
    stock: 40,
    min_stock: 8
  },
  {
    sku: 'PRD-FSK-003',
    name: 'Perlengkapan Paket Box',
    category_slug: 'produk-fisik',
    item_type: 'PHYSICAL',
    unit: 'box',
    cost_price: 40000,
    margin_type: 'MANUAL',
    margin_value: 0,
    sell_price: 50000,
    track_stock: 1,
    stock: 20,
    min_stock: 5
  },
  {
    sku: 'PRD-FSK-004',
    name: 'Suku Cadang / Komponen',
    category_slug: 'produk-fisik',
    item_type: 'PHYSICAL',
    unit: 'unit',
    cost_price: 15000,
    margin_type: 'MANUAL',
    margin_value: 0,
    sell_price: 20000,
    track_stock: 1,
    stock: 30,
    min_stock: 5
  },
  {
    sku: 'DIG-VCR-001',
    name: 'Voucher / Lisensi Digital',
    category_slug: 'produk-digital',
    item_type: 'DIGITAL',
    unit: 'unit',
    cost_price: 45000,
    margin_type: 'MANUAL',
    margin_value: 0,
    sell_price: 50000,
    track_stock: 0,
    stock: 0,
    min_stock: 0
  },
  {
    sku: 'DIG-TPL-002',
    name: 'Produk File / E-Book Digital',
    category_slug: 'produk-digital',
    item_type: 'DIGITAL',
    unit: 'unit',
    cost_price: 0,
    margin_type: 'MANUAL',
    margin_value: 0,
    sell_price: 25000,
    track_stock: 0,
    stock: 0,
    min_stock: 0
  },
  {
    sku: 'SVC-REG-001',
    name: 'Layanan Jasa Standar',
    category_slug: 'jasa',
    item_type: 'SERVICE',
    unit: 'kali',
    cost_price: 5000,
    margin_type: 'MANUAL',
    margin_value: 0,
    sell_price: 20000,
    track_stock: 0,
    stock: 0,
    min_stock: 0
  },
  {
    sku: 'SVC-PRM-002',
    name: 'Layanan Jasa Paket Lengkap',
    category_slug: 'jasa',
    item_type: 'SERVICE',
    unit: 'paket',
    cost_price: 15000,
    margin_type: 'MANUAL',
    margin_value: 0,
    sell_price: 50000,
    track_stock: 0,
    stock: 0,
    min_stock: 0
  }
];

export interface SeedOptions {
  /** Default false: instalasi baru bersih 0 kategori */
  seedCategories?: boolean;
  /** Default false: instalasi baru bersih 0 produk (memerlukan seedCategories = true) */
  seedProducts?: boolean;
}

export function seedInitialData(db: DatabaseSync, options: SeedOptions = {}): void {
  const shouldSeedCategories = options.seedCategories === true;
  const shouldSeedProducts = shouldSeedCategories && options.seedProducts === true;

  // 1. Store settings baris tunggal (id = 1) selalu tersedia
  db.prepare(`INSERT OR IGNORE INTO store_settings (id) VALUES (1)`).run();

  if (!shouldSeedCategories) {
    return;
  }

  // 2. Kategori contoh (opsional, tidak terisi pada instalasi baru bersih)
  const insertCat = db.prepare(`
    INSERT OR IGNORE INTO categories
      (name, slug, default_item_type, default_margin_type, default_margin_value, sort_order)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  for (const cat of DEFAULT_CATEGORIES) {
    insertCat.run(
      cat.name,
      cat.slug,
      cat.default_item_type,
      cat.default_margin_type,
      cat.default_margin_value,
      cat.sort_order
    );
  }

  if (!shouldSeedProducts) {
    return;
  }

  // 3. Produk contoh hanya di-seed bila tabel products masih kosong
  const countRow = db.prepare(`SELECT COUNT(*) as total FROM products`).get() as { total: number };
  if (countRow.total > 0) {
    return;
  }

  const getCategoryId = db.prepare(`SELECT id FROM categories WHERE slug = ?`);
  const insertProduct = db.prepare(`
    INSERT INTO products
      (sku, name, category_id, item_type, unit, cost_price, margin_type, margin_value, sell_price, track_stock, stock, min_stock)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertInitialBatch = db.prepare(`
    INSERT INTO stock_batches
      (product_id, source_reason, qty_initial, qty_remaining, unit_cost, note)
    VALUES (?, 'INITIAL', ?, ?, ?, 'Stok awal produk contoh')
  `);

  for (const prod of DEFAULT_PRODUCTS) {
    const cat = getCategoryId.get(prod.category_slug) as { id: number } | undefined;
    if (!cat) continue;
    const res = insertProduct.run(
      prod.sku,
      prod.name,
      cat.id,
      prod.item_type,
      prod.unit,
      prod.cost_price,
      prod.margin_type,
      prod.margin_value,
      prod.sell_price,
      prod.track_stock,
      prod.stock,
      prod.min_stock
    );
    const newProdId = Number(res.lastInsertRowid);
    if (prod.track_stock === 1 && prod.stock > 0) {
      insertInitialBatch.run(newProdId, prod.stock, prod.stock, prod.cost_price);
    }
  }
}
