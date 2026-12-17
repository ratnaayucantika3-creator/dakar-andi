import dotenv from 'dotenv';

dotenv.config();

const SUPABASE_TABLES = [
  'app_settings',
  'positions',
  'religions',
  'offices',
  'employees',
  'pkwt_contracts',
  'resignations',
  'resignation_history',
  'users',
  'activity_logs',
];

export function getSupabaseConfig() {
  const url = String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const secretKey = String(process.env.SUPABASE_SECRET_KEY || '').trim();
  const publishableKey = String(process.env.SUPABASE_PUBLISHABLE_KEY || '').trim();
  return {
    configured: Boolean(url && secretKey),
    url,
    secretKey,
    publishableKey,
    maskedPublishable: publishableKey ? `${publishableKey.slice(0, 18)}••••${publishableKey.slice(-6)}` : '',
    maskedSecret: secretKey ? `${secretKey.slice(0, 14)}••••${secretKey.slice(-6)}` : '',
  };
}

function buildHeaders(extra = {}) {
  const { secretKey } = getSupabaseConfig();
  return {
    apikey: secretKey,
    Authorization: `Bearer ${secretKey}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

export async function getSupabaseStatus() {
  const cfg = getSupabaseConfig();
  if (!cfg.configured) {
    return {
      configured: false,
      connected: false,
      ready: false,
      url: cfg.url,
      maskedPublishable: cfg.maskedPublishable,
      maskedSecret: cfg.maskedSecret,
      tables: [],
      needsGrant: false,
      missingTables: SUPABASE_TABLES,
      message: 'SUPABASE_URL / SUPABASE_SECRET_KEY belum diisi di .env.',
    };
  }

  try {
    const ping = await fetch(`${cfg.url}/rest/v1/`, { headers: buildHeaders() });
    if (!ping.ok) {
      return {
        configured: true,
        connected: false,
        ready: false,
        url: cfg.url,
        maskedPublishable: cfg.maskedPublishable,
        maskedSecret: cfg.maskedSecret,
        tables: [],
        needsGrant: false,
        missingTables: [],
        message: `Gagal menghubungi Supabase REST API (HTTP ${ping.status}).`,
      };
    }

    const tableChecks = await Promise.all(
      SUPABASE_TABLES.map(async (name) => {
        const keyCol = name === 'app_settings' ? 'setting_key' : 'id';
        const r = await fetch(`${cfg.url}/rest/v1/${name}?select=${keyCol}&limit=1`, {
          headers: buildHeaders({ Prefer: 'count=exact' }),
        });
        if (r.ok) {
          const range = r.headers.get('content-range') || '';
          const totalMatch = range.match(/\/(\d+)$/);
          return {
            name,
            status: 'ready',
            count: totalMatch ? Number(totalMatch[1]) : 0,
          };
        }
        if (r.status === 403 || r.status === 401) {
          return { name, status: 'permission_needed', count: null };
        }
        return { name, status: 'missing', count: null };
      })
    );

    const needsGrant = tableChecks.some((t) => t.status === 'permission_needed');
    const missingTables = tableChecks.filter((t) => t.status === 'missing').map((t) => t.name);
    const ready = !needsGrant && missingTables.length === 0;

    return {
      configured: true,
      connected: true,
      ready,
      url: cfg.url,
      maskedPublishable: cfg.maskedPublishable,
      maskedSecret: cfg.maskedSecret,
      tables: tableChecks,
      needsGrant,
      missingTables,
      message: ready
        ? `Terhubung penuh ke Supabase Cloud (seluruh ${SUPABASE_TABLES.length} tabel siap sinkronisasi).`
        : needsGrant
        ? 'Terhubung ke Supabase, namun role service_role membutuhkan GRANT akses tabel.'
        : `Terhubung ke Supabase, namun tabel belum tersedia: ${missingTables.join(', ')}.`,
    };
  } catch (err) {
    return {
      configured: true,
      connected: false,
      ready: false,
      url: cfg.url,
      maskedPublishable: cfg.maskedPublishable,
      maskedSecret: cfg.maskedSecret,
      tables: [],
      needsGrant: false,
      missingTables: [],
      message: `Koneksi Supabase error: ${err.message}`,
    };
  }
}

async function upsertTableRows(tableName, rows, conflictCol) {
  if (!rows || rows.length === 0) return { table: tableName, synced: 0, skipped: false };
  const { url } = getSupabaseConfig();
  const chunkSize = 50;
  let total = 0;

  for (let i = 0; i < rows.length; i += chunkSize) {
    const batch = rows.slice(i, i + chunkSize);
    const r = await fetch(`${url}/rest/v1/${tableName}?on_conflict=${encodeURIComponent(conflictCol)}`, {
      method: 'POST',
      headers: buildHeaders({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify(batch),
    });
    if (!r.ok) {
      const errText = await r.text();
      throw new Error(`Tabel ${tableName} gagal sync batch ${i} (HTTP ${r.status}): ${errText.slice(0, 220)}`);
    }
    total += batch.length;
  }

  return { table: tableName, synced: total, skipped: false };
}

async function clearSupabaseTable(tableName, filterExpr) {
  const { url } = getSupabaseConfig();
  const r = await fetch(`${url}/rest/v1/${tableName}?${filterExpr}`, {
    method: 'DELETE',
    headers: buildHeaders({ Prefer: 'return=minimal' }),
  });
  if (!r.ok) {
    const errText = await r.text();
    throw new Error(`Gagal membersihkan tabel ${tableName} (HTTP ${r.status}): ${errText.slice(0, 200)}`);
  }
}

export async function syncAllToSupabase(db, { replaceOldData = false } = {}) {
  const cfg = getSupabaseConfig();
  if (!cfg.configured) {
    throw new Error('Konfigurasi Supabase belum tersedia di .env.');
  }

  if (replaceOldData) {
    const clearOrder = [
      { table: 'activity_logs', filter: 'id=gte.0' },
      { table: 'resignation_history', filter: 'id=gte.0' },
      { table: 'resignations', filter: 'id=gte.0' },
      { table: 'pkwt_contracts', filter: 'id=gte.0' },
      { table: 'employees', filter: 'id=gte.0' },
      { table: 'offices', filter: 'id=gte.0' },
      { table: 'positions', filter: 'id=gte.0' },
      { table: 'religions', filter: 'id=gte.0' },
    ];
    for (const item of clearOrder) {
      await clearSupabaseTable(item.table, item.filter);
    }
  }

  const order = [
    { table: 'app_settings', conflict: 'setting_key' },
    { table: 'positions', conflict: 'id' },
    { table: 'religions', conflict: 'id' },
    { table: 'offices', conflict: 'id' },
    { table: 'employees', conflict: 'id' },
    { table: 'pkwt_contracts', conflict: 'id' },
    { table: 'resignations', conflict: 'employee_id' },
    { table: 'resignation_history', conflict: 'id' },
    { table: 'users', conflict: 'email' },
    { table: 'activity_logs', conflict: 'id' },
  ];

  const results = [];
  for (const item of order) {
    const rows = db.prepare(`SELECT * FROM ${item.table}`).all();
    const res = await upsertTableRows(item.table, rows, item.conflict);
    results.push(res);
  }
  return {
    syncedAt: new Date().toISOString(),
    results,
  };
}

export function syncTableInBackground(db, tableName, conflictCol = 'id') {
  const cfg = getSupabaseConfig();
  if (!cfg.configured) return;
  setImmediate(async () => {
    try {
      const rows = db.prepare(`SELECT * FROM ${tableName}`).all();
      await upsertTableRows(tableName, rows, conflictCol);
    } catch (err) {
      console.error(`[Supabase auto-sync ${tableName}]`, err?.message || err);
    }
  });
}

export function deleteFromSupabaseInBackground(tableName, column, value) {
  const cfg = getSupabaseConfig();
  if (!cfg.configured || value === undefined || value === null) return;
  setImmediate(async () => {
    try {
      const { url } = getSupabaseConfig();
      const r = await fetch(`${url}/rest/v1/${tableName}?${encodeURIComponent(column)}=eq.${encodeURIComponent(String(value))}`, {
        method: 'DELETE',
        headers: buildHeaders({ Prefer: 'return=minimal' }),
      });
      if (!r.ok) {
        const errText = await r.text();
        console.error(`[Supabase delete ${tableName}] HTTP ${r.status}:`, errText.slice(0, 160));
      }
    } catch (err) {
      console.error(`[Supabase delete ${tableName}]`, err?.message || err);
    }
  });
}

async function fetchAllFromSupabaseTable(tableName, orderCol = 'id') {
  const { url } = getSupabaseConfig();
  const pageSize = 1000;
  let offset = 0;
  const all = [];
  while (true) {
    const r = await fetch(
      `${url}/rest/v1/${tableName}?select=*&order=${encodeURIComponent(orderCol)}.asc&limit=${pageSize}&offset=${offset}`,
      { headers: buildHeaders() }
    );
    if (!r.ok) {
      throw new Error(`Fetch ${tableName} HTTP ${r.status}`);
    }
    const batch = await r.json();
    if (!Array.isArray(batch) || batch.length === 0) break;
    all.push(...batch);
    if (batch.length < pageSize) break;
    offset += pageSize;
  }
  return all;
}

export async function hydrateFromSupabaseIfEmpty(db) {
  const cfg = getSupabaseConfig();
  if (!cfg.configured) return { hydrated: false, reason: 'not_configured' };

  const localOffices = db.prepare('SELECT COUNT(*) AS cnt FROM offices').get()?.cnt || 0;
  if (localOffices > 0) return { hydrated: false, reason: 'already_populated' };

  try {
    const [
      appSettings,
      positions,
      religions,
      offices,
      employees,
      pkwts,
      resigns,
      resignHist,
      users,
      activities,
    ] = await Promise.all([
      fetchAllFromSupabaseTable('app_settings', 'setting_key'),
      fetchAllFromSupabaseTable('positions', 'id'),
      fetchAllFromSupabaseTable('religions', 'id'),
      fetchAllFromSupabaseTable('offices', 'id'),
      fetchAllFromSupabaseTable('employees', 'id'),
      fetchAllFromSupabaseTable('pkwt_contracts', 'id'),
      fetchAllFromSupabaseTable('resignations', 'id'),
      fetchAllFromSupabaseTable('resignation_history', 'id'),
      fetchAllFromSupabaseTable('users', 'id'),
      fetchAllFromSupabaseTable('activity_logs', 'id'),
    ]);

    if (offices.length === 0 && employees.length === 0) {
      return { hydrated: false, reason: 'supabase_empty' };
    }

    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN IMMEDIATE TRANSACTION;');
    try {
      const upsertSetting = db.prepare(
        "INSERT OR REPLACE INTO app_settings (setting_key, setting_value, updated_at) VALUES (?, ?, COALESCE(?, datetime('now')))"
      );
      for (const s of appSettings) {
        upsertSetting.run(s.setting_key, String(s.setting_value ?? ''), s.updated_at || null);
      }

      if (positions.length > 0) {
        db.exec('DELETE FROM positions;');
        const insPos = db.prepare('INSERT OR REPLACE INTO positions (id, nama_jabatan, departemen, created_at) VALUES (?, ?, ?, ?)');
        for (const p of positions) {
          insPos.run(p.id, p.nama_jabatan, p.departemen || 'Operasional', p.created_at || new Date().toISOString());
        }
      }

      if (religions.length > 0) {
        db.exec('DELETE FROM religions;');
        const insRel = db.prepare('INSERT OR REPLACE INTO religions (id, nama_agama, created_at) VALUES (?, ?, ?)');
        for (const r of religions) {
          insRel.run(r.id, r.nama_agama, r.created_at || new Date().toISOString());
        }
      }

      const insOffice = db.prepare(`
        INSERT OR REPLACE INTO offices (
          id, kode_kantor, nama_area, nama_kantor, nama_user, alamat_user,
          nama_jalan, nomor_jalan, desa, kecamatan, kab_kota, kode_pos,
          nama_pimpinan, no_telp_kacab, latitude, longitude, min_manpower, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const o of offices) {
        insOffice.run(
          o.id, o.kode_kantor, o.nama_area, o.nama_kantor, o.nama_user || '', o.alamat_user || '',
          o.nama_jalan, o.nomor_jalan, o.desa, o.kecamatan, o.kab_kota, o.kode_pos,
          o.nama_pimpinan, o.no_telp_kacab, Number(o.latitude ?? -6.9667), Number(o.longitude ?? 110.4167),
          Number(o.min_manpower ?? 0), o.created_at || new Date().toISOString(), o.updated_at || new Date().toISOString()
        );
      }

      const insEmp = db.prepare(`
        INSERT OR REPLACE INTO employees (
          id, office_id, nama_karyawan, jabatan, nib, no_ktp, tempat_lahir, tanggal_lahir,
          alamat, no_hp, jenis_kelamin, agama, status_pernikahan, bank, no_rekening,
          rekening_pribadi, note, no_kpk_bpjstk, no_jkn_bpjs_kes, status_karyawan, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const e of employees) {
        insEmp.run(
          e.id, e.office_id, e.nama_karyawan, e.jabatan, e.nib, e.no_ktp, e.tempat_lahir, e.tanggal_lahir,
          e.alamat, e.no_hp, e.jenis_kelamin, e.agama, e.status_pernikahan, e.bank, e.no_rekening,
          e.rekening_pribadi || '', e.note || 'BSM', e.no_kpk_bpjstk || '', e.no_jkn_bpjs_kes || '',
          e.status_karyawan || 'aktif', e.created_at || new Date().toISOString(), e.updated_at || new Date().toISOString()
        );
      }

      const insPkwt = db.prepare(`
        INSERT OR REPLACE INTO pkwt_contracts (
          id, employee_id, pkwt_ke, nomor_surat, tanggal_mulai, durasi_bulan,
          tanggal_selesai, upah_pokok, uang_makan, keterangan, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const p of pkwts) {
        insPkwt.run(
          p.id, p.employee_id, p.pkwt_ke, p.nomor_surat, p.tanggal_mulai, p.durasi_bulan,
          p.tanggal_selesai, Number(p.upah_pokok ?? 0), Number(p.uang_makan ?? 0), p.keterangan || '',
          p.created_at || new Date().toISOString()
        );
      }

      const insResign = db.prepare(`
        INSERT OR REPLACE INTO resignations (
          id, employee_id, kategori_keluar, tanggal_resign, alasan, keterangan_tambahan, diproses_oleh, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const r of resigns) {
        insResign.run(
          r.id, r.employee_id, r.kategori_keluar, r.tanggal_resign, r.alasan || '',
          r.keterangan_tambahan || '', r.diproses_oleh || 'HR Admin', r.created_at || new Date().toISOString()
        );
      }

      const insHist = db.prepare(`
        INSERT OR REPLACE INTO resignation_history (
          id, employee_id, kategori_keluar, tanggal_resign, alasan, keterangan_tambahan,
          status_riwayat, dibatalkan_pada, alasan_pembatalan, diproses_oleh, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const h of resignHist) {
        insHist.run(
          h.id, h.employee_id, h.kategori_keluar, h.tanggal_resign, h.alasan || '',
          h.keterangan_tambahan || '', h.status_riwayat || 'aktif_keluar', h.dibatalkan_pada || null,
          h.alasan_pembatalan || '', h.diproses_oleh || 'HR Admin', h.created_at || new Date().toISOString()
        );
      }

      if (users.length > 0) {
        db.exec('DELETE FROM users;');
        const insUser = db.prepare(`
          INSERT OR REPLACE INTO users (
            id, email, name, avatar_url, password_hash, auth_provider, google_sub,
            role, status, approved_by, approved_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const u of users) {
          insUser.run(
            u.id, u.email, u.name, u.avatar_url || '', u.password_hash || '', u.auth_provider || 'email',
            u.google_sub || '', u.role || 'admin', u.status || 'active', u.approved_by || '',
            u.approved_at || null, u.created_at || new Date().toISOString(), u.updated_at || new Date().toISOString()
          );
        }
      }

      const insAct = db.prepare(`
        INSERT OR REPLACE INTO activity_logs (
          id, event_type, entity_type, entity_id, employee_name, employee_nib, actor, summary, details, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const a of activities) {
        insAct.run(
          a.id, a.event_type, a.entity_type || 'employee', a.entity_id ?? null,
          a.employee_name || '', a.employee_nib || '', a.actor || 'HR Admin',
          a.summary || '', a.details || '', a.created_at || new Date().toISOString()
        );
      }

      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }

    return {
      hydrated: true,
      counts: {
        offices: offices.length,
        employees: employees.length,
        pkwt_contracts: pkwts.length,
        resignations: resigns.length,
        users: users.length,
      },
    };
  } catch (err) {
    console.error('[Supabase startup hydrate]', err?.message || err);
    return { hydrated: false, reason: 'error', error: err?.message };
  }
}
