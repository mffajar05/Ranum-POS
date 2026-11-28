/**
 * Format bilangan bulat Rupiah (INTEGER) menjadi string "Rp12.500" / "-Rp5.000".
 * Tidak menggunakan floating-point agar presisi mata uang selalu terjaga.
 */
export function formatRupiah(amount: number): string {
  const safeInt = Math.trunc(Number.isFinite(amount) ? amount : 0);
  const isNegative = safeInt < 0;
  const absStr = Math.abs(safeInt).toString();
  const formatted = absStr.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${isNegative ? '-' : ''}Rp${formatted}`;
}

export function formatDateTimeId(sqliteDatetime: string): string {
  if (!sqliteDatetime) return '-';
  // Format SQLite localtime: "YYYY-MM-DD HH:MM:SS"
  const normalized = sqliteDatetime.includes('T')
    ? sqliteDatetime
    : sqliteDatetime.replace(' ', 'T');
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return sqliteDatetime;

  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(date);
}
