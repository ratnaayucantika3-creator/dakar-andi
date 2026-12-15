const BULAN_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const BULAN_FULL = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

export function formatShortDate(iso?: string | null): string {
  if (!iso) return '-';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return `${String(d).padStart(2, '0')} ${BULAN_SHORT[m - 1]} ${y}`;
}

export function formatLongDate(iso?: string | null): string {
  if (!iso) return '-';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return `${d} ${BULAN_FULL[m - 1]} ${y}`;
}

export function addMonthsDate(startIso: string, months: number): string {
  if (!startIso || !months) return '';
  const [y, m, d] = startIso.split('-').map(Number);
  if (!y || !m || !d) return '';
  const dt = new Date(y, m - 1 + Number(months), d);
  dt.setDate(dt.getDate() - 1);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function nextDayISO(iso?: string | null): string {
  if (!iso) return new Date().toISOString().slice(0, 10);
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d + 1);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function formatSisaKontrak(days?: number | null): string {
  if (days === null || days === undefined) return '-';
  if (days < 0) return `Lewat ${Math.abs(days)} hr`;
  if (days === 0) return 'Hari ini';
  return `${days} hari`;
}

export function formatRupiah(num?: number | null): string {
  const n = Math.max(0, Math.round(Number(num) || 0));
  return `Rp. ${n.toLocaleString('id-ID')}`;
}

export function formatRupiahNumber(num?: number | null): string {
  const n = Math.max(0, Math.round(Number(num) || 0));
  return n.toLocaleString('id-ID');
}

export function toRoman(num: number): string {
  const map: [number, string][] = [
    [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'],
    [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
    [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
  ];
  let n = Math.max(1, num);
  let out = '';
  for (const [val, sym] of map) {
    while (n >= val) {
      out += sym;
      n -= val;
    }
  }
  return out;
}

export function maskSensitive(value?: string | null, visibleTail = 4): string {
  const raw = String(value || '').trim();
  if (!raw || raw === '-') return '-';
  if (raw.length <= visibleTail) return '•'.repeat(raw.length);
  const hiddenCount = Math.min(10, Math.max(4, raw.length - visibleTail));
  return `${'•'.repeat(hiddenCount)}${raw.slice(-visibleTail)}`;
}
