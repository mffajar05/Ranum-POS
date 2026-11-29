import type { DatabaseSync } from 'node:sqlite';

interface SeedCategory {
  name: string;
  slug: string;
  default_item_type: 'PRODUCT' | 'SERVICE' | 'PPOB' | 'CUSTOM';
  default_margin_type: 'MANUAL' | 'PERCENT' | 'FIXED';
  default_margin_value: number;
  sort_order: number;
}

interface SeedProduct {
  sku: string | null;
  name: string;
  category_slug: string;
  item_type: 'PRODUCT' | 'SERVICE' | 'PPOB' | 'CUSTOM';
  unit: string;
  cost_price: number;
  margin_type: 'MANUAL' | 'PERCENT' | 'FIXED';
  margin_value: number;
  sell_price: number;
  track_stock: number;
  stock: number;
  min_stock: number;
}

const DEFAULT_CATEGORIES: SeedCategory[] = [
  {
    name: 'ATK',
    slug: 'atk',
    default_item_type: 'PRODUCT',
    default_margin_type: 'PERCENT',
    default_margin_value: 25,
    sort_order: 1
  },
  {
    name: 'Print',
    slug: 'print',
    default_item_type: 'SERVICE',
    default_margin_type: 'MANUAL',
    default_margin_value: 0,
    sort_order: 2
  },
  {
    name: 'Fotokopi',
    slug: 'fotokopi',
    default_item_type: 'SERVICE',
    default_margin_type: 'MANUAL',
    default_margin_value: 0,
    sort_order: 3
  },
  {
    name: 'Pembayaran Online',
    slug: 'pembayaran-online',
    default_item_type: 'PPOB',
    default_margin_type: 'FIXED',
    default_margin_value: 2500,
    sort_order: 4
  },
  {
    name: 'Lainnya',
    slug: 'lainnya',
    default_item_type: 'CUSTOM',
    default_margin_type: 'MANUAL',
    default_margin_value: 0,
    sort_order: 5
  }
];

const DEFAULT_PRODUCTS: SeedProduct[] = [
  {
    sku: 'SVC-PRT-BW',
    name: 'Print Hitam Putih A4',
    category_slug: 'print',
    item_type: 'SERVICE',
    unit: 'lembar',
    cost_price: 150,
    margin_type: 'MANUAL',
    margin_value: 0,
    sell_price: 500,
    track_stock: 0,
    stock: 0,
    min_stock: 0
  },
  {
    sku: 'SVC-PRT-CLR',
    name: 'Print Warna A4',
    category_slug: 'print',
    item_type: 'SERVICE',
    unit: 'lembar',
    cost_price: 500,
    margin_type: 'MANUAL',
    margin_value: 0,
    sell_price: 1500,
    track_stock: 0,
    stock: 0,
    min_stock: 0
  },
  {
    sku: 'SVC-FC-A4',
    name: 'Fotokopi A4/F4',
    category_slug: 'fotokopi',
    item_type: 'SERVICE',
    unit: 'lembar',
    cost_price: 100,
    margin_type: 'MANUAL',
    margin_value: 0,
    sell_price: 300,
    track_stock: 0,
    stock: 0,
    min_stock: 0
  },
  {
    sku: 'SVC-JLD-LKB',
    name: 'Jilid Lakban',
    category_slug: 'print',
    item_type: 'SERVICE',
    unit: 'paket',
    cost_price: 1500,
    margin_type: 'MANUAL',
    margin_value: 0,
    sell_price: 5000,
    track_stock: 0,
    stock: 0,
    min_stock: 0
  },
  {
    sku: 'SVC-LMN-A4',
    name: 'Laminating A4',
    category_slug: 'print',
    item_type: 'SERVICE',
    unit: 'lembar',
    cost_price: 1500,
    margin_type: 'MANUAL',
    margin_value: 0,
    sell_price: 5000,
    track_stock: 0,
    stock: 0,
    min_stock: 0
  },
  {
    sku: 'ATK-PEN-AE7',
    name: 'Pulpen Standard AE7',
    category_slug: 'atk',
    item_type: 'PRODUCT',
    unit: 'pcs',
    cost_price: 2000,
    margin_type: 'MANUAL',
    margin_value: 0,
    sell_price: 3000,
    track_stock: 1,
    stock: 50,
    min_stock: 10
  },
  {
    sku: 'ATK-BKT-38',
    name: 'Buku Tulis 38 Lembar',
    category_slug: 'atk',
    item_type: 'PRODUCT',
    unit: 'pcs',
    cost_price: 3200,
    margin_type: 'MANUAL',
    margin_value: 0,
    sell_price: 4500,
    track_stock: 1,
    stock: 40,
    min_stock: 10
  },
  {
    sku: 'ATK-HVS-A4',
    name: 'Kertas HVS A4 Eceran',
    category_slug: 'atk',
    item_type: 'PRODUCT',
    unit: 'lembar',
    cost_price: 120,
    margin_type: 'MANUAL',
    margin_value: 0,
    sell_price: 200,
    track_stock: 1,
    stock: 500,
    min_stock: 50
  },
  {
    sku: 'ATK-MAP-KRT',
    name: 'Map Kertas',
    category_slug: 'atk',
    item_type: 'PRODUCT',
    unit: 'pcs',
    cost_price: 900,
    margin_type: 'MANUAL',
    margin_value: 0,
    sell_price: 1500,
    track_stock: 1,
    stock: 30,
    min_stock: 5
  },
  {
    sku: 'PPOB-UMUM',
    name: 'Pembayaran Online / PPOB Umum',
    category_slug: 'pembayaran-online',
    item_type: 'PPOB',
    unit: 'transaksi',
    cost_price: 0,
    margin_type: 'FIXED',
    margin_value: 2500,
    sell_price: 2500,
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
