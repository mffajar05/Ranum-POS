import ExcelJS from 'exceljs';
import type {
  ActivityLog,
  FinanceExportBundle,
  StockDirection,
  StockLogItem,
  StockReason,
  StoreSettings
} from '../../src/types/pos';

const COLORS = {
  navy: 'FF294889',
  navyDark: 'FF1C3466',
  orange: 'FFF87020',
  teal: 'FF2F6D72',
  tealBg: 'FFE6F4F1',
  red: 'FFDC2626',
  redBg: 'FFFEE2E2',
  cream: 'FFFEF6EB',
  subtle: 'FFF8F0E5',
  zebra: 'FFFAF7F2',
  border: 'FFD9CBB8',
  textDark: 'FF1E293B',
  textMuted: 'FF64748B',
  white: 'FFFFFFFF'
};

const FMT_RUPIAH = '"Rp"#,##0;-"Rp"#,##0;"Rp"0';
const FMT_INT = '#,##0';

const MONTHS_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des'
];

const DIRECTION_LABELS: Record<StockDirection, string> = {
  IN: 'Stok Masuk',
  OUT: 'Stok Keluar',
  ADJUST: 'Penyesuaian'
};

const STOCK_REASON_LABELS: Record<StockReason, string> = {
  SALE: 'Terjual di Kasir',
  VOID_RETURN: 'Kembali dari Transaksi Batal',
  RESTOCK: 'Tambah Stok Masuk',
  INTERNAL_USE: 'Dipakai Sendiri',
  DAMAGED_LOST: 'Barang Rusak / Hilang',
  ADJUSTMENT: 'Penyesuaian Stok'
};

function formatDateIdShort(isoDate: string): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return isoDate;
  const monthIdx = Number(m[2]) - 1;
  return `${Number(m[3])} ${MONTHS_ID[monthIdx] ?? m[2]} ${m[1]}`;
}

function formatDateTimeIdShort(dt: string): string {
  const m = dt.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}:\d{2}))?/);
  if (!m) return dt;
  const monthIdx = Number(m[2]) - 1;
  const datePart = `${Number(m[3])} ${MONTHS_ID[monthIdx] ?? m[2]} ${m[1]}`;
  return m[4] ? `${datePart} ${m[4]}` : datePart;
}

