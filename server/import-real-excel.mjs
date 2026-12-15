import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';

const WORKSPACE_DIR = process.cwd();
const DEFAULT_XLSX_PATH = process.env.EXCEL_PATH || process.argv.find((a) => a.endsWith('.xlsx')) || '';
const DEFAULT_EXTRACT_DIR = process.env.EXCEL_EXTRACT_DIR || path.join(os.tmpdir(), 'bsm_hris_xlsx_raw');
const DB_PATH = path.resolve(WORKSPACE_DIR, process.env.SQLITE_PATH || './data/bsm_hris.db');
const BACKUP_PATH = path.resolve(WORKSPACE_DIR, './data/bsm_hris.backup-pre-excel.db');

const DRY_RUN = process.argv.includes('--dry-run');

function ensureExtracted() {
  if (fs.existsSync(path.join(DEFAULT_EXTRACT_DIR, 'xl/sharedStrings.xml'))) {
    return DEFAULT_EXTRACT_DIR;
  }
  if (!DEFAULT_XLSX_PATH || !fs.existsSync(DEFAULT_XLSX_PATH)) {
    throw new Error('Path file Excel (.xlsx) belum ditentukan. Jalankan: node server/import-real-excel.mjs <path-file.xlsx>');
  }
  fs.mkdirSync(DEFAULT_EXTRACT_DIR, { recursive: true });
  execSync(
    `powershell -NoProfile -Command "Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory('${DEFAULT_XLSX_PATH.replace(/\//g, '\\')}', '${DEFAULT_EXTRACT_DIR.replace(/\//g, '\\')}')"`,
    { stdio: 'inherit' }
  );
  return DEFAULT_EXTRACT_DIR;
}

function decodeXml(s) {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(parseInt(d, 10)));
}

function parseSharedStrings(baseDir) {
  const xml = fs.readFileSync(path.join(baseDir, 'xl/sharedStrings.xml'), 'utf8');
  const out = [];
  for (const m of xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
    let text = '';
    for (const tm of m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) {
      text += decodeXml(tm[1]);
    }
    out.push(text);
  }
  return out;
}

function parseSheet(baseDir, sheetFile, ss) {
  const xml = fs.readFileSync(path.join(baseDir, 'xl/worksheets', sheetFile), 'utf8');
  const rows = new Map();
  for (const rm of xml.matchAll(/<row\b[^>]*\br="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
    const rowNum = Number(rm[1]);
    const cells = {};
    for (const cm of rm[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1];
      const inner = cm[2] || '';
      const refM = /\br="([A-Z]+)\d+"/.exec(attrs);
      if (!refM) continue;
      const tM = /\bt="([^"]+)"/.exec(attrs);
      const t = tM ? tM[1] : '';
      let val = '';
      if (t === 's') {
        const vm = /<v>(\d+)<\/v>/.exec(inner);
        if (vm) val = ss[Number(vm[1])] ?? '';
      } else if (t === 'inlineStr') {
        for (const tm of inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) {
          val += decodeXml(tm[1]);
        }
      } else if (t === 'e') {
        val = '';
      } else {
        const vm = /<v>([\s\S]*?)<\/v>/.exec(inner);
        if (vm) val = decodeXml(vm[1]);
      }
      if (val !== '') cells[refM[1]] = val;
    }
    if (Object.keys(cells).length > 0) rows.set(rowNum, cells);
  }
  return rows;
}

