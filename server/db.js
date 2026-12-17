import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import dotenv from 'dotenv';

dotenv.config();

export const sqlitePath = path.resolve(process.cwd(), process.env.SQLITE_PATH || './data/bsm_hris.db');
fs.mkdirSync(path.dirname(sqlitePath), { recursive: true });

export const db = new DatabaseSync(sqlitePath);
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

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

export function getAppSettings() {
  const rows = db.prepare('SELECT setting_key, setting_value FROM app_settings').all();
  const map = { ...DEFAULT_APP_SETTINGS };
  for (const r of rows) {
    if (r.setting_key in map) {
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

export function updateAppSettings(patch) {
  const allowedKeys = Object.keys(DEFAULT_APP_SETTINGS);
  const upsert = db.prepare(`
    INSERT INTO app_settings (setting_key, setting_value, updated_at)
    VALUES (?, ?, datetime('now'))
    ON CONFLICT(setting_key) DO UPDATE SET
      setting_value = excluded.setting_value,
      updated_at = datetime('now')
  `);

  runInTransaction(() => {
    for (const key of allowedKeys) {
      if (patch[key] !== undefined && patch[key] !== null) {
        upsert.run(key, String(patch[key]).trim());
      }
    }
  });

  return getAppSettings();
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

export function formatDateISO(date) {
  const d = new Date(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addMonthsISO(startIso, months) {
  const [y, m, d] = startIso.split('-').map(Number);
  const dt = new Date(y, m - 1 + Number(months), d);
  dt.setDate(dt.getDate() - 1);
  return formatDateISO(dt);
}

export function addDaysISO(baseDate, days) {
  const dt = new Date(baseDate);
  dt.setDate(dt.getDate() + Number(days));
  return formatDateISO(dt);
}

export function diffDaysFromToday(targetIso) {
  if (!targetIso) return null;
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const [y, m, d] = targetIso.split('-').map(Number);
  const targetUtc = Date.UTC(y, m - 1, d);
  return Math.round((targetUtc - todayUtc) / 86400000);
}

export function calculateTenure(joinDateIso, endRefIso = null) {
  if (!joinDateIso) return { label: '-', totalDays: 0, years: 0, months: 0, days: 0 };
  const [sy, sm, sd] = joinDateIso.split('-').map(Number);
  const start = new Date(sy, sm - 1, sd);
  let end;
  if (endRefIso) {
    const [ey, em, ed] = endRefIso.split('-').map(Number);
    end = new Date(ey, em - 1, ed);
  } else {
    const now = new Date();
    end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }

  if (end < start) {
    return { label: '0 hr', totalDays: 0, years: 0, months: 0, days: 0 };
  }

  let years = end.getFullYear() - start.getFullYear();
  let months = end.getMonth() - start.getMonth();
  let days = end.getDate() - start.getDate();

  if (days < 0) {
    months -= 1;
    const prevMonth = new Date(end.getFullYear(), end.getMonth(), 0);
    days += prevMonth.getDate();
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

export function getContractStatus(sisaHari, statusKaryawan, thresholds = null) {
  if (statusKaryawan === 'keluar') return 'arsip';
  if (sisaHari === null || sisaHari === undefined) return 'merah';
  const cfg = thresholds || getAppSettings();
  if (sisaHari < cfg.contract_critical_days) return 'merah';
  if (sisaHari <= cfg.contract_warning_days) return 'kuning';
  return 'hijau';
}

export function generateNomorSurat(kabKotaOrKode, pkwtKe, startDateIso, seqNum = 1) {
  const settings = getAppSettings();
  const dt = startDateIso ? new Date(startDateIso) : new Date();
  const monthRoman = toRoman(dt.getMonth() + 1);
  const year = dt.getFullYear();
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

export function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS offices (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      kode_kantor     TEXT NOT NULL UNIQUE,
      nama_area       TEXT NOT NULL UNIQUE,
      nama_kantor     TEXT NOT NULL,
      nama_user       TEXT NOT NULL DEFAULT '',
      alamat_user     TEXT NOT NULL DEFAULT '',
      nama_jalan      TEXT NOT NULL,
      nomor_jalan     TEXT NOT NULL,
      desa            TEXT NOT NULL,
      kecamatan       TEXT NOT NULL,
      kab_kota        TEXT NOT NULL,
      kode_pos        TEXT NOT NULL,
      nama_pimpinan   TEXT NOT NULL,
      no_telp_kacab   TEXT NOT NULL,
      latitude        REAL NOT NULL DEFAULT -6.9667,
      longitude       REAL NOT NULL DEFAULT 110.4167,
      min_manpower    INTEGER NOT NULL DEFAULT 0,
      created_at      TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS employees (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      office_id           INTEGER NOT NULL REFERENCES offices(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      nama_karyawan       TEXT NOT NULL,
      jabatan             TEXT NOT NULL,
      nib                 TEXT NOT NULL UNIQUE,
      no_ktp              TEXT NOT NULL,
      tempat_lahir        TEXT NOT NULL,
      tanggal_lahir       TEXT NOT NULL,
      alamat              TEXT NOT NULL,
      no_hp               TEXT NOT NULL,
      jenis_kelamin       TEXT NOT NULL CHECK (jenis_kelamin IN ('Laki-laki', 'Perempuan')),
      agama               TEXT NOT NULL,
      status_pernikahan   TEXT NOT NULL,
      bank                TEXT NOT NULL,
      no_rekening         TEXT NOT NULL,
      rekening_pribadi    TEXT NOT NULL DEFAULT '',
      note                TEXT NOT NULL DEFAULT 'BSM' CHECK (note IN ('BSM', 'Handover')),
      no_kpk_bpjstk       TEXT NOT NULL DEFAULT '',
      no_jkn_bpjs_kes     TEXT NOT NULL DEFAULT '',
      status_karyawan     TEXT NOT NULL DEFAULT 'aktif' CHECK (status_karyawan IN ('aktif', 'keluar')),
      created_at          TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at          TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS pkwt_contracts (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id     INTEGER NOT NULL REFERENCES employees(id) ON UPDATE CASCADE ON DELETE CASCADE,
      pkwt_ke         INTEGER NOT NULL CHECK (pkwt_ke >= 1),
      nomor_surat     TEXT NOT NULL,
      tanggal_mulai   TEXT NOT NULL,
      durasi_bulan    INTEGER NOT NULL CHECK (durasi_bulan >= 1),
      tanggal_selesai TEXT NOT NULL,
      upah_pokok      INTEGER NOT NULL DEFAULT 2386305,
      uang_makan      INTEGER NOT NULL DEFAULT 20000,
      keterangan      TEXT NOT NULL DEFAULT '',
      created_at      TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (employee_id, pkwt_ke)
    );

    CREATE TABLE IF NOT EXISTS resignations (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id         INTEGER NOT NULL UNIQUE REFERENCES employees(id) ON UPDATE CASCADE ON DELETE CASCADE,
      kategori_keluar     TEXT NOT NULL CHECK (kategori_keluar IN ('Resign', 'Mengundurkan Diri', 'Dikeluarkan', 'Habis Kontrak', 'Berhenti Sebelum Habis Kontrak')),
      tanggal_resign      TEXT NOT NULL,
      alasan              TEXT NOT NULL DEFAULT '',
      keterangan_tambahan TEXT NOT NULL DEFAULT '',
      diproses_oleh       TEXT NOT NULL DEFAULT 'HR Admin',
      created_at          TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS resignation_history (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id         INTEGER NOT NULL REFERENCES employees(id) ON UPDATE CASCADE ON DELETE CASCADE,
      kategori_keluar     TEXT NOT NULL,
      tanggal_resign      TEXT NOT NULL,
      alasan              TEXT NOT NULL DEFAULT '',
      keterangan_tambahan TEXT NOT NULL DEFAULT '',
      status_riwayat      TEXT NOT NULL DEFAULT 'aktif_keluar' CHECK (status_riwayat IN ('aktif_keluar', 'dibatalkan')),
      dibatalkan_pada     TEXT,
      alasan_pembatalan   TEXT NOT NULL DEFAULT '',
      diproses_oleh       TEXT NOT NULL DEFAULT 'HR Admin',
      created_at          TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      event_type    TEXT NOT NULL,
      entity_type   TEXT NOT NULL DEFAULT 'employee',
      entity_id     INTEGER,
      employee_name TEXT NOT NULL DEFAULT '',
      employee_nib  TEXT NOT NULL DEFAULT '',
      actor         TEXT NOT NULL DEFAULT 'HR Admin',
      summary       TEXT NOT NULL,
      details       TEXT NOT NULL DEFAULT '',
      created_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      setting_key   TEXT PRIMARY KEY,
      setting_value TEXT NOT NULL DEFAULT '',
      updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS positions (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      nama_jabatan  TEXT NOT NULL UNIQUE,
      departemen    TEXT NOT NULL DEFAULT 'Operasional',
      created_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS religions (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      nama_agama    TEXT NOT NULL UNIQUE,
      created_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      email         TEXT NOT NULL UNIQUE,
      name          TEXT NOT NULL,
      avatar_url    TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL DEFAULT '',
      auth_provider TEXT NOT NULL DEFAULT 'email' CHECK (auth_provider IN ('google', 'email')),
      google_sub    TEXT NOT NULL DEFAULT '',
      role          TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('master', 'admin')),
      status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('active', 'pending', 'disabled')),
      approved_by   TEXT NOT NULL DEFAULT '',
      approved_at   TEXT,
      created_at    TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token       TEXT PRIMARY KEY,
      user_id     INTEGER NOT NULL REFERENCES users(id) ON UPDATE CASCADE ON DELETE CASCADE,
      expires_at  TEXT NOT NULL,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS db_transactions (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      tx_id            TEXT NOT NULL UNIQUE,
      action_type      TEXT NOT NULL,
      entity_type      TEXT NOT NULL,
      entity_id        INTEGER,
      actor            TEXT NOT NULL DEFAULT 'HR Admin',
      summary          TEXT NOT NULL DEFAULT '',
      before_snapshot  TEXT,
      after_snapshot   TEXT,
      rolled_back      INTEGER NOT NULL DEFAULT 0,
      rolled_back_at   TEXT,
      rolled_back_by   TEXT NOT NULL DEFAULT '',
      archived_to_file TEXT NOT NULL DEFAULT '',
      created_at       TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sync_state (
      id         INTEGER PRIMARY KEY CHECK (id = 1),
      version    INTEGER NOT NULL DEFAULT 1,
      last_table TEXT NOT NULL DEFAULT 'init',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    INSERT OR IGNORE INTO sync_state (id, version, last_table) VALUES (1, 1, 'init');

    CREATE INDEX IF NOT EXISTS idx_employees_office ON employees(office_id);
    CREATE INDEX IF NOT EXISTS idx_employees_status ON employees(status_karyawan);
    CREATE INDEX IF NOT EXISTS idx_employees_ktp ON employees(no_ktp);
    CREATE INDEX IF NOT EXISTS idx_pkwt_emp ON pkwt_contracts(employee_id, pkwt_ke);
    CREATE INDEX IF NOT EXISTS idx_resign_date ON resignations(tanggal_resign);
    CREATE INDEX IF NOT EXISTS idx_resign_hist_emp ON resignation_history(employee_id);
    CREATE INDEX IF NOT EXISTS idx_activity_created ON activity_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_db_tx_created ON db_transactions(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_db_tx_entity ON db_transactions(entity_type, entity_id);
  `);

  const officeCols = db.prepare('PRAGMA table_info(offices)').all().map((c) => c.name);
  if (!officeCols.includes('nama_user')) {
    db.exec(`ALTER TABLE offices ADD COLUMN nama_user TEXT NOT NULL DEFAULT '';`);
  }
  if (!officeCols.includes('alamat_user')) {
    db.exec(`ALTER TABLE offices ADD COLUMN alamat_user TEXT NOT NULL DEFAULT '';`);
  }
  if (!officeCols.includes('min_manpower')) {
    db.exec(`ALTER TABLE offices ADD COLUMN min_manpower INTEGER NOT NULL DEFAULT 0;`);
  }

  const pkwtCols = db.prepare('PRAGMA table_info(pkwt_contracts)').all().map((c) => c.name);
  if (!pkwtCols.includes('upah_pokok')) {
    db.exec(`ALTER TABLE pkwt_contracts ADD COLUMN upah_pokok INTEGER NOT NULL DEFAULT 2386305;`);
  }
  if (!pkwtCols.includes('uang_makan')) {
    db.exec(`ALTER TABLE pkwt_contracts ADD COLUMN uang_makan INTEGER NOT NULL DEFAULT 20000;`);
  }

  const resignSchema = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='resignations'").get();
  if (resignSchema?.sql && !resignSchema.sql.includes('Berhenti Sebelum Habis Kontrak')) {
    db.exec(`
      PRAGMA foreign_keys = OFF;
      BEGIN TRANSACTION;
      CREATE TABLE resignations_new (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        employee_id     INTEGER NOT NULL UNIQUE REFERENCES employees(id) ON UPDATE CASCADE ON DELETE CASCADE,
        kategori_keluar TEXT NOT NULL CHECK (kategori_keluar IN ('Resign', 'Mengundurkan Diri', 'Dikeluarkan', 'Habis Kontrak', 'Berhenti Sebelum Habis Kontrak')),
        tanggal_resign  TEXT NOT NULL,
        alasan          TEXT NOT NULL DEFAULT '',
        diproses_oleh   TEXT NOT NULL DEFAULT 'HR Admin',
        created_at      TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO resignations_new (id, employee_id, kategori_keluar, tanggal_resign, alasan, diproses_oleh, created_at)
      SELECT id, employee_id, kategori_keluar, tanggal_resign, alasan, diproses_oleh, created_at FROM resignations;
      DROP TABLE resignations;
      ALTER TABLE resignations_new RENAME TO resignations;
      CREATE INDEX IF NOT EXISTS idx_resign_date ON resignations(tanggal_resign);
      COMMIT;
      PRAGMA foreign_keys = ON;
    `);
  }

  const resignCols = db.prepare('PRAGMA table_info(resignations)').all().map((c) => c.name);
  if (!resignCols.includes('keterangan_tambahan')) {
    db.exec(`ALTER TABLE resignations ADD COLUMN keterangan_tambahan TEXT NOT NULL DEFAULT '';`);
  }

  const histCount = db.prepare('SELECT COUNT(*) AS cnt FROM resignation_history').get()?.cnt || 0;
  if (histCount === 0) {
    db.exec(`
      INSERT INTO resignation_history (employee_id, kategori_keluar, tanggal_resign, alasan, keterangan_tambahan, status_riwayat, diproses_oleh, created_at)
      SELECT employee_id, kategori_keluar, tanggal_resign, alasan, keterangan_tambahan, 'aktif_keluar', diproses_oleh, created_at FROM resignations;
    `);
  }
  const insertDefSetting = db.prepare(`
    INSERT OR IGNORE INTO app_settings (setting_key, setting_value)
    VALUES (?, ?)
  `);
  for (const [k, v] of Object.entries(DEFAULT_APP_SETTINGS)) {
    insertDefSetting.run(k, String(v));
  }

  const empSchema = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='employees'").get();
  if (empSchema?.sql && /no_ktp\s+TEXT\s+NOT\s+NULL\s+UNIQUE/i.test(empSchema.sql)) {
    db.exec(`
      PRAGMA foreign_keys = OFF;
      BEGIN TRANSACTION;
      CREATE TABLE employees_new (
        id                  INTEGER PRIMARY KEY AUTOINCREMENT,
        office_id           INTEGER NOT NULL REFERENCES offices(id) ON UPDATE CASCADE ON DELETE RESTRICT,
        nama_karyawan       TEXT NOT NULL,
        jabatan             TEXT NOT NULL,
        nib                 TEXT NOT NULL UNIQUE,
        no_ktp              TEXT NOT NULL,
        tempat_lahir        TEXT NOT NULL,
        tanggal_lahir       TEXT NOT NULL,
        alamat              TEXT NOT NULL,
        no_hp               TEXT NOT NULL,
        jenis_kelamin       TEXT NOT NULL CHECK (jenis_kelamin IN ('Laki-laki', 'Perempuan')),
        agama               TEXT NOT NULL,
        status_pernikahan   TEXT NOT NULL,
        bank                TEXT NOT NULL,
        no_rekening         TEXT NOT NULL,
        rekening_pribadi    TEXT NOT NULL DEFAULT '',
        note                TEXT NOT NULL DEFAULT 'BSM' CHECK (note IN ('BSM', 'Handover')),
        no_kpk_bpjstk       TEXT NOT NULL DEFAULT '',
        no_jkn_bpjs_kes     TEXT NOT NULL DEFAULT '',
        status_karyawan     TEXT NOT NULL DEFAULT 'aktif' CHECK (status_karyawan IN ('aktif', 'keluar')),
        created_at          TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at          TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO employees_new SELECT * FROM employees;
      DROP TABLE employees;
      ALTER TABLE employees_new RENAME TO employees;
      CREATE INDEX IF NOT EXISTS idx_employees_office ON employees(office_id);
      CREATE INDEX IF NOT EXISTS idx_employees_status ON employees(status_karyawan);
      CREATE INDEX IF NOT EXISTS idx_employees_ktp ON employees(no_ktp);
      COMMIT;
      PRAGMA foreign_keys = ON;
    `);
  }

  const posCnt = db.prepare('SELECT COUNT(*) AS cnt FROM positions').get()?.cnt || 0;
  const insertPos = db.prepare(`
    INSERT OR IGNORE INTO positions (nama_jabatan, departemen) VALUES (?, ?)
  `);
  if (posCnt === 0) {
    for (const pos of DEFAULT_POSITIONS) {
      insertPos.run(pos, 'Operasional');
    }
  }
  const existingEmpRoles = db.prepare('SELECT DISTINCT jabatan FROM employees').all();
  for (const r of existingEmpRoles) {
    if (r.jabatan && String(r.jabatan).trim()) {
      insertPos.run(String(r.jabatan).trim(), 'Operasional');
    }
  }

  const relCnt = db.prepare('SELECT COUNT(*) AS cnt FROM religions').get()?.cnt || 0;
  const insertRel = db.prepare(`
    INSERT OR IGNORE INTO religions (nama_agama) VALUES (?)
  `);
  if (relCnt === 0) {
    for (const rel of DEFAULT_RELIGIONS) {
      insertRel.run(rel);
    }
  }

  const userCnt = db.prepare('SELECT COUNT(*) AS cnt FROM users').get()?.cnt || 0;
  if (userCnt === 0) {
    const initUser = String(process.env.INITIAL_MASTER_USER || 'developer').trim().toLowerCase();
    const initPass = String(process.env.INITIAL_MASTER_PASS || 'developer');
    db.prepare(`
      INSERT INTO users (email, name, password_hash, auth_provider, role, status, approved_by, approved_at)
      VALUES (?, ?, ?, 'email', 'master', 'active', 'SYSTEM', datetime('now'))
    `).run(initUser, 'Developer Master', hashPassword(initPass));
  }
}

export function getSyncState() {
  const row = db.prepare('SELECT version, last_table, updated_at FROM sync_state WHERE id = 1').get();
  return row || { version: 1, last_table: 'init', updated_at: new Date().toISOString() };
}

export function bumpSyncVersion(tableName = 'mutation') {
  db.prepare(`
    INSERT INTO sync_state (id, version, last_table, updated_at)
    VALUES (1, 2, ?, datetime('now'))
    ON CONFLICT(id) DO UPDATE SET
      version = sync_state.version + 1,
      last_table = excluded.last_table,
      updated_at = datetime('now')
  `).run(String(tableName));
  return getSyncState();
}

export function runInTransaction(fn, syncTable = 'mutation') {
  db.exec('BEGIN IMMEDIATE TRANSACTION;');
  try {
    const result = fn();
    bumpSyncVersion(syncTable);
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
    }
    throw err;
  }
}

export function logActivity({
  event_type,
  entity_type = 'employee',
  entity_id = null,
  employee_name = '',
  employee_nib = '',
  actor = 'HR Admin',
  summary,
  details = '',
}) {
  const ins = db.prepare(`
    INSERT INTO activity_logs (event_type, entity_type, entity_id, employee_name, employee_nib, actor, summary, details)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    String(event_type || 'update'),
    String(entity_type || 'employee'),
    entity_id ? Number(entity_id) : null,
    String(employee_name || ''),
    String(employee_nib || ''),
    String(actor || 'HR Admin'),
    String(summary || ''),
    String(details || '')
  );
  return db.prepare('SELECT * FROM activity_logs WHERE id = ?').get(ins.lastInsertRowid);
}

export function getRecentActivities(limit = 50, eventType = 'all') {
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));
  if (eventType && eventType !== 'all') {
    return db
      .prepare('SELECT * FROM activity_logs WHERE event_type = ? ORDER BY id DESC LIMIT ?')
      .all(eventType, safeLimit);
  }
  return db.prepare('SELECT * FROM activity_logs ORDER BY id DESC LIMIT ?').all(safeLimit);
}

export function hydrateEmployeeRow(emp, pkwtList, office, resign, resignHistory = [], settingsCache = null) {
  const sortedPkwt = [...pkwtList].sort((a, b) => a.pkwt_ke - b.pkwt_ke);
  const firstPkwt = sortedPkwt.find((p) => p.pkwt_ke === 1) || sortedPkwt[0] || null;
  const latestPkwt = sortedPkwt[sortedPkwt.length - 1] || null;

  const joinDate = firstPkwt ? firstPkwt.tanggal_mulai : null;
  const endRef = emp.status_karyawan === 'keluar' && resign ? resign.tanggal_resign : null;
  const tenure = calculateTenure(joinDate, endRef);
  const sisaKontrakHari = latestPkwt ? diffDaysFromToday(latestPkwt.tanggal_selesai) : null;
  const statusSisaKontrak = getContractStatus(sisaKontrakHari, emp.status_karyawan, settingsCache);

  return {
    ...emp,
    kode_kantor: office?.kode_kantor || '',
    nama_area: office?.nama_area || '',
    nama_kantor: office?.nama_kantor || '',
    nama_pimpinan: office?.nama_pimpinan || '',
    no_telp_kacab: office?.no_telp_kacab || '',
    office: office || null,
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

export function getAllHydratedEmployees() {
  const offices = db.prepare('SELECT * FROM offices ORDER BY id ASC').all();
  const officeMap = new Map(offices.map((o) => [o.id, o]));

  const employees = db.prepare('SELECT * FROM employees ORDER BY id DESC').all();
  const pkwts = db.prepare('SELECT * FROM pkwt_contracts ORDER BY employee_id ASC, pkwt_ke ASC').all();
  const resigns = db.prepare('SELECT * FROM resignations').all();
  const histories = db.prepare('SELECT * FROM resignation_history ORDER BY id DESC').all();

  const pkwtMap = new Map();
  for (const p of pkwts) {
    if (!pkwtMap.has(p.employee_id)) pkwtMap.set(p.employee_id, []);
    pkwtMap.get(p.employee_id).push(p);
  }
  const resignMap = new Map(resigns.map((r) => [r.employee_id, r]));
  const histMap = new Map();
  for (const h of histories) {
    if (!histMap.has(h.employee_id)) histMap.set(h.employee_id, []);
    histMap.get(h.employee_id).push(h);
  }

  const settingsCache = getAppSettings();
  return employees.map((emp) =>
    hydrateEmployeeRow(
      emp,
      pkwtMap.get(emp.id) || [],
      officeMap.get(emp.office_id),
      resignMap.get(emp.id),
      histMap.get(emp.id) || [],
      settingsCache
    )
  );
}

initSchema();
