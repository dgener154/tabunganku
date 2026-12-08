export function formatRupiah(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(safe);
}

export function formatNumber(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('id-ID').format(safe);
}

export function getTodayJakarta(): string {
  const now = new Date();
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(now);
}

export function formatDateJakarta(isoOrDate: string): string {
  if (!isoOrDate) return '-';
  const date = isoOrDate.length === 10 ? new Date(`${isoOrDate}T00:00:00+07:00`) : new Date(isoOrDate);
  if (Number.isNaN(date.getTime())) return isoOrDate;
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatDateTimeJakarta(iso: string | null | undefined): string {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function roleLabel(role: string): string {
  switch (role) {
    case 'ADMIN':
      return 'Administrator';
    case 'PETUGAS':
      return 'Petugas Tabungan';
    case 'GURU':
      return 'Guru / Wali Kelas';
    case 'ORANG_TUA':
      return 'Orang Tua / Wali';
    default:
      return role;
  }
}

export const ACADEMIC_MONTHS = [
  { key: '10', label: 'Oktober' },
  { key: '11', label: 'November' },
  { key: '12', label: 'Desember' },
  { key: '01', label: 'Januari' },
  { key: '02', label: 'Februari' },
  { key: '03', label: 'Maret' },
  { key: '04', label: 'April' },
  { key: '05', label: 'Mei' },
  { key: '06', label: 'Juni' },
  { key: '07', label: 'Juli' },
  { key: '08', label: 'Agustus' },
  { key: '09', label: 'September' },
] as const;

export function getMonthLabel(dateStr: string): string {
  if (!dateStr || dateStr.length < 7) return 'Lainnya';
  const month = dateStr.slice(5, 7);
  const found = ACADEMIC_MONTHS.find((m) => m.key === month);
  return found ? found.label : month;
}

export function parseRupiahInput(val: string | number): number {
  if (typeof val === 'number') return Number.isFinite(val) ? Math.max(0, Math.round(val)) : 0;
  const cleaned = String(val || '').replace(/[^\d-]/g, '');
  const parsed = Number.parseInt(cleaned, 10);
  if (!Number.isFinite(parsed)) return 0;
  return parsed;
}
