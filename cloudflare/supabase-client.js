export const SUPABASE_TABLES = [
  'app_settings',
  'positions',
  'religions',
  'offices',
  'employees',
  'pkwt_contracts',
  'resignations',
  'resignation_history',
  'users',
  'sessions',
  'activity_logs',
  'db_transactions',
  'sync_state',
];

export const SUPABASE_SETUP_SQL = `-- Jalankan database/supabase-cloudflare-migration.sql di Supabase SQL Editor
-- untuk memastikan tabel positions, religions, users, sessions dan kolom offices.min_manpower tersedia.`;

export function getSupabaseConfig(env = {}) {
  const url = String(env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const secretKey = String(env.SUPABASE_SECRET_KEY || '').trim();
  const publishableKey = String(env.SUPABASE_PUBLISHABLE_KEY || '').trim();
  return {
    configured: Boolean(url && secretKey),
    url,
    secretKey,
    publishableKey,
    maskedPublishable: publishableKey ? `${publishableKey.slice(0, 18)}••••${publishableKey.slice(-6)}` : '',
    maskedSecret: secretKey ? `${secretKey.slice(0, 14)}••••${secretKey.slice(-6)}` : '',
  };
}

export function buildSupabaseHeaders(cfg, extra = {}) {
  const headers = {
    apikey: cfg.secretKey,
    'Content-Type': 'application/json',
    ...extra,
  };
  // Legacy JWT service_role keys require Authorization header; new sb_secret_ keys use apikey
  if (cfg.secretKey.split('.').length === 3) {
    headers.Authorization = `Bearer ${cfg.secretKey}`;
  }
  return headers;
}

export class SupabaseApiError extends Error {
  constructor(message, { status = 500, pgCode = '', details = '' } = {}) {
    super(message);
    this.name = 'SupabaseApiError';
    this.status = status;
    this.pgCode = pgCode;
    this.details = details;
  }
}

function buildUrl(baseUrl, table, query = {}) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null) {
      qs.set(k, String(v));
    }
  }
  const s = qs.toString();
  return `${baseUrl}/rest/v1/${table}${s ? `?${s}` : ''}`;
}

async function parseErrorResponse(res, table) {
  let raw = '';
  try {
    raw = await res.text();
  } catch {
    raw = '';
  }
  let parsed = null;
  try {
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    parsed = null;
  }
  const pgCode = String(parsed?.code || '');
  const msg = parsed?.message || raw || `Supabase HTTP ${res.status} on ${table}`;
  const details = String(parsed?.details || parsed?.hint || '');
  return new SupabaseApiError(msg, { status: res.status, pgCode, details });
}

export function isUniqueViolation(err) {
  if (!err) return false;
  if (err.pgCode === '23505') return true;
  return /duplicate key|unique constraint|UNIQUE/i.test(String(err.message || ''));
}

export function isMissingTableError(err) {
  if (!err) return false;
  return err.status === 404 || err.pgCode === 'PGRST205' || err.pgCode === '42P01';
}

export function isMissingColumnError(err) {
  if (!err) return false;
  return err.pgCode === 'PGRST204' || err.pgCode === '42703';
}

function requireConfig(env) {
  const cfg = getSupabaseConfig(env);
  if (!cfg.configured) {
    throw new SupabaseApiError(
      'Konfigurasi SUPABASE_URL atau SUPABASE_SECRET_KEY belum diatur di Environment Variables Cloudflare Pages.',
      { status: 500 }
    );
  }
  return cfg;
}

export async function sbSelect(env, table, query = {}) {
  const cfg = requireConfig(env);
  const hasExplicitLimit = query.limit !== undefined;
  if (hasExplicitLimit) {
    const res = await fetch(buildUrl(cfg.url, table, query), {
      method: 'GET',
      headers: buildSupabaseHeaders(cfg),
    });
    if (!res.ok) throw await parseErrorResponse(res, table);
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  }

  // Paginate automatically if table has > 1000 rows
  const pageSize = 1000;
  let offset = 0;
  const all = [];
  for (let page = 0; page < 20; page++) {
    const res = await fetch(buildUrl(cfg.url, table, query), {
      method: 'GET',
      headers: buildSupabaseHeaders(cfg, {
        Range: `${offset}-${offset + pageSize - 1}`,
        'Range-Unit': 'items',
      }),
    });
    if (!res.ok) {
      // 416 Range Not Satisfiable on empty subsequent page
      if (res.status === 416 && page > 0) break;
      throw await parseErrorResponse(res, table);
    }
    const batch = await res.json();
    if (!Array.isArray(batch) || batch.length === 0) break;
    all.push(...batch);
    if (batch.length < pageSize) break;
    offset += pageSize;
  }
  return all;
}

export async function sbSelectOne(env, table, query = {}) {
  const rows = await sbSelect(env, table, { ...query, limit: 1 });
  return rows[0] || null;
}

