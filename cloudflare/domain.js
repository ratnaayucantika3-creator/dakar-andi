import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';

export const DEFAULT_POSITIONS = [
  'AO Dana',
  'AO Remidial',
  'AO Kredit',
  'Analis Kredit dan Apraisal',
  'Analis Kredit',
  'Customer Service',
  'Teller',
];

export const DEFAULT_RELIGIONS = [
  'Islam',
  'Kristen',
  'Budha',
  'Hindu',
  'Kristen Protestan',
  'Konghucu',
  'Katholik',
];

export const DEFAULT_APP_SETTINGS = {
  app_name: 'Data Karyawan BSM',
  company_name: '',
  company_short: 'BSM',
  company_tagline: '',
  company_website: '',
  pihak1_nama: '',
  pihak1_jabatan: '',
  pihak1_alamat: '',
  default_user_name: '',
  default_user_address: '',
  default_user_code: '',
  pkwt_number_prefix: 'SHRD-SPKWT',
  default_upah_pokok: '0',
  default_uang_makan: '0',
  contract_critical_days: '7',
  contract_warning_days: '30',
};

export function hashPassword(plain) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(plain), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(plain, stored) {
  if (!stored) return false;
  let salt = '';
  let keyHex = '';
  if (stored.startsWith('scrypt$')) {
    const parts = stored.split('$');
    if (parts.length !== 3) return false;
    salt = parts[1];
    keyHex = parts[2];
  } else if (stored.includes(':')) {
    const parts = stored.split(':');
    salt = parts[0];
    keyHex = parts[1];
  } else {
    return false;
  }
  const derived = crypto.scryptSync(String(plain), salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function generateSessionToken() {
  return crypto.randomBytes(32).toString('hex');
}

export function normalizeAppSettings(rows = []) {
  const map = { ...DEFAULT_APP_SETTINGS };
  for (const r of rows) {
    if (r && r.setting_key in map) {
      map[r.setting_key] = r.setting_value;
    }
  }
  return {
    app_name: map.app_name,
    company_name: map.company_name,
    company_short: map.company_short,
    company_tagline: map.company_tagline,
    company_website: map.company_website,
    pihak1_nama: map.pihak1_nama,
    pihak1_jabatan: map.pihak1_jabatan,
    pihak1_alamat: map.pihak1_alamat,
    default_user_name: map.default_user_name,
    default_user_address: map.default_user_address,
    default_user_code: map.default_user_code,
    pkwt_number_prefix: map.pkwt_number_prefix,
    default_upah_pokok: Math.max(0, Number(map.default_upah_pokok) || 2386305),
    default_uang_makan: Math.max(0, Number(map.default_uang_makan) || 20000),
    contract_critical_days: Math.max(1, Number(map.contract_critical_days) || 7),
    contract_warning_days: Math.max(2, Number(map.contract_warning_days) || 30),
  };
}

export function toRoman(num) {
  const map = [
    [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'],
    [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
    [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
  ];
  let n = Math.max(1, Number(num) || 1);
  let out = '';
  for (const [val, sym] of map) {
    while (n >= val) {
      out += sym;
      n -= val;
    }
  }
  return out;
}

// Compute current Indonesia WIB date (UTC+7) cleanly on UTC Cloudflare edge
function getWibTodayParts() {
  const wib = new Date(Date.now() + 7 * 3600 * 1000);
  return {
    year: wib.getUTCFullYear(),
    month: wib.getUTCMonth(), // 0-based
    day: wib.getUTCDate(),
  };
}

export function formatDateISO(date) {
  const d = new Date(date);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addMonthsISO(startIso, months) {
  const [y, m, d] = String(startIso).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + Number(months), d));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return formatDateISO(dt);
}

export function diffDaysFromToday(targetIso) {
  if (!targetIso) return null;
  const { year, month, day } = getWibTodayParts();
  const todayUtc = Date.UTC(year, month, day);
  const [y, m, d] = String(targetIso).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return null;
  const targetUtc = Date.UTC(y, m - 1, d);
  return Math.round((targetUtc - todayUtc) / 86400000);
}

export function calculateTenure(joinDateIso, endRefIso = null) {
  if (!joinDateIso) return { label: '-', totalDays: 0, years: 0, months: 0, days: 0 };
  const [sy, sm, sd] = String(joinDateIso).slice(0, 10).split('-').map(Number);
  const start = new Date(Date.UTC(sy, sm - 1, sd));

  let end;
  if (endRefIso) {
    const [ey, em, ed] = String(endRefIso).slice(0, 10).split('-').map(Number);
    end = new Date(Date.UTC(ey, em - 1, ed));
  } else {
    const { year, month, day } = getWibTodayParts();
    end = new Date(Date.UTC(year, month, day));
  }

  if (end < start) {
    return { label: '0 hr', totalDays: 0, years: 0, months: 0, days: 0 };
  }

  let years = end.getUTCFullYear() - start.getUTCFullYear();
  let months = end.getUTCMonth() - start.getUTCMonth();
  let days = end.getUTCDate() - start.getUTCDate();

  if (days < 0) {
    months -= 1;
    const prevMonth = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 0));
    days += prevMonth.getUTCDate();
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }

  const totalDays = Math.round((end.getTime() - start.getTime()) / 86400000);
  const parts = [];
  if (years > 0) parts.push(`${years} thn`);
  if (months > 0) parts.push(`${months} bln`);
  if (days > 0 || parts.length === 0) parts.push(`${days} hr`);

  return { label: parts.join(' '), totalDays, years, months, days };
}

export function getContractStatus(sisaHari, statusKaryawan, settings) {
  if (statusKaryawan === 'keluar') return 'arsip';
  if (sisaHari === null || sisaHari === undefined) return 'merah';
  const crit = settings?.contract_critical_days ?? 7;
  const warn = settings?.contract_warning_days ?? 30;
  if (sisaHari < crit) return 'merah';
  if (sisaHari <= warn) return 'kuning';
  return 'hijau';
}

export function generateNomorSurat(kabKotaOrKode, _pkwtKe, startDateIso, seqNum = 1, settings = {}) {
  const dt = startDateIso ? new Date(`${String(startDateIso).slice(0, 10)}T00:00:00Z`) : new Date();
  const monthRoman = toRoman(dt.getUTCMonth() + 1);
  const year = dt.getUTCFullYear();
  const seq = String(1500 + Number(seqNum)).padStart(4, '0');
  const loc = String(kabKotaOrKode || 'KOTA.SEMARANG')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '.')
    .replace(/\.+/g, '.');
  const prefix = settings.pkwt_number_prefix || 'SHRD-SPKWT';
  const userCode = settings.default_user_code || 'MITRA';
  return `${seq}/${loc}/${prefix}/${userCode}/${monthRoman}/${year}`;
}

export function normalizeOfficeRow(o) {
  if (!o) return null;
  return {
    ...o,
    min_manpower: Math.max(0, Number(o.min_manpower) || 0),
    latitude: Number(o.latitude ?? -6.9667),
    longitude: Number(o.longitude ?? 110.4167),
  };
}

export function normalizePkwtRow(p) {
  if (!p) return null;
  return {
    ...p,
    upah_pokok: Number(p.upah_pokok ?? 0),
    uang_makan: Number(p.uang_makan ?? 0),
    durasi_bulan: Number(p.durasi_bulan ?? 0),
    pkwt_ke: Number(p.pkwt_ke ?? 1),
  };
}

export function hydrateEmployeeRow(emp, pkwtList, office, resign, resignHistory = [], settingsCache = null) {
  const normalizedOffice = normalizeOfficeRow(office);
  const sortedPkwt = [...pkwtList].map(normalizePkwtRow).sort((a, b) => a.pkwt_ke - b.pkwt_ke);
  const firstPkwt = sortedPkwt.find((p) => p.pkwt_ke === 1) || sortedPkwt[0] || null;
  const latestPkwt = sortedPkwt[sortedPkwt.length - 1] || null;

  const joinDate = firstPkwt ? firstPkwt.tanggal_mulai : null;
  const endRef = emp.status_karyawan === 'keluar' && resign ? resign.tanggal_resign : null;
  const tenure = calculateTenure(joinDate, endRef);
  const sisaKontrakHari = latestPkwt ? diffDaysFromToday(latestPkwt.tanggal_selesai) : null;
  const statusSisaKontrak = getContractStatus(sisaKontrakHari, emp.status_karyawan, settingsCache);

  return {
    ...emp,
    kode_kantor: normalizedOffice?.kode_kantor || '',
    nama_area: normalizedOffice?.nama_area || '',
    nama_kantor: normalizedOffice?.nama_kantor || '',
    nama_pimpinan: normalizedOffice?.nama_pimpinan || '',
    no_telp_kacab: normalizedOffice?.no_telp_kacab || '',
    office: normalizedOffice || null,
    join_date: joinDate,
    masa_kerja: tenure.label,
    masa_kerja_hari: tenure.totalDays,
    pkwt_count: sortedPkwt.length,
    current_pkwt: latestPkwt,
    current_pkwt_ke: latestPkwt?.pkwt_ke || 1,
    current_pkwt_label: latestPkwt ? `PKWT ${latestPkwt.pkwt_ke}` : '-',
    current_durasi_bulan: latestPkwt?.durasi_bulan || 0,
    current_tanggal_mulai: latestPkwt?.tanggal_mulai || null,
    current_tanggal_selesai: latestPkwt?.tanggal_selesai || null,
    sisa_kontrak_hari: sisaKontrakHari,
    status_sisa_kontrak: statusSisaKontrak,
    pkwt_history: sortedPkwt,
    resignation: resign || null,
    resignation_history: resignHistory,
    kategori_keluar: resign?.kategori_keluar || null,
    tanggal_resign: resign?.tanggal_resign || null,
    alasan_keluar: resign?.alasan || null,
    keterangan_keluar: resign?.keterangan_tambahan || '',
  };
}

export function sanitizeUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    avatar_url: u.avatar_url || '',
    auth_provider: u.auth_provider,
    role: u.role,
    status: u.status,
    approved_by: u.approved_by || '',
    approved_at: u.approved_at || null,
    created_at: u.created_at,
  };
}