function formatNowTimestamp(): string {
  const now = new Date();
  const dd = now.getDate();
  const mon = MONTHS_ID[now.getMonth()];
  const yyyy = now.getFullYear();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${dd} ${mon} ${yyyy} ${hh}:${mm}`;
}

function formatPaymentMethod(method: string): string {
  return method === 'CASH' ? 'Tunai' : 'Transfer Bank';
}

function formatRoleId(role: string): string {
  if (role === 'OWNER') return 'Pemilik';
  if (role === 'CASHIER') return 'Kasir';
  return 'Sistem';
}

function thinBorder(): Partial<ExcelJS.Borders> {
  return {
    top: { style: 'thin', color: { argb: COLORS.border } },
    bottom: { style: 'thin', color: { argb: COLORS.border } },
    left: { style: 'thin', color: { argb: COLORS.border } },
    right: { style: 'thin', color: { argb: COLORS.border } }
  };
}

function applyRowStyle(
  row: ExcelJS.Row,
  colCount: number,
  options?: {
    fillArgb?: string;
    fontColorArgb?: string;
    bold?: boolean;
    italic?: boolean;
    fontSize?: number;
    border?: boolean;
    height?: number;
  }
): void {
  if (options?.height) {
    row.height = options.height;
  }
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.font = {
      name: 'Calibri',
      size: options?.fontSize ?? 10,
      bold: options?.bold ?? false,
      italic: options?.italic ?? false,
      color: { argb: options?.fontColorArgb ?? COLORS.textDark }
    };
    if (options?.fillArgb) {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: options.fillArgb }
      };
    }
    if (options?.border !== false) {
      cell.border = thinBorder();
    }
    cell.alignment = {
      ...(cell.alignment ?? {}),
      vertical: 'middle'
    };
  }
}

function addBannerHeader(
  sheet: ExcelJS.Worksheet,
  storeSettings: StoreSettings,
  title: string,
  metaLines: string[],
  colCount: number
): number {
  const storeName = storeSettings.store_name?.trim() || 'Ranum Pos';
  const contactParts = [storeSettings.store_address?.trim(), storeSettings.store_phone?.trim()]
    .filter(Boolean)
    .join(' • ');

  const r1 = sheet.addRow([storeName.toUpperCase()]);
  sheet.mergeCells(r1.number, 1, r1.number, colCount);
  r1.height = 26;
  const c1 = r1.getCell(1);
  c1.font = { name: 'Calibri', size: 15, bold: true, color: { argb: COLORS.white } };
  c1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.navy } };
  c1.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };

  const r2 = sheet.addRow([contactParts ? `${title} — ${contactParts}` : title]);
  sheet.mergeCells(r2.number, 1, r2.number, colCount);
  r2.height = 20;
  const c2 = r2.getCell(1);
  c2.font = { name: 'Calibri', size: 11, bold: true, color: { argb: COLORS.white } };
  c2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.navyDark } };
  c2.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };

  for (const line of metaLines) {
    const rm = sheet.addRow([line]);
    sheet.mergeCells(rm.number, 1, rm.number, colCount);
    rm.height = 18;
    const cm = rm.getCell(1);
    cm.font = { name: 'Calibri', size: 9.5, italic: true, color: { argb: COLORS.textMuted } };
    cm.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.cream } };
    cm.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  }

  const spacer = sheet.addRow([]);
  spacer.height = 8;
  return spacer.number;
}

function addSectionTitle(sheet: ExcelJS.Worksheet, title: string, colCount: number): ExcelJS.Row {
  const row = sheet.addRow([title]);
  sheet.mergeCells(row.number, 1, row.number, colCount);
  row.height = 22;
  const cell = row.getCell(1);
  cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: COLORS.navy } };
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.subtle } };
  cell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  cell.border = {
    top: { style: 'medium', color: { argb: COLORS.navy } },
    bottom: { style: 'thin', color: { argb: COLORS.border } },
    left: { style: 'thin', color: { argb: COLORS.border } },
    right: { style: 'thin', color: { argb: COLORS.border } }
  };
  return row;
}

function addTableHeader(
  sheet: ExcelJS.Worksheet,
  headers: string[],
  alignments?: Array<'left' | 'right' | 'center'>
): ExcelJS.Row {
  const row = sheet.addRow(headers);
  row.height = 23;
  headers.forEach((_, idx) => {
    const cell = row.getCell(idx + 1);
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: COLORS.white } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.navy } };
    cell.alignment = {
      horizontal: alignments?.[idx] ?? 'left',
      vertical: 'middle',
      wrapText: true
    };
    cell.border = thinBorder();
  });
  return row;
}

function configurePrintSetup(
  sheet: ExcelJS.Worksheet,
  orientation: 'portrait' | 'landscape'
): void {
  sheet.pageSetup = {
    paperSize: 9, // A4
    orientation,
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: {
      left: 0.4,
      right: 0.4,
      top: 0.5,
      bottom: 0.5,
      header: 0.25,
      footer: 0.25
    }
  };
  sheet.views = sheet.views?.length ? sheet.views : [{ showGridLines: true }];
}

/**
 * Membangun Workbook Excel (.xlsx) Laporan Keuangan yang ringkas, rapi & mudah dipahami (3 Sheet):
 * 1. Ringkasan Toko (Penjualan, Pengeluaran, Keuntungan Bersih, Aset Stok, Setoran Kasir, Kategori & Terlaris)
 * 2. Daftar Transaksi
 * 3. Daftar Pengeluaran
 */
export async function buildFinanceReportWorkbook(bundle: FinanceExportBundle): Promise<Buffer> {
  const { report, transactions, expenses, storeSettings, cashierFilterLabel } = bundle;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Ranum Pos';
  wb.created = new Date();

  const periodLabel = `${formatDateIdShort(report.startDate)} s/d ${formatDateIdShort(report.endDate)}`;
  const metaLines = [
    `Periode: ${periodLabel}   |   Kasir: ${cashierFilterLabel}   |   Dibuat: ${formatNowTimestamp()}`
  ];

  // =========================================================================
  // SHEET 1: RINGKASAN TOKO
  // =========================================================================
  const s1 = wb.addWorksheet('Ringkasan Toko', { properties: { tabColor: { argb: COLORS.navy } } });
  s1.columns = [
    { width: 36 },
    { width: 16 },
    { width: 20 },
    { width: 20 },
    { width: 24 }
  ];
  addBannerHeader(s1, storeSettings, 'LAPORAN KEUANGAN TOKO', metaLines, 5);

  // --- Bagian A: Ringkasan Utama ---
  addSectionTitle(s1, 'A. RINGKASAN KEUANGAN TOKO', 5);
  const sumHeader = addTableHeader(
    s1,
    ['Keterangan', 'Jumlah (Rp)', 'Penjelasan Singkat', '', ''],
    ['left', 'right', 'left', 'left', 'left']
  );
  s1.mergeCells(sumHeader.number, 3, sumHeader.number, 5);

  const summaryRows: Array<{
    label: string;
    value: number;
    note: string;
    color?: string;
    bg?: string;
    bold?: boolean;
  }> = [
    {
      label: 'Total Penjualan',
      value: report.netSalesRevenue,
      note: `${report.transactionCount} transaksi selesai`,
      color: COLORS.navy,
      bold: true
    },
    {
      label: 'Modal Barang Terjual',
      value: -report.totalCogs,
      note: 'Harga beli dari barang yang sudah terjual',
      color: COLORS.red
    },
    {
      label: 'Pengeluaran Toko',
      value: -report.totalExpenses,
      note: `${report.operationalExpenseCount} catatan biaya rutin toko`,
      color: COLORS.red
    },
    {
      label: 'KEUNTUNGAN BERSIH',
      value: report.netProfit,
      note:
        report.netProfit > 0
          ? 'UNTUNG (Total Penjualan − Modal Terjual − Pengeluaran)'
          : report.netProfit < 0
            ? 'RUGI (Pengeluaran melebihi hasil penjualan)'
            : report.transactionCount === 0 && report.totalExpenses === 0
              ? 'Belum ada transaksi pada periode ini'
              : 'BALIK MODAL (Penjualan sama dengan modal & pengeluaran)',
      color:
        report.netProfit > 0
          ? COLORS.teal
          : report.netProfit < 0
            ? COLORS.red
            : COLORS.navy,
      bg:
        report.netProfit > 0
          ? COLORS.tealBg
          : report.netProfit < 0
            ? COLORS.redBg
            : COLORS.subtle,
      bold: true
    },
    {
      label: 'Nilai Aset Stok Saat Ini',
      value: report.inventoryAsset.totalValue,
      note: `${report.inventoryAsset.trackedProducts} barang aktif di toko (${
        report.inventoryAsset.lowStockCount > 0
          ? `${report.inventoryAsset.lowStockCount} barang stok menipis`
          : 'stok aman'
      }) — merupakan aset barang, bukan pengeluaran`,
      color: COLORS.navy,
      bg: COLORS.cream,
      bold: true
    }
  ];

  if (report.ppobPrincipalVolume > 0) {
    summaryRows.push({
      label: 'Pokok Transaksi Titipan (Historis)',
      value: report.ppobPrincipalVolume,
      note: 'Uang titipan pelanggan di luar penjualan toko',
      color: COLORS.textMuted
    });
  }

  for (const rowDef of summaryRows) {
    const r = s1.addRow([rowDef.label, rowDef.value, rowDef.note, '', '']);
    s1.mergeCells(r.number, 3, r.number, 5);
    applyRowStyle(r, 5, { fillArgb: rowDef.bg, bold: rowDef.bold, height: 21 });
    r.getCell(2).numFmt = FMT_RUPIAH;
    r.getCell(2).alignment = { horizontal: 'right', vertical: 'middle' };
    if (rowDef.color) {
      r.getCell(2).font = {
        name: 'Calibri',
        size: 10.5,
        bold: true,
        color: { argb: rowDef.color }
      };
    }
    r.getCell(3).font = { name: 'Calibri', size: 9.5, color: { argb: COLORS.textMuted } };
  }

  s1.addRow([]).height = 10;

  // --- Bagian B: Uang Masuk & Setoran Kasir ---
  addSectionTitle(s1, 'B. UANG MASUK & SETORAN KASIR', 5);
  addTableHeader(
    s1,
    ['Nama Kasir', 'Transaksi', 'Diterima Tunai (Rp)', 'Transfer Bank (Rp)', 'Total Setoran (Rp)'],
    ['left', 'right', 'right', 'right', 'right']
  );

  if (report.byCashier.length === 0) {
    const emptyRow = s1.addRow(['Belum ada transaksi penjualan pada periode ini.', '', '', '', '']);
    s1.mergeCells(emptyRow.number, 1, emptyRow.number, 5);
    applyRowStyle(emptyRow, 5, { italic: true, fontColorArgb: COLORS.textMuted, height: 20 });
  } else {
    const startRow = s1.lastRow!.number + 1;
    report.byCashier.forEach((c, idx) => {
      const r = s1.addRow([c.cashierName, c.txCount, c.cashTotal, c.transferTotal, c.grandTotal]);
      applyRowStyle(r, 5, { fillArgb: idx % 2 === 1 ? COLORS.zebra : undefined, height: 20 });
      r.getCell(2).numFmt = FMT_INT;
      r.getCell(2).alignment = { horizontal: 'right', vertical: 'middle' };
      for (const colIdx of [3, 4, 5]) {
        r.getCell(colIdx).numFmt = FMT_RUPIAH;
        r.getCell(colIdx).alignment = { horizontal: 'right', vertical: 'middle' };
      }
      r.getCell(5).font = { name: 'Calibri', size: 10, bold: true, color: { argb: COLORS.navy } };
    });
    const endRow = s1.lastRow!.number;
    const totalRow = s1.addRow([
      'TOTAL UANG MASUK',
      { formula: `SUM(B${startRow}:B${endRow})` },
      { formula: `SUM(C${startRow}:C${endRow})` },
      { formula: `SUM(D${startRow}:D${endRow})` },
      { formula: `SUM(E${startRow}:E${endRow})` }
    ]);
    applyRowStyle(totalRow, 5, { bold: true, fillArgb: COLORS.subtle, height: 21 });
    totalRow.getCell(2).numFmt = FMT_INT;
    totalRow.getCell(2).alignment = { horizontal: 'right', vertical: 'middle' };
    for (const colIdx of [3, 4, 5]) {
      totalRow.getCell(colIdx).numFmt = FMT_RUPIAH;
      totalRow.getCell(colIdx).alignment = { horizontal: 'right', vertical: 'middle' };
    }
  }

  s1.addRow([]).height = 10;

  // --- Bagian C: Penjualan per Kategori ---
  addSectionTitle(s1, 'C. PENJUALAN PER KATEGORI', 5);
  addTableHeader(
    s1,
    ['Kategori', 'Terjual', 'Penjualan (Rp)', 'Modal Terjual (Rp)', 'Untung (Rp)'],
    ['left', 'right', 'right', 'right', 'right']
  );

  if (report.byCategory.length === 0) {
    const empty = s1.addRow(['Belum ada penjualan pada periode ini.', '', '', '', '']);
    s1.mergeCells(empty.number, 1, empty.number, 5);
    applyRowStyle(empty, 5, { italic: true, fontColorArgb: COLORS.textMuted, height: 20 });
  } else {
    const startRow = s1.lastRow!.number + 1;
    report.byCategory.forEach((cat, idx) => {
      const r = s1.addRow([cat.categoryName, cat.itemCount, cat.revenue, cat.cost, cat.profit]);
      applyRowStyle(r, 5, { fillArgb: idx % 2 === 1 ? COLORS.zebra : undefined, height: 20 });
      r.getCell(2).numFmt = FMT_INT;
      r.getCell(2).alignment = { horizontal: 'right', vertical: 'middle' };
      for (const colIdx of [3, 4, 5]) {
        r.getCell(colIdx).numFmt = FMT_RUPIAH;
        r.getCell(colIdx).alignment = { horizontal: 'right', vertical: 'middle' };
      }
      r.getCell(5).font = { name: 'Calibri', size: 10, bold: true, color: { argb: COLORS.teal } };
    });
    const endRow = s1.lastRow!.number;
    const tot = s1.addRow([
      'TOTAL KATEGORI',
      { formula: `SUM(B${startRow}:B${endRow})` },
      { formula: `SUM(C${startRow}:C${endRow})` },
      { formula: `SUM(D${startRow}:D${endRow})` },
      { formula: `SUM(E${startRow}:E${endRow})` }
    ]);
    applyRowStyle(tot, 5, { bold: true, fillArgb: COLORS.subtle, height: 21 });
    tot.getCell(2).numFmt = FMT_INT;
    tot.getCell(2).alignment = { horizontal: 'right', vertical: 'middle' };
    for (const colIdx of [3, 4, 5]) {
      tot.getCell(colIdx).numFmt = FMT_RUPIAH;
      tot.getCell(colIdx).alignment = { horizontal: 'right', vertical: 'middle' };
    }
  }

  s1.addRow([]).height = 10;

  // --- Bagian D: 10 Produk & Layanan Terlaris ---
  addSectionTitle(s1, 'D. 10 PRODUK & LAYANAN TERLARIS', 5);
  addTableHeader(
    s1,
    ['Nama Barang / Layanan', 'Kategori', 'Terjual', 'Penjualan (Rp)', 'Untung (Rp)'],
    ['left', 'left', 'right', 'right', 'right']
  );

  if (report.topProducts.length === 0) {
    const empty = s1.addRow(['Belum ada penjualan pada periode ini.', '', '', '', '']);
    s1.mergeCells(empty.number, 1, empty.number, 5);
    applyRowStyle(empty, 5, { italic: true, fontColorArgb: COLORS.textMuted, height: 20 });
  } else {
    report.topProducts.forEach((item, idx) => {
      const r = s1.addRow([
        `${idx + 1}. ${item.itemName}`,
        item.categoryName,
        item.totalQty,
        item.totalRevenue,
        item.totalProfit
      ]);
      applyRowStyle(r, 5, { fillArgb: idx % 2 === 1 ? COLORS.zebra : undefined, height: 20 });
      r.getCell(3).numFmt = FMT_INT;
      r.getCell(3).alignment = { horizontal: 'right', vertical: 'middle' };
      r.getCell(4).numFmt = FMT_RUPIAH;
      r.getCell(4).alignment = { horizontal: 'right', vertical: 'middle' };
      r.getCell(5).numFmt = FMT_RUPIAH;
      r.getCell(5).alignment = { horizontal: 'right', vertical: 'middle' };
      r.getCell(5).font = { name: 'Calibri', size: 10, bold: true, color: { argb: COLORS.teal } };
    });
  }

  configurePrintSetup(s1, 'portrait');

  // =========================================================================
  // SHEET 2: DAFTAR TRANSAKSI
  // =========================================================================
  const s2 = wb.addWorksheet('Daftar Transaksi', { properties: { tabColor: { argb: COLORS.teal } } });
  s2.columns = [
    { width: 6 },
    { width: 22 },
    { width: 20 },
    { width: 18 },
    { width: 16 },
    { width: 12 },
    { width: 18 },
    { width: 16 },
    { width: 14 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 26 }
  ];
  addBannerHeader(s2, storeSettings, 'DAFTAR TRANSAKSI PENJUALAN', metaLines, 13);
  const txHeader = addTableHeader(
    s2,
    [
      'No',
      'No. Struk',
      'Waktu Transaksi',
      'Kasir',
      'Pembayaran',
      'Jml Barang',
      'Harga Awal (Rp)',
      'Diskon (Rp)',
      'Voucher',
      'Total Bayar (Rp)',
      'Modal Barang (Rp)',
      'Untung (Rp)',
      'Catatan'
    ],
    ['center', 'left', 'left', 'left', 'center', 'right', 'right', 'right', 'center', 'right', 'right', 'right', 'left']
  );
  s2.views = [{ state: 'frozen', ySplit: txHeader.number, showGridLines: true }];
  s2.autoFilter = {
    from: { row: txHeader.number, column: 1 },
    to: { row: txHeader.number, column: 13 }
  };

  if (transactions.length === 0) {
    const empty = s2.addRow(['Belum ada transaksi penjualan pada periode ini.']);
    s2.mergeCells(empty.number, 1, empty.number, 13);
    applyRowStyle(empty, 13, { italic: true, fontColorArgb: COLORS.textMuted, height: 20 });
  } else {
    const startRow = s2.lastRow!.number + 1;
    transactions.forEach((tx, idx) => {
      const r = s2.addRow([
        idx + 1,
        tx.invoice_number,
        formatDateTimeIdShort(tx.created_at),
        tx.cashier_name,
        formatPaymentMethod(tx.payment_method),
        tx.item_count,
        tx.subtotal,
        tx.discount_amount,
        tx.voucher_code ?? '-',
        tx.total_amount,
        tx.total_cost ?? 0,
        tx.total_profit ?? 0,
        tx.notes ?? ''
      ]);
      applyRowStyle(r, 13, { fillArgb: idx % 2 === 1 ? COLORS.zebra : undefined, height: 20 });
      r.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
      r.getCell(5).alignment = { horizontal: 'center', vertical: 'middle' };
      r.getCell(6).numFmt = FMT_INT;
      r.getCell(6).alignment = { horizontal: 'right', vertical: 'middle' };
      r.getCell(9).alignment = { horizontal: 'center', vertical: 'middle' };
      for (const colIdx of [7, 8, 10, 11, 12]) {
        r.getCell(colIdx).numFmt = FMT_RUPIAH;
        r.getCell(colIdx).alignment = { horizontal: 'right', vertical: 'middle' };
      }
      r.getCell(10).font = { name: 'Calibri', size: 10, bold: true, color: { argb: COLORS.navy } };
      r.getCell(12).font = {
        name: 'Calibri',
        size: 10,
        bold: true,
        color: { argb: (tx.total_profit ?? 0) >= 0 ? COLORS.teal : COLORS.red }
      };
      r.getCell(13).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    });
    const endRow = s2.lastRow!.number;
    const tot = s2.addRow([
      '',
      `TOTAL (${transactions.length} Transaksi)`,
      '',
      '',
      '',
      { formula: `SUM(F${startRow}:F${endRow})` },
      { formula: `SUM(G${startRow}:G${endRow})` },
      { formula: `SUM(H${startRow}:H${endRow})` },
      '',
      { formula: `SUM(J${startRow}:J${endRow})` },
      { formula: `SUM(K${startRow}:K${endRow})` },
      { formula: `SUM(L${startRow}:L${endRow})` },
      ''
    ]);
    applyRowStyle(tot, 13, { bold: true, fillArgb: COLORS.subtle, height: 22 });
    tot.getCell(6).numFmt = FMT_INT;
    tot.getCell(6).alignment = { horizontal: 'right', vertical: 'middle' };
    for (const colIdx of [7, 8, 10, 11, 12]) {
      tot.getCell(colIdx).numFmt = FMT_RUPIAH;
      tot.getCell(colIdx).alignment = { horizontal: 'right', vertical: 'middle' };
    }
  }
  configurePrintSetup(s2, 'landscape');

  // =========================================================================
  // SHEET 3: DAFTAR PENGELUARAN
  // =========================================================================
  const s3 = wb.addWorksheet('Daftar Pengeluaran', { properties: { tabColor: { argb: COLORS.red } } });
  s3.columns = [
    { width: 6 },
    { width: 16 },
    { width: 28 },
    { width: 16 },
    { width: 40 },
    { width: 18 },
    { width: 20 }
  ];
  addBannerHeader(s3, storeSettings, 'DAFTAR PENGELUARAN RUTIN TOKO', metaLines, 7);
  const expHeader = addTableHeader(
    s3,
    ['No', 'Tanggal', 'Kategori Biaya', 'Dibayar Pakai', 'Keterangan', 'Dicatat Oleh', 'Jumlah (Rp)'],
    ['center', 'left', 'left', 'center', 'left', 'left', 'right']
  );
  s3.views = [{ state: 'frozen', ySplit: expHeader.number, showGridLines: true }];
  s3.autoFilter = {
    from: { row: expHeader.number, column: 1 },
    to: { row: expHeader.number, column: 7 }
  };

  if (expenses.length === 0) {
    const empty = s3.addRow(['Belum ada pengeluaran tercatat pada periode ini.']);
    s3.mergeCells(empty.number, 1, empty.number, 7);
    applyRowStyle(empty, 7, { italic: true, fontColorArgb: COLORS.textMuted, height: 20 });
  } else {
    const startRow = s3.lastRow!.number + 1;
    expenses.forEach((exp, idx) => {
      const r = s3.addRow([
        idx + 1,
        formatDateIdShort(exp.expense_date),
        exp.category,
        formatPaymentMethod(exp.payment_method),
        exp.description,
        exp.user_name,
        exp.amount
      ]);
      applyRowStyle(r, 7, { fillArgb: idx % 2 === 1 ? COLORS.zebra : undefined, height: 20 });
      r.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
      r.getCell(4).alignment = { horizontal: 'center', vertical: 'middle' };
      r.getCell(5).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
      r.getCell(7).numFmt = FMT_RUPIAH;
      r.getCell(7).alignment = { horizontal: 'right', vertical: 'middle' };
      r.getCell(7).font = { name: 'Calibri', size: 10, bold: true, color: { argb: COLORS.red } };
    });
    const endRow = s3.lastRow!.number;

    const rGrand = s3.addRow([
      '',
      '',
      'TOTAL PENGELUARAN TOKO',
      '',
      '',
      '',
      { formula: `SUM(G${startRow}:G${endRow})` }
    ]);
    s3.mergeCells(rGrand.number, 3, rGrand.number, 6);
    applyRowStyle(rGrand, 7, { bold: true, fillArgb: COLORS.subtle, height: 22 });
    rGrand.getCell(7).numFmt = FMT_RUPIAH;
    rGrand.getCell(7).alignment = { horizontal: 'right', vertical: 'middle' };
    rGrand.getCell(7).font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: COLORS.red } };

    // Rekap Pengeluaran per Kategori Biaya Dinamis
    if (report.expensesByCategory && report.expensesByCategory.length > 0) {
      s3.addRow([]).height = 10;
      addSectionTitle(s3, 'REKAP PENGELUARAN PER KATEGORI BIAYA', 7);
      const catRecapHeader = addTableHeader(
        s3,
        ['No', 'Kategori Biaya', '', '', '', 'Jumlah Catatan', 'Total Biaya (Rp)'],
        ['center', 'left', 'left', 'left', 'left', 'right', 'right']
      );
      s3.mergeCells(catRecapHeader.number, 2, catRecapHeader.number, 5);

      const recapStartRow = s3.lastRow!.number + 1;
      report.expensesByCategory.forEach((catRow, idx) => {
        const rr = s3.addRow([
          idx + 1,
          catRow.categoryName,
          '',
          '',
          '',
          catRow.expenseCount,
          catRow.totalAmount
        ]);
        s3.mergeCells(rr.number, 2, rr.number, 5);
        applyRowStyle(rr, 7, { fillArgb: idx % 2 === 1 ? COLORS.zebra : undefined, height: 20 });
        rr.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
        rr.getCell(2).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
        rr.getCell(6).numFmt = FMT_INT;
        rr.getCell(6).alignment = { horizontal: 'right', vertical: 'middle' };
        rr.getCell(7).numFmt = FMT_RUPIAH;
        rr.getCell(7).alignment = { horizontal: 'right', vertical: 'middle' };
        rr.getCell(7).font = { name: 'Calibri', size: 10, bold: true, color: { argb: COLORS.red } };
      });
      const recapEndRow = s3.lastRow!.number;

      const rRecapTotal = s3.addRow([
        '',
        'TOTAL REKAP KATEGORI BIAYA',
        '',
        '',
        '',
        { formula: `SUM(F${recapStartRow}:F${recapEndRow})` },
        { formula: `SUM(G${recapStartRow}:G${recapEndRow})` }
      ]);
      s3.mergeCells(rRecapTotal.number, 2, rRecapTotal.number, 5);
      applyRowStyle(rRecapTotal, 7, { bold: true, fillArgb: COLORS.subtle, height: 21 });
      rRecapTotal.getCell(6).numFmt = FMT_INT;
      rRecapTotal.getCell(6).alignment = { horizontal: 'right', vertical: 'middle' };
      rRecapTotal.getCell(7).numFmt = FMT_RUPIAH;
      rRecapTotal.getCell(7).alignment = { horizontal: 'right', vertical: 'middle' };
      rRecapTotal.getCell(7).font = {
        name: 'Calibri',
        size: 10.5,
        bold: true,
        color: { argb: COLORS.red }
      };
    }
  }
  configurePrintSetup(s3, 'landscape');

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}

/**
 * Membangun Workbook Excel (.xlsx) untuk Kartu Stok / Riwayat Perubahan Stok.
 */
export async function buildStockLogsWorkbook(
  logs: StockLogItem[],
  storeSettings: StoreSettings
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Ranum Pos';
  wb.created = new Date();

  const sheet = wb.addWorksheet('Kartu Stok', { properties: { tabColor: { argb: COLORS.navy } } });
  sheet.columns = [
    { width: 6 },
    { width: 20 },
    { width: 16 },
    { width: 28 },
    { width: 14 },
    { width: 24 },
    { width: 14 },
    { width: 13 },
    { width: 14 },
    { width: 10 },
    { width: 18 },
    { width: 22 },
    { width: 18 },
    { width: 30 }
  ];

  addBannerHeader(
    sheet,
    storeSettings,
    'KARTU STOK & RIWAYAT KELUAR-MASUK BARANG',
    [`Total Catatan: ${logs.length} perubahan stok   |   Dibuat: ${formatNowTimestamp()}`],
    14
  );

  const headerRow = addTableHeader(
    sheet,
    [
      'No',
      'Waktu',
      'Kode Barang',
      'Nama Barang',
      'Jenis',
      'Keterangan Perubahan',
      'Stok Sebelum',
      'Perubahan',
      'Stok Sesudah',
      'Satuan',
      'Harga Beli Satuan (Rp)',
      'Supplier',
      'Petugas',
      'Catatan'
    ],
    ['center', 'left', 'left', 'left', 'center', 'left', 'right', 'right', 'right', 'center', 'right', 'left', 'left', 'left']
  );

  sheet.views = [{ state: 'frozen', ySplit: headerRow.number, showGridLines: true }];
  sheet.autoFilter = {
    from: { row: headerRow.number, column: 1 },
    to: { row: headerRow.number, column: 14 }
  };

  if (logs.length === 0) {
    const empty = sheet.addRow(['Belum ada catatan perubahan stok.']);
    sheet.mergeCells(empty.number, 1, empty.number, 14);
    applyRowStyle(empty, 14, { italic: true, fontColorArgb: COLORS.textMuted, height: 20 });
  } else {
    logs.forEach((l, idx) => {
      const r = sheet.addRow([
        idx + 1,
        formatDateTimeIdShort(l.created_at),
        l.product_sku ?? '-',
        l.product_name,
        DIRECTION_LABELS[l.direction] ?? l.direction,
        STOCK_REASON_LABELS[l.reason] ?? l.reason,
        l.stock_before,
        l.change_qty,
        l.stock_after,
        l.product_unit,
        l.unit_cost_snapshot,
        l.supplier_name ?? '-',
        l.user_name,
        l.note ?? ''
      ]);
      applyRowStyle(r, 14, { fillArgb: idx % 2 === 1 ? COLORS.zebra : undefined, height: 20 });
      r.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
      r.getCell(5).alignment = { horizontal: 'center', vertical: 'middle' };
      r.getCell(7).numFmt = FMT_INT;
      r.getCell(7).alignment = { horizontal: 'right', vertical: 'middle' };
      r.getCell(8).numFmt = '+#,##0;-#,##0;0';
      r.getCell(8).alignment = { horizontal: 'right', vertical: 'middle' };
      r.getCell(8).font = {
        name: 'Calibri',
        size: 10,
        bold: true,
        color: { argb: l.change_qty >= 0 ? COLORS.teal : COLORS.red }
      };
      r.getCell(9).numFmt = FMT_INT;
      r.getCell(9).alignment = { horizontal: 'right', vertical: 'middle' };
      r.getCell(9).font = { name: 'Calibri', size: 10, bold: true, color: { argb: COLORS.navy } };
      r.getCell(10).alignment = { horizontal: 'center', vertical: 'middle' };
      r.getCell(11).numFmt = FMT_RUPIAH;
      r.getCell(11).alignment = { horizontal: 'right', vertical: 'middle' };
      r.getCell(14).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    });
  }

  configurePrintSetup(sheet, 'landscape');
  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}

/**
 * Membangun Workbook Excel (.xlsx) untuk Log Aktivitas Toko.
 */
export async function buildActivityLogsWorkbook(
  logs: ActivityLog[],
  storeSettings: StoreSettings
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Ranum Pos';
  wb.created = new Date();

  const sheet = wb.addWorksheet('Log Aktivitas', { properties: { tabColor: { argb: COLORS.teal } } });
  sheet.columns = [
    { width: 8 },
    { width: 20 },
    { width: 20 },
    { width: 12 },
    { width: 22 },
    { width: 16 },
    { width: 12 },
    { width: 52 }
  ];

  addBannerHeader(
    sheet,
    storeSettings,
    'CATATAN AKTIVITAS TOKO',
    [`Total Catatan: ${logs.length} aktivitas   |   Dibuat: ${formatNowTimestamp()}`],
    8
  );

  const headerRow = addTableHeader(
    sheet,
    ['ID', 'Waktu', 'Pengguna', 'Peran', 'Jenis Aktivitas', 'Bagian', 'ID Data', 'Keterangan Aktivitas'],
    ['center', 'left', 'left', 'center', 'left', 'left', 'center', 'left']
  );

  sheet.views = [{ state: 'frozen', ySplit: headerRow.number, showGridLines: true }];
  sheet.autoFilter = {
    from: { row: headerRow.number, column: 1 },
    to: { row: headerRow.number, column: 8 }
  };

  if (logs.length === 0) {
    const empty = sheet.addRow(['Belum ada catatan aktivitas.']);
    sheet.mergeCells(empty.number, 1, empty.number, 8);
    applyRowStyle(empty, 8, { italic: true, fontColorArgb: COLORS.textMuted, height: 20 });
  } else {
    logs.forEach((l, idx) => {
      const r = sheet.addRow([
        l.id,
        formatDateTimeIdShort(l.created_at),
        l.user_name,
        formatRoleId(l.user_role),
        l.action_type,
        l.entity_type,
        l.entity_id ?? '-',
        l.summary
      ]);
      applyRowStyle(r, 8, { fillArgb: idx % 2 === 1 ? COLORS.zebra : undefined, height: 22 });
      r.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
      r.getCell(4).alignment = { horizontal: 'center', vertical: 'middle' };
      r.getCell(7).alignment = { horizontal: 'center', vertical: 'middle' };
      r.getCell(8).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    });
  }

  configurePrintSetup(sheet, 'landscape');
  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}