function cleanStr(s) {
  return String(s ?? '')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function expandScientificInt(val) {
  const raw = cleanStr(val);
  if (!raw) return '';
  if (/^[+-]?\d+(\.\d+)?[eE][+-]?\d+$/.test(raw)) {
    const num = Number(raw);
    if (Number.isFinite(num)) return Math.round(num).toFixed(0);
  }
  if (/^\d+\.0+$/.test(raw)) {
    return raw.replace(/\.0+$/, '');
  }
  return raw;
}

function normalizeNib(val) {
  let raw = cleanStr(val);
  if (!raw) return '';
  if (/^\d+\.\d+[eE][+-]?\d+$/.test(raw)) {
    const n = Number(raw);
    if (Number.isFinite(n)) {
      const fixed = n.toFixed(4);
      const [a, b] = fixed.split('.');
      if (a.length === 8) return `${a}.${b}`;
      return fixed.replace(/\.?0+$/, '');
    }
  }
  raw = raw.replace(/'/g, '').replace(/,/g, '.').replace(/\s+/g, '');
  const digitsOnly = raw.replace(/\D/g, '');
  if (digitsOnly.length === 12 && /^202\d/.test(digitsOnly)) {
    return `${digitsOnly.slice(0, 8)}.${digitsOnly.slice(8)}`;
  }
  if (digitsOnly.length === 11 && /^202\d/.test(digitsOnly)) {
    return `${digitsOnly.slice(0, 8)}.${digitsOnly.slice(8).padStart(4, '0')}`;
  }
  return raw.toUpperCase();
}

function normalizeKtp(val) {
  const expanded = expandScientificInt(val);
  const digits = expanded.replace(/\D/g, '');
  return digits || cleanStr(val);
}

function normalizePhone(val) {
  const expanded = expandScientificInt(val);
  let cleaned = expanded.replace(/[^\d+]/g, '');
  if (!cleaned) return '-';
  if (cleaned.startsWith('+62')) cleaned = '0' + cleaned.slice(3);
  else if (cleaned.startsWith('62') && cleaned.length >= 11) cleaned = '0' + cleaned.slice(2);
  else if (cleaned.startsWith('8') && cleaned.length >= 9) cleaned = '0' + cleaned;
  return cleaned;
}

function normalizeAccountNum(val) {
  const expanded = expandScientificInt(val);
  return expanded.replace(/\s+/g, '');
}

function normalizeBpjs(val, padLen = 0) {
  const expanded = expandScientificInt(val);
  const digits = expanded.replace(/\D/g, '');
  if (!digits) return '';
  if (padLen > 0 && digits.length < padLen) {
    return digits.padStart(padLen, '0');
  }
  return digits;
}

const MONTH_MAP = {
  januari: 1, jan: 1, january: 1,
  februari: 2, feb: 2, february: 2, pebruari: 2,
  maret: 3, mar: 3, march: 3,
  april: 4, apr: 4,
  mei: 5, may: 5,
  juni: 6, jun: 6, june: 6,
  juli: 7, jul: 7, july: 7,
  agustus: 8, agu: 8, agt: 8, aug: 8, august: 8,
  september: 9, sep: 9, sept: 9, sepember: 9, septemeber: 9,
  oktober: 10, okt: 10, oct: 10, october: 10,
  november: 11, nov: 11, novemver: 11, nopember: 11,
  desember: 12, des: 12, dec: 12, december: 12,
};

function excelSerialToISO(serial) {
  const n = Number(serial);
  if (!Number.isFinite(n) || n < 10000 || n > 80000) return null;
  const ms = Date.UTC(1899, 11, 30) + Math.round(n) * 86400000;
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseFlexibleDate(rawVal) {
  const raw = cleanStr(rawVal);
  if (!raw || raw === '-' || raw === '0') return null;

  if (/^\d{5}(\.\d+)?$/.test(raw)) {
    return excelSerialToISO(Number(raw));
  }

  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw);
  if (m) {
    return `${m[1]}-${String(Number(m[2])).padStart(2, '0')}-${String(Math.max(1, Number(m[3]))).padStart(2, '0')}`;
  }

  const normSep = raw.replace(/\/+/g, '/').replace(/\s*\/\s*/g, '/').replace(/\s*-\s*/g, '-');
  m = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})$/.exec(normSep);
  if (m) {
    let day = Number(m[1]);
    let mon = Number(m[2]);
    let year = Number(m[3]);
    if (year < 100) year += year > 30 ? 1900 : 2000;
    if (day === 0) day = 1;
    if (mon > 12 && day <= 12) {
      [day, mon] = [mon, day];
    }
    if (mon >= 1 && mon <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  m = /(\d{1,2})[\s\-/]+([A-Za-z]+)[\s\-/,]+(\d{4})/.exec(raw);
  if (m) {
    const day = Math.max(1, Number(m[1]));
    const mon = MONTH_MAP[m[2].toLowerCase()];
    const year = Number(m[3]);
    if (mon) {
      return `${year}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  return null;
}

function parseTtl(rawTtl, fallbackRaw = '') {
  const src = cleanStr(rawTtl) || cleanStr(fallbackRaw);
  if (!src) return { tempat: 'Jawa Tengah', tanggal: '1995-01-01' };

  if (src.includes(',')) {
    const idx = src.indexOf(',');
    const tempat = cleanStr(src.slice(0, idx)) || 'Jawa Tengah';
    const datePart = cleanStr(src.slice(idx + 1));
    const parsed = parseFlexibleDate(datePart);
    if (parsed) return { tempat, tanggal: parsed };
  }

  const mNum = /^(.*?)(\d{1,2}\s*[/.\-]+\s*\d{1,2}\s*[/.\-]+\s*\d{2,4})$/.exec(src);
  if (mNum) {
    const tempat = cleanStr(mNum[1].replace(/[,.\-]+$/, '')) || 'Jawa Tengah';
    const parsed = parseFlexibleDate(mNum[2]);
    if (parsed) return { tempat, tanggal: parsed };
  }

  const mWord = /^(.*?)(\d{1,2}\s+[A-Za-z]+\s+\d{4})$/.exec(src);
  if (mWord) {
    const tempat = cleanStr(mWord[1].replace(/[,.\-]+$/, '')) || 'Jawa Tengah';
    const parsed = parseFlexibleDate(mWord[2]);
    if (parsed) return { tempat, tanggal: parsed };
  }

  if (fallbackRaw && fallbackRaw !== rawTtl) {
    return parseTtl(fallbackRaw, '');
  }

  return { tempat: src, tanggal: '1995-01-01' };
}

function addMonthsISO(startIso, months) {
  const [y, m, d] = startIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + Number(months), d));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

function diffDaysISO(aIso, bIso) {
  const [ay, am, ad] = aIso.split('-').map(Number);
  const [by, bm, bd] = bIso.split('-').map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000);
}

function calcMonthsBetween(startIso, endIso) {
  const days = diffDaysISO(startIso, endIso);
  if (!Number.isFinite(days) || days <= 0) return 6;
  return Math.max(1, Math.round(days / 30.4));
}

function toRoman(num) {
  const map = [
    [12, 'XII'], [11, 'XI'], [10, 'X'], [9, 'IX'], [8, 'VIII'], [7, 'VII'],
    [6, 'VI'], [5, 'V'], [4, 'IV'], [3, 'III'], [2, 'II'], [1, 'I'],
  ];
  for (const [v, s] of map) if (num === v) return s;
  return 'I';
}

function normalizeAgama(val) {
  const s = cleanStr(val).toLowerCase();
  if (!s) return 'Islam';
  if (s.includes('islam')) return 'Islam';
  if (s.includes('protestan')) return 'Kristen Protestan';
  if (s.includes('katolik') || s.includes('katholik') || s.includes('khatholik')) return 'Katholik';
  if (s.includes('kristen')) return 'Kristen';
  if (s.includes('hindu')) return 'Hindu';
  if (s.includes('budha') || s.includes('buddha')) return 'Budha';
  if (s.includes('konghucu')) return 'Konghucu';
  return cleanStr(val);
}

function normalizeStatusNikah(val) {
  const s = cleanStr(val).toUpperCase();
  if (!s) return 'Belum Menikah';
  if (s === 'KW' || s === 'K' || s.startsWith('KAWIN') || s.startsWith('MENIKAH')) return 'Menikah';
  if (s === 'TK' || s === 'BK' || s.includes('BELUM')) return 'Belum Menikah';
  if (s === 'CH' || s.includes('CERAI HIDUP')) return 'Cerai Hidup';
  if (s === 'CM' || s.includes('CERAI MATI') || s.includes('JANDA') || s.includes('DUDA')) return 'Cerai Mati';
  return cleanStr(val);
}

function normalizeGender(val) {
  const s = cleanStr(val).toUpperCase();
  if (s.startsWith('P') || s.includes('WANITA') || s.includes('PEREMPUAN')) return 'Perempuan';
  return 'Laki-laki';
}

function normalizeJabatan(val, canonicalPositions) {
  const raw = cleanStr(val);
  if (!raw) return 'AO Kredit';
  const low = raw.toLowerCase();
  const found = canonicalPositions.find((p) => p.toLowerCase() === low);
  if (found) return found;
  if (low === 'ao remedial' || low === 'ao remidial') return 'AO Remidial';
  if (low.includes('apraisal') || low.includes('appraisal')) return 'Analis Kredit dan Apraisal';
  return raw;
}

function normalizeExitCategory(ketRaw) {
  const s = cleanStr(ketRaw).toUpperCase();
  if (!s) return 'Resign';
  if (s.includes('EVALUASI') || s.includes('FROUD') || s.includes('FRAUD') || s.includes('DIKELUARKAN') || s.includes('PHK') || s.includes('SP3') || s.includes('BERMASALAH') || s.includes('DIBERHENTIKAN')) {
    return 'Dikeluarkan';
  }
  if (s.includes('TIDAK PERPANJANG') || s.includes('BERAKHIR KONTRAK') || s.includes('HABIS KONTRAK') || s.includes('SELESAI KONTRAK') || s.includes('TIDAK DIPERPANJANG')) {
    return 'Habis Kontrak';
  }
  if (s.includes('DIORGANIK') || s.includes('ALIH STATUS') || s.includes('ORGANIK') || s.includes('SEBELUM HABIS')) {
    return 'Berhenti Sebelum Habis Kontrak';
  }
  if (s.includes('MUNDUR') || s.includes('MENGUNDURKAN')) {
    return 'Mengundurkan Diri';
  }
  return 'Resign';
}

function normalizeAreaName(val) {
  let s = cleanStr(val);
  s = s.replace(/PT BPR BKK JATENG \(Kota Tegal\)/i, 'PT BPR BKK JATENG (Cabang Kota Tegal)');
  s = s.replace(/PT BPR BKK JATENG \(Cabang Kota Salatiga\)/i, 'PT BPR BKK JATENG (Cabang Salatiga)');
  s = s.replace(/PT BPR BKK JATENG \(Cabang\s+/i, 'PT BPR BKK JATENG (Cabang ');
  s = s.replace(/PT BPR BKK JATENG \(KCU\)/i, 'PT BPR BKK JATENG (KC Utama)');
  s = s.replace(/PT BPR BKK JATENG \(KC\.?\s*Utama\)/i, 'PT BPR BKK JATENG (KC Utama)');
  return s;
}

const OFFICE_GEO_MAP = {
  'KCU': {
    kode: 'KCU',
    nama_area: 'PT BPR BKK JATENG (KC Utama)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - KC Utama Semarang',
    kab_kota: 'Kota Semarang',
    lat: -6.9791,
    lng: 110.4153,
  },
  'Kc. Rembang': {
    kode: 'RBG',
    nama_area: 'PT BPR BKK JATENG (Cabang Rembang)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Cabang Rembang',
    kab_kota: 'Kab. Rembang',
    lat: -6.7097,
    lng: 111.3347,
  },
  'Kc. Pati': {
    kode: 'PTI',
    nama_area: 'PT BPR BKK JATENG (Cabang Pati)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Cabang Pati',
    kab_kota: 'Kab. Pati',
    desa: 'Tayu Wetan',
    kecamatan: 'Tayu',
    kode_pos: '59155',
    lat: -6.5446,
    lng: 111.0528,
  },
  'Kc. Demak': {
    kode: 'DMK',
    nama_area: 'PT BPR BKK JATENG (Cabang Demak)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Cabang Demak',
    kab_kota: 'Kab. Demak',
    lat: -6.8948,
    lng: 110.6386,
  },
  'Kc. Kendal': {
    kode: 'KDL',
    nama_area: 'PT BPR BKK JATENG (Cabang Kendal)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Cabang Kendal',
    kab_kota: 'Kab. Kendal',
    lat: -6.9255,
    lng: 110.1812,
  },
  'Kc. Kota Salatiga': {
    kode: 'SLG',
    nama_area: 'PT BPR BKK JATENG (Cabang Salatiga)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Cabang Kota Salatiga',
    kab_kota: 'Kota Salatiga',
    desa: 'Sidorejo Lor',
    kecamatan: 'Sidorejo',
    kode_pos: '50714',
    lat: -7.3305,
    lng: 110.5084,
  },
  'Kc. Semarang': {
    kode: 'SMG',
    nama_area: 'PT BPR BKK JATENG (Cabang Semarang)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Cabang Semarang',
    kab_kota: 'Kab. Semarang',
    lat: -7.4193,
    lng: 110.5284,
  },
  'Kc. Wonogiri': {
    kode: 'WNG',
    nama_area: 'PT BPR BKK JATENG (Cabang Wonogiri)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Cabang Wonogiri',
    kab_kota: 'Kab. Wonogiri',
    desa: 'Giripurwo',
    kecamatan: 'Wonogiri',
    kode_pos: '57612',
    lat: -7.8142,
    lng: 110.9261,
  },
  'Kc. Kota Surakarta': {
    kode: 'SKA',
    nama_area: 'PT BPR BKK JATENG (Cabang Kota Surakarta)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Cabang Kota Surakarta',
    kab_kota: 'Kota Surakarta',
    lat: -7.5681,
    lng: 110.8286,
  },
  'Kc. Karanganyar': {
    kode: 'KRA',
    nama_area: 'PT BPR BKK JATENG (Cabang Karanganyar)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Cabang Karanganyar',
    kab_kota: 'Kab. Karanganyar',
    desa: 'Tegalgede',
    kecamatan: 'Karanganyar',
    kode_pos: '57714',
    lat: -7.5988,
    lng: 110.9504,
  },
  'Kc. Sukoharjo': {
    kode: 'SKH',
    nama_area: 'PT BPR BKK JATENG (Cabang Sukoharjo)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Cabang Sukoharjo',
    kab_kota: 'Kab. Sukoharjo',
    lat: -7.6815,
    lng: 110.8389,
  },
  'Kc. Sragen': {
    kode: 'SRG',
    nama_area: 'PT BPR BKK JATENG (Cabang Sragen)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Cabang Sragen',
    kab_kota: 'Kab. Sragen',
    lat: -7.3924,
    lng: 110.9522,
  },
  'Kc. Boyolali': {
    kode: 'BYL',
    nama_area: 'PT BPR BKK JATENG (Cabang Boyolali)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Cabang Boyolali',
    kab_kota: 'Kab. Boyolali',
    lat: -7.5335,
    lng: 110.6042,
  },
  'Kc. Magelang': {
    kode: 'MGL',
    nama_area: 'PT BPR BKK JATENG (Cabang Magelang)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Cabang Magelang',
    kab_kota: 'Kab. Magelang',
    lat: -7.5082,
    lng: 110.2227,
  },
  'Kc. Wonosobo': {
    kode: 'WSB',
    nama_area: 'PT BPR BKK JATENG (Cabang Wonosobo)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Cabang Wonosobo',
    kab_kota: 'Kab. Wonosobo',
    lat: -7.3881,
    lng: 109.9482,
  },
  'Kc. Purworejo': {
    kode: 'PWR',
    nama_area: 'PT BPR BKK JATENG (Cabang Purworejo)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Cabang Purworejo',
    kab_kota: 'Kab. Purworejo',
    lat: -7.7219,
    lng: 109.8529,
  },
  'Kc. Kebumen': {
    kode: 'KBM',
    nama_area: 'PT BPR BKK JATENG (Cabang Kebumen)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Cabang Kebumen',
    kab_kota: 'Kab. Kebumen',
    lat: -7.6512,
    lng: 109.6152,
  },
  'Kc. Banjarnegara': {
    kode: 'BNA',
    nama_area: 'PT BPR BKK JATENG (Cabang Banjarnegara)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Cabang Banjarnegara',
    kab_kota: 'Kab. Banjarnegara',
    lat: -7.3997,
    lng: 109.6968,
  },
  'Kc. Purbalingga': {
    kode: 'PBG',
    nama_area: 'PT BPR BKK JATENG (Cabang Purbalingga)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Cabang Purbalingga',
    kab_kota: 'Kab. Purbalingga',
    lat: -7.3036,
    lng: 109.4573,
  },
  'Kc. Banyumas': {
    kode: 'BMS',
    nama_area: 'PT BPR BKK JATENG (Cabang Banyumas)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Cabang Banyumas',
    kab_kota: 'Kab. Banyumas',
    lat: -7.4488,
    lng: 109.2546,
  },
  'Kc. Cilacap': {
    kode: 'CLP',
    nama_area: 'PT BPR BKK JATENG (Cabang Cilacap)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Cabang Cilacap',
    kab_kota: 'Kab. Cilacap',
    desa: 'Karangtengah',
    kecamatan: 'Sampang',
    kode_pos: '53273',
    lat: -7.5681,
    lng: 109.1932,
  },
  'Kc. Tegal': {
    kode: 'TGL',
    nama_area: 'PT BPR BKK JATENG (Cabang Tegal)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Cabang Tegal',
    kab_kota: 'Kab. Tegal',
    lat: -6.9815,
    lng: 109.1369,
  },
  'Kc. Brebes': {
    kode: 'BRB',
    nama_area: 'PT BPR BKK JATENG (Cabang Brebes)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Cabang Brebes',
    kab_kota: 'Kab. Brebes',
    lat: -6.8712,
    lng: 109.0422,
  },
  'Kc. Kota Tegal': {
    kode: 'KTG',
    nama_area: 'PT BPR BKK JATENG (Cabang Kota Tegal)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Cabang Kota Tegal',
    kab_kota: 'Kota Tegal',
    lat: -6.8594,
    lng: 109.1268,
  },
  'Kc. Pemalang': {
    kode: 'PML',
    nama_area: 'PT BPR BKK JATENG (Cabang Pemalang)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Cabang Pemalang',
    kab_kota: 'Kab. Pemalang',
    lat: -6.8898,
    lng: 109.3808,
  },
  'Kc. Kota Pekalongan': {
    kode: 'KPK',
    nama_area: 'PT BPR BKK JATENG (Cabang Kota Pekalongan)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Cabang Kota Pekalongan',
    kab_kota: 'Kota Pekalongan',
    lat: -6.8906,
    lng: 109.6695,
  },
  'Kc. Pekalongan': {
    kode: 'PKL',
    nama_area: 'PT BPR BKK JATENG (Cabang Pekalongan)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Cabang Pekalongan',
    kab_kota: 'Kab. Pekalongan',
    lat: -7.0268,
    lng: 109.5912,
  },
  'Kc. Batang': {
    kode: 'BTG',
    nama_area: 'PT BPR BKK JATENG (Cabang Batang)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Cabang Batang',
    kab_kota: 'Kab. Batang',
    desa: 'Bandar',
    kecamatan: 'Bandar',
    kode_pos: '51254',
    lat: -7.0285,
    lng: 109.7962,
  },
  'Kanwil Semarang': {
    kode: 'KW-SMG',
    nama_area: 'PT BPR BKK JATENG (Kanwil Semarang)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Kanwil Semarang (KC. Demak)',
    kab_kota: 'Kab. Demak',
    desa: 'Mangunjiwan',
    kecamatan: 'Demak',
    kode_pos: '59515',
    jalan_override: 'JL. Sultan Hadiwijaya No. 8 Demak (Kanwil Semarang)',
    lat: -6.8901,
    lng: 110.6422,
  },
  'Kanwil Solo Raya': {
    kode: 'KW-SLO',
    nama_area: 'PT BPR BKK JATENG (Kanwil Solo Raya)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Kanwil Solo Raya (KC. Sukoharjo)',
    kab_kota: 'Kab. Sukoharjo',
    desa: 'Sidorejo',
    kecamatan: 'Bendosari',
    kode_pos: '57563',
    jalan_override: 'JL. Bulakrejo - Gentan, Sidorejo, Bendosari, Sukoharjo (Kanwil Solo Raya)',
    lat: -7.6762,
    lng: 110.8442,
  },
  'Kanwil Banyumas': {
    kode: 'KW-BMS',
    nama_area: 'PT BPR BKK JATENG (Kanwil Banyumas)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Kanwil Banyumas (KC. Banjarnegara)',
    kab_kota: 'Kab. Banjarnegara',
    desa: 'Krandegan',
    kecamatan: 'Banjarnegara',
    kode_pos: '53414',
    jalan_override: 'JL. Pemuda No. 71 Banjarnegara (Kanwil Banyumas)',
    lat: -7.3945,
    lng: 109.7012,
  },
  'Kanwil Pekalongan': {
    kode: 'KW-PKL',
    nama_area: 'PT BPR BKK JATENG (Kanwil Pekalongan)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Kanwil Pekalongan (KC. Tegal)',
    kab_kota: 'Kab. Tegal',
    desa: 'Pakembaran',
    kecamatan: 'Slawi',
    kode_pos: '52415',
    jalan_override: 'JL. Ir. H. Juanda No. 10 B Pakembaran, Slawi (Kanwil Pekalongan)',
    lat: -6.9765,
    lng: 109.1415,
  },
};

function splitStreetAndNumber(rawStreet) {
  const s = cleanStr(rawStreet);
  if (!s) return { jalan: '-', nomor: '-' };
  const m = /^(.*?)\b(No\.?\s*[A-Za-z0-9\-/]+|KM\.?\s*\d+(?:\.\d+)?)\b(.*)$/i.exec(s);
  if (m) {
    return {
      jalan: cleanStr(`${m[1]} ${m[3]}`).replace(/,\s*$/, '') || s,
      nomor: cleanStr(m[2]),
    };
  }
  return { jalan: s, nomor: '-' };
}

function splitDesaKec(rawDesaKec, fallbackDesa = '-', fallbackKec = '-') {
  const s = cleanStr(rawDesaKec);
  if (!s) return { desa: fallbackDesa, kecamatan: fallbackKec };
  if (s.includes('/')) {
    const [a, b] = s.split('/').map(cleanStr);
    return { desa: a || fallbackDesa, kecamatan: b || fallbackKec };
  }
  const mKec = /^(.*?)\bKec\.?\s*(.+)$/i.exec(s);
  if (mKec) {
    return {
      desa: cleanStr(mKec[1].replace(/^(Kel\.?|Desa|Ds\.?)\s*/i, '').replace(/,$/, '')) || fallbackDesa,
      kecamatan: cleanStr(mKec[2].replace(/,$/, '')) || fallbackKec,
    };
  }
  return { desa: s, kecamatan: fallbackKec !== '-' ? fallbackKec : s };
}

function parseKabKota(rawKab, fallback) {
  const s = cleanStr(rawKab);
  if (!s) return fallback || 'Jawa Tengah';
  const m = /\(([^)]+)\)/.exec(s);
  if (m) return cleanStr(m[1]).replace(/\/Solo$/i, '');
  return s;
}

function parseExcelDataset() {
  const baseDir = ensureExtracted();
  const ss = parseSharedStrings(baseDir);

  const shPengaturan = parseSheet(baseDir, 'sheet1.xml', ss);
  const shOffices = parseSheet(baseDir, 'sheet3.xml', ss);
  const shKaryawan = parseSheet(baseDir, 'sheet4.xml', ss);
  const shResign = parseSheet(baseDir, 'sheet5.xml', ss);
  const sh2025 = parseSheet(baseDir, 'sheet7.xml', ss);

  const positions = [];
  const religions = [];
  for (let r = 7; r <= 60; r++) {
    const row = shPengaturan.get(r);
    if (!row) continue;
    const j = cleanStr(row.B);
    const a = cleanStr(row.C);
    if (j && !positions.includes(j)) positions.push(j);
    if (a && !religions.includes(a)) religions.push(a);
  }

  const offices = [];
  for (let r = 4; r <= 40; r++) {
    const row = shOffices.get(r);
    if (!row || !cleanStr(row.C)) continue;
    const key = cleanStr(row.C);
    const meta = OFFICE_GEO_MAP[key];
    if (!meta) {
      throw new Error(`Unknown office in sheet3 row ${r}: "${key}"`);
    }
    const rawStreet = meta.jalan_override || cleanStr(row.D);
    const { jalan, nomor } = splitStreetAndNumber(rawStreet);
    const { desa, kecamatan } = splitDesaKec(row.E, meta.desa || '-', meta.kecamatan || '-');
    const kabKota = parseKabKota(row.F, meta.kab_kota);
    const kodePos = expandScientificInt(row.G) || meta.kode_pos || '50132';

    offices.push({
      kode_kantor: meta.kode,
      nama_area: meta.nama_area,
      nama_kantor: meta.nama_kantor,
      nama_user: 'PT. BPR BKK Jateng (Perseroda)',
      alamat_user: 'Jl. Tanjung no 11A Sekayu Kota Semarang',
      nama_jalan: jalan,
      nomor_jalan: nomor,
      desa,
      kecamatan,
      kab_kota: kabKota,
      kode_pos: kodePos,
      nama_pimpinan: cleanStr(row.H) || '-',
      no_telp_kacab: normalizePhone(row.I),
      latitude: meta.lat,
      longitude: meta.lng,
    });
  }

  const pemalang = offices.find((o) => o.kode_kantor === 'PML');
  offices.push({
    kode_kantor: 'BDH',
    nama_area: 'PT BPR BKK JATENG (Cabang Bodeh - Pemalang)',
    nama_kantor: 'PT BPR BKK Jateng (Perseroda) - Cabang Bodeh Pemalang',
    nama_user: 'PT. BPR BKK Jateng (Perseroda)',
    alamat_user: 'Jl. Tanjung no 11A Sekayu Kota Semarang',
    nama_jalan: 'Jl. Raya Bodeh - Comal',
    nomor_jalan: '-',
    desa: 'Bodeh',
    kecamatan: 'Bodeh',
    kab_kota: 'Kab. Pemalang',
    kode_pos: '52365',
    nama_pimpinan: pemalang?.nama_pimpinan || 'SLAMET SUGIHARTO, SE',
    no_telp_kacab: pemalang?.no_telp_kacab || '081542456486',
    latitude: -6.9422,
    longitude: 109.5218,
  });

  const officeByArea = new Map(offices.map((o) => [o.nama_area.toLowerCase(), o]));
  const officeByKab = new Map();
  for (const o of offices) {
    const k = o.kab_kota.toLowerCase().replace(/^kab\.?\s*|^kota\.?\s*/i, '').trim();
    if (!officeByKab.has(k)) officeByKab.set(k, o);
  }

  const raw2025 = [];
  for (let r = 2; r <= 600; r++) {
    const row = sh2025.get(r);
    if (!row || !cleanStr(row.A)) continue;
    let nomorSurat = cleanStr(row.A).replace(/\/20255$/, '/2025');
    const nama = cleanStr(row.T || row.B);
    const nib = normalizeNib(row.C);
    const ktp = normalizeKtp(row.D);
    let mulai = parseFlexibleDate(row.L);
    let selesai = parseFlexibleDate(row.M);

    if (mulai && mulai.startsWith('2005-')) {
      mulai = '2025-' + mulai.slice(5);
    }
    if (mulai && selesai && selesai < mulai) {
      const prevYearStart = `${Number(mulai.slice(0, 4)) - 1}${mulai.slice(4)}`;
      const diffPrev = diffDaysISO(prevYearStart, selesai);
      if (diffPrev >= 80 && diffPrev <= 370) {
        mulai = prevYearStart;
      } else {
        const nextYearEnd = `${Number(selesai.slice(0, 4)) + 1}${selesai.slice(4)}`;
        const diffNext = diffDaysISO(mulai, nextYearEnd);
        if (diffNext >= 80 && diffNext <= 370) {
          selesai = nextYearEnd;
        } else {
          selesai = addMonthsISO(mulai, 6);
        }
      }
    }
    if (mulai && !selesai) {
      selesai = addMonthsISO(mulai, 6);
    }

    const durMatch = /(\d+)/.exec(cleanStr(row.K));
    const durasiBulan = durMatch ? Math.max(1, Number(durMatch[1])) : (mulai && selesai ? calcMonthsBetween(mulai, selesai) : 6);
    const upahPokok = Math.round(Number(row.P) || 0);
    const uangMakan = Math.round(Number(row.Q) || 20000);

    raw2025.push({
      rowNum: r,
      nomor_surat: nomorSurat,
      nama,
      namaUpper: nama.toUpperCase(),
      nib,
      ktp,
      ttlRaw: cleanStr(row.E),
      alamat: cleanStr(row.F),
      hp: normalizePhone(row.G),
      jabatan: cleanStr(row.N),
      lokasi: cleanStr(row.O),
      dibuatDi: cleanStr(row.R),
      tanggal_mulai: mulai,
      tanggal_selesai: selesai,
      durasi_bulan: durasiBulan,
      upah_pokok: upahPokok,
      uang_makan: uangMakan,
    });
  }

  const umkByKab = new Map();
  for (const p of raw2025) {
    if (p.upah_pokok > 1000000 && p.dibuatDi) {
      const k = p.dibuatDi.toLowerCase().replace(/^kab\.?\s*|^kota\.?\s*/i, '').trim();
      umkByKab.set(k, p.upah_pokok);
    }
  }

  const s2025ByName = new Map();
  for (const p of raw2025) {
    if (!s2025ByName.has(p.namaUpper)) s2025ByName.set(p.namaUpper, []);
    s2025ByName.get(p.namaUpper).push(p);
  }

  const employees = [];
  const usedNibs = new Set();

  for (let r = 6; r <= 200; r++) {
    const row = shKaryawan.get(r);
    if (!row || !cleanStr(row.E)) continue;

    const areaNorm = normalizeAreaName(row.D);
    const office = officeByArea.get(areaNorm.toLowerCase());
    if (!office) {
      throw new Error(`Active row ${r} (${row.E}): unmatched area "${row.D}" (norm: "${areaNorm}")`);
    }

    const nama = cleanStr(row.E);
    const namaUpper = nama.toUpperCase();
    const s2025Matches = s2025ByName.get(namaUpper) || [];

    let nib = normalizeNib(row.G);
    if (!/^\d{8}\.\d+/.test(nib) && s2025Matches.length > 0 && s2025Matches[0].nib) {
      nib = s2025Matches[0].nib;
    }

    let ktp = normalizeKtp(row.H);
    if (namaUpper === 'IRVAN AINUL UBAD' && s2025Matches.length > 0 && s2025Matches[0].ktp) {
      ktp = s2025Matches[0].ktp;
    }

    if (usedNibs.has(nib)) {
      let suffix = 2;
      while (usedNibs.has(`${nib}-${suffix}`)) suffix++;
      nib = `${nib}-${suffix}`;
    }
    usedNibs.add(nib);

    const ttl = parseTtl(row.I, s2025Matches[0]?.ttlRaw || '');
    const pkwtCols = ['Q', 'R', 'S', 'T', 'U', 'V'];
    const sheetPkwtDates = [];
    for (const c of pkwtCols) {
      const dt = parseFlexibleDate(row[c]);
      if (dt && !sheetPkwtDates.includes(dt)) {
        sheetPkwtDates.push(dt);
      }
    }
    sheetPkwtDates.sort();

    const selesaiKontrak = parseFlexibleDate(row.Y);
    const durasiDefault = Math.max(1, Math.round(Number(row.X) || 6));

    employees.push({
      excelRow: r,
      source: 'aktif',
      status_karyawan: 'aktif',
      office_kode: office.kode_kantor,
      office,
      nama_karyawan: nama,
      namaUpper,
      jabatan: normalizeJabatan(row.F, positions),
      nib,
      no_ktp: ktp || '-',
      tempat_lahir: ttl.tempat,
      tanggal_lahir: ttl.tanggal,
      alamat: cleanStr(row.J) || s2025Matches[0]?.alamat || '-',
      no_hp: normalizePhone(row.K),
      jenis_kelamin: normalizeGender(row.L),
      agama: normalizeAgama(row.M),
      status_pernikahan: normalizeStatusNikah(row.N),
      bank: cleanStr(row.O) || 'BCA',
      no_rekening: normalizeAccountNum(row.P) || '-',
      rekening_pribadi: normalizeAccountNum(row.AB) || '',
      note: cleanStr(row.AC).toLowerCase() === 'handover' ? 'Handover' : 'BSM',
      no_kpk_bpjstk: normalizeBpjs(row.AE, 11),
      no_jkn_bpjs_kes: normalizeBpjs(row.AF, 13),
      sheetPkwtDates,
      selesaiKontrak,
      durasiDefault,
      resignation: null,
    });
  }

  for (let r = 6; r <= 200; r++) {
    const row = shResign.get(r);
    if (!row || !cleanStr(row.D)) continue;

    const areaNorm = normalizeAreaName(row.C);
    const office = officeByArea.get(areaNorm.toLowerCase());
    if (!office) {
      throw new Error(`Resign row ${r} (${row.D}): unmatched area "${row.C}" (norm: "${areaNorm}")`);
    }

    const nama = cleanStr(row.D);
    const namaUpper = nama.toUpperCase();
    let nib = normalizeNib(row.F);
    if (!nib) nib = `RESIGN-${String(r).padStart(4, '0')}`;
    if (usedNibs.has(nib)) {
      let suffix = 2;
      while (usedNibs.has(`${nib}-${suffix}`)) suffix++;
      nib = `${nib}-${suffix}`;
    }
    usedNibs.add(nib);

    const ktp = normalizeKtp(row.G) || '-';
    const ttl = parseTtl(row.H);
    const joinDate = parseFlexibleDate(row.N) || '2024-04-16';
    const resignDate = parseFlexibleDate(row.O) || joinDate;
    const rawKet = cleanStr(row.P) || 'Resign';
    const kolomBantu = cleanStr(row.Q);

    employees.push({
      excelRow: r,
      source: 'resign',
      status_karyawan: 'keluar',
      office_kode: office.kode_kantor,
      office,
      nama_karyawan: nama,
      namaUpper,
      jabatan: normalizeJabatan(row.E, positions),
      nib,
      no_ktp: ktp,
      tempat_lahir: ttl.tempat,
      tanggal_lahir: ttl.tanggal,
      alamat: cleanStr(row.I) || '-',
      no_hp: normalizePhone(row.J),
      jenis_kelamin: normalizeGender(row.K),
      agama: normalizeAgama(row.L),
      status_pernikahan: 'Belum Menikah',
      bank: 'BCA',
      no_rekening: '-',
      rekening_pribadi: '',
      note: 'BSM',
      no_kpk_bpjstk: normalizeBpjs(row.M, 11),
      no_jkn_bpjs_kes: '',
      sheetPkwtDates: [joinDate],
      selesaiKontrak: null,
      durasiDefault: 6,
      resignation: {
        kategori_keluar: normalizeExitCategory(rawKet),
        tanggal_resign: resignDate,
        alasan: rawKet,
        keterangan_tambahan: kolomBantu ? `Periode Arsip Excel: ${kolomBantu}` : '',
        diproses_oleh: 'Import Excel BSM',
      },
    });
  }

  const empByNib = new Map();
  const empByKtp = new Map();
  const empByName = new Map();
  for (const e of employees) {
    empByNib.set(e.nib, e);
    if (e.no_ktp && e.no_ktp !== '-') {
      if (!empByKtp.has(e.no_ktp)) empByKtp.set(e.no_ktp, []);
      empByKtp.get(e.no_ktp).push(e);
    }
    if (!empByName.has(e.namaUpper)) empByName.set(e.namaUpper, []);
    empByName.get(e.namaUpper).push(e);
  }

  const NAME_ALIASES = {
    'WIZAROTIL MALIA': 'WIZAROTUL MALIA',
    'YOGI PRASETYA EDI': 'YOGI PRASETYA',
  };

  const emp2025Contracts = new Map(); // emp -> raw2025[]
  const unmatched2025 = [];

  for (const p of raw2025) {
    let target = null;
    if (p.nib && empByNib.has(p.nib)) {
      target = empByNib.get(p.nib);
    }
    if (!target && p.ktp && empByKtp.has(p.ktp)) {
      const candidates = empByKtp.get(p.ktp);
      target = candidates.find((c) => c.status_karyawan === 'aktif') || candidates[0];
    }
    if (!target) {
      const lookupName = NAME_ALIASES[p.namaUpper] || p.namaUpper;
      const candidates = empByName.get(lookupName) || [];
      target = candidates.find((c) => c.status_karyawan === 'aktif') || candidates[0] || null;
    }

    if (!target) {
      unmatched2025.push(p);
      continue;
    }

    if (target.source === 'resign' && p.ttlRaw && target.tempat_lahir === 'Jawa Tengah') {
      const parsed = parseTtl(p.ttlRaw);
      target.tempat_lahir = parsed.tempat;
      target.tanggal_lahir = parsed.tanggal;
    }

    if (!emp2025Contracts.has(target)) emp2025Contracts.set(target, []);
    emp2025Contracts.get(target).push(p);
  }

  let fallbackSeq = 1;
  let totalContracts = 0;
  let contractsFrom2025 = 0;

  for (const emp of employees) {
    const kabKey = emp.office.kab_kota.toLowerCase().replace(/^kab\.?\s*|^kota\.?\s*/i, '').trim();
    const defaultUmk = umkByKab.get(kabKey) || 2386305;
    const matched2025 = (emp2025Contracts.get(emp) || [])
      .filter((c) => c.tanggal_mulai)
      .sort((a, b) => a.tanggal_mulai.localeCompare(b.tanggal_mulai));

    const unique2025 = [];
    for (const c of matched2025) {
      const dup = unique2025.find(
        (u) => u.nomor_surat === c.nomor_surat || Math.abs(diffDaysISO(u.tanggal_mulai, c.tanggal_mulai)) <= 5
      );
      if (!dup) {
        unique2025.push(c);
      } else if (c.upah_pokok > dup.upah_pokok) {
        Object.assign(dup, c);
      }
    }

    const merged = [];
    const used2025 = new Set();

    for (let i = 0; i < emp.sheetPkwtDates.length; i++) {
      const startIso = emp.sheetPkwtDates[i];
      const matchIdx = unique2025.findIndex(
        (c, idx) => !used2025.has(idx) && Math.abs(diffDaysISO(startIso, c.tanggal_mulai)) <= 15
      );
      if (matchIdx !== -1) {
        used2025.add(matchIdx);
        const m = unique2025[matchIdx];
        merged.push({
          nomor_surat: m.nomor_surat,
          tanggal_mulai: m.tanggal_mulai,
          durasi_bulan: m.durasi_bulan,
          tanggal_selesai: m.tanggal_selesai,
          upah_pokok: m.upah_pokok || defaultUmk,
          uang_makan: m.uang_makan || 20000,
          keterangan: `SPKWT Excel 2025 (${m.dibuatDi || emp.office.kab_kota})`,
          from2025: true,
        });
      } else {
        const nextStart = emp.sheetPkwtDates[i + 1];
        let endIso;
        let durasi = emp.durasiDefault || 6;
        if (nextStart) {
          const [ny, nm, nd] = nextStart.split('-').map(Number);
          const prevDay = new Date(Date.UTC(ny, nm - 1, nd - 1));
          endIso = prevDay.toISOString().slice(0, 10);
          durasi = calcMonthsBetween(startIso, endIso);
        } else if (emp.selesaiKontrak && emp.selesaiKontrak > startIso) {
          endIso = emp.selesaiKontrak;
          durasi = calcMonthsBetween(startIso, endIso);
        } else {
          endIso = addMonthsISO(startIso, durasi);
        }
        const dt = new Date(`${startIso}T00:00:00Z`);
        const loc = emp.office.kab_kota.toUpperCase().replace(/\s+/g, '.').replace(/\.+/g, '.');
        const nomor = `${String(fallbackSeq++).padStart(4, '0')}/${loc}/SHRD-SPKWT/BPRBKKJATENG/${toRoman(dt.getUTCMonth() + 1)}/${dt.getUTCFullYear()}`;
        merged.push({
          nomor_surat: nomor,
          tanggal_mulai: startIso,
          durasi_bulan: durasi,
          tanggal_selesai: endIso,
          upah_pokok: defaultUmk,
          uang_makan: 20000,
          keterangan: i === 0 ? 'Kontrak Awal PKWT 1 (Data Karyawan)' : `Perpanjangan PKWT ${i + 1} (Data Karyawan)`,
          from2025: false,
        });
      }
    }

    unique2025.forEach((m, idx) => {
      if (used2025.has(idx)) return;
      merged.push({
        nomor_surat: m.nomor_surat,
        tanggal_mulai: m.tanggal_mulai,
        durasi_bulan: m.durasi_bulan,
        tanggal_selesai: m.tanggal_selesai,
        upah_pokok: m.upah_pokok || defaultUmk,
        uang_makan: m.uang_makan || 20000,
        keterangan: `SPKWT Excel 2025 (${m.dibuatDi || emp.office.kab_kota})`,
        from2025: true,
      });
    });

    merged.sort((a, b) => a.tanggal_mulai.localeCompare(b.tanggal_mulai));

    if (emp.status_karyawan === 'aktif' && merged.length > 0 && emp.selesaiKontrak) {
      const latest = merged[merged.length - 1];
      if (!latest.from2025 && emp.selesaiKontrak > latest.tanggal_mulai) {
        latest.tanggal_selesai = emp.selesaiKontrak;
        latest.durasi_bulan = calcMonthsBetween(latest.tanggal_mulai, latest.tanggal_selesai);
      }
    }

    emp.pkwts = merged.map((c, idx) => {
      totalContracts++;
      if (c.from2025) contractsFrom2025++;
      return {
        pkwt_ke: idx + 1,
        nomor_surat: c.nomor_surat,
        tanggal_mulai: c.tanggal_mulai,
        durasi_bulan: Math.max(1, c.durasi_bulan),
        tanggal_selesai: c.tanggal_selesai,
        upah_pokok: c.upah_pokok,
        uang_makan: c.uang_makan,
        keterangan: c.keterangan,
      };
    });
  }

  return {
    positions,
    religions,
    offices,
    employees,
    stats: {
      positions: positions.length,
      religions: religions.length,
      offices: offices.length,
      activeEmployees: employees.filter((e) => e.status_karyawan === 'aktif').length,
      resignedEmployees: employees.filter((e) => e.status_karyawan === 'keluar').length,
      totalEmployees: employees.length,
      totalContracts,
      contractsFrom2025,
      raw2025Total: raw2025.length,
      matched2025Rows: raw2025.length - unmatched2025.length,
      unmatched2025,
    },
  };
}

function sqlStr(v) {
  if (v === null || v === undefined) return 'NULL';
  return `'${String(v).replace(/'/g, "''")}'`;
}

function sqlMyStr(v) {
  if (v === null || v === undefined) return 'NULL';
  return `'${String(v).replace(/\\/g, '\\\\').replace(/'/g, "''").replace(/\r?\n/g, ' ')}'`;
}

function generateSqlFiles(db) {
  const offices = db.prepare('SELECT * FROM offices ORDER BY id ASC').all();
  const positions = db.prepare('SELECT * FROM positions ORDER BY id ASC').all();
  const religions = db.prepare('SELECT * FROM religions ORDER BY id ASC').all();
  const employees = db.prepare('SELECT * FROM employees ORDER BY id ASC').all();
  const pkwts = db.prepare('SELECT * FROM pkwt_contracts ORDER BY id ASC').all();
  const resigns = db.prepare('SELECT * FROM resignations ORDER BY id ASC').all();
  const resignHist = db.prepare('SELECT * FROM resignation_history ORDER BY id ASC').all();
  const settings = db.prepare('SELECT * FROM app_settings ORDER BY setting_key ASC').all();
  const users = db.prepare('SELECT * FROM users ORDER BY id ASC').all();
  const activities = db.prepare('SELECT * FROM activity_logs ORDER BY id ASC').all();

  const aktifCount = employees.filter((e) => e.status_karyawan === 'aktif').length;
  const keluarCount = employees.filter((e) => e.status_karyawan === 'keluar').length;

  const schemaPg = `-- ============================================================================
-- DATA KARYAWAN BSM — POSTGRESQL / SUPABASE SCHEMA (v3.0 — REAL EXCEL BPR BKK)
-- PT. Bintang Service Management (One BSM HRIS & PKWT Console)
-- ============================================================================

CREATE TABLE IF NOT EXISTS offices (
    id              SERIAL PRIMARY KEY,
    kode_kantor     VARCHAR(16)  NOT NULL UNIQUE,
    nama_area       VARCHAR(120) NOT NULL UNIQUE,
    nama_kantor     VARCHAR(200) NOT NULL,
    nama_user       VARCHAR(180) NOT NULL DEFAULT 'PT. BPR BKK Jateng (Perseroda)',
    alamat_user     TEXT         NOT NULL DEFAULT 'Jl. Tanjung no 11A Sekayu Kota Semarang',
    nama_jalan      VARCHAR(240) NOT NULL,
    nomor_jalan     VARCHAR(60)  NOT NULL,
    desa            VARCHAR(120) NOT NULL,
    kecamatan       VARCHAR(120) NOT NULL,
    kab_kota        VARCHAR(120) NOT NULL,
    kode_pos        VARCHAR(15)  NOT NULL,
    nama_pimpinan   VARCHAR(140) NOT NULL,
    no_telp_kacab   VARCHAR(40)  NOT NULL,
    latitude        DOUBLE PRECISION NOT NULL DEFAULT -6.9667,
    longitude       DOUBLE PRECISION NOT NULL DEFAULT 110.4167,
    min_manpower    INTEGER NOT NULL DEFAULT 0,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE offices ADD COLUMN IF NOT EXISTS min_manpower INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS positions (
    id              SERIAL PRIMARY KEY,
    nama_jabatan    VARCHAR(120) NOT NULL UNIQUE,
    departemen      VARCHAR(80)  NOT NULL DEFAULT 'Operasional',
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS religions (
    id              SERIAL PRIMARY KEY,
    nama_agama      VARCHAR(60)  NOT NULL UNIQUE,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS employees (
    id                  SERIAL PRIMARY KEY,
    office_id           INTEGER      NOT NULL REFERENCES offices(id) ON UPDATE CASCADE ON DELETE RESTRICT,
    nama_karyawan       VARCHAR(150) NOT NULL,
    jabatan             VARCHAR(120) NOT NULL,
    nib                 VARCHAR(40)  NOT NULL UNIQUE,
    no_ktp              VARCHAR(30)  NOT NULL,
    tempat_lahir        VARCHAR(120) NOT NULL,
    tanggal_lahir       DATE         NOT NULL,
    alamat              TEXT         NOT NULL,
    no_hp               VARCHAR(40)  NOT NULL,
    jenis_kelamin       VARCHAR(20)  NOT NULL CHECK (jenis_kelamin IN ('Laki-laki', 'Perempuan')),
    agama               VARCHAR(40)  NOT NULL,
    status_pernikahan   VARCHAR(40)  NOT NULL,
    bank                VARCHAR(60)  NOT NULL,
    no_rekening         VARCHAR(60)  NOT NULL,
    rekening_pribadi    VARCHAR(120) NOT NULL DEFAULT '',
    note                VARCHAR(20)  NOT NULL DEFAULT 'BSM' CHECK (note IN ('BSM', 'Handover')),
    no_kpk_bpjstk       VARCHAR(50)  NOT NULL DEFAULT '',
    no_jkn_bpjs_kes     VARCHAR(50)  NOT NULL DEFAULT '',
    status_karyawan     VARCHAR(20)  NOT NULL DEFAULT 'aktif' CHECK (status_karyawan IN ('aktif', 'keluar')),
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Pastikan constraint lama no_ktp UNIQUE dilepas agar karyawan rehire (KTP sama, NIB baru) bisa masuk
ALTER TABLE employees DROP CONSTRAINT IF EXISTS employees_no_ktp_key;

CREATE INDEX IF NOT EXISTS idx_employees_office_id ON employees(office_id);
CREATE INDEX IF NOT EXISTS idx_employees_status    ON employees(status_karyawan);
CREATE INDEX IF NOT EXISTS idx_employees_ktp       ON employees(no_ktp);

CREATE TABLE IF NOT EXISTS pkwt_contracts (
    id                  SERIAL PRIMARY KEY,
    employee_id         INTEGER      NOT NULL REFERENCES employees(id) ON UPDATE CASCADE ON DELETE CASCADE,
    pkwt_ke             INTEGER      NOT NULL CHECK (pkwt_ke >= 1),
    nomor_surat         VARCHAR(160) NOT NULL,
    tanggal_mulai       DATE         NOT NULL,
    durasi_bulan        INTEGER      NOT NULL CHECK (durasi_bulan >= 1),
    tanggal_selesai     DATE         NOT NULL,
    upah_pokok          NUMERIC(14,0) NOT NULL DEFAULT 2386305,
    uang_makan          NUMERIC(14,0) NOT NULL DEFAULT 20000,
    keterangan          TEXT         NOT NULL DEFAULT '',
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    UNIQUE (employee_id, pkwt_ke)
);

CREATE INDEX IF NOT EXISTS idx_pkwt_employee_id     ON pkwt_contracts(employee_id);
CREATE INDEX IF NOT EXISTS idx_pkwt_nomor_surat     ON pkwt_contracts(nomor_surat);
CREATE INDEX IF NOT EXISTS idx_pkwt_tanggal_selesai ON pkwt_contracts(tanggal_selesai);

CREATE TABLE IF NOT EXISTS resignations (
    id                  SERIAL PRIMARY KEY,
    employee_id         INTEGER      NOT NULL UNIQUE REFERENCES employees(id) ON UPDATE CASCADE ON DELETE CASCADE,
    kategori_keluar     VARCHAR(60)  NOT NULL CHECK (kategori_keluar IN ('Resign', 'Mengundurkan Diri', 'Dikeluarkan', 'Habis Kontrak', 'Berhenti Sebelum Habis Kontrak')),
    tanggal_resign      DATE         NOT NULL,
    alasan              TEXT         NOT NULL DEFAULT '',
    keterangan_tambahan TEXT         NOT NULL DEFAULT '',
    diproses_oleh       VARCHAR(100) NOT NULL DEFAULT 'HR Admin',
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS resignation_history (
    id                  SERIAL PRIMARY KEY,
    employee_id         INTEGER      NOT NULL REFERENCES employees(id) ON UPDATE CASCADE ON DELETE CASCADE,
    kategori_keluar     VARCHAR(60)  NOT NULL,
    tanggal_resign      DATE         NOT NULL,
    alasan              TEXT         NOT NULL DEFAULT '',
    keterangan_tambahan TEXT         NOT NULL DEFAULT '',
    status_riwayat      VARCHAR(20)  NOT NULL DEFAULT 'aktif_keluar' CHECK (status_riwayat IN ('aktif_keluar', 'dibatalkan')),
    dibatalkan_pada     TIMESTAMPTZ,
    alasan_pembatalan   TEXT         NOT NULL DEFAULT '',
    diproses_oleh       VARCHAR(100) NOT NULL DEFAULT 'HR Admin',
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_resign_hist_emp ON resignation_history(employee_id);

CREATE TABLE IF NOT EXISTS activity_logs (
    id            SERIAL PRIMARY KEY,
    event_type    VARCHAR(50)  NOT NULL,
    entity_type   VARCHAR(40)  NOT NULL DEFAULT 'employee',
    entity_id     INTEGER,
    employee_name VARCHAR(150) NOT NULL DEFAULT '',
    employee_nib  VARCHAR(40)  NOT NULL DEFAULT '',
    actor         VARCHAR(100) NOT NULL DEFAULT 'HR Admin',
    summary       VARCHAR(255) NOT NULL,
    details       TEXT         NOT NULL DEFAULT '',
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_activity_created ON activity_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS app_settings (
    setting_key   VARCHAR(80) PRIMARY KEY,
    setting_value TEXT        NOT NULL DEFAULT '',
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
    id            SERIAL PRIMARY KEY,
    email         VARCHAR(160) NOT NULL UNIQUE,
    name          VARCHAR(140) NOT NULL,
    avatar_url    TEXT         NOT NULL DEFAULT '',
    password_hash TEXT         NOT NULL DEFAULT '',
    auth_provider VARCHAR(20)  NOT NULL DEFAULT 'email' CHECK (auth_provider IN ('google', 'email')),
    google_sub    VARCHAR(120) NOT NULL DEFAULT '',
    role          VARCHAR(20)  NOT NULL DEFAULT 'admin' CHECK (role IN ('master', 'admin')),
    status        VARCHAR(20)  NOT NULL DEFAULT 'pending' CHECK (status IN ('active', 'pending', 'disabled')),
    approved_by   VARCHAR(140) NOT NULL DEFAULT '',
    approved_at   TIMESTAMPTZ,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
    token         VARCHAR(128) PRIMARY KEY,
    user_id       INTEGER      NOT NULL REFERENCES users(id) ON UPDATE CASCADE ON DELETE CASCADE,
    expires_at    TIMESTAMPTZ  NOT NULL,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Izin akses API untuk Supabase service_role
GRANT USAGE ON SCHEMA public TO service_role, authenticated, anon;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;
`;

  fs.writeFileSync(path.resolve(WORKSPACE_DIR, 'database/schema.sql'), schemaPg, 'utf8');

  const pgLines = [
    '-- ============================================================================',
    '-- DATA KARYAWAN BSM — FULL POSTGRESQL / SUPABASE DATABASE (REAL EXCEL BPR BKK)',
    '-- Sumber : Master_Dakar_PT_BPR_BKK_Jateng_(Perseroda).xlsx',
    `-- Isi    : ${offices.length} Kantor/Area, ${positions.length} Jabatan, ${religions.length} Agama, ${employees.length} Karyawan (${aktifCount} Aktif + ${keluarCount} Resign), ${pkwts.length} Kontrak PKWT`,
    '-- Aman dijalankan ulang: otomatis membersihkan data lama & mengisi data real Excel.',
    '-- ============================================================================',
    '',
    'BEGIN;',
    '',
    schemaPg,
    '-- Kosongkan data dummy/lama sebelum mengisi data real Excel (aman dijalankan berulang)',
    'TRUNCATE TABLE resignation_history, resignations, pkwt_contracts, employees, offices, positions, religions, activity_logs RESTART IDENTITY CASCADE;',
    '',
    '-- 1. PENGATURAN SISTEM (APP SETTINGS)',
  ];

  for (const s of settings) {
    pgLines.push(
      `INSERT INTO app_settings (setting_key, setting_value) VALUES (${sqlStr(s.setting_key)}, ${sqlStr(s.setting_value)}) ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = NOW();`
    );
  }

  pgLines.push('', '-- 2. MASTER JABATAN (PENGATURAN)');
  for (const p of positions) {
    pgLines.push(
      `INSERT INTO positions (id, nama_jabatan, departemen) VALUES (${p.id}, ${sqlStr(p.nama_jabatan)}, ${sqlStr(p.departemen)}) ON CONFLICT (nama_jabatan) DO NOTHING;`
    );
  }

  pgLines.push('', '-- 3. MASTER AGAMA (PENGATURAN)');
  for (const r of religions) {
    pgLines.push(
      `INSERT INTO religions (id, nama_agama) VALUES (${r.id}, ${sqlStr(r.nama_agama)}) ON CONFLICT (nama_agama) DO NOTHING;`
    );
  }

  pgLines.push('', '-- 4. DATABASE KANTOR & LIST AREA (ALAMAT KANTOR BPR BKK + KANWIL)');
  for (const o of offices) {
    pgLines.push(
      `INSERT INTO offices (id, kode_kantor, nama_area, nama_kantor, nama_user, alamat_user, nama_jalan, nomor_jalan, desa, kecamatan, kab_kota, kode_pos, nama_pimpinan, no_telp_kacab, latitude, longitude, min_manpower) VALUES (${o.id}, ${sqlStr(o.kode_kantor)}, ${sqlStr(o.nama_area)}, ${sqlStr(o.nama_kantor)}, ${sqlStr(o.nama_user)}, ${sqlStr(o.alamat_user)}, ${sqlStr(o.nama_jalan)}, ${sqlStr(o.nomor_jalan)}, ${sqlStr(o.desa)}, ${sqlStr(o.kecamatan)}, ${sqlStr(o.kab_kota)}, ${sqlStr(o.kode_pos)}, ${sqlStr(o.nama_pimpinan)}, ${sqlStr(o.no_telp_kacab)}, ${o.latitude}, ${o.longitude}, ${o.min_manpower ?? 0}) ON CONFLICT (id) DO NOTHING;`
    );
  }

  pgLines.push('', `-- 5. DATA KARYAWAN (${aktifCount} AKTIF + ${keluarCount} KELUAR/RESIGN)`);
  for (const e of employees) {
    pgLines.push(
      `INSERT INTO employees (id, office_id, nama_karyawan, jabatan, nib, no_ktp, tempat_lahir, tanggal_lahir, alamat, no_hp, jenis_kelamin, agama, status_pernikahan, bank, no_rekening, rekening_pribadi, note, no_kpk_bpjstk, no_jkn_bpjs_kes, status_karyawan) VALUES (${e.id}, ${e.office_id}, ${sqlStr(e.nama_karyawan)}, ${sqlStr(e.jabatan)}, ${sqlStr(e.nib)}, ${sqlStr(e.no_ktp)}, ${sqlStr(e.tempat_lahir)}, ${sqlStr(e.tanggal_lahir)}, ${sqlStr(e.alamat)}, ${sqlStr(e.no_hp)}, ${sqlStr(e.jenis_kelamin)}, ${sqlStr(e.agama)}, ${sqlStr(e.status_pernikahan)}, ${sqlStr(e.bank)}, ${sqlStr(e.no_rekening)}, ${sqlStr(e.rekening_pribadi)}, ${sqlStr(e.note)}, ${sqlStr(e.no_kpk_bpjstk)}, ${sqlStr(e.no_jkn_bpjs_kes)}, ${sqlStr(e.status_karyawan)}) ON CONFLICT (id) DO NOTHING;`
    );
  }

  pgLines.push('', `-- 6. KONTRAK PKWT TERSELARAS DENGAN SHEET 2025 (${pkwts.length} BARIS)`);
  for (const p of pkwts) {
    pgLines.push(
      `INSERT INTO pkwt_contracts (id, employee_id, pkwt_ke, nomor_surat, tanggal_mulai, durasi_bulan, tanggal_selesai, upah_pokok, uang_makan, keterangan) VALUES (${p.id}, ${p.employee_id}, ${p.pkwt_ke}, ${sqlStr(p.nomor_surat)}, ${sqlStr(p.tanggal_mulai)}, ${p.durasi_bulan}, ${sqlStr(p.tanggal_selesai)}, ${p.upah_pokok}, ${p.uang_makan}, ${sqlStr(p.keterangan)}) ON CONFLICT (id) DO NOTHING;`
    );
  }

  pgLines.push('', `-- 7. DATA KARYAWAN RESIGN / KELUAR (${resigns.length} BARIS)`);
  for (const r of resigns) {
    pgLines.push(
      `INSERT INTO resignations (id, employee_id, kategori_keluar, tanggal_resign, alasan, keterangan_tambahan, diproses_oleh) VALUES (${r.id}, ${r.employee_id}, ${sqlStr(r.kategori_keluar)}, ${sqlStr(r.tanggal_resign)}, ${sqlStr(r.alasan)}, ${sqlStr(r.keterangan_tambahan)}, ${sqlStr(r.diproses_oleh)}) ON CONFLICT (id) DO NOTHING;`
    );
  }

  pgLines.push('', `-- 8. RIWAYAT AUDIT RESIGN (${resignHist.length} BARIS)`);
  for (const h of resignHist) {
    pgLines.push(
      `INSERT INTO resignation_history (id, employee_id, kategori_keluar, tanggal_resign, alasan, keterangan_tambahan, status_riwayat, dibatalkan_pada, alasan_pembatalan, diproses_oleh) VALUES (${h.id}, ${h.employee_id}, ${sqlStr(h.kategori_keluar)}, ${sqlStr(h.tanggal_resign)}, ${sqlStr(h.alasan)}, ${sqlStr(h.keterangan_tambahan)}, ${sqlStr(h.status_riwayat)}, ${sqlStr(h.dibatalkan_pada)}, ${sqlStr(h.alasan_pembatalan)}, ${sqlStr(h.diproses_oleh)}) ON CONFLICT (id) DO NOTHING;`
    );
  }

  pgLines.push('');
  for (const u of users) {
    pgLines.push(
      `INSERT INTO users (email, name, avatar_url, password_hash, auth_provider, google_sub, role, status, approved_by, approved_at) VALUES (${sqlStr(u.email)}, ${sqlStr(u.name)}, ${sqlStr(u.avatar_url)}, ${sqlStr(u.password_hash)}, ${sqlStr(u.auth_provider)}, ${sqlStr(u.google_sub)}, ${sqlStr(u.role)}, ${sqlStr(u.status)}, ${sqlStr(u.approved_by)}, ${sqlStr(u.approved_at)}) ON CONFLICT (email) DO NOTHING;`
    );
  }

  pgLines.push('', '-- 10. LOG AKTIVITAS');
  for (const a of activities) {
    pgLines.push(
      `INSERT INTO activity_logs (id, event_type, entity_type, entity_id, employee_name, employee_nib, actor, summary, details) VALUES (${a.id}, ${sqlStr(a.event_type)}, ${sqlStr(a.entity_type)}, ${a.entity_id ?? 'NULL'}, ${sqlStr(a.employee_name)}, ${sqlStr(a.employee_nib)}, ${sqlStr(a.actor)}, ${sqlStr(a.summary)}, ${sqlStr(a.details)}) ON CONFLICT (id) DO NOTHING;`
    );
  }

  pgLines.push(
    '',
    '-- Sinkronkan seluruh sequence PostgreSQL',
    "SELECT setval(pg_get_serial_sequence('offices', 'id'), COALESCE((SELECT MAX(id) FROM offices), 1));",
    "SELECT setval(pg_get_serial_sequence('positions', 'id'), COALESCE((SELECT MAX(id) FROM positions), 1));",
    "SELECT setval(pg_get_serial_sequence('religions', 'id'), COALESCE((SELECT MAX(id) FROM religions), 1));",
    "SELECT setval(pg_get_serial_sequence('employees', 'id'), COALESCE((SELECT MAX(id) FROM employees), 1));",
    "SELECT setval(pg_get_serial_sequence('pkwt_contracts', 'id'), COALESCE((SELECT MAX(id) FROM pkwt_contracts), 1));",
    "SELECT setval(pg_get_serial_sequence('resignations', 'id'), COALESCE((SELECT MAX(id) FROM resignations), 1));",
    "SELECT setval(pg_get_serial_sequence('resignation_history', 'id'), COALESCE((SELECT MAX(id) FROM resignation_history), 1));",
    "SELECT setval(pg_get_serial_sequence('activity_logs', 'id'), COALESCE((SELECT MAX(id) FROM activity_logs), 1));",
    "SELECT setval(pg_get_serial_sequence('users', 'id'), COALESCE((SELECT MAX(id) FROM users), 1));",
    '',
    'COMMIT;',
    ''
  );

  fs.writeFileSync(path.resolve(WORKSPACE_DIR, 'database/bsm_hris_postgres.sql'), pgLines.join('\n'), 'utf8');

  const myLines = [
    '-- ============================================================================',
    '-- DATA KARYAWAN BSM — FULL MYSQL 8 / MARIADB DATABASE (REAL EXCEL BPR BKK)',
    '-- Sumber : Master_Dakar_PT_BPR_BKK_Jateng_(Perseroda).xlsx',
    `-- Isi    : ${offices.length} Kantor/Area, ${positions.length} Jabatan, ${religions.length} Agama, ${employees.length} Karyawan (${aktifCount} Aktif + ${keluarCount} Resign), ${pkwts.length} Kontrak PKWT`,
    '-- ============================================================================',
    '',
    'SET NAMES utf8mb4;',
    'SET FOREIGN_KEY_CHECKS = 0;',
    '',
    'CREATE DATABASE IF NOT EXISTS `bsm_hris` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;',
    'USE `bsm_hris`;',
    '',
    'DROP TABLE IF EXISTS `sessions`, `resignation_history`, `resignations`, `pkwt_contracts`, `employees`, `offices`, `positions`, `religions`, `activity_logs`, `app_settings`, `users`;',
    '',
    `CREATE TABLE offices (
  id INT AUTO_INCREMENT PRIMARY KEY,
  kode_kantor VARCHAR(16) NOT NULL UNIQUE,
  nama_area VARCHAR(120) NOT NULL UNIQUE,
  nama_kantor VARCHAR(200) NOT NULL,
  nama_user VARCHAR(180) NOT NULL DEFAULT 'PT. BPR BKK Jateng (Perseroda)',
  alamat_user TEXT NOT NULL,
  nama_jalan VARCHAR(240) NOT NULL,
  nomor_jalan VARCHAR(60) NOT NULL,
  desa VARCHAR(120) NOT NULL,
  kecamatan VARCHAR(120) NOT NULL,
  kab_kota VARCHAR(120) NOT NULL,
  kode_pos VARCHAR(15) NOT NULL,
  nama_pimpinan VARCHAR(140) NOT NULL,
  no_telp_kacab VARCHAR(40) NOT NULL,
  latitude DOUBLE NOT NULL DEFAULT -6.9667,
  longitude DOUBLE NOT NULL DEFAULT 110.4167,
  min_manpower INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
    '',
    `CREATE TABLE positions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nama_jabatan VARCHAR(120) NOT NULL UNIQUE,
  departemen VARCHAR(80) NOT NULL DEFAULT 'Operasional',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
    '',
    `CREATE TABLE religions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nama_agama VARCHAR(60) NOT NULL UNIQUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
    '',
    `CREATE TABLE employees (
  id INT AUTO_INCREMENT PRIMARY KEY,
  office_id INT NOT NULL,
  nama_karyawan VARCHAR(150) NOT NULL,
  jabatan VARCHAR(120) NOT NULL,
  nib VARCHAR(40) NOT NULL UNIQUE,
  no_ktp VARCHAR(30) NOT NULL,
  tempat_lahir VARCHAR(120) NOT NULL,
  tanggal_lahir DATE NOT NULL,
  alamat TEXT NOT NULL,
  no_hp VARCHAR(40) NOT NULL,
  jenis_kelamin ENUM('Laki-laki','Perempuan') NOT NULL,
  agama VARCHAR(40) NOT NULL,
  status_pernikahan VARCHAR(40) NOT NULL,
  bank VARCHAR(60) NOT NULL,
  no_rekening VARCHAR(60) NOT NULL,
  rekening_pribadi VARCHAR(120) NOT NULL DEFAULT '',
  note ENUM('BSM','Handover') NOT NULL DEFAULT 'BSM',
  no_kpk_bpjstk VARCHAR(50) NOT NULL DEFAULT '',
  no_jkn_bpjs_kes VARCHAR(50) NOT NULL DEFAULT '',
  status_karyawan ENUM('aktif','keluar') NOT NULL DEFAULT 'aktif',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_employees_office (office_id),
  INDEX idx_employees_status (status_karyawan),
  INDEX idx_employees_ktp (no_ktp),
  CONSTRAINT fk_emp_office FOREIGN KEY (office_id) REFERENCES offices(id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
    '',
    `CREATE TABLE pkwt_contracts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  employee_id INT NOT NULL,
  pkwt_ke INT NOT NULL,
  nomor_surat VARCHAR(160) NOT NULL,
  tanggal_mulai DATE NOT NULL,
  durasi_bulan INT NOT NULL,
  tanggal_selesai DATE NOT NULL,
  upah_pokok BIGINT NOT NULL DEFAULT 2386305,
  uang_makan BIGINT NOT NULL DEFAULT 20000,
  keterangan TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_emp_pkwt (employee_id, pkwt_ke),
  INDEX idx_pkwt_nomor (nomor_surat),
  INDEX idx_pkwt_selesai (tanggal_selesai),
  CONSTRAINT fk_pkwt_emp FOREIGN KEY (employee_id) REFERENCES employees(id) ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
    '',
    `CREATE TABLE resignations (
  id INT AUTO_INCREMENT PRIMARY KEY,
  employee_id INT NOT NULL UNIQUE,
  kategori_keluar VARCHAR(60) NOT NULL,
  tanggal_resign DATE NOT NULL,
  alasan TEXT NOT NULL,
  keterangan_tambahan TEXT NOT NULL,
  diproses_oleh VARCHAR(100) NOT NULL DEFAULT 'HR Admin',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_resign_emp FOREIGN KEY (employee_id) REFERENCES employees(id) ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
    '',
    `CREATE TABLE resignation_history (
  id INT AUTO_INCREMENT PRIMARY KEY,
  employee_id INT NOT NULL,
  kategori_keluar VARCHAR(60) NOT NULL,
  tanggal_resign DATE NOT NULL,
  alasan TEXT NOT NULL,
  keterangan_tambahan TEXT NOT NULL,
  status_riwayat ENUM('aktif_keluar','dibatalkan') NOT NULL DEFAULT 'aktif_keluar',
  dibatalkan_pada DATETIME NULL,
  alasan_pembatalan TEXT NOT NULL,
  diproses_oleh VARCHAR(100) NOT NULL DEFAULT 'HR Admin',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_resign_hist_emp (employee_id),
  CONSTRAINT fk_resign_hist_emp FOREIGN KEY (employee_id) REFERENCES employees(id) ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
    '',
    `CREATE TABLE activity_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  event_type VARCHAR(50) NOT NULL,
  entity_type VARCHAR(40) NOT NULL DEFAULT 'employee',
  entity_id INT NULL,
  employee_name VARCHAR(150) NOT NULL DEFAULT '',
  employee_nib VARCHAR(40) NOT NULL DEFAULT '',
  actor VARCHAR(100) NOT NULL DEFAULT 'HR Admin',
  summary VARCHAR(255) NOT NULL,
  details TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
    '',
    `CREATE TABLE app_settings (
  setting_key VARCHAR(80) PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
    '',
    `CREATE TABLE users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(160) NOT NULL UNIQUE,
  name VARCHAR(140) NOT NULL,
  avatar_url TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  auth_provider ENUM('google','email') NOT NULL DEFAULT 'email',
  google_sub VARCHAR(120) NOT NULL DEFAULT '',
  role ENUM('master','admin') NOT NULL DEFAULT 'admin',
  status ENUM('active','pending','disabled') NOT NULL DEFAULT 'pending',
  approved_by VARCHAR(140) NOT NULL DEFAULT '',
  approved_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
    '',
    `CREATE TABLE sessions (
  token VARCHAR(128) PRIMARY KEY,
  user_id INT NOT NULL,
  expires_at DATETIME NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_sess_user FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
    '',
  ];

  for (const s of settings) {
    myLines.push(`INSERT INTO app_settings (setting_key, setting_value) VALUES (${sqlMyStr(s.setting_key)}, ${sqlMyStr(s.setting_value)});`);
  }
  for (const p of positions) {
    myLines.push(`INSERT INTO positions (id, nama_jabatan, departemen) VALUES (${p.id}, ${sqlMyStr(p.nama_jabatan)}, ${sqlMyStr(p.departemen)});`);
  }
  for (const r of religions) {
    myLines.push(`INSERT INTO religions (id, nama_agama) VALUES (${r.id}, ${sqlMyStr(r.nama_agama)});`);
  }
  for (const o of offices) {
    myLines.push(
      `INSERT INTO offices (id, kode_kantor, nama_area, nama_kantor, nama_user, alamat_user, nama_jalan, nomor_jalan, desa, kecamatan, kab_kota, kode_pos, nama_pimpinan, no_telp_kacab, latitude, longitude, min_manpower) VALUES (${o.id}, ${sqlMyStr(o.kode_kantor)}, ${sqlMyStr(o.nama_area)}, ${sqlMyStr(o.nama_kantor)}, ${sqlMyStr(o.nama_user)}, ${sqlMyStr(o.alamat_user)}, ${sqlMyStr(o.nama_jalan)}, ${sqlMyStr(o.nomor_jalan)}, ${sqlMyStr(o.desa)}, ${sqlMyStr(o.kecamatan)}, ${sqlMyStr(o.kab_kota)}, ${sqlMyStr(o.kode_pos)}, ${sqlMyStr(o.nama_pimpinan)}, ${sqlMyStr(o.no_telp_kacab)}, ${o.latitude}, ${o.longitude}, ${o.min_manpower ?? 0});`
    );
  }
  for (const e of employees) {
    myLines.push(
      `INSERT INTO employees (id, office_id, nama_karyawan, jabatan, nib, no_ktp, tempat_lahir, tanggal_lahir, alamat, no_hp, jenis_kelamin, agama, status_pernikahan, bank, no_rekening, rekening_pribadi, note, no_kpk_bpjstk, no_jkn_bpjs_kes, status_karyawan) VALUES (${e.id}, ${e.office_id}, ${sqlMyStr(e.nama_karyawan)}, ${sqlMyStr(e.jabatan)}, ${sqlMyStr(e.nib)}, ${sqlMyStr(e.no_ktp)}, ${sqlMyStr(e.tempat_lahir)}, ${sqlMyStr(e.tanggal_lahir)}, ${sqlMyStr(e.alamat)}, ${sqlMyStr(e.no_hp)}, ${sqlMyStr(e.jenis_kelamin)}, ${sqlMyStr(e.agama)}, ${sqlMyStr(e.status_pernikahan)}, ${sqlMyStr(e.bank)}, ${sqlMyStr(e.no_rekening)}, ${sqlMyStr(e.rekening_pribadi)}, ${sqlMyStr(e.note)}, ${sqlMyStr(e.no_kpk_bpjstk)}, ${sqlMyStr(e.no_jkn_bpjs_kes)}, ${sqlMyStr(e.status_karyawan)});`
    );
  }
  for (const p of pkwts) {
    myLines.push(
      `INSERT INTO pkwt_contracts (id, employee_id, pkwt_ke, nomor_surat, tanggal_mulai, durasi_bulan, tanggal_selesai, upah_pokok, uang_makan, keterangan) VALUES (${p.id}, ${p.employee_id}, ${p.pkwt_ke}, ${sqlMyStr(p.nomor_surat)}, ${sqlMyStr(p.tanggal_mulai)}, ${p.durasi_bulan}, ${sqlMyStr(p.tanggal_selesai)}, ${p.upah_pokok}, ${p.uang_makan}, ${sqlMyStr(p.keterangan)});`
    );
  }
  for (const r of resigns) {
    myLines.push(
      `INSERT INTO resignations (id, employee_id, kategori_keluar, tanggal_resign, alasan, keterangan_tambahan, diproses_oleh) VALUES (${r.id}, ${r.employee_id}, ${sqlMyStr(r.kategori_keluar)}, ${sqlMyStr(r.tanggal_resign)}, ${sqlMyStr(r.alasan)}, ${sqlMyStr(r.keterangan_tambahan)}, ${sqlMyStr(r.diproses_oleh)});`
    );
  }
  for (const h of resignHist) {
    myLines.push(
      `INSERT INTO resignation_history (id, employee_id, kategori_keluar, tanggal_resign, alasan, keterangan_tambahan, status_riwayat, dibatalkan_pada, alasan_pembatalan, diproses_oleh) VALUES (${h.id}, ${h.employee_id}, ${sqlMyStr(h.kategori_keluar)}, ${sqlMyStr(h.tanggal_resign)}, ${sqlMyStr(h.alasan)}, ${sqlMyStr(h.keterangan_tambahan)}, ${sqlMyStr(h.status_riwayat)}, ${sqlMyStr(h.dibatalkan_pada)}, ${sqlMyStr(h.alasan_pembatalan)}, ${sqlMyStr(h.diproses_oleh)});`
    );
  }
  for (const u of users) {
    myLines.push(
      `INSERT INTO users (email, name, avatar_url, password_hash, auth_provider, google_sub, role, status, approved_by, approved_at) VALUES (${sqlMyStr(u.email)}, ${sqlMyStr(u.name)}, ${sqlMyStr(u.avatar_url)}, ${sqlMyStr(u.password_hash)}, ${sqlMyStr(u.auth_provider)}, ${sqlMyStr(u.google_sub)}, ${sqlMyStr(u.role)}, ${sqlMyStr(u.status)}, ${sqlMyStr(u.approved_by)}, ${sqlMyStr(u.approved_at)});`
    );
  }
  for (const a of activities) {
    myLines.push(
      `INSERT INTO activity_logs (id, event_type, entity_type, entity_id, employee_name, employee_nib, actor, summary, details) VALUES (${a.id}, ${sqlMyStr(a.event_type)}, ${sqlMyStr(a.entity_type)}, ${a.entity_id ?? 'NULL'}, ${sqlMyStr(a.employee_name)}, ${sqlMyStr(a.employee_nib)}, ${sqlMyStr(a.actor)}, ${sqlMyStr(a.summary)}, ${sqlMyStr(a.details)});`
    );
  }

  myLines.push('', 'SET FOREIGN_KEY_CHECKS = 1;', '');
  fs.writeFileSync(path.resolve(WORKSPACE_DIR, 'database/bsm_hris_mysql.sql'), myLines.join('\n'), 'utf8');

  const readme = `# Database Data Karyawan BSM — Real Data PT BPR BKK Jateng (Perseroda)

Seluruh file SQL di folder ini berisi **100% data real** hasil sinkronisasi dari file Excel \`Master_Dakar_PT_BPR_BKK_Jateng_(Perseroda).xlsx\` (tanpa data dummy, tanpa sheet Dashboard Excel).

## Ringkasan Isi Database

| Tabel | Jumlah Baris | Sumber Sheet Excel |
|---|---|---|
| \`offices\` | **${offices.length}** kantor & area | \`Alamat Kantor BPR BKK\` (28 Cabang + 4 Kanwil) + \`Cabang Bodeh - Pemalang\` |
| \`positions\` | **${positions.length}** jabatan | \`Pengaturan\` kolom Jabatan |
| \`religions\` | **${religions.length}** agama | \`Pengaturan\` kolom Agama |
| \`employees\` (Aktif) | **${aktifCount}** karyawan | \`Data Karyawan\` |
| \`employees\` (Keluar/Resign) | **${keluarCount}** karyawan | \`Data Karyawan Resign\` |
| \`pkwt_contracts\` | **${pkwts.length}** kontrak SPKWT | \`Data Karyawan\` (PKWT 1–6) diselaraskan dengan sheet \`2025\` (Nomor Surat, UMK & Uang Makan resmi) |
| \`resignations\` | **${resigns.length}** data keluar | \`Data Karyawan Resign\` |
| \`resignation_history\` | **${resignHist.length}** log audit | \`Data Karyawan Resign\` |
| \`app_settings\` | **${settings.length}** konfigurasi | Pengaturan perusahaan & default SPKWT |
| \`users\` | **${users.length}** akun | Akun Master #1 (\`developer\`, password ter-hash \`scrypt\`) |

## Cara Upload / Import

### 1. PostgreSQL / Supabase SQL Editor (Direkomendasikan)
Buka SQL Editor lalu jalankan file:
- **[\`database/bsm_hris_postgres.sql\`](./bsm_hris_postgres.sql)** — sudah termasuk skema tabel, \`TRUNCATE\` aman (menghapus data dummy lama), seluruh data real Excel, dan sinkronisasi sequence \`setval\`.

Atau via CLI \`psql\`:
\`\`\`bash
psql "postgresql://USER:PASSWORD@HOST:5432/DATABASE" -f database/bsm_hris_postgres.sql
\`\`\`

### 2. MySQL 8 / MariaDB / phpMyAdmin
Import langsung file:
- **[\`database/bsm_hris_mysql.sql\`](./bsm_hris_mysql.sql)**

Atau via CLI \`mysql\`:
\`\`\`bash
mysql -u root -p < database/bsm_hris_mysql.sql
\`\`\`

### 3. SQLite Lokal Aplikasi
Database lokal aplikasi [\`data/bsm_hris.db\`](../data/bsm_hris.db) sudah langsung terisi dengan dataset real yang identik 100%. Backup database sebelumnya disimpan di \`data/bsm_hris.backup-pre-excel.db\`.
`;
  fs.writeFileSync(path.resolve(WORKSPACE_DIR, 'database/README.md'), readme, 'utf8');

  return {
    offices: offices.length,
    positions: positions.length,
    religions: religions.length,
    employees: employees.length,
    aktifCount,
    keluarCount,
    pkwts: pkwts.length,
    resigns: resigns.length,
  };
}

const parsed = parseExcelDataset();

console.log('=== REAL EXCEL PARSE SUMMARY ===');
console.log('Master Jabatan (Pengaturan):', parsed.positions);
console.log('Master Agama (Pengaturan):  ', parsed.religions);
console.log('Offices / List Area:        ', parsed.stats.offices);
console.log('Karyawan Aktif:             ', parsed.stats.activeEmployees);
console.log('Karyawan Resign:            ', parsed.stats.resignedEmployees);
console.log('Total Karyawan:             ', parsed.stats.totalEmployees);
console.log('Total PKWT Contracts:       ', parsed.stats.totalContracts, `(termasuk ${parsed.stats.contractsFrom2025} kontrak resmi dari Sheet 2025)`);
console.log(`Sheet 2025 Match Rate:       ${parsed.stats.matched2025Rows}/${parsed.stats.raw2025Total}`);
if (parsed.stats.unmatched2025.length > 0) {
  console.log('Unmatched Sheet 2025 rows (tidak ada di Data Karyawan maupun Resign):');
  for (const u of parsed.stats.unmatched2025) {
    console.log(`  - Row ${u.rowNum}: ${u.nama} | NIB ${u.nib} | KTP ${u.ktp} | ${u.nomor_surat}`);
  }
}

let dateIssues = 0;
for (const e of parsed.employees) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.tanggal_lahir)) {
    console.warn(`Invalid tanggal_lahir: ${e.nama_karyawan} -> ${e.tanggal_lahir}`);
    dateIssues++;
  }
  for (const c of e.pkwts) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(c.tanggal_mulai) || !/^\d{4}-\d{2}-\d{2}$/.test(c.tanggal_selesai)) {
      console.warn(`Invalid PKWT date: ${e.nama_karyawan} PKWT ${c.pkwt_ke} -> ${c.tanggal_mulai} .. ${c.tanggal_selesai}`);
      dateIssues++;
    }
  }
  if (e.resignation && !/^\d{4}-\d{2}-\d{2}$/.test(e.resignation.tanggal_resign)) {
    console.warn(`Invalid resign date: ${e.nama_karyawan} -> ${e.resignation.tanggal_resign}`);
    dateIssues++;
  }
}
console.log('Date validation issues:', dateIssues);

if (DRY_RUN) {
  console.log('\n[DRY-RUN] Sample 3 active employees with aligned PKWTs:');
  for (const e of parsed.employees.filter((x) => x.status_karyawan === 'aktif').slice(0, 3)) {
    console.log(`  ${e.nama_karyawan} (${e.nib}) @ ${e.office.nama_area} | ${e.jabatan} | PKWTs: ${e.pkwts.length}`);
    for (const c of e.pkwts) {
      console.log(`     PKWT ${c.pkwt_ke}: ${c.nomor_surat} | ${c.tanggal_mulai} -> ${c.tanggal_selesai} | Upah Rp ${c.upah_pokok}`);
    }
  }
  process.exit(0);
}

if (fs.existsSync(DB_PATH) && !fs.existsSync(BACKUP_PATH)) {
  fs.copyFileSync(DB_PATH, BACKUP_PATH);
  console.log('Backed up previous DB to:', BACKUP_PATH);
}

const { db } = await import('./db.js');

db.exec('PRAGMA foreign_keys = OFF;');
db.exec('BEGIN IMMEDIATE TRANSACTION;');
try {
  db.exec(`
    DELETE FROM resignation_history;
    DELETE FROM resignations;
    DELETE FROM pkwt_contracts;
    DELETE FROM employees;
    DELETE FROM offices;
    DELETE FROM positions;
    DELETE FROM religions;
    DELETE FROM activity_logs;
    DELETE FROM sqlite_sequence WHERE name IN (
      'offices', 'positions', 'religions', 'employees',
      'pkwt_contracts', 'resignations', 'resignation_history', 'activity_logs'
    );
  `);

  const insPos = db.prepare('INSERT INTO positions (nama_jabatan, departemen) VALUES (?, ?)');
  for (const p of parsed.positions) {
    insPos.run(p, 'Operasional');
  }

  const insRel = db.prepare('INSERT INTO religions (nama_agama) VALUES (?)');
  for (const r of parsed.religions) {
    insRel.run(r);
  }

  const insOffice = db.prepare(`
    INSERT INTO offices (
      kode_kantor, nama_area, nama_kantor, nama_user, alamat_user,
      nama_jalan, nomor_jalan, desa, kecamatan, kab_kota, kode_pos,
      nama_pimpinan, no_telp_kacab, latitude, longitude
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const officeIdByKode = new Map();
  for (const o of parsed.offices) {
    const r = insOffice.run(
      o.kode_kantor, o.nama_area, o.nama_kantor, o.nama_user, o.alamat_user,
      o.nama_jalan, o.nomor_jalan, o.desa, o.kecamatan, o.kab_kota, o.kode_pos,
      o.nama_pimpinan, o.no_telp_kacab, o.latitude, o.longitude
    );
    officeIdByKode.set(o.kode_kantor, Number(r.lastInsertRowid));
  }

  const insEmp = db.prepare(`
    INSERT INTO employees (
      office_id, nama_karyawan, jabatan, nib, no_ktp, tempat_lahir, tanggal_lahir,
      alamat, no_hp, jenis_kelamin, agama, status_pernikahan, bank, no_rekening,
      rekening_pribadi, note, no_kpk_bpjstk, no_jkn_bpjs_kes, status_karyawan
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insPkwt = db.prepare(`
    INSERT INTO pkwt_contracts (
      employee_id, pkwt_ke, nomor_surat, tanggal_mulai, durasi_bulan,
      tanggal_selesai, upah_pokok, uang_makan, keterangan
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insResign = db.prepare(`
    INSERT INTO resignations (
      employee_id, kategori_keluar, tanggal_resign, alasan, keterangan_tambahan, diproses_oleh
    ) VALUES (?, ?, ?, ?, ?, ?)
  `);

  const insResignHist = db.prepare(`
    INSERT INTO resignation_history (
      employee_id, kategori_keluar, tanggal_resign, alasan, keterangan_tambahan, status_riwayat, diproses_oleh
    ) VALUES (?, ?, ?, ?, ?, 'aktif_keluar', ?)
  `);

  for (const e of parsed.employees) {
    const officeId = officeIdByKode.get(e.office_kode);
    const empRes = insEmp.run(
      officeId, e.nama_karyawan, e.jabatan, e.nib, e.no_ktp, e.tempat_lahir, e.tanggal_lahir,
      e.alamat, e.no_hp, e.jenis_kelamin, e.agama, e.status_pernikahan, e.bank, e.no_rekening,
      e.rekening_pribadi, e.note, e.no_kpk_bpjstk, e.no_jkn_bpjs_kes, e.status_karyawan
    );
    const empId = Number(empRes.lastInsertRowid);

    for (const c of e.pkwts) {
      insPkwt.run(
        empId, c.pkwt_ke, c.nomor_surat, c.tanggal_mulai, c.durasi_bulan,
        c.tanggal_selesai, c.upah_pokok, c.uang_makan, c.keterangan
      );
    }

    if (e.resignation) {
      insResign.run(
        empId,
        e.resignation.kategori_keluar,
        e.resignation.tanggal_resign,
        e.resignation.alasan,
        e.resignation.keterangan_tambahan,
        e.resignation.diproses_oleh
      );
      insResignHist.run(
        empId,
        e.resignation.kategori_keluar,
        e.resignation.tanggal_resign,
        e.resignation.alasan,
        e.resignation.keterangan_tambahan,
        e.resignation.diproses_oleh
      );
    }
  }

  db.prepare(`
    INSERT INTO activity_logs (event_type, entity_type, employee_name, employee_nib, actor, summary, details)
    VALUES ('excel_imported', 'system', 'PT BPR BKK Jateng (Perseroda)', 'EXCEL', 'Master HR BSM', ?, ?)
  `).run(
    `Import database real Excel selesai (${parsed.stats.activeEmployees} aktif, ${parsed.stats.resignedEmployees} resign, ${parsed.stats.offices} kantor)`,
    `${parsed.stats.totalContracts} kontrak PKWT terselaraskan dengan sheet 2025 · ${parsed.stats.positions} jabatan · ${parsed.stats.religions} agama`
  );

  db.exec('COMMIT;');
} catch (err) {
  db.exec('ROLLBACK;');
  throw err;
} finally {
  db.exec('PRAGMA foreign_keys = ON;');
}

const fkCheck = db.prepare('PRAGMA foreign_key_check;').all();
if (fkCheck.length > 0) {
  throw new Error('Foreign key check failed: ' + JSON.stringify(fkCheck));
}

const exported = generateSqlFiles(db);
console.log('\n=== SQLITE IMPORT & SQL EXPORT SUCCEEDED ===');
console.log('SQLite DB:', DB_PATH);
console.log('Exported counts:', exported);
console.log('Generated files:');
console.log('  - database/schema.sql');
console.log('  - database/bsm_hris_postgres.sql');
console.log('  - database/bsm_hris_mysql.sql');
console.log('  - database/README.md');
