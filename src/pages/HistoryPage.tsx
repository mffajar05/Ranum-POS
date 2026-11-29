import { useCallback, useEffect, useState } from 'react';
import { Ban, Printer, RefreshCw, RotateCcw, Search } from 'lucide-react';
import type {
  PaymentMethod,
  TransactionDetail,
  TransactionListItem,
  TransactionStatus,
  UserPublic
} from '@/types/pos';
import { formatDateTimeId, formatRupiah } from '@/lib/format';
import { getPosApi, unwrapResult } from '@/lib/ipc';
import { useAuthStore } from '@/store/useAuthStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useToastStore } from '@/store/useToastStore';
import { VoidModal } from '@/components/history/VoidModal';
import { ReceiptPreviewModal } from '@/components/receipt/ReceiptPreviewModal';

const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Tunai',
  QRIS: 'QRIS',
  TRANSFER: 'Transfer'
};

export function HistoryPage() {
  const currentUser = useAuthStore((s) => s.currentUser);
  const settings = useSettingsStore((s) => s.settings);
  const showToast = useToastStore((s) => s.showToast);

  const isOwner = currentUser?.role === 'OWNER';

  const [transactions, setTransactions] = useState<TransactionListItem[]>([]);
  const [users, setUsers] = useState<UserPublic[]>([]);
  const [loading, setLoading] = useState(false);

  // Filter khusus OWNER (CASHIER tetap dibatasi hari ini & miliknya di server)
  const [searchInvoice, setSearchInvoice] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | 'ALL'>('ALL');
  const [statusFilter, setStatusFilter] = useState<TransactionStatus | 'ALL'>('ALL');
  const [cashierId, setCashierId] = useState<string>('ALL');

  const [previewTx, setPreviewTx] = useState<TransactionDetail | null>(null);
  const [voidTarget, setVoidTarget] = useState<TransactionListItem | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInvoice.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInvoice]);

  const loadTransactions = useCallback(async () => {
    setLoading(true);
    try {
      const data = unwrapResult(
        await getPosApi().listTransactions({
          startDate: isOwner && startDate ? startDate : undefined,
          endDate: isOwner && endDate ? endDate : undefined,
          paymentMethod,
          status: statusFilter,
          cashierId: isOwner && cashierId !== 'ALL' ? Number(cashierId) : null,
          searchInvoice: debouncedSearch || undefined
        })
      );
      setTransactions(data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat riwayat transaksi.', 'error');
    } finally {
      setLoading(false);
    }
  }, [isOwner, startDate, endDate, paymentMethod, statusFilter, cashierId, debouncedSearch, showToast]);

  useEffect(() => {
    void loadTransactions();
  }, [loadTransactions]);

  useEffect(() => {
    if (!isOwner) return;
    void getPosApi()
      .listUsers()
      .then((res) => setUsers(unwrapResult(res)))
      .catch(() => undefined);
  }, [isOwner]);

  const handleOpenReceipt = async (txId: number) => {
    try {
      const detail = unwrapResult(await getPosApi().getTransactionDetail(txId));
      setPreviewTx(detail);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membuka detail struk.', 'error');
    }
  };

  const handleVoid = async (txId: number, reason: string) => {
    try {
      const updated = unwrapResult(await getPosApi().voidTransaction(txId, reason));
      showToast(`Transaksi ${updated.invoice_number} berhasil dibatalkan.`, 'info');
      await loadTransactions();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membatalkan transaksi.', 'error');
      throw err;
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-brand-navy">Riwayat Transaksi</h2>
          <p className="text-sm text-text-muted">
            {isOwner
              ? 'Semua transaksi lintas kasir dan tanggal, cetak ulang struk, serta pembatalan transaksi.'
              : 'Menampilkan transaksi milik Anda hari ini untuk lihat detail dan cetak ulang struk.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {(searchInvoice ||
            startDate ||
            endDate ||
            paymentMethod !== 'ALL' ||
            statusFilter !== 'ALL' ||
            cashierId !== 'ALL') && (
            <button
              type="button"
              onClick={() => {
                setSearchInvoice('');
                setDebouncedSearch('');
                setStartDate('');
                setEndDate('');
                setPaymentMethod('ALL');
                setStatusFilter('ALL');
                setCashierId('ALL');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border-soft bg-card px-3 py-2 text-xs font-semibold text-text-muted hover:bg-subtle hover:text-text-primary"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Filter</span>
            </button>
          )}
          <button
            type="button"
            onClick={loadTransactions}
            disabled={loading}
            className="btn-secondary inline-flex items-center gap-2 px-3.5 py-2 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Muat Ulang</span>
          </button>
        </div>
      </div>

      {/* Bar Filter */}
      <div className="card-ranum flex flex-wrap items-end gap-2.5 p-3.5">
        <div className="min-w-[200px] flex-[1.5]">
          <label className="mb-1 block text-[11px] font-semibold text-text-muted">
            Cari No. Struk
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
            <input
              type="text"
              value={searchInvoice}
              onChange={(e) => setSearchInvoice(e.target.value)}
              placeholder="Contoh: INV-..."
              className="input-ranum w-full py-2 pl-9 pr-3 text-xs"
            />
          </div>
        </div>

        <div className="min-w-[135px] flex-1">
          <label className="mb-1 block text-[11px] font-semibold text-text-muted">
            Metode Bayar
          </label>
          <select
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod | 'ALL')}
            className="input-ranum w-full px-3 py-2 text-xs"
          >
            <option value="ALL">Semua Metode</option>
            <option value="CASH">Tunai</option>
            <option value="QRIS">QRIS</option>
            <option value="TRANSFER">Transfer Bank</option>
          </select>
        </div>

        <div className="min-w-[135px] flex-1">
          <label className="mb-1 block text-[11px] font-semibold text-text-muted">Status</label>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as TransactionStatus | 'ALL')}
            className="input-ranum w-full px-3 py-2 text-xs"
          >
            <option value="ALL">Semua Status</option>
            <option value="COMPLETED">Lunas</option>
            <option value="VOID">Dibatalkan</option>
          </select>
        </div>

        {isOwner && (
          <>
            <div className="min-w-[140px] flex-1">
              <label className="mb-1 block text-[11px] font-semibold text-text-muted">Kasir</label>
              <select
                value={cashierId}
                onChange={(e) => setCashierId(e.target.value)}
                className="input-ranum w-full px-3 py-2 text-xs"
              >
                <option value="ALL">Semua Kasir</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-[140px] flex-1">
              <label className="mb-1 block text-[11px] font-semibold text-text-muted">
                Dari Tanggal
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  const v = e.target.value;
                  setStartDate(v);
                  if (v && endDate && v > endDate) setEndDate(v);
                }}
                className="input-ranum w-full px-3 py-2 text-xs"
                aria-label="Tanggal mulai"
              />
            </div>
            <div className="min-w-[140px] flex-1">
              <label className="mb-1 block text-[11px] font-semibold text-text-muted">
                Sampai Tanggal
              </label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => {
                  const v = e.target.value;
                  setEndDate(v);
                  if (v && startDate && v < startDate) setStartDate(v);
                }}
                className="input-ranum w-full px-3 py-2 text-xs"
                aria-label="Tanggal akhir"
              />
            </div>
          </>
        )}
      </div>

      {/* Tabel Riwayat Transaksi */}
      <div className="card-ranum overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border-soft bg-subtle text-xs font-semibold text-text-muted">
                <th className="px-4 py-3">No. Struk</th>
                <th className="px-4 py-3">Waktu</th>
                <th className="px-4 py-3">Kasir</th>
                <th className="px-4 py-3">Metode</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-soft">
              {transactions.map((tx) => (
                <tr
                  key={tx.id}
                  className={`hover:bg-subtle/40 ${tx.status === 'VOID' ? 'opacity-65' : ''}`}
                >
                  <td className="whitespace-nowrap px-4 py-3">
                    <p className="font-bold text-brand-navy">{tx.invoice_number}</p>
                    <p className="text-[11px] text-text-muted">{tx.item_count} item</p>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-text-muted tabular-nums">
                    {formatDateTimeId(tx.created_at)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs font-medium text-text-primary">
                    {tx.cashier_name}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs">
                    <span className="rounded-full bg-subtle px-2.5 py-0.5 font-semibold text-brand-navy">
                      {PAYMENT_LABELS[tx.payment_method]}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-bold text-brand-navy tabular-nums">
                    {formatRupiah(tx.total_amount)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    {tx.status === 'COMPLETED' ? (
                      <span className="rounded-full bg-accent-teal/15 px-2.5 py-0.5 text-xs font-semibold text-accent-teal">
                        Lunas
                      </span>
                    ) : (
                      <div>
                        <span className="rounded-full bg-danger/15 px-2.5 py-0.5 text-xs font-semibold text-danger">
                          Dibatalkan
                        </span>
                        {tx.void_reason && (
                          <p className="mt-0.5 max-w-[180px] truncate text-[10px] text-text-muted" title={tx.void_reason}>
                            {tx.void_reason}
                          </p>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleOpenReceipt(tx.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-border-soft bg-card px-2.5 py-1.5 text-xs font-semibold text-brand-navy hover:bg-subtle"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        <span>Struk</span>
                      </button>

                      {isOwner && tx.status === 'COMPLETED' && (
                        <button
                          type="button"
                          onClick={() => setVoidTarget(tx)}
                          className="inline-flex items-center gap-1 rounded-lg border border-danger/30 bg-card px-2.5 py-1.5 text-xs font-semibold text-danger hover:bg-danger/10"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          <span>Batalkan</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {loading && transactions.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-sm text-text-muted">
                    Memuat riwayat transaksi...
                  </td>
                </tr>
              )}
              {!loading && transactions.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-sm text-text-muted">
                    Belum ada transaksi yang sesuai filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Preview & Cetak Ulang Struk */}
      <ReceiptPreviewModal
        transaction={previewTx}
        settings={settings}
        isReprint={true}
        onClose={() => setPreviewTx(null)}
      />

      {/* Modal Void (khusus OWNER) */}
      {isOwner && (
        <VoidModal
          transaction={voidTarget}
          onClose={() => setVoidTarget(null)}
          onConfirm={handleVoid}
        />
      )}
    </div>
  );
}
