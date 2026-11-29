import type { DatabaseSync } from 'node:sqlite';
import type { StoreSettings, TransactionDetail, UserPublic } from '../../src/types/pos';
import { formatDateTimeId, formatRupiah } from '../../src/lib/format';
import { logActivity } from './audit.service';
import { getStoreSettings } from './auth.service';
import { getTransactionDetail } from './history.service';
import { requireAuthenticated, requireOwner } from './rbac.service';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const PAYMENT_LABELS: Record<string, string> = {
  CASH: 'Tunai',
  QRIS: 'QRIS',
  TRANSFER: 'Transfer Bank'
};

/**
 * Menghasilkan HTML struk thermal 58mm / 80mm yang 100% offline untuk dicetak lewat Windows printer.
 */
export function buildReceiptHtml(tx: TransactionDetail, settings: StoreSettings): string {
  const widthMm = settings.paper_width === '80mm' ? '80mm' : '58mm';
  const fontSize = settings.paper_width === '80mm' ? '12px' : '11px';

  const itemsHtml = tx.items
    .map((item) => {
      const detailLine =
        item.item_type === 'PPOB'
          ? item.qty > 1
            ? `${item.qty} x (Tagihan ${formatRupiah(item.unit_price)} + Admin ${formatRupiah(item.admin_fee)})`
            : `Tagihan ${formatRupiah(item.unit_price)} + Admin ${formatRupiah(item.admin_fee)}`
          : `${item.qty} x ${formatRupiah(item.unit_price)}`;

      const noteLine = item.item_note
        ? `<div class="note">Cat: ${escapeHtml(item.item_note)}</div>`
        : '';

      return `
        <div class="item">
          <div class="item-name">${escapeHtml(item.item_name)}</div>
          <div class="row">
            <span>${detailLine}</span>
            <span class="num">${formatRupiah(item.line_total)}</span>
          </div>
          ${noteLine}
        </div>
      `;
    })
    .join('');

  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>Struk ${escapeHtml(tx.invoice_number)}</title>
  <style>
    @page { margin: 2mm; size: ${widthMm} auto; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 4px;
      width: ${widthMm};
      font-family: 'Consolas', 'Courier New', monospace;
      font-size: ${fontSize};
      line-height: 1.35;
      color: #000;
      background: #fff;
    }
    .center { text-align: center; }
    .bold { font-weight: 700; }
    .store-name { font-size: 14px; font-weight: 700; margin-bottom: 2px; }
    .meta { font-size: 10px; }
    .divider { border-top: 1px dashed #000; margin: 6px 0; }
    .row { display: flex; justify-content: space-between; gap: 6px; }
    .num { font-variant-numeric: tabular-nums; white-space: nowrap; }
    .item { margin-bottom: 5px; }
    .item-name { font-weight: 600; }
    .note { font-size: 10px; color: #333; padding-left: 4px; }
    .void-banner {
      border: 1px solid #000;
      padding: 2px 4px;
      margin: 4px 0;
      text-align: center;
      font-weight: 700;
    }
    .footer { margin-top: 8px; text-align: center; font-size: 10px; }
  </style>
</head>
<body>
  <div class="center">
    <div class="store-name">${escapeHtml(settings.store_name)}</div>
    ${settings.store_address ? `<div class="meta">${escapeHtml(settings.store_address)}</div>` : ''}
    ${settings.store_phone ? `<div class="meta">Telp/WA: ${escapeHtml(settings.store_phone)}</div>` : ''}
  </div>

  <div class="divider"></div>
  <div class="meta">
    <div class="row"><span>No:</span><span class="bold">${escapeHtml(tx.invoice_number)}</span></div>
    <div class="row"><span>Tgl:</span><span>${escapeHtml(formatDateTimeId(tx.created_at))}</span></div>
    <div class="row"><span>Kasir:</span><span>${escapeHtml(tx.cashier_name)}</span></div>
  </div>
  ${tx.status === 'VOID' ? `<div class="void-banner">*** TRANSAKSI DIBATALKAN ***</div>` : ''}
  <div class="divider"></div>

  ${itemsHtml}

  <div class="divider"></div>
  <div class="row"><span>Subtotal</span><span class="num">${formatRupiah(tx.subtotal)}</span></div>
  ${
    tx.discount_amount > 0
      ? `<div class="row"><span>Diskon${tx.voucher_code ? ` (${escapeHtml(tx.voucher_code)})` : ''}</span><span class="num">-${formatRupiah(tx.discount_amount)}</span></div>`
      : ''
  }
  <div class="row bold" style="font-size: 13px; margin-top: 2px;">
    <span>TOTAL</span>
    <span class="num">${formatRupiah(tx.total_amount)}</span>
  </div>
  <div class="row">
    <span>Bayar (${PAYMENT_LABELS[tx.payment_method] ?? tx.payment_method})</span>
    <span class="num">${formatRupiah(tx.paid_amount)}</span>
  </div>
  ${
    tx.payment_method === 'CASH'
      ? `<div class="row"><span>Kembalian</span><span class="num">${formatRupiah(tx.change_amount)}</span></div>`
      : ''
  }

  <div class="divider"></div>
  <div class="footer">${escapeHtml(settings.receipt_footer || 'Terima kasih telah berbelanja!')}</div>
</body>
</html>`;
}

/**
 * Mempersiapkan payload cetak struk dan otomatis mencatat RECEIPT_REPRINT di activity_logs bila cetak ulang.
 */
export function prepareReceiptForPrint(
  db: DatabaseSync,
  actor: UserPublic | null,
  transactionId: number,
  isReprint: boolean
): { html: string; settings: StoreSettings; tx: TransactionDetail } {
  const authed = requireAuthenticated(actor);
  const tx = getTransactionDetail(db, authed, transactionId);
  const settings = getStoreSettings(db);
  const html = buildReceiptHtml(tx, settings);

  if (isReprint) {
    logActivity(db, {
      userId: authed.id,
      userName: authed.full_name,
      userRole: authed.role,
      actionType: 'RECEIPT_REPRINT',
      entityType: 'transaction',
      entityId: tx.id,
      summary: `Mencetak ulang struk ${tx.invoice_number}`,
      metadata: { invoiceNumber: tx.invoice_number }
    });
  }

  return { html, settings, tx };
}

/**
 * Menghasilkan struk uji coba (Tes Cetak Printer Thermal 58mm/80mm) khusus OWNER.
 */
export function prepareTestReceiptForPrint(
  db: DatabaseSync,
  actor: UserPublic | null
): { html: string; settings: StoreSettings } {
  const owner = requireOwner(actor);
  const settings = getStoreSettings(db);
  const nowRow = db.prepare(`SELECT datetime('now', 'localtime') AS now`).get() as { now: string };

  const sampleTx: TransactionDetail = {
    id: 0,
    invoice_number: 'TES-CETAK-0001',
    user_id: owner.id,
    cashier_name: owner.full_name,
    status: 'COMPLETED',
    payment_method: 'CASH',
    subtotal: 8000,
    discount_amount: 0,
    total_amount: 8000,
    paid_amount: 10000,
    change_amount: 2000,
    notes: 'Tes cetak printer thermal',
    void_reason: null,
    voided_by_name: null,
    created_at: nowRow.now,
    voided_at: null,
    item_count: 2,
    items: [
      {
        id: 1,
        transaction_id: 0,
        product_id: null,
        item_name: 'Pulpen Standard AE7',
        category_name: 'ATK',
        item_type: 'PRODUCT',
        qty: 1,
        unit_price: 3000,
        admin_fee: 0,
        line_total: 3000,
        item_note: null
      },
      {
        id: 2,
        transaction_id: 0,
        product_id: null,
        item_name: 'Print Hitam Putih A4',
        category_name: 'Print',
        item_type: 'SERVICE',
        qty: 10,
        unit_price: 500,
        admin_fee: 0,
        line_total: 5000,
        item_note: 'Tes koneksi printer berhasil'
      }
    ]
  };

  return {
    html: buildReceiptHtml(sampleTx, settings),
    settings
  };
}
