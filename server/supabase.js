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
    'Content-Type': 'application/json',
    ...extra,
  };
}

export const SUPABASE_SETUP_SQL = `-- Jalankan di Supabase SQL Editor untuk mengaktifkan tabel Pengaturan & izin sinkronisasi
CREATE TABLE IF NOT EXISTS public.app_settings (
  setting_key   VARCHAR(80) PRIMARY KEY,
  setting_value TEXT NOT NULL DEFAULT '',
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

GRANT USAGE ON SCHEMA public TO service_role, authenticated, anon;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO service_role;`;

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
      setupSql: SUPABASE_SETUP_SQL,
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
        setupSql: SUPABASE_SETUP_SQL,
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
      setupSql: SUPABASE_SETUP_SQL,
      message: ready
        ? 'Terhubung penuh ke Supabase Cloud (seluruh 7 tabel siap sinkronisasi).'
        : needsGrant
        ? 'Terhubung ke Supabase, namun role service_role membutuhkan GRANT akses tabel (salin & jalankan SQL setup di Supabase).'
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
      setupSql: SUPABASE_SETUP_SQL,
      message: `Koneksi Supabase error: ${err.message}`,
    };
  }
}

async function upsertTableRows(tableName, rows, conflictCol) {
  if (!rows || rows.length === 0) return { table: tableName, synced: 0, skipped: false };
  const { url } = getSupabaseConfig();
  const r = await fetch(`${url}/rest/v1/${tableName}?on_conflict=${encodeURIComponent(conflictCol)}`, {
    method: 'POST',
    headers: buildHeaders({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify(rows),
  });
  if (!r.ok) {
    const errText = await r.text();
    throw new Error(`Tabel ${tableName} gagal sync (HTTP ${r.status}): ${errText.slice(0, 160)}`);
  }
  return { table: tableName, synced: rows.length, skipped: false };
}

export async function syncAllToSupabase(db) {
  const cfg = getSupabaseConfig();
  if (!cfg.configured) {
    throw new Error('Konfigurasi Supabase belum tersedia di .env.');
  }

  const order = [
    { table: 'app_settings', conflict: 'setting_key' },
    { table: 'positions', conflict: 'nama_jabatan' },
    { table: 'religions', conflict: 'nama_agama' },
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
    } catch {
    }
  });
}
