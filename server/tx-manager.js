import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { db, runInTransaction, sqlitePath } from './db.js';

const BACKUP_DIR = path.resolve(path.dirname(sqlitePath), 'backups');
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const DISK_LOW_FREE_PCT = Number(process.env.TX_DISK_MIN_FREE_PCT || 15);
const DISK_LOW_FREE_BYTES = Number(process.env.TX_DISK_MIN_FREE_MB || 512) * 1024 * 1024;
const TX_MAX_DB_MB = Number(process.env.TX_BACKUP_MAX_MB || 50);

function ensureBackupDir() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

export function getBackupDir() {
  ensureBackupDir();
  return BACKUP_DIR;
}

export function recordTransaction({
  action_type,
  entity_type,
  entity_id = null,
  actor = 'HR Admin',
  summary = '',
  before_snapshot = null,
  after_snapshot = null,
}) {
  const txId = `tx_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  db.prepare(`
    INSERT INTO db_transactions (
      tx_id, action_type, entity_type, entity_id, actor, summary, before_snapshot, after_snapshot
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    txId,
    String(action_type || 'UPDATE').toUpperCase(),
    String(entity_type || 'unknown'),
    entity_id !== null && entity_id !== undefined ? Number(entity_id) : null,
    String(actor || 'HR Admin'),
    String(summary || ''),
    before_snapshot !== null ? JSON.stringify(before_snapshot) : null,
    after_snapshot !== null ? JSON.stringify(after_snapshot) : null
  );
  return txId;
}

export function listTransactions(limit = 60, entityType = 'all') {
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 60));
  const rows =
    entityType && entityType !== 'all'
      ? db.prepare('SELECT * FROM db_transactions WHERE entity_type = ? ORDER BY id DESC LIMIT ?').all(entityType, safeLimit)
      : db.prepare('SELECT * FROM db_transactions ORDER BY id DESC LIMIT ?').all(safeLimit);

  return rows.map((r) => ({
    ...r,
    rolled_back: Boolean(r.rolled_back),
    can_rollback: !r.rolled_back && (r.before_snapshot !== null || r.action_type === 'INSERT'),
    before_snapshot: safeJsonParse(r.before_snapshot),
    after_snapshot: safeJsonParse(r.after_snapshot),
  }));
}

