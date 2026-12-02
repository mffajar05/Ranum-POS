import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Banknote,
  ChevronRight,
  FileSpreadsheet,
  Landmark,
  Package,
  Receipt,
  TrendingUp,
  Wallet
} from 'lucide-react';
import type { FinanceReport, UserPublic } from '@/types/pos';
import { formatRupiah } from '@/lib/format';
import { getPosApi, unwrapResult } from '@/lib/ipc';
import { useToastStore } from '@/store/useToastStore';
import { ExpenseTab } from '@/components/finance/ExpenseTab';

type PeriodPreset = 'TODAY' | 'WEEK' | 'MONTH' | 'LAST_30' | 'CUSTOM';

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
    const diff = day === 0 ? 6 : day - 1;
    startDate.setDate(startDate.getDate() - diff);
    return { start: toIsoDate(startDate), end };
  }
  if (preset === 'LAST_30') {
    const startDate = new Date(now);
    startDate.setDate(startDate.getDate() - 29);
    return { start: toIsoDate(startDate), end };
  }
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  return { start: toIsoDate(monthStart), end };
}

export function FinancePage() {
  const navigate = useNavigate();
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
  const [exporting, setExporting] = useState(false);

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

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const res = unwrapResult(
        await getPosApi().exportFinanceReportExcel({
          startDate,
          endDate,
          cashierId: cashierId === 'ALL' ? null : Number(cashierId)
        })
      );
      if (res) {
        showToast('Laporan Keuangan berhasil disimpan ke Excel (.xlsx).', 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan laporan Excel.', 'error');
    } finally {
      setExporting(false);
    }
  };

  const cashierTotals = report?.byCashier.reduce(
    (acc, c) => ({
      txCount: acc.txCount + c.txCount,
      cashTotal: acc.cashTotal + c.cashTotal,
      transferTotal: acc.transferTotal + c.transferTotal,
      grandTotal: acc.grandTotal + c.grandTotal
    }),
    { txCount: 0, cashTotal: 0, transferTotal: 0, grandTotal: 0 }
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-brand-navy">Keuangan</h2>
          <p className="text-sm text-text-muted">
            Ringkasan penjualan, pengeluaran toko, keuntungan bersih, dan nilai aset stok barang.
          </p>
        </div>

        {tab === 'report' && (
          <button
            type="button"
            disabled={exporting}
            onClick={handleExportExcel}
            className="btn-secondary inline-flex items-center gap-2 px-4 py-2 text-xs disabled:opacity-60"
          >
            <FileSpreadsheet className="h-4 w-4" />
            <span>{exporting ? 'Menyiapkan Excel...' : 'Ekspor Excel (.xlsx)'}</span>
          </button>
        )}
      </div>

      {/* 2 Tab Utama */}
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
                  { key: 'MONTH', label: 'Bulan Ini' },
                  { key: 'LAST_30', label: '30 Hari' }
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
                  if (val && endDate && val > endDate) setEndDate(val);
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
                  if (val && startDate && val < startDate) setStartDate(val);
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

          {report && (
            <>
              {/* 4 Kartu Ringkasan Utama untuk Keputusan Cepat */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {/* 1. Total Penjualan */}
                <div className="card-ranum p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-text-muted">Total Penjualan</span>
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-navy/10 text-brand-navy">
                      <Receipt className="h-4 w-4" />
                    </span>
                  </div>
                  <p className="mt-2 text-2xl font-extrabold text-brand-navy tabular-nums">
                    {formatRupiah(report.netSalesRevenue)}
                  </p>
                  <p className="mt-1.5 text-xs text-text-muted tabular-nums">
                    {report.transactionCount} transaksi • Modal terjual:{' '}
                    <strong className="text-text-primary">{formatRupiah(report.totalCogs)}</strong>
                  </p>
                  {report.ppobPrincipalVolume > 0 && (
                    <p className="mt-0.5 text-[11px] text-text-muted tabular-nums">
                      Tagihan titipan pelanggan: {formatRupiah(report.ppobPrincipalVolume)}
                    </p>
                  )}
                </div>

                {/* 2. Pengeluaran Toko */}
                <div className="card-ranum p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-text-muted">Pengeluaran Toko</span>
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-danger/10 text-danger">
                      <Wallet className="h-4 w-4" />
                    </span>
                  </div>
                  <p className="mt-2 text-2xl font-extrabold text-danger tabular-nums">
                    {formatRupiah(report.totalExpenses)}
                  </p>
                  <div className="mt-1.5 flex items-center justify-between gap-2 text-xs">
                    <span className="text-text-muted tabular-nums">
                      {report.operationalExpenseCount} catatan biaya rutin
                    </span>
                    <button
                      type="button"
                      onClick={() => setTab('expense')}
                      className="inline-flex items-center gap-0.5 font-semibold text-brand-orange hover:underline"
                    >
                      <span>Rincian</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* 3. Keuntungan Bersih */}
                <div
                  className={`card-ranum p-4 ${
                    report.netProfit > 0
                      ? 'border-accent-teal/40'
                      : report.netProfit < 0
                        ? 'border-danger/40'
                        : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-text-muted">Keuntungan Bersih</span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        report.netProfit > 0
                          ? 'bg-accent-teal/15 text-accent-teal'
                          : report.netProfit < 0
                            ? 'bg-danger/15 text-danger'
                            : 'bg-subtle text-text-muted'
                      }`}
                    >
                      {report.netProfit > 0
                        ? 'Untung'
                        : report.netProfit < 0
                          ? 'Rugi'
                          : report.transactionCount === 0 && report.totalExpenses === 0
                            ? 'Belum Ada Transaksi'
                            : 'Balik Modal'}
                    </span>
                  </div>
                  <p
                    className={`mt-2 text-2xl font-extrabold tabular-nums ${
                      report.netProfit > 0
                        ? 'text-accent-teal'
                        : report.netProfit < 0
                          ? 'text-danger'
                          : 'text-brand-navy'
                    }`}
                  >
                    {formatRupiah(report.netProfit)}
                  </p>
                  <p className="mt-1.5 text-xs text-text-muted">
                    Penjualan − Modal Terjual − Pengeluaran
                  </p>
                </div>

                {/* 4. Nilai Aset Stok (Barang di Toko) */}
                <div className="card-ranum p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-text-muted">Nilai Aset Stok</span>
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-teal/15 text-accent-teal">
                      <Package className="h-4 w-4" />
                    </span>
                  </div>
                  <p className="mt-2 text-2xl font-extrabold text-brand-navy tabular-nums">
                    {formatRupiah(report.inventoryAsset.totalValue)}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-xs">
                    <span className="text-text-muted tabular-nums">
                      {report.inventoryAsset.trackedProducts} barang aktif di toko
                    </span>
                    {report.inventoryAsset.lowStockCount > 0 ? (
                      <button
                        type="button"
                        onClick={() => navigate('/products')}
                        className="inline-flex items-center gap-1 rounded-full bg-brand-orange/15 px-2 py-0.5 text-[11px] font-bold text-brand-orange hover:bg-brand-orange/25"
                      >
                        <AlertTriangle className="h-3 w-3" />
                        <span>{report.inventoryAsset.lowStockCount} menipis</span>
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent-teal">
                        <TrendingUp className="h-3 w-3" />
                        <span>Stok aman</span>
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Blok 2: Uang Masuk & Setoran Kasir */}
              <div className="card-ranum p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-brand-navy">
                      Uang Masuk &amp; Setoran Kasir
                    </h3>
                    <p className="text-xs text-text-muted">
                      Cocokkan uang di laci kasir dan mutasi rekening bank pada periode ini.
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2.5">
                    <div className="flex items-center gap-2.5 rounded-xl border border-border-soft bg-subtle/60 px-3.5 py-2">
                      <Banknote className="h-4 w-4 text-accent-teal" />
                      <div className="text-xs">
                        <span className="text-text-muted">Tunai: </span>
                        <strong className="text-sm text-brand-navy tabular-nums">
                          {formatRupiah(report.paymentReceived.cash)}
                        </strong>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 rounded-xl border border-border-soft bg-subtle/60 px-3.5 py-2">
                      <Landmark className="h-4 w-4 text-brand-navy" />
                      <div className="text-xs">
                        <span className="text-text-muted">Transfer Bank: </span>
                        <strong className="text-sm text-brand-navy tabular-nums">
                          {formatRupiah(report.paymentReceived.transfer)}
                        </strong>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-border-soft bg-subtle font-semibold text-text-muted">
                        <th className="px-3.5 py-2.5">Nama Kasir</th>
                        <th className="px-3.5 py-2.5 text-right">Transaksi</th>
                        <th className="px-3.5 py-2.5 text-right">Tunai</th>
                        <th className="px-3.5 py-2.5 text-right">Transfer Bank</th>
                        <th className="px-3.5 py-2.5 text-right">Total Setoran</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-soft tabular-nums">
                      {report.byCashier.map((c) => (
                        <tr
                          key={`${c.userId ?? 'null'}-${c.cashierName}`}
                          className="hover:bg-subtle/40"
                        >
                          <td className="px-3.5 py-2.5 font-semibold text-text-primary">
                            {c.cashierName}
                          </td>
                          <td className="px-3.5 py-2.5 text-right text-text-muted">{c.txCount}</td>
                          <td className="px-3.5 py-2.5 text-right font-medium text-text-primary">
                            {formatRupiah(c.cashTotal)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-medium text-text-primary">
                            {formatRupiah(c.transferTotal)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-bold text-brand-navy">
                            {formatRupiah(c.grandTotal)}
                          </td>
                        </tr>
                      ))}
                      {report.byCashier.length > 1 && cashierTotals && (
                        <tr className="bg-subtle/70 font-bold">
                          <td className="px-3.5 py-2.5 text-brand-navy">Total Semua Kasir</td>
                          <td className="px-3.5 py-2.5 text-right">{cashierTotals.txCount}</td>
                          <td className="px-3.5 py-2.5 text-right">
                            {formatRupiah(cashierTotals.cashTotal)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right">
                            {formatRupiah(cashierTotals.transferTotal)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right text-brand-navy">
                            {formatRupiah(cashierTotals.grandTotal)}
                          </td>
                        </tr>
                      )}
                      {report.byCashier.length === 0 && (
                        <tr>
                          <td colSpan={5} className="px-3.5 py-6 text-center text-text-muted">
                            Belum ada transaksi penjualan pada periode ini.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Blok 3: Produk Terlaris & Penjualan per Kategori */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                {/* Kiri: Produk & Layanan Terlaris */}
                <div className="card-ranum p-5 lg:col-span-6">
                  <div className="mb-3">
                    <h3 className="text-base font-bold text-brand-navy">
                      10 Produk &amp; Layanan Terlaris
                    </h3>
                    <p className="text-xs text-text-muted">
                      Barang atau jasa yang paling sering dibeli pelanggan.
                    </p>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-border-soft bg-subtle font-semibold text-text-muted">
                          <th className="px-3 py-2.5">Nama Barang / Layanan</th>
                          <th className="px-3 py-2.5 text-right">Terjual</th>
                          <th className="px-3 py-2.5 text-right">Penjualan</th>
                          <th className="px-3 py-2.5 text-right">Untung</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-soft tabular-nums">
                        {report.topProducts.map((item, idx) => (
                          <tr
                            key={`${item.itemName}-${item.categoryName}`}
                            className="hover:bg-subtle/40"
                          >
                            <td className="px-3 py-2.5">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                                    idx === 0
                                      ? 'bg-brand-orange text-white'
                                      : idx < 3
                                        ? 'bg-brand-navy/15 text-brand-navy'
                                        : 'bg-subtle text-text-muted'
                                  }`}
                                >
                                  {idx + 1}
                                </span>
                                <div className="min-w-0">
                                  <p className="truncate font-semibold text-text-primary">
                                    {item.itemName}
                                  </p>
                                  <p className="text-[10px] text-text-muted">{item.categoryName}</p>
                                </div>
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-right font-semibold">{item.totalQty}</td>
                            <td className="px-3 py-2.5 text-right">
                              {formatRupiah(item.totalRevenue)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-bold text-accent-teal">
                              {formatRupiah(item.totalProfit)}
                            </td>
                          </tr>
                        ))}
                        {report.topProducts.length === 0 && (
                          <tr>
                            <td colSpan={4} className="px-3 py-6 text-center text-text-muted">
                              Belum ada penjualan pada periode ini.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Kanan: Penjualan per Kategori */}
                <div className="card-ranum p-5 lg:col-span-6">
                  <div className="mb-3">
                    <h3 className="text-base font-bold text-brand-navy">Penjualan per Kategori</h3>
                    <p className="text-xs text-text-muted">
                      Perbandingan hasil penjualan dan keuntungan tiap kategori toko.
                    </p>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-border-soft bg-subtle font-semibold text-text-muted">
                          <th className="px-3 py-2.5">Kategori</th>
                          <th className="px-3 py-2.5 text-right">Terjual</th>
                          <th className="px-3 py-2.5 text-right">Penjualan</th>
                          <th className="px-3 py-2.5 text-right">Untung</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-soft tabular-nums">
                        {report.byCategory.map((cat) => (
                          <tr key={cat.categoryName} className="hover:bg-subtle/40">
                            <td className="px-3 py-2.5 font-semibold text-text-primary">
                              {cat.categoryName}
                            </td>
                            <td className="px-3 py-2.5 text-right font-medium">{cat.itemCount}</td>
                            <td className="px-3 py-2.5 text-right">{formatRupiah(cat.revenue)}</td>
                            <td className="px-3 py-2.5 text-right font-bold text-accent-teal">
                              {formatRupiah(cat.profit)}
                            </td>
                          </tr>
                        ))}
                        {report.byCategory.length === 0 && (
                          <tr>
                            <td colSpan={4} className="px-3 py-6 text-center text-text-muted">
                              Belum ada penjualan pada periode ini.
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
