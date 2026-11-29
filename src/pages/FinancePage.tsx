import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Download,
  Info,
  TrendingUp,
  Wallet
} from 'lucide-react';
import type { FinanceReport, UserPublic } from '@/types/pos';
import { formatRupiah } from '@/lib/format';
import { getPosApi, unwrapResult } from '@/lib/ipc';
import { useToastStore } from '@/store/useToastStore';
import { ExpenseTab } from '@/components/finance/ExpenseTab';

type PeriodPreset = 'TODAY' | 'WEEK' | 'MONTH' | 'CUSTOM';

function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function getPresetRange(preset: Exclude<PeriodPreset, 'CUSTOM'>): { start: string; end: string } {
  const now = new Date();
  const end = toIsoDate(now);
  if (preset === 'TODAY') {
    return { start: end, end };
  }
  if (preset === 'WEEK') {
    const startDate = new Date(now);
    const day = startDate.getDay();
    const diff = day === 0 ? 6 : day - 1; // Mulai Senin
    startDate.setDate(startDate.getDate() - diff);
    return { start: toIsoDate(startDate), end };
  }
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  return { start: toIsoDate(monthStart), end };
}

export function FinancePage() {
  const showToast = useToastStore((s) => s.showToast);

  const [tab, setTab] = useState<'report' | 'expense'>('report');
  const [preset, setPreset] = useState<PeriodPreset>('TODAY');
  const todayRange = getPresetRange('TODAY');
  const [startDate, setStartDate] = useState(todayRange.start);
  const [endDate, setEndDate] = useState(todayRange.end);
  const [cashierId, setCashierId] = useState<string>('ALL');

  const [users, setUsers] = useState<UserPublic[]>([]);
  const [report, setReport] = useState<FinanceReport | null>(null);
  const [loading, setLoading] = useState(false);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const data = unwrapResult(
        await getPosApi().getFinanceReport({
          startDate,
          endDate,
          cashierId: cashierId === 'ALL' ? null : Number(cashierId)
        })
      );
      setReport(data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat laporan keuangan.', 'error');
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, cashierId, showToast]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  useEffect(() => {
    void getPosApi()
      .listUsers()
      .then((res) => setUsers(unwrapResult(res)))
      .catch(() => undefined);
  }, []);

  const handleSelectPreset = (next: Exclude<PeriodPreset, 'CUSTOM'>) => {
    setPreset(next);
    const range = getPresetRange(next);
    setStartDate(range.start);
    setEndDate(range.end);
  };

  const handleExportCsv = async () => {
    try {
      const res = unwrapResult(
        await getPosApi().exportFinanceReportCsv({
          startDate,
          endDate,
          cashierId: cashierId === 'ALL' ? null : Number(cashierId)
        })
      );
      if (res) {
        showToast('Laporan Keuangan berhasil diekspor ke CSV.', 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengekspor laporan.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-brand-navy">Keuangan</h2>
          <p className="text-sm text-text-muted">
            Pantau omzet bersih, HPP, pengeluaran operasional, arus kas, setoran kasir, dan laba bersih riil.
          </p>
        </div>

        {tab === 'report' && (
          <button
            type="button"
            onClick={handleExportCsv}
            className="btn-secondary inline-flex items-center gap-2 px-4 py-2 text-xs"
          >
            <Download className="h-4 w-4" />
            <span>Ekspor Laporan Keuangan (CSV)</span>
          </button>
        )}
      </div>

      {/* 2 Tab Bersih sesuai PRD */}
      <div className="flex gap-2 border-b border-border-soft pb-3">
        <button
          type="button"
          onClick={() => setTab('report')}
          className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
            tab === 'report'
              ? 'bg-brand-orange text-white'
              : 'bg-subtle text-text-primary hover:bg-border-soft/70'
          }`}
        >
          Laporan Keuangan
        </button>
        <button
          type="button"
          onClick={() => setTab('expense')}
          className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
            tab === 'expense'
              ? 'bg-brand-orange text-white'
              : 'bg-subtle text-text-primary hover:bg-border-soft/70'
          }`}
        >
          Pengeluaran Toko
        </button>
      </div>

      {tab === 'report' ? (
        <div className="space-y-5">
          {/* Bar Filter Periode & Kasir */}
          <div className="card-ranum flex flex-wrap items-center justify-between gap-3 p-3.5">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { key: 'TODAY', label: 'Hari Ini' },
                  { key: 'WEEK', label: 'Minggu Ini' },
                  { key: 'MONTH', label: 'Bulan Ini' }
                ] as const
              ).map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => handleSelectPreset(p.key)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                    preset === p.key
                      ? 'bg-brand-orange text-white'
                      : 'bg-subtle text-text-primary hover:bg-border-soft/70'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  const val = e.target.value;
                  setPreset('CUSTOM');
                  setStartDate(val);
                  if (val && endDate && val > endDate) {
                    setEndDate(val);
                  }
                }}
                className="input-ranum px-2.5 py-1.5 text-xs"
                aria-label="Tanggal mulai"
              />
              <span className="text-xs text-text-muted">s/d</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => {
                  const val = e.target.value;
                  setPreset('CUSTOM');
                  setEndDate(val);
                  if (val && startDate && val < startDate) {
                    setStartDate(val);
                  }
                }}
                className="input-ranum px-2.5 py-1.5 text-xs"
                aria-label="Tanggal akhir"
              />
              <select
                value={cashierId}
                onChange={(e) => setCashierId(e.target.value)}
                className="input-ranum px-3 py-1.5 text-xs"
              >
                <option value="ALL">Semua Kasir</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {cashierId !== 'ALL' && (
            <div className="flex items-center gap-2 rounded-xl border border-brand-navy/20 bg-card px-4 py-2.5 text-xs text-text-muted">
              <Info className="h-4 w-4 shrink-0 text-brand-navy" />
              <span>
                Filter <strong>Per Kasir</strong> memfilter omzet &amp; setoran kasir terpilih;
                total <strong>Pengeluaran Operasional</strong> tetap mencerminkan seluruh biaya toko
                pada periode ini.
              </span>
            </div>
          )}

          {report && (
            <>
              {/* 4 Kartu KPI Keuangan */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <div className="card-ranum p-4">
                  <div className="flex items-center justify-between text-xs text-text-muted">
                    <span>Pendapatan Penjualan Bersih</span>
                    <ArrowUpRight className="h-4 w-4 text-accent-teal" />
                  </div>
                  <p className="mt-2 text-2xl font-extrabold text-brand-navy tabular-nums">
                    {formatRupiah(report.netSalesRevenue)}
                  </p>
                  <p className="mt-1 text-[11px] text-text-muted tabular-nums">
                    {report.transactionCount} transaksi • Pokok PPOB:{' '}
                    {formatRupiah(report.ppobPrincipalVolume)}
                  </p>
                </div>

                <div className="card-ranum p-4">
                  <div className="flex items-center justify-between text-xs text-text-muted">
                    <span>Total Pengeluaran Operasional</span>
                    <ArrowDownRight className="h-4 w-4 text-danger" />
                  </div>
                  <p className="mt-2 text-2xl font-extrabold text-danger tabular-nums">
                    {formatRupiah(report.totalExpenses)}
                  </p>
                  <p className="mt-1 text-[11px] text-text-muted tabular-nums">
                    {report.stockPurchaseTotal > 0
                      ? `Di luar Belanja Stok ${formatRupiah(report.stockPurchaseTotal)} (Arus Kas)`
                      : 'Beban operasional murni periode ini'}
                  </p>
                </div>

                <div className="card-ranum p-4">
                  <div className="flex items-center justify-between text-xs text-text-muted">
                    <span>Laba Bersih Riil</span>
                    <TrendingUp className="h-4 w-4 text-accent-teal" />
                  </div>
                  <p
                    className={`mt-2 text-2xl font-extrabold tabular-nums ${
                      report.netProfit >= 0 ? 'text-accent-teal' : 'text-danger'
                    }`}
                  >
                    {formatRupiah(report.netProfit)}
                  </p>
                  <p className="mt-1 text-[11px] text-text-muted tabular-nums">
                    Laba Kotor {formatRupiah(report.grossProfit)} − Pengeluaran
                  </p>
                </div>

                <div className="card-ranum p-4">
                  <div className="flex items-center justify-between text-xs text-text-muted">
                    <span>Arus Kas Bersih</span>
                    <Wallet className="h-4 w-4 text-brand-navy" />
                  </div>
                  <p className="mt-2 text-2xl font-extrabold text-brand-navy tabular-nums">
                    {formatRupiah(report.cashFlow.netTotal)}
                  </p>
                  <p className="mt-1 text-[11px] text-text-muted tabular-nums">
                    Tunai {formatRupiah(report.cashFlow.netCash)} • QRIS/Trf{' '}
                    {formatRupiah(report.cashFlow.netNonCash)}
                  </p>
                </div>
              </div>

              {/* Laba Rugi & Arus Kas */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                <div className="card-ranum p-5 lg:col-span-6">
                  <h3 className="mb-3 text-base font-bold text-brand-navy">
                    Ringkasan Laba Rugi Sederhana
                  </h3>
                  <div className="divide-y divide-border-soft text-sm">
                    <div className="flex justify-between py-2">
                      <span className="text-text-muted">Pendapatan Penjualan Barang &amp; Jasa</span>
                      <span className="font-semibold tabular-nums">
                        {formatRupiah(report.regularSalesRevenue)}
                      </span>
                    </div>
                    <div className="flex justify-between py-2">
                      <span className="text-text-muted">Pendapatan Jasa / Admin PPOB</span>
                      <span className="font-semibold tabular-nums">
                        {formatRupiah(report.ppobAdminRevenue)}
                      </span>
                    </div>
                    {report.totalDiscount > 0 && (
                      <div className="flex justify-between py-2">
                        <span className="text-text-muted">Diskon Transaksi</span>
                        <span className="font-semibold text-danger tabular-nums">
                          -{formatRupiah(report.totalDiscount)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between py-2">
                      <span className="text-text-muted">Harga Pokok Penjualan (Modal Terjual)</span>
                      <span className="font-semibold text-danger tabular-nums">
                        -{formatRupiah(report.totalCogs)}
                      </span>
                    </div>
                    <div className="flex justify-between bg-subtle/50 px-2 py-2.5 font-bold">
                      <span>Laba Kotor</span>
                      <span className="text-brand-navy tabular-nums">
                        {formatRupiah(report.grossProfit)}
                      </span>
                    </div>
                    <div className="flex justify-between py-2">
                      <span className="text-text-muted">Biaya Operasional Toko</span>
                      <span className="font-semibold text-danger tabular-nums">
                        -{formatRupiah(report.totalExpenses)}
                      </span>
                    </div>
                    <div className="flex justify-between bg-canvas px-2 py-3 text-base font-extrabold">
                      <span className="text-brand-navy">Laba Bersih Riil</span>
                      <span
                        className={`tabular-nums ${
                          report.netProfit >= 0 ? 'text-accent-teal' : 'text-danger'
                        }`}
                      >
                        {formatRupiah(report.netProfit)}
                      </span>
                    </div>
                    {report.stockPurchaseTotal > 0 && (
                      <div className="flex items-center justify-between gap-2 pt-2.5 text-xs text-text-muted">
                        <span>
                          Info: Belanja / Kulakan Stok (Aset Persediaan • masuk Arus Kas)
                        </span>
                        <span className="font-semibold text-brand-navy tabular-nums">
                          {formatRupiah(report.stockPurchaseTotal)}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="card-ranum p-5 lg:col-span-6">
                  <h3 className="mb-3 text-base font-bold text-brand-navy">
                    Rincian Arus Kas per Metode Bayar
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-border-soft bg-subtle text-text-muted">
                          <th className="px-3 py-2">Metode</th>
                          <th className="px-3 py-2 text-right">Uang Masuk</th>
                          <th className="px-3 py-2 text-right">Pengeluaran</th>
                          <th className="px-3 py-2 text-right">Saldo Bersih</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-soft tabular-nums">
                        <tr>
                          <td className="px-3 py-2.5 font-semibold">Tunai</td>
                          <td className="px-3 py-2.5 text-right text-accent-teal">
                            {formatRupiah(report.cashFlow.inCash)}
                          </td>
                          <td className="px-3 py-2.5 text-right text-danger">
                            {formatRupiah(report.cashFlow.outCash)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-bold text-brand-navy">
                            {formatRupiah(report.cashFlow.netCash)}
                          </td>
                        </tr>
                        <tr>
                          <td className="px-3 py-2.5 font-semibold">QRIS</td>
                          <td className="px-3 py-2.5 text-right text-accent-teal">
                            {formatRupiah(report.cashFlow.inQris)}
                          </td>
                          <td className="px-3 py-2.5 text-right text-text-muted">Rp0</td>
                          <td className="px-3 py-2.5 text-right font-bold text-brand-navy">
                            {formatRupiah(report.cashFlow.inQris)}
                          </td>
                        </tr>
                        <tr>
                          <td className="px-3 py-2.5 font-semibold">Transfer Bank</td>
                          <td className="px-3 py-2.5 text-right text-accent-teal">
                            {formatRupiah(report.cashFlow.inTransfer)}
                          </td>
                          <td className="px-3 py-2.5 text-right text-danger">
                            {formatRupiah(report.cashFlow.outTransfer)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-bold text-brand-navy">
                            {formatRupiah(report.cashFlow.inTransfer - report.cashFlow.outTransfer)}
                          </td>
                        </tr>
                        <tr className="bg-subtle/60 font-bold">
                          <td className="px-3 py-2.5">Total</td>
                          <td className="px-3 py-2.5 text-right text-accent-teal">
                            {formatRupiah(report.cashFlow.totalIn)}
                          </td>
                          <td className="px-3 py-2.5 text-right text-danger">
                            {formatRupiah(report.cashFlow.totalOut)}
                          </td>
                          <td className="px-3 py-2.5 text-right text-brand-navy">
                            {formatRupiah(report.cashFlow.netTotal)}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  <h4 className="mb-2 mt-5 text-sm font-bold text-brand-navy">Setoran per Kasir</h4>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-border-soft bg-subtle text-text-muted">
                          <th className="px-2.5 py-2">Kasir</th>
                          <th className="px-2.5 py-2 text-right">Transaksi</th>
                          <th className="px-2.5 py-2 text-right">Tunai</th>
                          <th className="px-2.5 py-2 text-right">QRIS / Transfer</th>
                          <th className="px-2.5 py-2 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-soft tabular-nums">
                        {report.byCashier.map((c) => (
                          <tr key={`${c.userId ?? 'null'}-${c.cashierName}`}>
                            <td className="px-2.5 py-2 font-semibold">{c.cashierName}</td>
                            <td className="px-2.5 py-2 text-right">{c.txCount}</td>
                            <td className="px-2.5 py-2 text-right">{formatRupiah(c.cashTotal)}</td>
                            <td className="px-2.5 py-2 text-right">
                              {formatRupiah(c.qrisTotal + c.transferTotal)}
                            </td>
                            <td className="px-2.5 py-2 text-right font-bold text-brand-navy">
                              {formatRupiah(c.grandTotal)}
                            </td>
                          </tr>
                        ))}
                        {report.byCashier.length === 0 && (
                          <tr>
                            <td colSpan={5} className="px-3 py-4 text-center text-text-muted">
                              Belum ada transaksi pada periode ini.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Ringkasan per Kategori & Top 10 Terlaris */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                <div className="card-ranum p-5 lg:col-span-6">
                  <h3 className="mb-3 text-base font-bold text-brand-navy">Ringkasan per Kategori</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-border-soft bg-subtle text-text-muted">
                          <th className="px-3 py-2">Kategori</th>
                          <th className="px-3 py-2 text-right">Jumlah</th>
                          <th className="px-3 py-2 text-right">Pendapatan</th>
                          <th className="px-3 py-2 text-right">Laba</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-soft tabular-nums">
                        {report.byCategory.map((cat) => (
                          <tr key={cat.categoryName}>
                            <td className="px-3 py-2 font-semibold">{cat.categoryName}</td>
                            <td className="px-3 py-2 text-right">{cat.itemCount}</td>
                            <td className="px-3 py-2 text-right">{formatRupiah(cat.revenue)}</td>
                            <td className="px-3 py-2 text-right font-bold text-accent-teal">
                              {formatRupiah(cat.profit)}
                            </td>
                          </tr>
                        ))}
                        {report.byCategory.length === 0 && (
                          <tr>
                            <td colSpan={4} className="px-3 py-4 text-center text-text-muted">
                              Belum ada data penjualan.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="card-ranum p-5 lg:col-span-6">
                  <h3 className="mb-3 text-base font-bold text-brand-navy">
                    10 Produk / Jasa Terlaris
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-border-soft bg-subtle text-text-muted">
                          <th className="px-3 py-2">Item</th>
                          <th className="px-3 py-2 text-right">Jumlah</th>
                          <th className="px-3 py-2 text-right">Pendapatan</th>
                          <th className="px-3 py-2 text-right">Laba</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-soft tabular-nums">
                        {report.topProducts.map((item) => (
                          <tr key={`${item.itemName}-${item.categoryName}`}>
                            <td className="px-3 py-2">
                              <p className="font-semibold text-text-primary">{item.itemName}</p>
                              <p className="text-[10px] text-text-muted">{item.categoryName}</p>
                            </td>
                            <td className="px-3 py-2 text-right font-semibold">{item.totalQty}</td>
                            <td className="px-3 py-2 text-right">{formatRupiah(item.totalRevenue)}</td>
                            <td className="px-3 py-2 text-right font-bold text-accent-teal">
                              {formatRupiah(item.totalProfit)}
                            </td>
                          </tr>
                        ))}
                        {report.topProducts.length === 0 && (
                          <tr>
                            <td colSpan={4} className="px-3 py-4 text-center text-text-muted">
                              Belum ada data penjualan.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </>
          )}

          {loading && !report && (
            <div className="card-ranum p-8 text-center text-sm text-text-muted">
              Memuat laporan keuangan...
            </div>
          )}
        </div>
      ) : (
        <ExpenseTab onExpenseChanged={loadReport} />
      )}
    </div>
  );
}