function safeJsonParse(raw) {
  if (!raw || typeof raw !== 'string') return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function rollbackTransactionById(txId, actor = 'HR Admin') {
  const row = db.prepare('SELECT * FROM db_transactions WHERE tx_id = ?').get(txId);
  if (!row) {
    const err = new Error('Transaksi tidak ditemukan.');
    err.status = 404;
    throw err;
  }
  if (row.rolled_back) {
    const err = new Error('Transaksi ini sudah pernah di-rollback.');
    err.status = 400;
    throw err;
  }

  const before = safeJsonParse(row.before_snapshot);
  const after = safeJsonParse(row.after_snapshot);
  const affectedTables = new Set();

  const summary = runInTransaction(() => {
    switch (row.entity_type) {
      case 'employee': {
        if (row.action_type === 'DELETE' && before?.employee) {
          const e = before.employee;
          db.prepare(`
            INSERT OR REPLACE INTO employees (
              id, office_id, nama_karyawan, jabatan, nib, no_ktp, tempat_lahir, tanggal_lahir,
              alamat, no_hp, jenis_kelamin, agama, status_pernikahan, bank, no_rekening,
              rekening_pribadi, note, no_kpk_bpjstk, no_jkn_bpjs_kes, status_karyawan, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
          `).run(
            e.id, e.office_id, e.nama_karyawan, e.jabatan, e.nib, e.no_ktp, e.tempat_lahir, e.tanggal_lahir,
            e.alamat, e.no_hp, e.jenis_kelamin, e.agama, e.status_pernikahan, e.bank, e.no_rekening,
            e.rekening_pribadi || '', e.note || 'BSM', e.no_kpk_bpjstk || '', e.no_jkn_bpjs_kes || '',
            e.status_karyawan || 'aktif', e.created_at || new Date().toISOString()
          );
          affectedTables.add('employees');

          if (Array.isArray(before.pkwts)) {
            const insPkwt = db.prepare(`
              INSERT OR REPLACE INTO pkwt_contracts (
                id, employee_id, pkwt_ke, nomor_surat, tanggal_mulai, durasi_bulan,
                tanggal_selesai, upah_pokok, uang_makan, keterangan, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `);
            for (const p of before.pkwts) {
              insPkwt.run(
                p.id, p.employee_id, p.pkwt_ke, p.nomor_surat, p.tanggal_mulai, p.durasi_bulan,
                p.tanggal_selesai, Number(p.upah_pokok ?? 0), Number(p.uang_makan ?? 0),
                p.keterangan || '', p.created_at || new Date().toISOString()
              );
            }
            affectedTables.add('pkwt_contracts');
          }

          if (before.resignation) {
            const r = before.resignation;
            db.prepare(`
              INSERT OR REPLACE INTO resignations (
                id, employee_id, kategori_keluar, tanggal_resign, alasan, keterangan_tambahan, diproses_oleh, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
              r.id, r.employee_id, r.kategori_keluar, r.tanggal_resign, r.alasan || '',
              r.keterangan_tambahan || '', r.diproses_oleh || actor, r.created_at || new Date().toISOString()
            );
            affectedTables.add('resignations');
          }

          if (Array.isArray(before.resignation_history) && before.resignation_history.length > 0) {
            const insHist = db.prepare(`
              INSERT OR REPLACE INTO resignation_history (
                id, employee_id, kategori_keluar, tanggal_resign, alasan, keterangan_tambahan,
                status_riwayat, dibatalkan_pada, alasan_pembatalan, diproses_oleh, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `);
            for (const h of before.resignation_history) {
              insHist.run(
                h.id, h.employee_id, h.kategori_keluar, h.tanggal_resign, h.alasan || '',
                h.keterangan_tambahan || '', h.status_riwayat || 'aktif_keluar', h.dibatalkan_pada || null,
                h.alasan_pembatalan || '', h.diproses_oleh || actor, h.created_at || new Date().toISOString()
              );
            }
            affectedTables.add('resignation_history');
          }
          break;
        }
        if (row.action_type === 'UPDATE' && before?.employee) {
          const e = before.employee;
          db.prepare(`
            UPDATE employees SET
              office_id = ?, nama_karyawan = ?, jabatan = ?, nib = ?, no_ktp = ?,
              tempat_lahir = ?, tanggal_lahir = ?, alamat = ?, no_hp = ?,
              jenis_kelamin = ?, agama = ?, status_pernikahan = ?, bank = ?, no_rekening = ?,
              rekening_pribadi = ?, note = ?, no_kpk_bpjstk = ?, no_jkn_bpjs_kes = ?,
              status_karyawan = ?, updated_at = datetime('now')
            WHERE id = ?
          `).run(
            e.office_id, e.nama_karyawan, e.jabatan, e.nib, e.no_ktp,
            e.tempat_lahir, e.tanggal_lahir, e.alamat, e.no_hp,
            e.jenis_kelamin, e.agama, e.status_pernikahan, e.bank, e.no_rekening,
            e.rekening_pribadi || '', e.note || 'BSM', e.no_kpk_bpjstk || '', e.no_jkn_bpjs_kes || '',
            e.status_karyawan || 'aktif', e.id
          );
          affectedTables.add('employees');
          break;
        }
        if (row.action_type === 'INSERT' && after?.employee?.id) {
          db.prepare('DELETE FROM employees WHERE id = ?').run(after.employee.id);
          affectedTables.add('employees');
          affectedTables.add('pkwt_contracts');
          break;
        }
        throw new Error('Snapshot transaksi karyawan tidak lengkap untuk rollback.');
      }

      case 'office': {
        if (row.action_type === 'DELETE' && before?.office) {
          const o = before.office;
          db.prepare(`
            INSERT OR REPLACE INTO offices (
              id, kode_kantor, nama_area, nama_kantor, nama_user, alamat_user,
              nama_jalan, nomor_jalan, desa, kecamatan, kab_kota, kode_pos,
              nama_pimpinan, no_telp_kacab, latitude, longitude, min_manpower, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
          `).run(
            o.id, o.kode_kantor, o.nama_area, o.nama_kantor, o.nama_user || '', o.alamat_user || '',
            o.nama_jalan, o.nomor_jalan, o.desa, o.kecamatan, o.kab_kota, o.kode_pos,
            o.nama_pimpinan, o.no_telp_kacab, o.latitude, o.longitude, Number(o.min_manpower || 0),
            o.created_at || new Date().toISOString()
          );
          affectedTables.add('offices');
          break;
        }
        if (row.action_type === 'UPDATE' && before?.office) {
          const o = before.office;
          db.prepare(`
            UPDATE offices SET
              kode_kantor = ?, nama_area = ?, nama_kantor = ?, nama_user = ?, alamat_user = ?,
              nama_jalan = ?, nomor_jalan = ?, desa = ?, kecamatan = ?, kab_kota = ?, kode_pos = ?,
              nama_pimpinan = ?, no_telp_kacab = ?, latitude = ?, longitude = ?, min_manpower = ?,
              updated_at = datetime('now')
            WHERE id = ?
          `).run(
            o.kode_kantor, o.nama_area, o.nama_kantor, o.nama_user || '', o.alamat_user || '',
            o.nama_jalan, o.nomor_jalan, o.desa, o.kecamatan, o.kab_kota, o.kode_pos,
            o.nama_pimpinan, o.no_telp_kacab, o.latitude, o.longitude, Number(o.min_manpower || 0), o.id
          );
          affectedTables.add('offices');
          break;
        }
        if (row.action_type === 'INSERT' && after?.office?.id) {
          const used = db.prepare('SELECT COUNT(*) AS cnt FROM employees WHERE office_id = ?').get(after.office.id)?.cnt || 0;
          if (used > 0) throw new Error('Tidak dapat rollback kantor baru karena sudah memiliki karyawan.');
          db.prepare('DELETE FROM offices WHERE id = ?').run(after.office.id);
          affectedTables.add('offices');
          break;
        }
        throw new Error('Snapshot kantor tidak tersedia.');
      }

      case 'pkwt': {
        if (row.action_type === 'DELETE' && before?.pkwt) {
          const p = before.pkwt;
          db.prepare(`
            INSERT OR REPLACE INTO pkwt_contracts (
              id, employee_id, pkwt_ke, nomor_surat, tanggal_mulai, durasi_bulan,
              tanggal_selesai, upah_pokok, uang_makan, keterangan, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            p.id, p.employee_id, p.pkwt_ke, p.nomor_surat, p.tanggal_mulai, p.durasi_bulan,
            p.tanggal_selesai, Number(p.upah_pokok ?? 0), Number(p.uang_makan ?? 0),
            p.keterangan || '', p.created_at || new Date().toISOString()
          );
          affectedTables.add('pkwt_contracts');
          break;
        }
        if (row.action_type === 'UPDATE' && before?.pkwt) {
          const p = before.pkwt;
          db.prepare(`
            UPDATE pkwt_contracts SET
              nomor_surat = ?, tanggal_mulai = ?, durasi_bulan = ?, tanggal_selesai = ?,
              upah_pokok = ?, uang_makan = ?, keterangan = ?
            WHERE id = ?
          `).run(
            p.nomor_surat, p.tanggal_mulai, p.durasi_bulan, p.tanggal_selesai,
            Number(p.upah_pokok ?? 0), Number(p.uang_makan ?? 0), p.keterangan || '', p.id
          );
          affectedTables.add('pkwt_contracts');
          break;
        }
        if (row.action_type === 'INSERT' && after?.pkwt?.id) {
          db.prepare('DELETE FROM pkwt_contracts WHERE id = ?').run(after.pkwt.id);
          affectedTables.add('pkwt_contracts');
          break;
        }
        throw new Error('Snapshot PKWT tidak tersedia.');
      }

      case 'resignation': {
        const items = Array.isArray(before?.items) ? before.items : before?.employee ? [before] : [];
        if (items.length === 0) throw new Error('Snapshot status keluar tidak tersedia.');
        for (const item of items) {
          const emp = item.employee;
          if (!emp) continue;
          db.prepare("UPDATE employees SET status_karyawan = ?, updated_at = datetime('now') WHERE id = ?").run(
            emp.status_karyawan || 'aktif',
            emp.id
          );
          db.prepare('DELETE FROM resignations WHERE employee_id = ?').run(emp.id);
          if (item.resignation) {
            const r = item.resignation;
            db.prepare(`
              INSERT INTO resignations (
                id, employee_id, kategori_keluar, tanggal_resign, alasan, keterangan_tambahan, diproses_oleh, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
              r.id, r.employee_id, r.kategori_keluar, r.tanggal_resign, r.alasan || '',
              r.keterangan_tambahan || '', r.diproses_oleh || actor, r.created_at || new Date().toISOString()
            );
          }
        }
        affectedTables.add('employees');
        affectedTables.add('resignations');
        break;
      }

      case 'position': {
        if (row.action_type === 'DELETE' && before?.position) {
          const p = before.position;
          db.prepare('INSERT OR REPLACE INTO positions (id, nama_jabatan, departemen) VALUES (?, ?, ?)').run(
            p.id, p.nama_jabatan, p.departemen || 'Operasional'
          );
          affectedTables.add('positions');
          break;
        }
        if (row.action_type === 'UPDATE' && before?.position) {
          const p = before.position;
          db.prepare('UPDATE positions SET nama_jabatan = ?, departemen = ? WHERE id = ?').run(
            p.nama_jabatan, p.departemen || 'Operasional', p.id
          );
          affectedTables.add('positions');
          break;
        }
        if (row.action_type === 'INSERT' && after?.position?.id) {
          db.prepare('DELETE FROM positions WHERE id = ?').run(after.position.id);
          affectedTables.add('positions');
          break;
        }
        throw new Error('Snapshot jabatan tidak tersedia.');
      }

      case 'religion': {
        if (row.action_type === 'DELETE' && before?.religion) {
          const r = before.religion;
          db.prepare('INSERT OR REPLACE INTO religions (id, nama_agama) VALUES (?, ?)').run(r.id, r.nama_agama);
          affectedTables.add('religions');
          break;
        }
        if (row.action_type === 'UPDATE' && before?.religion) {
          const r = before.religion;
          db.prepare('UPDATE religions SET nama_agama = ? WHERE id = ?').run(r.nama_agama, r.id);
          affectedTables.add('religions');
          break;
        }
        if (row.action_type === 'INSERT' && after?.religion?.id) {
          db.prepare('DELETE FROM religions WHERE id = ?').run(after.religion.id);
          affectedTables.add('religions');
          break;
        }
        throw new Error('Snapshot agama tidak tersedia.');
      }

      case 'settings': {
        if (before?.settings && typeof before.settings === 'object') {
          const upsert = db.prepare(`
            INSERT INTO app_settings (setting_key, setting_value, updated_at)
            VALUES (?, ?, datetime('now'))
            ON CONFLICT(setting_key) DO UPDATE SET
              setting_value = excluded.setting_value,
              updated_at = datetime('now')
          `);
          for (const [k, v] of Object.entries(before.settings)) {
            upsert.run(k, String(v ?? ''));
          }
          affectedTables.add('app_settings');
          break;
        }
        throw new Error('Snapshot pengaturan tidak tersedia.');
      }

      default:
        throw new Error(`Rollback untuk tipe "${row.entity_type}" belum didukung.`);
    }

    db.prepare(`
      UPDATE db_transactions
      SET rolled_back = 1, rolled_back_at = datetime('now'), rolled_back_by = ?
      WHERE id = ?
    `).run(String(actor || 'HR Admin'), row.id);

    return `Rollback ${row.action_type} ${row.entity_type}: ${row.summary}`;
  }, 'rollback');

  return {
    tx_id: row.tx_id,
    entity_type: row.entity_type,
    entity_id: row.entity_id,
    summary,
    affectedTables: Array.from(affectedTables),
  };
}

export function getStorageAndBackupStatus() {
  ensureBackupDir();
  let disk = {
    totalBytes: 0,
    freeBytes: 0,
    usedBytes: 0,
    freePct: 100,
    usedPct: 0,
    lowSpace: false,
  };

  try {
    const stats = fs.statfsSync(path.dirname(sqlitePath));
    const totalBytes = Number(stats.blocks || 0) * Number(stats.bsize || 0);
    const freeBytes = Number(stats.bavail ?? stats.bfree ?? 0) * Number(stats.bsize || 0);
    const usedBytes = Math.max(0, totalBytes - freeBytes);
    const freePct = totalBytes > 0 ? Number(((freeBytes / totalBytes) * 100).toFixed(2)) : 100;
    const usedPct = totalBytes > 0 ? Number((100 - freePct).toFixed(2)) : 0;
    disk = {
      totalBytes,
      freeBytes,
      usedBytes,
      freePct,
      usedPct,
      lowSpace: freePct < DISK_LOW_FREE_PCT || (freeBytes > 0 && freeBytes < DISK_LOW_FREE_BYTES),
    };
  } catch {
  }

  let dbSizeBytes = 0;
  try {
    dbSizeBytes += fs.statSync(sqlitePath).size;
  } catch {
  }
  try {
    dbSizeBytes += fs.statSync(`${sqlitePath}-wal`).size;
  } catch {
  }
  const dbSizeMb = Number((dbSizeBytes / (1024 * 1024)).toFixed(2));

  const totalTx = db.prepare('SELECT COUNT(*) AS cnt FROM db_transactions').get()?.cnt || 0;
  const expiredTx =
    db.prepare("SELECT COUNT(*) AS cnt FROM db_transactions WHERE created_at <= datetime('now', '-30 days')").get()?.cnt || 0;
  const oldest = db.prepare('SELECT created_at FROM db_transactions ORDER BY id ASC LIMIT 1').get()?.created_at || null;

  const files = fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => f.endsWith('.json.gz') || f.endsWith('.json'))
    .map((name) => {
      const full = path.join(BACKUP_DIR, name);
      const st = fs.statSync(full);
      return {
        filename: name,
        sizeBytes: st.size,
        createdAt: st.mtime.toISOString(),
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const needsBackup = expiredTx > 0 || disk.lowSpace || dbSizeMb >= TX_MAX_DB_MB;

  return {
    runtime: 'local-sqlite',
    backupDir: BACKUP_DIR,
    disk,
    dbSizeMb,
    dbThresholdMb: TX_MAX_DB_MB,
    totalTransactions: totalTx,
    olderThan30DaysCount: expiredTx,
    oldestTransactionAt: oldest,
    needsBackup,
    triggerReason: expiredTx > 0 ? 'age_30_days' : disk.lowSpace ? 'disk_low_space' : dbSizeMb >= TX_MAX_DB_MB ? 'db_size_limit' : null,
    files,
  };
}

export function runTransactionBackup({ force = false, reason = 'auto' } = {}) {
  const status = getStorageAndBackupStatus();
  if (!force && !status.needsBackup) {
    return {
      backedUp: false,
      reason: 'not_needed',
      status,
    };
  }

  let rowsToArchive = [];
  let pruneIds = [];

  if (status.olderThan30DaysCount > 0) {
    rowsToArchive = db
      .prepare("SELECT * FROM db_transactions WHERE created_at <= datetime('now', '-30 days') ORDER BY id ASC")
      .all();
    pruneIds = rowsToArchive.map((r) => r.id);
  } else if (status.disk.lowSpace || status.dbSizeMb >= TX_MAX_DB_MB) {
    // Under disk/DB pressure, archive all except the latest 30 transactions and prune archived rows
    const keepCutoff = db.prepare('SELECT id FROM db_transactions ORDER BY id DESC LIMIT 1 OFFSET 30').get()?.id;
    if (keepCutoff) {
      rowsToArchive = db.prepare('SELECT * FROM db_transactions WHERE id <= ? ORDER BY id ASC').all(keepCutoff);
      pruneIds = rowsToArchive.map((r) => r.id);
    } else {
      rowsToArchive = db.prepare('SELECT * FROM db_transactions ORDER BY id ASC').all();
    }
  } else if (force) {
    rowsToArchive = db.prepare('SELECT * FROM db_transactions ORDER BY id ASC').all();
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const filename = `bsm-tx-backup-${stamp}.json.gz`;
  const targetPath = path.join(getBackupDir(), filename);

  const payload = {
    app: 'One BSM HRIS & PKWT',
    exportedAt: new Date().toISOString(),
    reason: status.triggerReason || reason,
    diskStatus: status.disk,
    dbSizeMb: status.dbSizeMb,
    transactionCount: rowsToArchive.length,
    transactions: rowsToArchive.map((r) => ({
      ...r,
      before_snapshot: safeJsonParse(r.before_snapshot),
      after_snapshot: safeJsonParse(r.after_snapshot),
    })),
    snapshot: {
      offices: db.prepare('SELECT * FROM offices ORDER BY id ASC').all(),
      employees: db.prepare('SELECT * FROM employees ORDER BY id ASC').all(),
      pkwt_contracts: db.prepare('SELECT * FROM pkwt_contracts ORDER BY id ASC').all(),
      resignations: db.prepare('SELECT * FROM resignations ORDER BY id ASC').all(),
      resignation_history: db.prepare('SELECT * FROM resignation_history ORDER BY id ASC').all(),
      positions: db.prepare('SELECT * FROM positions ORDER BY id ASC').all(),
      religions: db.prepare('SELECT * FROM religions ORDER BY id ASC').all(),
      app_settings: db.prepare('SELECT * FROM app_settings ORDER BY setting_key ASC').all(),
    },
  };

  const gzBuffer = zlib.gzipSync(Buffer.from(JSON.stringify(payload, null, 2), 'utf8'));
  fs.writeFileSync(targetPath, gzBuffer);

  if (pruneIds.length > 0) {
    runInTransaction(() => {
      const del = db.prepare('DELETE FROM db_transactions WHERE id = ?');
      for (const id of pruneIds) {
        del.run(id);
      }
    }, 'tx_backup_prune');
  } else if (rowsToArchive.length > 0) {
    runInTransaction(() => {
      const mark = db.prepare('UPDATE db_transactions SET archived_to_file = ? WHERE id = ?');
      for (const r of rowsToArchive) {
        mark.run(filename, r.id);
      }
    }, 'tx_backup_mark');
  }

  console.log(
    JSON.stringify({
      level: 'info',
      tag: 'TX_BACKUP',
      ts: new Date().toISOString(),
      filename,
      sizeBytes: gzBuffer.length,
      archivedCount: rowsToArchive.length,
      prunedCount: pruneIds.length,
      reason: status.triggerReason || reason,
    })
  );

  return {
    backedUp: true,
    filename,
    sizeBytes: gzBuffer.length,
    archivedCount: rowsToArchive.length,
    prunedCount: pruneIds.length,
    reason: status.triggerReason || reason,
    status: getStorageAndBackupStatus(),
  };
}

let schedulerStarted = false;
export function startBackupScheduler() {
  if (schedulerStarted) return;
  schedulerStarted = true;

  const checkAndRun = () => {
    try {
      const res = runTransactionBackup({ force: false, reason: 'scheduled' });
      if (res.backedUp) {
        console.log(`[TX BACKUP] Auto-backup created: ${res.filename} (${res.archivedCount} tx, pruned ${res.prunedCount})`);
      }
    } catch (err) {
      console.error('[TX BACKUP] Scheduled check error:', err?.message || err);
    }
  };

  setTimeout(checkAndRun, 8000).unref();
  setInterval(checkAndRun, 6 * 60 * 60 * 1000).unref();
}
