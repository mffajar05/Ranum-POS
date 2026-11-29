import type { StoreSettings, TransactionDetail } from '@/types/pos';
import { formatDateTimeId, formatRupiah } from '@/lib/format';

interface ReceiptTemplateProps {
  transaction: TransactionDetail;
  settings: StoreSettings;
}

const PAYMENT_LABELS: Record<string, string> = {
  CASH: 'Tunai',
  QRIS: 'QRIS',
  TRANSFER: 'Transfer Bank'
};

export function ReceiptTemplate({ transaction, settings }: ReceiptTemplateProps) {
  const is80mm = settings.paper_width === '80mm';

  return (
    <div
      className={`mx-auto rounded-lg border border-slate-300 bg-white p-4 font-mono text-slate-900 shadow-soft ${
        is80mm ? 'w-[300px] text-xs' : 'w-[240px] text-[11px]'
      }`}
    >
      {/* Header Toko Dinamis */}
      <div className="text-center">
        <p className="text-sm font-bold text-black">{settings.store_name}</p>
        {settings.store_address && (
          <p className="mt-0.5 text-[10px] text-slate-600">{settings.store_address}</p>
        )}
        {settings.store_phone && (
          <p className="text-[10px] text-slate-600">Telp/WA: {settings.store_phone}</p>
        )}
      </div>

      <div className="my-2.5 border-t border-dashed border-slate-400" />

      {/* Metadata Struk */}
      <div className="space-y-0.5 text-[10px]">
        <div className="flex justify-between gap-2">
          <span className="text-slate-600">No:</span>
          <span className="font-bold text-black">{transaction.invoice_number}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span className="text-slate-600">Tgl:</span>
          <span>{formatDateTimeId(transaction.created_at)}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span className="text-slate-600">Kasir:</span>
          <span>{transaction.cashier_name}</span>
        </div>
      </div>

      {transaction.status === 'VOID' && (
        <div className="my-2 rounded border border-red-600 px-2 py-1 text-center text-[10px] font-bold text-red-600">
          TRANSAKSI DIBATALKAN
        </div>
      )}

      <div className="my-2.5 border-t border-dashed border-slate-400" />

      {/* Daftar Item */}
      <div className="space-y-2">
        {transaction.items.map((item) => (
          <div key={item.id}>
            <p className="font-semibold text-black">{item.item_name}</p>
            <div className="flex justify-between gap-2 tabular-nums">
              <span className="text-slate-600">
                {item.item_type === 'PPOB'
                  ? item.qty > 1
                    ? `${item.qty} x (Tagihan ${formatRupiah(item.unit_price)} + Adm ${formatRupiah(item.admin_fee)})`
                    : `Tagihan ${formatRupiah(item.unit_price)} + Adm ${formatRupiah(item.admin_fee)}`
                  : `${item.qty} x ${formatRupiah(item.unit_price)}`}
              </span>
              <span className="font-semibold text-black">{formatRupiah(item.line_total)}</span>
            </div>
            {item.item_note && (
              <p className="pl-1 text-[10px] text-slate-600">Cat: {item.item_note}</p>
            )}
          </div>
        ))}
      </div>

      <div className="my-2.5 border-t border-dashed border-slate-400" />

      {/* Ringkasan Bayar */}
      <div className="space-y-1 tabular-nums">
        <div className="flex justify-between">
          <span>Subtotal</span>
          <span>{formatRupiah(transaction.subtotal)}</span>
        </div>
        {transaction.discount_amount > 0 && (
          <div className="flex justify-between">
            <span>
              Diskon{transaction.voucher_code ? ` (${transaction.voucher_code})` : ''}
            </span>
            <span>-{formatRupiah(transaction.discount_amount)}</span>
          </div>
        )}
        <div className="flex justify-between text-xs font-bold text-black">
          <span>TOTAL</span>
          <span>{formatRupiah(transaction.total_amount)}</span>
        </div>
        <div className="flex justify-between">
          <span>
            Bayar ({PAYMENT_LABELS[transaction.payment_method] ?? transaction.payment_method})
          </span>
          <span>{formatRupiah(transaction.paid_amount)}</span>
        </div>
        {transaction.payment_method === 'CASH' && (
          <div className="flex justify-between">
            <span>Kembalian</span>
            <span>{formatRupiah(transaction.change_amount)}</span>
          </div>
        )}
      </div>

      <div className="my-2.5 border-t border-dashed border-slate-400" />

      <p className="text-center text-[10px] text-slate-600">
        {settings.receipt_footer || 'Terima kasih telah berbelanja!'}
      </p>
    </div>
  );
}