export async function sbCount(env, table, query = {}, keyCol = 'id') {
  const cfg = requireConfig(env);
  const res = await fetch(buildUrl(cfg.url, table, { ...query, select: keyCol, limit: 1 }), {
    method: 'GET',
    headers: buildSupabaseHeaders(cfg, { Prefer: 'count=exact' }),
  });
  if (!res.ok) throw await parseErrorResponse(res, table);
  const range = res.headers.get('content-range') || '';
  const match = range.match(/\/(\d+)$/);
  return match ? Number(match[1]) : 0;
}

export async function sbInsert(env, table, payload) {
  const cfg = requireConfig(env);
  const isBatch = Array.isArray(payload);
  const res = await fetch(buildUrl(cfg.url, table), {
    method: 'POST',
    headers: buildSupabaseHeaders(cfg, { Prefer: 'return=representation' }),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseErrorResponse(res, table);
  const data = await res.json();
  if (isBatch) return Array.isArray(data) ? data : [];
  return Array.isArray(data) ? data[0] || null : data;
}

export async function sbUpsert(env, table, payload, onConflict) {
  const cfg = requireConfig(env);
  const isBatch = Array.isArray(payload);
  const res = await fetch(buildUrl(cfg.url, table, onConflict ? { on_conflict: onConflict } : {}), {
    method: 'POST',
    headers: buildSupabaseHeaders(cfg, { Prefer: 'resolution=merge-duplicates,return=representation' }),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await parseErrorResponse(res, table);
  const data = await res.json();
  if (isBatch) return Array.isArray(data) ? data : [];
  return Array.isArray(data) ? data[0] || null : data;
}

export async function sbUpdate(env, table, query, patch) {
  const cfg = requireConfig(env);
  const res = await fetch(buildUrl(cfg.url, table, query), {
    method: 'PATCH',
    headers: buildSupabaseHeaders(cfg, { Prefer: 'return=representation' }),
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw await parseErrorResponse(res, table);
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

export async function sbDelete(env, table, query) {
  const cfg = requireConfig(env);
  const res = await fetch(buildUrl(cfg.url, table, query), {
    method: 'DELETE',
    headers: buildSupabaseHeaders(cfg, { Prefer: 'return=representation' }),
  });
  if (!res.ok) throw await parseErrorResponse(res, table);
  const text = await res.text();
  if (!text) return [];
  try {
    const data = JSON.parse(text);
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

export async function getSupabaseStatus(env) {
  const cfg = getSupabaseConfig(env);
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
      message: 'SUPABASE_URL / SUPABASE_SECRET_KEY belum diisi di Environment Variables Cloudflare Pages.',
    };
  }

  try {
    const ping = await fetch(`${cfg.url}/rest/v1/`, { headers: buildSupabaseHeaders(cfg) });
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
        const keyCol = name === 'app_settings' ? 'setting_key' : name === 'sessions' ? 'token' : 'id';
        const r = await fetch(`${cfg.url}/rest/v1/${name}?select=${keyCol}&limit=1`, {
          headers: buildSupabaseHeaders(cfg, { Prefer: 'count=exact' }),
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
        ? `Terhubung langsung ke Supabase Cloud (${SUPABASE_TABLES.length} tabel siap — mode Cloudflare Pages).`
        : needsGrant
          ? 'Terhubung ke Supabase, namun role service_role membutuhkan GRANT akses tabel (jalankan database/supabase-cloudflare-migration.sql).'
          : `Terhubung ke Supabase, namun tabel belum tersedia: ${missingTables.join(', ')}. Jalankan database/supabase-cloudflare-migration.sql di Supabase SQL Editor.`,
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

export async function getSupabaseSyncState(env) {
  try {
    const row = await sbSelectOne(env, 'sync_state', { id: 'eq.1', select: 'version,last_table,updated_at' });
    if (row) return row;
  } catch (err) {
    if (!isMissingTableError(err)) {
      // Fallback gracefully if migration hasn't created sync_state yet
    }
  }
  try {
    const latest = await sbSelectOne(env, 'activity_logs', { select: 'id,created_at', order: 'id.desc' });
    return {
      version: Number(latest?.id || 1),
      last_table: 'activity_logs',
      updated_at: latest?.created_at || new Date().toISOString(),
    };
  } catch {
    return { version: 1, last_table: 'init', updated_at: new Date().toISOString() };
  }
}

export async function broadcastSupabaseChange(env, payload = {}) {
  try {
    const cfg = getSupabaseConfig(env);
    if (!cfg.configured) return;
    await fetch(`${cfg.url}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: buildSupabaseHeaders(cfg),
      body: JSON.stringify({
        messages: [
          {
            topic: 'bsm-hris-sync',
            event: 'db_change',
            payload: {
              ...payload,
              ts: new Date().toISOString(),
            },
          },
        ],
      }),
    });
  } catch {
    // Non-fatal: client still reconciles on focus / manual sync via ETag
  }
}
