import { Hono } from 'hono';
import { cors } from 'hono/cors';
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_POSITIONS,
  DEFAULT_RELIGIONS,
  addMonthsISO,
  generateNomorSurat,
  generateSessionToken,
  hashPassword,
  hydrateEmployeeRow,
  normalizeAppSettings,
  normalizeOfficeRow,
  normalizePkwtRow,
  sanitizeUser,
  verifyPassword,
} from './domain.js';
import { buildPkwtDocxBytes } from './pkwt-docx.js';
import {
  broadcastSupabaseChange,
  getSupabaseConfig,
  getSupabaseStatus,
  getSupabaseSyncState,
  isMissingColumnError,
  isMissingTableError,
  isUniqueViolation,
  sbCount,
  sbDelete,
  sbInsert,
  sbSelect,
  sbSelectOne,
  sbUpdate,
  sbUpsert,
} from './supabase-client.js';
import {
  buildCfDashboardPayload,
  exportCfTransactionBackup,
  getCfStorageStatus,
  listCfTransactions,
  recordCfTransaction,
  rollbackCfTransaction,
} from './tx-service.js';

const MAX_MASTER_ACCOUNTS = 2;
const VALID_EXIT_CATEGORIES = [
  'Resign',
  'Mengundurkan Diri',
  'Dikeluarkan',
  'Habis Kontrak',
  'Berhenti Sebelum Habis Kontrak',
];

function eq(val) {
  return `eq.${val}`;
}

const SENSITIVE_KEYS = new Set(['password', 'current_password', 'new_password', 'password_hash', 'token', 'access_token']);

function sanitizeLogValue(val, depth = 0) {
  if (val === null || val === undefined || depth > 2) return val;
  if (typeof val === 'string') return val.length > 120 ? `${val.slice(0, 120)}...` : val;
  if (Array.isArray(val)) return { count: val.length };
  if (typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = SENSITIVE_KEYS.has(k) ? '[REDACTED]' : sanitizeLogValue(v, depth + 1);
    }
    return out;
  }
  return val;
}

function notifyRealtimeChange(c, table, action, entityId = null) {
  const task = broadcastSupabaseChange(c.env, {
    table,
    action,
    entityId,
    actor: c.get('authUser')?.name || 'System',
  });
  if (c.executionCtx?.waitUntil) {
    c.executionCtx.waitUntil(task);
  }
}

function pushDbOp(c, op) {
  const ops = c.get('dbOps') || [];
  ops.push(op);
  c.set('dbOps', ops);
}

function migrationHint(err) {
  if (isMissingTableError(err) || isMissingColumnError(err)) {
    return `${err.message} — Jalankan file database/supabase-cloudflare-migration.sql di Supabase SQL Editor terlebih dahulu.`;
  }
  return err?.message || 'Terjadi kesalahan pada server.';
}

async function getAppSettings(env) {
  try {
    const rows = await sbSelect(env, 'app_settings', { select: 'setting_key,setting_value' });
    return normalizeAppSettings(rows);
  } catch (err) {
    if (isMissingTableError(err)) return normalizeAppSettings([]);
    throw err;
  }
}

async function updateAppSettings(env, patch = {}) {
  const allowedKeys = Object.keys(DEFAULT_APP_SETTINGS);
  const nowIso = new Date().toISOString();
  const rows = [];
  for (const key of allowedKeys) {
    if (patch[key] !== undefined && patch[key] !== null) {
      rows.push({
        setting_key: key,
        setting_value: String(patch[key]).trim(),
        updated_at: nowIso,
      });
    }
  }
  if (rows.length > 0) {
    await sbUpsert(env, 'app_settings', rows, 'setting_key');
  }
  return getAppSettings(env);
}

async function logActivity(env, {
  event_type,
  entity_type = 'employee',
  entity_id = null,
  employee_name = '',
  employee_nib = '',
  actor = 'HR Admin',
  summary,
  details = '',
}) {
  try {
    return await sbInsert(env, 'activity_logs', {
      event_type: String(event_type || 'update'),
      entity_type: String(entity_type || 'employee'),
      entity_id: entity_id ? Number(entity_id) : null,
      employee_name: String(employee_name || ''),
      employee_nib: String(employee_nib || ''),
      actor: String(actor || 'HR Admin'),
      summary: String(summary || ''),
      details: String(details || ''),
    });
  } catch {
    return null;
  }
}

async function getAllHydratedEmployees(env) {
  const [offices, employees, pkwts, resigns, histories, settings] = await Promise.all([
    sbSelect(env, 'offices', { order: 'id.asc' }),
    sbSelect(env, 'employees', { order: 'id.desc' }),
    sbSelect(env, 'pkwt_contracts', { order: 'employee_id.asc,pkwt_ke.asc' }),
    sbSelect(env, 'resignations'),
    sbSelect(env, 'resignation_history', { order: 'id.desc' }),
    getAppSettings(env),
  ]);

  const officeMap = new Map(offices.map((o) => [o.id, normalizeOfficeRow(o)]));
  const pkwtMap = new Map();
  for (const p of pkwts) {
    if (!pkwtMap.has(p.employee_id)) pkwtMap.set(p.employee_id, []);
    pkwtMap.get(p.employee_id).push(normalizePkwtRow(p));
  }
  const resignMap = new Map(resigns.map((r) => [r.employee_id, r]));
  const histMap = new Map();
  for (const h of histories) {
    if (!histMap.has(h.employee_id)) histMap.set(h.employee_id, []);
    histMap.get(h.employee_id).push(h);
  }

  return {
    offices: offices.map(normalizeOfficeRow),
    pkwts: pkwts.map(normalizePkwtRow),
    settings,
    employees: employees.map((emp) =>
      hydrateEmployeeRow(
        emp,
        pkwtMap.get(emp.id) || [],
        officeMap.get(emp.office_id),
        resignMap.get(emp.id),
        histMap.get(emp.id) || [],
        settings
      )
    ),
  };
}

async function getHydratedEmployeeById(env, id) {
  const emp = await sbSelectOne(env, 'employees', { id: eq(id) });
  if (!emp) return null;
  const [office, pkwts, resign, history, settings] = await Promise.all([
    sbSelectOne(env, 'offices', { id: eq(emp.office_id) }),
    sbSelect(env, 'pkwt_contracts', { employee_id: eq(id), order: 'pkwt_ke.asc' }),
    sbSelectOne(env, 'resignations', { employee_id: eq(id) }),
    sbSelect(env, 'resignation_history', { employee_id: eq(id), order: 'id.desc' }),
    getAppSettings(env),
  ]);
  return hydrateEmployeeRow(emp, pkwts, office, resign, history, settings);
}

async function ensureInitialMaster(env) {
  const count = await sbCount(env, 'users');
  if (count === 0) {
    const initUser = String(env.INITIAL_MASTER_USER || 'developer').trim().toLowerCase();
    const initPass = String(env.INITIAL_MASTER_PASS || 'developer');
    try {
      await sbInsert(env, 'users', {
        email: initUser,
        name: 'Developer Master',
        password_hash: hashPassword(initPass),
        auth_provider: 'email',
        role: 'master',
        status: 'active',
        approved_by: 'SYSTEM',
        approved_at: new Date().toISOString(),
      });
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
    }
  }
}

async function createSessionForUser(env, userId) {
  const token = generateSessionToken();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  await sbInsert(env, 'sessions', {
    token,
    user_id: userId,
    expires_at: expiresAt,
  });
  return { token, expiresAt };
}

function extractToken(c) {
  const header = String(c.req.header('authorization') || '');
  if (header.startsWith('Bearer ')) {
    const t = header.slice(7).trim();
    if (t) return t;
  }
  const queryToken = String(c.req.query('token') || '').trim();
  return queryToken;
}

async function getAuthUser(c) {
  const token = extractToken(c);
  if (!token) return null;
  const session = await sbSelectOne(c.env, 'sessions', { token: eq(token) });
  if (!session) return null;
  if (new Date(session.expires_at).getTime() < Date.now()) {
    await sbDelete(c.env, 'sessions', { token: eq(token) }).catch(() => {});
    return null;
  }
  const user = await sbSelectOne(c.env, 'users', { id: eq(session.user_id) });
  return user || null;
}

async function requireAuth(c, next) {
  try {
    const user = await getAuthUser(c);
    if (!user) {
      return c.json({ error: 'Sesi tidak valid atau telah berakhir. Silakan login kembali.' }, 401);
    }
    if (user.status === 'pending') {
      return c.json({ error: 'Akun Admin Anda masih menunggu persetujuan Master.', code: 'PENDING_APPROVAL' }, 403);
    }
    if (user.status === 'disabled') {
      return c.json({ error: 'Akun Anda telah dinonaktifkan oleh Master.', code: 'ACCOUNT_DISABLED' }, 403);
    }
    c.set('authUser', user);
    await next();
  } catch (err) {
    return c.json({ error: migrationHint(err) }, 500);
  }
}

async function requireMaster(c, next) {
  try {
    const user = await getAuthUser(c);
    if (!user) {
      return c.json({ error: 'Sesi tidak valid atau telah berakhir. Silakan login kembali.' }, 401);
    }
    if (user.status === 'pending') {
      return c.json({ error: 'Akun Admin Anda masih menunggu persetujuan Master.', code: 'PENDING_APPROVAL' }, 403);
    }
    if (user.status === 'disabled') {
      return c.json({ error: 'Akun Anda telah dinonaktifkan oleh Master.', code: 'ACCOUNT_DISABLED' }, 403);
    }
    if (user.role !== 'master') {
      return c.json({ error: 'Akses khusus role Master.' }, 403);
    }
    c.set('authUser', user);
    await next();
  } catch (err) {
    return c.json({ error: migrationHint(err) }, 500);
  }
}

async function loadEmblemFromAssets(c) {
  const candidates = ['/logo-bsm-emblem.png', '/logo-bsm.png'];
  for (const assetPath of candidates) {
    try {
      const assetUrl = new URL(assetPath, c.req.url);
      if (c.env?.ASSETS?.fetch) {
        const res = await c.env.ASSETS.fetch(assetUrl);
        if (res.ok) return new Uint8Array(await res.arrayBuffer());
      }
    } catch {
      // ignore fallback
    }
  }
  return null;
}

async function buildPkwtDownloadResponse(c, employeeId, pkwtRow) {
  const hydrated = await getHydratedEmployeeById(c.env, employeeId);
  if (!hydrated) return c.json({ error: 'Karyawan tidak ditemukan.' }, 404);

  const settings = await getAppSettings(c.env);
  const pihakPertama = {
    nama: c.req.query('p1_nama') ? String(c.req.query('p1_nama')) : settings.pihak1_nama,
    jabatan: c.req.query('p1_jabatan') ? String(c.req.query('p1_jabatan')) : settings.pihak1_jabatan,
    alamat: c.req.query('p1_alamat') ? String(c.req.query('p1_alamat')) : settings.pihak1_alamat,
  };
  const fontFamily = c.req.query('font') === 'Times New Roman' ? 'Times New Roman' : 'Calibri';
  const emblemBuffer = await loadEmblemFromAssets(c);

  const bytes = await buildPkwtDocxBytes({
    employee: hydrated,
    pkwt: normalizePkwtRow(pkwtRow),
    office: hydrated.office,
    pihakPertama,
    settings,
    fontFamily,
    emblemBuffer,
  });

  const safeName = String(hydrated.nama_karyawan || 'Karyawan').replace(/[^a-zA-Z0-9]+/g, '_');
  const safeNo = String(pkwtRow.nomor_surat || '').replace(/[^a-zA-Z0-9_-]+/g, '-');
  const filename = `SPKWT_PKWT${pkwtRow.pkwt_ke}_${safeName}_${safeNo}.docx`;

  return new Response(bytes, {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  });
}

export function createApp() {
  const app = new Hono().basePath('/api');

  app.use(
    '*',
    cors({
      origin: (origin, c) => {
        if (!origin) return '*';
        const reqOrigin = new URL(c.req.url).origin;
        if (origin === reqOrigin) return origin;
        if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
        const allowed = String(c.env?.ALLOWED_ORIGINS || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        if (allowed.includes('*') || allowed.includes(origin)) return origin;
        return '';
      },
      allowHeaders: ['Content-Type', 'Authorization', 'If-None-Match'],
      allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      exposeHeaders: ['ETag', 'X-Request-Id'],
    })
  );

  // Structured Cloudflare Observability middleware (GET/POST/PUT/DELETE + DB ops + errors)
  app.use('*', async (c, next) => {
    const startedAt = Date.now();
    const reqId = crypto.randomUUID().slice(0, 8);
    c.set('reqId', reqId);
    c.set('dbOps', []);

    let reqBodyPreview;
    if (['POST', 'PUT', 'PATCH'].includes(c.req.method)) {
      try {
        const cloned = c.req.raw.clone();
        const text = await cloned.text();
        if (text) {
          try {
            reqBodyPreview = sanitizeLogValue(JSON.parse(text));
          } catch {
            reqBodyPreview = text.slice(0, 120);
          }
        }
      } catch {
      }
    }

    await next();

    const durationMs = Date.now() - startedAt;
    c.header('X-Request-Id', reqId);
    const status = c.res?.status || 200;
    const isErr = status >= 400;
    const logObj = {
      ts: new Date().toISOString(),
      runtime: 'cloudflare-pages',
      level: isErr ? 'error' : 'info',
      reqId,
      method: c.req.method,
      path: c.req.path,
      query: c.req.query(),
      status,
      durationMs,
      actor: c.get('authUser')?.email || 'anonymous',
      payload: reqBodyPreview,
      dbOps: c.get('dbOps'),
    };
    const serialized = JSON.stringify(logObj);
    if (isErr) console.error('[CF OBS ERROR]', serialized);
    else console.log('[CF OBS]', serialized);
  });

  app.onError((err, c) => {
    console.error(
      '[CF OBS UNCAUGHT]',
      JSON.stringify({
        ts: new Date().toISOString(),
        reqId: c.get('reqId') || 'unknown',
        method: c.req.method,
        path: c.req.path,
        error: err?.message || String(err),
        pgCode: err?.pgCode || undefined,
        details: err?.details || undefined,
        stack: err?.stack ? String(err.stack).split('\n').slice(0, 5) : undefined,
      })
    );
    return c.json({ error: migrationHint(err) }, 500);
  });

  // ======================== HEALTH (PUBLIC) ========================
  app.get('/health', async (c) => {
    try {
      const [settings, syncState] = await Promise.all([getAppSettings(c.env), getSupabaseSyncState(c.env)]);
      const sb = getSupabaseConfig(c.env);
      return c.json({
        status: 'live',
        runtime: 'cloudflare-pages',
        syncVersion: Number(syncState.version || 1),
        realtimeEnabled: Boolean(sb.url && sb.publishableKey),
        supabaseUrl: sb.url,
        supabasePublishableKey: sb.publishableKey,
        app: settings.app_name,
        company: settings.company_name,
        timestamp: new Date().toISOString(),
        thresholds: {
          criticalDays: settings.contract_critical_days,
          warningDays: settings.contract_warning_days,
        },
        pkwtDefaults: {
          pihak1Nama: settings.pihak1_nama,
          pihak1Jabatan: settings.pihak1_jabatan,
          pihak1Alamat: settings.pihak1_alamat,
          defaultUserName: settings.default_user_name,
          defaultUserAddress: settings.default_user_address,
          defaultUpahPokok: settings.default_upah_pokok,
          defaultUangMakan: settings.default_uang_makan,
        },
        settings,
      });
    } catch (err) {
      return c.json({ status: 'error', error: migrationHint(err) }, 500);
    }
  });

  // ======================== AUTH (PUBLIC / SELF-CHECK) ========================
  app.get('/auth/meta', async (c) => {
    try {
      await ensureInitialMaster(c.env);
      const masterCount = await sbCount(c.env, 'users', { role: eq('master') });
      const sb = getSupabaseConfig(c.env);
      return c.json({
        masterCount,
        maxMaster: MAX_MASTER_ACCOUNTS,
        masterSlotsLeft: Math.max(0, MAX_MASTER_ACCOUNTS - masterCount),
        googleOAuthEnabled: Boolean(sb.url && sb.publishableKey),
        supabaseUrl: sb.url,
      });
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.get('/auth/me', async (c) => {
    try {
      const user = await getAuthUser(c);
      if (!user) return c.json({ error: 'Belum login.' }, 401);
      if (user.status !== 'active') {
        return c.json(
          {
            error: user.status === 'pending' ? 'Menunggu persetujuan Master.' : 'Akun dinonaktifkan oleh Master.',
            code: user.status === 'pending' ? 'PENDING_APPROVAL' : 'ACCOUNT_DISABLED',
            user: sanitizeUser(user),
          },
          403
        );
      }
      return c.json({ user: sanitizeUser(user) });
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.post('/auth/register', async (c) => {
    try {
      await ensureInitialMaster(c.env);
      const body = await c.req.json().catch(() => ({}));
      const email = String(body?.email || '').trim().toLowerCase();
      const name = String(body?.name || '').trim();
      const password = String(body?.password || '');

      const masterCount = await sbCount(c.env, 'users', { role: eq('master') });
      if (masterCount >= MAX_MASTER_ACCOUNTS) {
        return c.json(
          {
            error: `Kuota akun Master sudah penuh (${MAX_MASTER_ACCOUNTS}/${MAX_MASTER_ACCOUNTS}). Pembuatan akun Admin dilakukan oleh Master di menu Pengaturan.`,
          },
          403
        );
      }

      if (!email || email.length < 3 || /\s/.test(email)) {
        return c.json({ error: 'Username atau email minimal 3 karakter dan tanpa spasi.' }, 400);
      }
      if (!name) return c.json({ error: 'Nama lengkap wajib diisi.' }, 400);
      if (password.length < 6) return c.json({ error: 'Password minimal 6 karakter.' }, 400);

      const existing = await sbSelectOne(c.env, 'users', { email: eq(email), select: 'id' });
      if (existing) {
        return c.json({ error: 'Username / email sudah terdaftar. Silakan langsung masuk.' }, 409);
      }

      const created = await sbInsert(c.env, 'users', {
        email,
        name,
        password_hash: hashPassword(password),
        auth_provider: 'email',
        role: 'master',
        status: 'active',
        approved_by: 'SELF_MASTER_2',
        approved_at: new Date().toISOString(),
      });

      await logActivity(c.env, {
        event_type: 'user_registered',
        entity_type: 'user',
        entity_id: created.id,
        employee_name: created.name,
        employee_nib: 'MASTER',
        actor: created.name,
        summary: `Akun Master ke-2 terdaftar: ${created.name}`,
        details: created.email,
      });

      const session = await createSessionForUser(c.env, created.id);
      return c.json({ token: session.token, user: sanitizeUser(created), pending: false }, 201);
    } catch (err) {
      if (isUniqueViolation(err)) {
        return c.json({ error: 'Username / email sudah terdaftar. Silakan langsung masuk.' }, 409);
      }
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.post('/auth/login', async (c) => {
    try {
      await ensureInitialMaster(c.env);
      const body = await c.req.json().catch(() => ({}));
      const email = String(body?.email || '').trim().toLowerCase();
      const password = String(body?.password || '');
      if (!email || !password) {
        return c.json({ error: 'Username / email dan password wajib diisi.' }, 400);
      }

      const user = await sbSelectOne(c.env, 'users', { email: eq(email) });
      if (!user || !verifyPassword(password, user.password_hash)) {
        return c.json({ error: 'Username / email atau password salah.' }, 401);
      }
      if (user.status === 'pending') {
        return c.json(
          {
            error: 'Akun Anda belum aktif. Hubungi Master untuk mengaktifkan akun.',
            code: 'PENDING_APPROVAL',
            user: sanitizeUser(user),
          },
          403
        );
      }
      if (user.status === 'disabled') {
        return c.json(
          {
            error: 'Akun Anda dinonaktifkan oleh Master. Hubungi Master untuk mengaktifkan kembali.',
            code: 'ACCOUNT_DISABLED',
          },
          403
        );
      }

      const session = await createSessionForUser(c.env, user.id);
      return c.json({ token: session.token, user: sanitizeUser(user) });
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.post('/auth/google', async (c) => {
    try {
      await ensureInitialMaster(c.env);
      const body = await c.req.json().catch(() => ({}));
      const accessToken = String(body?.access_token || '').trim();
      const requestedRole = body?.role === 'master' ? 'master' : 'admin';
      if (!accessToken) return c.json({ error: 'Token Google OAuth tidak ditemukan.' }, 400);

      const sb = getSupabaseConfig(c.env);
      if (!sb.url || !sb.publishableKey) {
        return c.json({ error: 'Konfigurasi Google Auth (Supabase) belum diatur.' }, 500);
      }

      const gRes = await fetch(`${sb.url}/auth/v1/user`, {
        headers: {
          apikey: sb.publishableKey,
          Authorization: `Bearer ${accessToken}`,
        },
      });
      if (!gRes.ok) {
        return c.json({ error: 'Verifikasi akun Google gagal atau sesi Google kedaluwarsa.' }, 401);
      }
      const gUser = await gRes.json();
      const email = String(gUser?.email || '').trim().toLowerCase();
      const name = String(
        gUser?.user_metadata?.full_name || gUser?.user_metadata?.name || email.split('@')[0] || 'Pengguna Google'
      ).trim();
      const avatarUrl = String(gUser?.user_metadata?.avatar_url || gUser?.user_metadata?.picture || '').trim();
      const googleSub = String(gUser?.id || '').trim();

      if (!email) return c.json({ error: 'Akun Google tidak memiliki alamat email.' }, 400);

      let user = await sbSelectOne(c.env, 'users', { email: eq(email) });
      if (!user) {
        let finalRole = requestedRole;
        if (finalRole === 'master') {
          const masterCount = await sbCount(c.env, 'users', { role: eq('master') });
          if (masterCount >= MAX_MASTER_ACCOUNTS) {
            return c.json(
              {
                error: `Kuota akun Master sudah penuh (maksimal ${MAX_MASTER_ACCOUNTS} akun). Silakan daftar dengan role Admin.`,
              },
              409
            );
          }
        }
        const status = finalRole === 'master' ? 'active' : 'pending';
        user = await sbInsert(c.env, 'users', {
          email,
          name,
          avatar_url: avatarUrl,
          auth_provider: 'google',
          google_sub: googleSub,
          role: finalRole,
          status,
          approved_by: finalRole === 'master' ? 'GOOGLE_MASTER' : '',
          approved_at: finalRole === 'master' ? new Date().toISOString() : null,
        });
        await logActivity(c.env, {
          event_type: 'user_registered',
          entity_type: 'user',
          entity_id: user.id,
          employee_name: user.name,
          employee_nib: user.role.toUpperCase(),
          actor: user.name,
          summary:
            finalRole === 'master'
              ? `Akun Master (Google) terdaftar: ${user.name}`
              : `Pendaftaran Admin via Google menunggu persetujuan Master: ${user.name}`,
          details: user.email,
        });
      } else {
        const updatedRows = await sbUpdate(
          c.env,
          'users',
          { id: eq(user.id) },
          {
            avatar_url: avatarUrl || user.avatar_url,
            auth_provider: 'google',
            google_sub: googleSub || user.google_sub,
            updated_at: new Date().toISOString(),
          }
        );
        if (updatedRows[0]) user = updatedRows[0];
      }

      if (user.status === 'pending') {
        return c.json({
          pending: true,
          user: sanitizeUser(user),
          message: 'Akun Google Anda terdaftar sebagai Admin dan sedang menunggu persetujuan Master.',
        });
      }
      if (user.status === 'disabled') {
        return c.json({ error: 'Akun Anda dinonaktifkan oleh Master.', code: 'ACCOUNT_DISABLED' }, 403);
      }

      const session = await createSessionForUser(c.env, user.id);
      return c.json({ token: session.token, user: sanitizeUser(user), pending: false });
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.post('/auth/change-password', requireAuth, async (c) => {
    try {
      const authUser = c.get('authUser');
      const body = await c.req.json().catch(() => ({}));
      const newPassword = String(body?.new_password || '');
      if (newPassword.length < 6) return c.json({ error: 'Password baru minimal 6 karakter.' }, 400);

      const currentPassword = String(body?.current_password || '');
      if (!currentPassword) return c.json({ error: 'Password saat ini wajib diisi.' }, 400);
      if (authUser.password_hash && !verifyPassword(currentPassword, authUser.password_hash)) {
        return c.json({ error: 'Password saat ini tidak sesuai.' }, 400);
      }

      await sbUpdate(
        c.env,
        'users',
        { id: eq(authUser.id) },
        {
          password_hash: hashPassword(newPassword),
          updated_at: new Date().toISOString(),
        }
      );
      return c.json({ updated: true, message: 'Password berhasil diperbarui dan disimpan aman (ter-hash).' });
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  // Hardened: hanya role Master yang boleh reset password akun lain
  app.post('/auth/reset-password', requireMaster, async (c) => {
    try {
      const body = await c.req.json().catch(() => ({}));
      const email = String(body?.email || '').trim().toLowerCase();
      const newPassword = String(body?.new_password || '');
      if (!email) return c.json({ error: 'Masukkan email / username akun yang terdaftar.' }, 400);
      if (newPassword.length < 6) return c.json({ error: 'Password baru minimal 6 karakter.' }, 400);

      const user = await sbSelectOne(c.env, 'users', { email: eq(email) });
      if (!user) return c.json({ error: 'Akun tersebut tidak terdaftar.' }, 404);

      await sbUpdate(
        c.env,
        'users',
        { id: eq(user.id) },
        {
          password_hash: hashPassword(newPassword),
          updated_at: new Date().toISOString(),
        }
      );
      return c.json({
        reset: true,
        auth_provider: user.auth_provider,
        message: 'Password berhasil direset oleh Master.',
      });
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.post('/auth/logout', async (c) => {
    try {
      const token = extractToken(c);
      if (token) {
        await sbDelete(c.env, 'sessions', { token: eq(token) }).catch(() => {});
      }
      return c.json({ loggedOut: true });
    } catch {
      return c.json({ loggedOut: true });
    }
  });

  app.post('/auth/verify-lock', requireAuth, async (c) => {
    try {
      const authUser = c.get('authUser');
      const body = await c.req.json().catch(() => ({}));
      const password = String(body?.password || '');
      if (!password) return c.json({ error: 'Password wajib diisi untuk membuka kunci.' }, 400);
      if (authUser.password_hash && !verifyPassword(password, authUser.password_hash)) {
        return c.json({ error: 'Password salah. Layar tetap terkunci.' }, 401);
      }
      return c.json({ unlocked: true, user: sanitizeUser(authUser) });
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  // ======================== SMART SYNC (EVENT-DRIVEN & ETAG 304) ========================
  app.get('/sync/version', requireAuth, async (c) => {
    try {
      const state = await getSupabaseSyncState(c.env);
      const version = Number(state.version || 1);
      const etag = `"bsm-v${version}"`;
      if (c.req.header('if-none-match') === etag) {
        pushDbOp(c, { op: 'SYNC_CHECK_304', version });
        return new Response(null, {
          status: 304,
          headers: { ETag: etag, 'Cache-Control': 'no-cache' },
        });
      }
      pushDbOp(c, { op: 'SYNC_CHECK_200', version, lastTable: state.last_table });
      return c.json(
        {
          version,
          etag,
          lastTable: state.last_table || 'init',
          updatedAt: state.updated_at || new Date().toISOString(),
          runtime: 'cloudflare-pages',
        },
        200,
        { ETag: etag, 'Cache-Control': 'no-cache' }
      );
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.get('/bootstrap', requireAuth, async (c) => {
    try {
      const officeIdFilter = c.req.query('office_id') ? Number(c.req.query('office_id')) : null;
      const monthsRange = Math.min(24, Math.max(3, Number(c.req.query('months') || 12)));
      const syncState = await getSupabaseSyncState(c.env);
      const version = Number(syncState.version || 1);
      const etag = `"bsm-v${version}-o${officeIdFilter || 0}-m${monthsRange}"`;

      if (c.req.header('if-none-match') === etag) {
        pushDbOp(c, { op: 'BOOTSTRAP_304', version });
        return new Response(null, {
          status: 304,
          headers: { ETag: etag, 'Cache-Control': 'no-cache' },
        });
      }

      const [hydrated, activities, positions, religions] = await Promise.all([
        getAllHydratedEmployees(c.env),
        sbSelect(c.env, 'activity_logs', { order: 'id.desc', limit: 40 }).catch(() => []),
        sbSelect(c.env, 'positions', { order: 'nama_jabatan.asc' }).catch(() =>
          DEFAULT_POSITIONS.map((nama_jabatan, idx) => ({ id: idx + 1, nama_jabatan, departemen: 'Operasional' }))
        ),
        sbSelect(c.env, 'religions', { order: 'id.asc' }).catch(() =>
          DEFAULT_RELIGIONS.map((nama_agama, idx) => ({ id: idx + 1, nama_agama }))
        ),
      ]);

      const { offices, employees, pkwts, settings } = hydrated;
      const enrichedOffices = offices.map((o) => {
        const emps = employees.filter((e) => e.office_id === o.id);
        return {
          ...o,
          total_aktif: emps.filter((e) => e.status_karyawan === 'aktif').length,
          total_resign: emps.filter((e) => e.status_karyawan === 'keluar').length,
        };
      });

      const empMap = new Map(employees.map((e) => [e.id, e]));
      const enrichedPkwts = [...pkwts]
        .sort((a, b) => b.id - a.id)
        .map((p) => {
          const emp = empMap.get(p.employee_id);
          if (!emp) return null;
          return {
            ...p,
            employee_nama: emp.nama_karyawan,
            employee_nib: emp.nib,
            employee_jabatan: emp.jabatan,
            employee_status: emp.status_karyawan,
            office_id: emp.office_id,
            nama_area: emp.nama_area,
            kode_kantor: emp.kode_kantor,
            employee: emp,
          };
        })
        .filter(Boolean);

      pushDbOp(c, { op: 'BOOTSTRAP_200', version, employees: employees.length, offices: enrichedOffices.length });
      return c.json(
        {
          syncVersion: version,
          etag,
          runtime: 'cloudflare-pages',
          offices: enrichedOffices,
          employees,
          pkwts: enrichedPkwts,
          dashboard: buildCfDashboardPayload(officeIdFilter, monthsRange, offices, employees),
          activities,
          settings,
          positions,
          religions,
        },
        200,
        { ETag: etag, 'Cache-Control': 'no-cache' }
      );
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  // ======================== REALTIME SSE (NO POLLING ON CLOUDFLARE) & ACTIVITIES ========================
  app.get('/events', requireAuth, async (c) => {
    const encoder = new TextEncoder();
    const payload = `event: connected\ndata: ${JSON.stringify({
      status: 'connected',
      timestamp: new Date().toISOString(),
      mode: 'event-driven-no-poll',
    })}\n\n`;
    return new Response(encoder.encode(payload), {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
      },
    });
  });

  app.get('/activities', requireAuth, async (c) => {
    try {
      const limit = Math.min(100, Math.max(1, Number(c.req.query('limit') || 50)));
      const type = String(c.req.query('type') || 'all');
      const query = { order: 'id.desc', limit };
      if (type && type !== 'all') query.event_type = eq(type);
      const rows = await sbSelect(c.env, 'activity_logs', query);
      return c.json(rows);
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  // ======================== USERS (MASTER ONLY) ========================
  app.get('/users', requireMaster, async (c) => {
    try {
      const rows = await sbSelect(c.env, 'users', { order: 'id.asc' });
      const roleOrder = { master: 0, admin: 1 };
      const statusOrder = { pending: 0, active: 1, disabled: 2 };
      rows.sort(
        (a, b) =>
          (roleOrder[a.role] ?? 9) - (roleOrder[b.role] ?? 9) ||
          (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9) ||
          a.id - b.id
      );
      return c.json(rows.map(sanitizeUser));
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.post('/users', requireMaster, async (c) => {
    try {
      const authUser = c.get('authUser');
      const body = await c.req.json().catch(() => ({}));
      const name = String(body?.name || '').trim();
      const email = String(body?.email || '').trim().toLowerCase();
      const password = String(body?.password || '');
      const role = body?.role === 'master' ? 'master' : 'admin';

      if (!name) return c.json({ error: 'Nama lengkap wajib diisi.' }, 400);
      if (!email || email.length < 3 || /\s/.test(email)) {
        return c.json({ error: 'Username / email minimal 3 karakter dan tanpa spasi.' }, 400);
      }
      if (password.length < 6) return c.json({ error: 'Password awal minimal 6 karakter.' }, 400);

      const existing = await sbSelectOne(c.env, 'users', { email: eq(email), select: 'id' });
      if (existing) return c.json({ error: 'Username / email tersebut sudah digunakan.' }, 409);

      if (role === 'master') {
        const masterCount = await sbCount(c.env, 'users', { role: eq('master') });
        if (masterCount >= MAX_MASTER_ACCOUNTS) {
          return c.json(
            { error: `Kuota akun Master sudah penuh (${MAX_MASTER_ACCOUNTS}/${MAX_MASTER_ACCOUNTS}).` },
            409
          );
        }
      }

      const created = await sbInsert(c.env, 'users', {
        email,
        name,
        password_hash: hashPassword(password),
        auth_provider: 'email',
        role,
        status: 'active',
        approved_by: authUser.name,
        approved_at: new Date().toISOString(),
      });

      await logActivity(c.env, {
        event_type: 'user_created',
        entity_type: 'user',
        entity_id: created.id,
        employee_name: created.name,
        employee_nib: created.role.toUpperCase(),
        actor: authUser.name,
        summary: `Akun ${role === 'master' ? 'Master' : 'Admin'} baru dibuat oleh Master: ${created.name}`,
        details: created.email,
      });

      return c.json(sanitizeUser(created), 201);
    } catch (err) {
      if (isUniqueViolation(err)) {
        return c.json({ error: 'Username / email tersebut sudah digunakan.' }, 409);
      }
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.post('/users/:id/approve', requireMaster, async (c) => {
    try {
      const authUser = c.get('authUser');
      const id = Number(c.req.param('id'));
      const target = await sbSelectOne(c.env, 'users', { id: eq(id) });
      if (!target) return c.json({ error: 'Pengguna tidak ditemukan.' }, 404);

      const nowIso = new Date().toISOString();
      const updatedRows = await sbUpdate(
        c.env,
        'users',
        { id: eq(id) },
        { status: 'active', approved_by: authUser.name, approved_at: nowIso, updated_at: nowIso }
      );
      const updated = updatedRows[0] || target;

      await logActivity(c.env, {
        event_type: 'user_approved',
        entity_type: 'user',
        entity_id: id,
        employee_name: updated.name,
        employee_nib: updated.role.toUpperCase(),
        actor: authUser.name,
        summary: `Pendaftaran Admin disetujui: ${updated.name}`,
        details: updated.email,
      });
      return c.json(sanitizeUser(updated));
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.post('/users/:id/toggle', requireMaster, async (c) => {
    try {
      const authUser = c.get('authUser');
      const id = Number(c.req.param('id'));
      if (id === authUser.id) return c.json({ error: 'Tidak dapat menonaktifkan akun Anda sendiri.' }, 400);

      const target = await sbSelectOne(c.env, 'users', { id: eq(id) });
      if (!target) return c.json({ error: 'Pengguna tidak ditemukan.' }, 404);

      const nextStatus = target.status === 'active' ? 'disabled' : 'active';
      const updatedRows = await sbUpdate(
        c.env,
        'users',
        { id: eq(id) },
        { status: nextStatus, updated_at: new Date().toISOString() }
      );
      if (nextStatus === 'disabled') {
        await sbDelete(c.env, 'sessions', { user_id: eq(id) }).catch(() => {});
      }
      const updated = updatedRows[0] || { ...target, status: nextStatus };

      await logActivity(c.env, {
        event_type: 'user_status_changed',
        entity_type: 'user',
        entity_id: id,
        employee_name: updated.name,
        employee_nib: updated.role.toUpperCase(),
        actor: authUser.name,
        summary: `Akun ${updated.name} ${nextStatus === 'active' ? 'diaktifkan kembali' : 'dinonaktifkan'} oleh Master`,
        details: updated.email,
      });
      return c.json(sanitizeUser(updated));
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.delete('/users/:id', requireMaster, async (c) => {
    try {
      const authUser = c.get('authUser');
      const id = Number(c.req.param('id'));
      if (id === authUser.id) return c.json({ error: 'Tidak dapat menghapus akun Master Anda sendiri.' }, 400);

      const target = await sbSelectOne(c.env, 'users', { id: eq(id) });
      if (!target) return c.json({ error: 'Pengguna tidak ditemukan.' }, 404);

      await sbDelete(c.env, 'users', { id: eq(id) });
      await logActivity(c.env, {
        event_type: 'user_deleted',
        entity_type: 'user',
        entity_id: id,
        employee_name: target.name,
        employee_nib: target.role.toUpperCase(),
        actor: authUser.name,
        summary: `Akun pengguna dihapus oleh Master: ${target.name}`,
        details: target.email,
      });
      return c.json({ deleted: true });
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  // ======================== POSITIONS ========================
  app.get('/positions', requireAuth, async (c) => {
    try {
      const rows = await sbSelect(c.env, 'positions', { order: 'nama_jabatan.asc' });
      return c.json(rows);
    } catch (err) {
      if (isMissingTableError(err)) {
        return c.json(
          DEFAULT_POSITIONS.map((nama_jabatan, idx) => ({
            id: idx + 1,
            nama_jabatan,
            departemen: 'Operasional',
          }))
        );
      }
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.post('/positions', requireAuth, async (c) => {
    try {
      const body = await c.req.json().catch(() => ({}));
      const nama = String(body?.nama_jabatan || '').trim();
      const dept = String(body?.departemen || 'Operasional').trim();
      if (!nama) return c.json({ error: 'Nama jabatan wajib diisi.' }, 400);

      const created = await sbInsert(c.env, 'positions', { nama_jabatan: nama, departemen: dept });
      pushDbOp(c, { op: 'INSERT', table: 'positions', id: created.id });
      await recordCfTransaction(c.env, {
        action_type: 'INSERT',
        entity_type: 'position',
        entity_id: created.id,
        actor: c.get('authUser').name,
        summary: `Tambah jabatan: ${created.nama_jabatan}`,
        before_snapshot: null,
        after_snapshot: { position: created },
      });
      await logActivity(c.env, {
        event_type: 'position_created',
        entity_type: 'settings',
        entity_id: created.id,
        employee_name: created.nama_jabatan,
        employee_nib: 'JABATAN',
        actor: c.get('authUser').name,
        summary: `Master Jabatan ditambahkan: ${created.nama_jabatan}`,
        details: created.departemen,
      });
      notifyRealtimeChange(c, 'positions', 'insert', created.id);
      return c.json(created, 201);
    } catch (err) {
      if (isUniqueViolation(err)) return c.json({ error: 'Nama jabatan tersebut sudah terdaftar.' }, 409);
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.put('/positions/:id', requireAuth, async (c) => {
    try {
      const id = Number(c.req.param('id'));
      const body = await c.req.json().catch(() => ({}));
      const nama = String(body?.nama_jabatan || '').trim();
      const dept = String(body?.departemen || 'Operasional').trim();
      if (!nama) return c.json({ error: 'Nama jabatan wajib diisi.' }, 400);

      const rows = await sbUpdate(c.env, 'positions', { id: eq(id) }, { nama_jabatan: nama, departemen: dept });
      if (rows.length === 0) return c.json({ error: 'Jabatan tidak ditemukan.' }, 404);
      return c.json(rows[0]);
    } catch (err) {
      if (isUniqueViolation(err)) return c.json({ error: 'Nama jabatan sudah digunakan.' }, 409);
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.delete('/positions/:id', requireAuth, async (c) => {
    try {
      const id = Number(c.req.param('id'));
      const before = await sbSelectOne(c.env, 'positions', { id: eq(id) });
      await sbDelete(c.env, 'positions', { id: eq(id) });
      if (before) {
        pushDbOp(c, { op: 'DELETE', table: 'positions', id });
        await recordCfTransaction(c.env, {
          action_type: 'DELETE',
          entity_type: 'position',
          entity_id: id,
          actor: c.get('authUser').name,
          summary: `Hapus jabatan: ${before.nama_jabatan}`,
          before_snapshot: { position: before },
          after_snapshot: null,
        });
        notifyRealtimeChange(c, 'positions', 'delete', id);
      }
      return c.json({ deleted: true });
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  // ======================== RELIGIONS ========================
  app.get('/religions', requireAuth, async (c) => {
    try {
      const rows = await sbSelect(c.env, 'religions', { order: 'id.asc' });
      return c.json(rows);
    } catch (err) {
      if (isMissingTableError(err)) {
        return c.json(DEFAULT_RELIGIONS.map((nama_agama, idx) => ({ id: idx + 1, nama_agama })));
      }
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.post('/religions', requireAuth, async (c) => {
    try {
      const body = await c.req.json().catch(() => ({}));
      const nama = String(body?.nama_agama || '').trim();
      if (!nama) return c.json({ error: 'Nama agama wajib diisi.' }, 400);

      const created = await sbInsert(c.env, 'religions', { nama_agama: nama });
      await logActivity(c.env, {
        event_type: 'settings_updated',
        entity_type: 'religion',
        entity_id: created.id,
        employee_name: created.nama_agama,
        employee_nib: 'AGAMA',
        actor: c.get('authUser').name,
        summary: `Master Agama ditambahkan: ${created.nama_agama}`,
      });
      return c.json(created, 201);
    } catch (err) {
      if (isUniqueViolation(err)) return c.json({ error: 'Agama tersebut sudah terdaftar.' }, 409);
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.put('/religions/:id', requireAuth, async (c) => {
    try {
      const id = Number(c.req.param('id'));
      const body = await c.req.json().catch(() => ({}));
      const nama = String(body?.nama_agama || '').trim();
      if (!nama) return c.json({ error: 'Nama agama wajib diisi.' }, 400);

      const rows = await sbUpdate(c.env, 'religions', { id: eq(id) }, { nama_agama: nama });
      if (rows.length === 0) return c.json({ error: 'Data agama tidak ditemukan.' }, 404);
      return c.json(rows[0]);
    } catch (err) {
      if (isUniqueViolation(err)) return c.json({ error: 'Nama agama sudah digunakan.' }, 409);
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.delete('/religions/:id', requireAuth, async (c) => {
    try {
      const id = Number(c.req.param('id'));
      const before = await sbSelectOne(c.env, 'religions', { id: eq(id) });
      await sbDelete(c.env, 'religions', { id: eq(id) });
      if (before) {
        pushDbOp(c, { op: 'DELETE', table: 'religions', id });
        await recordCfTransaction(c.env, {
          action_type: 'DELETE',
          entity_type: 'religion',
          entity_id: id,
          actor: c.get('authUser').name,
          summary: `Hapus agama: ${before.nama_agama}`,
          before_snapshot: { religion: before },
          after_snapshot: null,
        });
        notifyRealtimeChange(c, 'religions', 'delete', id);
      }
      return c.json({ deleted: true });
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  // ======================== SETTINGS & SUPABASE STATUS ========================
  app.get('/settings', requireAuth, async (c) => {
    try {
      return c.json(await getAppSettings(c.env));
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.put('/settings', requireAuth, async (c) => {
    try {
      const body = await c.req.json().catch(() => ({}));
      const beforeSettings = await getAppSettings(c.env);
      const updated = await updateAppSettings(c.env, body);
      pushDbOp(c, { op: 'UPDATE', table: 'app_settings' });
      await recordCfTransaction(c.env, {
        action_type: 'UPDATE',
        entity_type: 'settings',
        entity_id: null,
        actor: c.get('authUser').name,
        summary: 'Pengaturan aplikasi & default PKWT diperbarui',
        before_snapshot: { settings: beforeSettings },
        after_snapshot: { settings: updated },
      });
      await logActivity(c.env, {
        event_type: 'settings_updated',
        entity_type: 'settings',
        entity_id: null,
        employee_name: updated.company_name,
        employee_nib: updated.company_short,
        actor: c.get('authUser').name,
        summary: 'Pengaturan aplikasi & default PKWT diperbarui',
        details: `Pihak 1: ${updated.pihak1_nama} · Kritis < ${updated.contract_critical_days} hr · Warning ≤ ${updated.contract_warning_days} hr`,
      });
      notifyRealtimeChange(c, 'app_settings', 'update', null);
      return c.json(updated);
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.get('/supabase/status', requireAuth, async (c) => {
    try {
      return c.json(await getSupabaseStatus(c.env));
    } catch (err) {
      return c.json({ error: err.message }, 500);
    }
  });

  app.post('/supabase/sync', requireAuth, async (c) => {
    try {
      const status = await getSupabaseStatus(c.env);
      const results = (status.tables || []).map((t) => ({
        table: t.name,
        synced: Number(t.count || 0),
        skipped: t.status !== 'ready',
      }));
      return c.json({
        syncedAt: new Date().toISOString(),
        mode: 'direct-supabase',
        message: 'Aplikasi sudah berjalan langsung di atas Supabase Cloud (tidak memerlukan sync lokal).',
        results,
      });
    } catch (err) {
      return c.json({ error: err.message }, 500);
    }
  });

  // ======================== PKWT LIST ========================
  app.get('/pkwt', requireAuth, async (c) => {
    try {
      const q = String(c.req.query('search') || '').trim().toLowerCase();
      const officeId = c.req.query('office_id') ? Number(c.req.query('office_id')) : null;
      const { employees, pkwts } = await getAllHydratedEmployees(c.env);
      const empMap = new Map(employees.map((e) => [e.id, e]));

      const sortedPkwts = [...pkwts].sort((a, b) => b.id - a.id);
      let enriched = sortedPkwts
        .map((p) => {
          const emp = empMap.get(p.employee_id);
          if (!emp) return null;
          return {
            ...p,
            employee_nama: emp.nama_karyawan,
            employee_nib: emp.nib,
            employee_jabatan: emp.jabatan,
            employee_status: emp.status_karyawan,
            office_id: emp.office_id,
            nama_area: emp.nama_area,
            kode_kantor: emp.kode_kantor,
            employee: emp,
          };
        })
        .filter(Boolean);

      if (officeId) enriched = enriched.filter((r) => r.office_id === officeId);
      if (q) {
        enriched = enriched.filter(
          (r) =>
            String(r.nomor_surat || '').toLowerCase().includes(q) ||
            String(r.employee_nama || '').toLowerCase().includes(q) ||
            String(r.employee_nib || '').toLowerCase().includes(q) ||
            String(r.nama_area || '').toLowerCase().includes(q)
        );
      }

      return c.json(enriched);
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  // ======================== TRANSACTIONS & ROLLBACK ========================
  app.get('/transactions', requireAuth, async (c) => {
    try {
      const limit = Number(c.req.query('limit') || 60);
      const entityType = String(c.req.query('entity_type') || 'all');
      const [items, storage] = await Promise.all([
        listCfTransactions(c.env, limit, entityType),
        getCfStorageStatus(c.env),
      ]);
      pushDbOp(c, { op: 'SELECT', table: 'db_transactions', count: items.length });
      return c.json({ items, storage });
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.post('/transactions/:txId/rollback', requireAuth, async (c) => {
    try {
      const txId = String(c.req.param('txId') || '').trim();
      const actor = c.get('authUser')?.name || 'HR Admin';
      const result = await rollbackCfTransaction(c.env, txId, actor);
      pushDbOp(c, { op: 'ROLLBACK', txId, entityType: result.entity_type, entityId: result.entity_id });
      await logActivity(c.env, {
        event_type: 'transaction_rollback',
        entity_type: result.entity_type,
        entity_id: result.entity_id,
        employee_name: result.tx_id,
        employee_nib: 'ROLLBACK',
        actor,
        summary: result.summary,
        details: `Transaksi ${result.tx_id} berhasil di-rollback`,
      });
      notifyRealtimeChange(c, result.entity_type, 'rollback', result.entity_id);
      return c.json({ rolledBack: true, ...result });
    } catch (err) {
      return c.json({ error: err?.message || migrationHint(err) }, err?.status || 500);
    }
  });

  app.post('/transactions/backup', requireAuth, async (c) => {
    try {
      const result = await exportCfTransactionBackup(c.env);
      pushDbOp(c, { op: 'TX_BACKUP', filename: result.filename, count: result.archivedCount });
      return c.json(result);
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  // ======================== DASHBOARD ========================
  app.get('/dashboard', requireAuth, async (c) => {
    try {
      const officeIdFilter = c.req.query('office_id') ? Number(c.req.query('office_id')) : null;
      const monthsRange = Math.min(24, Math.max(3, Number(c.req.query('months') || 12)));
      const { offices, employees: allEmployees } = await getAllHydratedEmployees(c.env);
      pushDbOp(c, { op: 'SELECT', table: 'dashboard', employees: allEmployees.length, offices: offices.length });
      return c.json(buildCfDashboardPayload(officeIdFilter, monthsRange, offices, allEmployees));
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  // ======================== OFFICES ========================
  app.get('/offices', requireAuth, async (c) => {
    try {
      const { offices, employees } = await getAllHydratedEmployees(c.env);
      const enriched = offices.map((o) => {
        const emps = employees.filter((e) => e.office_id === o.id);
        return {
          ...o,
          total_aktif: emps.filter((e) => e.status_karyawan === 'aktif').length,
          total_resign: emps.filter((e) => e.status_karyawan === 'keluar').length,
        };
      });
      return c.json(enriched);
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.post('/offices', requireAuth, async (c) => {
    try {
      const b = await c.req.json().catch(() => ({}));
      const required = [
        'kode_kantor', 'nama_area', 'nama_kantor', 'nama_jalan', 'nomor_jalan',
        'desa', 'kecamatan', 'kab_kota', 'kode_pos', 'nama_pimpinan', 'no_telp_kacab',
      ];
      for (const f of required) {
        if (!String(b[f] || '').trim()) {
          return c.json({ error: `Field "${f}" wajib diisi.` }, 400);
        }
      }
      const settings = await getAppSettings(c.env);
      const payload = {
        kode_kantor: String(b.kode_kantor).trim().toUpperCase(),
        nama_area: String(b.nama_area).trim(),
        nama_kantor: String(b.nama_kantor).trim(),
        nama_user: String(b.nama_user || settings.default_user_name).trim(),
        alamat_user: String(b.alamat_user || settings.default_user_address).trim(),
        nama_jalan: String(b.nama_jalan).trim(),
        nomor_jalan: String(b.nomor_jalan).trim(),
        desa: String(b.desa).trim(),
        kecamatan: String(b.kecamatan).trim(),
        kab_kota: String(b.kab_kota).trim(),
        kode_pos: String(b.kode_pos).trim(),
        nama_pimpinan: String(b.nama_pimpinan).trim(),
        no_telp_kacab: String(b.no_telp_kacab).trim(),
        latitude: Number(b.latitude ?? -6.9667),
        longitude: Number(b.longitude ?? 110.4167),
        min_manpower: Math.max(0, Math.round(Number(b.min_manpower) || 0)),
      };

      let created;
      try {
        created = await sbInsert(c.env, 'offices', payload);
      } catch (err) {
        if (isMissingColumnError(err)) {
          const { min_manpower: _ignored, ...fallbackPayload } = payload;
          created = await sbInsert(c.env, 'offices', fallbackPayload);
        } else {
          throw err;
        }
      }

      await logActivity(c.env, {
        event_type: 'office_created',
        entity_type: 'office',
        entity_id: created.id,
        employee_name: created.nama_area,
        employee_nib: created.kode_kantor,
        actor: c.get('authUser').name,
        summary: `Kantor area baru ditambahkan: ${created.nama_area} (${created.kode_kantor})`,
        details: `${created.nama_kantor} · Kacab: ${created.nama_pimpinan}`,
      });
      return c.json(normalizeOfficeRow(created), 201);
    } catch (err) {
      if (isUniqueViolation(err)) {
        return c.json({ error: 'Kode Kantor atau Nama Area sudah terdaftar.' }, 409);
      }
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.put('/offices/min-manpower', requireAuth, async (c) => {
    try {
      const body = await c.req.json().catch(() => ({}));
      const items = Array.isArray(body?.items) ? body.items : [];
      if (items.length === 0) {
        return c.json({ error: 'Daftar target minimal manpower kosong.' }, 400);
      }
      const nowIso = new Date().toISOString();
      let updatedCount = 0;
      for (const it of items) {
        const id = Number(it.id);
        const minMp = Math.max(0, Math.round(Number(it.min_manpower) || 0));
        if (id > 0) {
          const rows = await sbUpdate(c.env, 'offices', { id: eq(id) }, { min_manpower: minMp, updated_at: nowIso });
          updatedCount += rows.length;
        }
      }
      await logActivity(c.env, {
        event_type: 'office_updated',
        entity_type: 'office',
        entity_id: null,
        employee_name: 'Target Minimal Manpower',
        employee_nib: 'MANPOWER',
        actor: c.get('authUser').name,
        summary: `Target minimal manpower diperbarui untuk ${updatedCount} area/cabang`,
      });
      return c.json({ updated: updatedCount });
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.put('/offices/:id', requireAuth, async (c) => {
    try {
      const id = Number(c.req.param('id'));
      const b = await c.req.json().catch(() => ({}));
      const settings = await getAppSettings(c.env);
      const patch = {
        kode_kantor: String(b.kode_kantor).trim().toUpperCase(),
        nama_area: String(b.nama_area).trim(),
        nama_kantor: String(b.nama_kantor).trim(),
        nama_user: String(b.nama_user || settings.default_user_name).trim(),
        alamat_user: String(b.alamat_user || settings.default_user_address).trim(),
        nama_jalan: String(b.nama_jalan).trim(),
        nomor_jalan: String(b.nomor_jalan).trim(),
        desa: String(b.desa).trim(),
        kecamatan: String(b.kecamatan).trim(),
        kab_kota: String(b.kab_kota).trim(),
        kode_pos: String(b.kode_pos).trim(),
        nama_pimpinan: String(b.nama_pimpinan).trim(),
        no_telp_kacab: String(b.no_telp_kacab).trim(),
        latitude: Number(b.latitude ?? -6.9667),
        longitude: Number(b.longitude ?? 110.4167),
        min_manpower: Math.max(0, Math.round(Number(b.min_manpower) || 0)),
        updated_at: new Date().toISOString(),
      };

      const before = await sbSelectOne(c.env, 'offices', { id: eq(id) });
      let rows;
      try {
        rows = await sbUpdate(c.env, 'offices', { id: eq(id) }, patch);
      } catch (err) {
        if (isMissingColumnError(err)) {
          const { min_manpower: _ignored, ...fallbackPatch } = patch;
          rows = await sbUpdate(c.env, 'offices', { id: eq(id) }, fallbackPatch);
        } else {
          throw err;
        }
      }
      if (rows.length === 0) return c.json({ error: 'Data kantor tidak ditemukan.' }, 404);
      const updatedOffice = normalizeOfficeRow(rows[0]);
      pushDbOp(c, { op: 'UPDATE', table: 'offices', id });
      await recordCfTransaction(c.env, {
        action_type: 'UPDATE',
        entity_type: 'office',
        entity_id: id,
        actor: c.get('authUser').name,
        summary: `Ubah kantor: ${updatedOffice.nama_area} (${updatedOffice.kode_kantor})`,
        before_snapshot: before ? { office: before } : null,
        after_snapshot: { office: rows[0] },
      });

      await logActivity(c.env, {
        event_type: 'office_updated',
        entity_type: 'office',
        entity_id: id,
        employee_name: updatedOffice.nama_area,
        employee_nib: updatedOffice.kode_kantor,
        actor: c.get('authUser').name,
        summary: `Data kantor diperbarui: ${updatedOffice.nama_area}`,
        details: `Pimpinan: ${updatedOffice.nama_pimpinan}`,
      });
      notifyRealtimeChange(c, 'offices', 'update', id);
      return c.json(updatedOffice);
    } catch (err) {
      if (isUniqueViolation(err)) {
        return c.json({ error: 'Kode Kantor atau Nama Area sudah terdaftar.' }, 409);
      }
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.delete('/offices/:id', requireAuth, async (c) => {
    try {
      const id = Number(c.req.param('id'));
      const usedCount = await sbCount(c.env, 'employees', { office_id: eq(id) });
      if (usedCount > 0) {
        return c.json(
          { error: `Tidak dapat menghapus kantor: masih ada ${usedCount} karyawan terdaftar di area ini.` },
          400
        );
      }
      const targetOffice = await sbSelectOne(c.env, 'offices', { id: eq(id) });
      await sbDelete(c.env, 'offices', { id: eq(id) });
      pushDbOp(c, { op: 'DELETE', table: 'offices', id });
      if (targetOffice) {
        await recordCfTransaction(c.env, {
          action_type: 'DELETE',
          entity_type: 'office',
          entity_id: id,
          actor: c.get('authUser').name,
          summary: `Hapus kantor: ${targetOffice.nama_area} (${targetOffice.kode_kantor})`,
          before_snapshot: { office: targetOffice },
          after_snapshot: null,
        });
        await logActivity(c.env, {
          event_type: 'office_deleted',
          entity_type: 'office',
          entity_id: id,
          employee_name: targetOffice.nama_area,
          employee_nib: targetOffice.kode_kantor,
          actor: c.get('authUser').name,
          summary: `Kantor dihapus: ${targetOffice.nama_area} (${targetOffice.kode_kantor})`,
        });
        notifyRealtimeChange(c, 'offices', 'delete', id);
      }
      return c.json({ deleted: true });
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  // ======================== EMPLOYEES ========================
  app.get('/employees', requireAuth, async (c) => {
    try {
      const status = c.req.query('status');
      const officeId = c.req.query('office_id');
      const contractStatus = c.req.query('contract_status');
      const note = c.req.query('note');
      const search = c.req.query('search');

      let { employees: list } = await getAllHydratedEmployees(c.env);

      if (status && status !== 'all') list = list.filter((e) => e.status_karyawan === status);
      if (officeId) list = list.filter((e) => e.office_id === Number(officeId));
      if (contractStatus && contractStatus !== 'all') list = list.filter((e) => e.status_sisa_kontrak === contractStatus);
      if (note && note !== 'all') list = list.filter((e) => e.note === note);
      if (search && String(search).trim()) {
        const q = String(search).toLowerCase().trim();
        list = list.filter(
          (e) =>
            String(e.nama_karyawan || '').toLowerCase().includes(q) ||
            String(e.nib || '').toLowerCase().includes(q) ||
            String(e.no_ktp || '').toLowerCase().includes(q) ||
            String(e.jabatan || '').toLowerCase().includes(q) ||
            String(e.nama_area || '').toLowerCase().includes(q) ||
            String(e.no_hp || '').toLowerCase().includes(q)
        );
      }

      if (status === 'keluar') {
        list.sort((a, b) => (b.tanggal_resign || '').localeCompare(a.tanggal_resign || ''));
      } else {
        list.sort((a, b) => (a.sisa_kontrak_hari ?? 99999) - (b.sisa_kontrak_hari ?? 99999));
      }

      return c.json(list);
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.post('/employees/resign', requireAuth, async (c) => {
    try {
      const body = await c.req.json().catch(() => ({}));
      const { employee_ids, kategori_keluar, tanggal_resign, alasan, keterangan_tambahan, diproses_oleh } = body;
      if (!Array.isArray(employee_ids) || employee_ids.length === 0) {
        return c.json({ error: 'Pilih minimal 1 karyawan untuk diproses keluar.' }, 400);
      }
      if (!tanggal_resign) {
        return c.json({ error: 'Tanggal resign / keluar wajib diisi.' }, 400);
      }

      const kategori = VALID_EXIT_CATEGORIES.includes(kategori_keluar) ? kategori_keluar : 'Resign';
      const actor = String(diproses_oleh || c.get('authUser')?.name || 'HR Admin').trim();
      const tgl = String(tanggal_resign).trim();
      const alasanStr = String(alasan || '').trim();
      const ketStr = String(keterangan_tambahan || '').trim();
      const nowIso = new Date().toISOString();

      const processedEmps = [];
      const beforeItems = [];
      for (const rawId of employee_ids) {
        const id = Number(rawId);
        const emp = await sbSelectOne(c.env, 'employees', { id: eq(id) });
        if (!emp) continue;
        const prevResign = await sbSelectOne(c.env, 'resignations', { employee_id: eq(id) });
        beforeItems.push({ employee: emp, resignation: prevResign || null });

        await sbUpdate(c.env, 'employees', { id: eq(id) }, { status_karyawan: 'keluar', updated_at: nowIso });
        await sbUpsert(
          c.env,
          'resignations',
          {
            employee_id: id,
            kategori_keluar: kategori,
            tanggal_resign: tgl,
            alasan: alasanStr,
            keterangan_tambahan: ketStr,
            diproses_oleh: actor,
          },
          'employee_id'
        );
        await sbInsert(c.env, 'resignation_history', {
          employee_id: id,
          kategori_keluar: kategori,
          tanggal_resign: tgl,
          alasan: alasanStr,
          keterangan_tambahan: ketStr,
          status_riwayat: 'aktif_keluar',
          diproses_oleh: actor,
        });
        processedEmps.push(emp);
      }

      if (beforeItems.length > 0) {
        pushDbOp(c, { op: 'RESIGN', table: 'employees+resignations', count: beforeItems.length });
        await recordCfTransaction(c.env, {
          action_type: 'RESIGN',
          entity_type: 'resignation',
          entity_id: beforeItems[0].employee.id,
          actor,
          summary: `Proses keluar (${kategori}) untuk ${beforeItems.length} karyawan`,
          before_snapshot: { items: beforeItems },
          after_snapshot: { kategori_keluar: kategori, tanggal_resign: tgl },
        });
        notifyRealtimeChange(c, 'resignations', 'resign', beforeItems[0].employee.id);
      }

      for (const emp of processedEmps) {
        await logActivity(c.env, {
          event_type: 'employee_resigned',
          entity_type: 'resignation',
          entity_id: emp.id,
          employee_name: emp.nama_karyawan,
          employee_nib: emp.nib,
          actor,
          summary: `Karyawan dinyatakan keluar (${kategori}): ${emp.nama_karyawan}`,
          details: `Tgl: ${tgl}${alasanStr ? ` · ${alasanStr}` : ''}`,
        });
      }

      return c.json({ processed: processedEmps.length, kategori_keluar: kategori, tanggal_resign: tgl });
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.get('/employees/:id', requireAuth, async (c) => {
    try {
      const id = Number(c.req.param('id'));
      const hydrated = await getHydratedEmployeeById(c.env, id);
      if (!hydrated) return c.json({ error: 'Karyawan tidak ditemukan.' }, 404);
      return c.json(hydrated);
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.post('/employees', requireAuth, async (c) => {
    try {
      const b = await c.req.json().catch(() => ({}));
      const office = await sbSelectOne(c.env, 'offices', { id: eq(Number(b.office_id)) });
      if (!office) return c.json({ error: 'Area / Kantor tidak valid.' }, 400);

      const required = [
        'nama_karyawan', 'jabatan', 'nib', 'no_ktp', 'tempat_lahir',
        'tanggal_lahir', 'alamat', 'no_hp', 'pkwt1_tanggal_mulai', 'pkwt1_durasi_bulan',
      ];
      for (const f of required) {
        if (!String(b[f] || '').trim()) {
          return c.json({ error: `Field "${f}" wajib diisi.` }, 400);
        }
      }

      const cleanKtp = String(b.no_ktp).trim();
      const cleanNib = String(b.nib).trim();
      if (!/^\d+$/.test(cleanKtp)) {
        return c.json({ error: 'No. KTP (NIK) wajib berisi angka saja.' }, 400);
      }
      if (!/^\d+([.-]\d+)*$/.test(cleanNib)) {
        return c.json(
          { error: 'NIB / NIK Kerja wajib berupa angka (diperbolehkan tanda titik pemisah, contoh: 20260401.0802).' },
          400
        );
      }

      const activeDupKtp = await sbSelectOne(c.env, 'employees', {
        no_ktp: eq(cleanKtp),
        status_karyawan: eq('aktif'),
        select: 'id,nama_karyawan',
      });
      if (activeDupKtp) {
        return c.json({ error: `No. KTP sudah terdaftar pada karyawan aktif (${activeDupKtp.nama_karyawan}).` }, 409);
      }

      const created = await sbInsert(c.env, 'employees', {
        office_id: Number(b.office_id),
        nama_karyawan: String(b.nama_karyawan).trim(),
        jabatan: String(b.jabatan).trim(),
        nib: cleanNib.toUpperCase(),
        no_ktp: cleanKtp,
        tempat_lahir: String(b.tempat_lahir).trim(),
        tanggal_lahir: String(b.tanggal_lahir).trim(),
        alamat: String(b.alamat).trim(),
        no_hp: String(b.no_hp).trim(),
        jenis_kelamin: b.jenis_kelamin || 'Laki-laki',
        agama: b.agama || 'Islam',
        status_pernikahan: b.status_pernikahan || 'Belum Menikah',
        bank: String(b.bank || '').trim(),
        no_rekening: String(b.no_rekening || '').trim(),
        rekening_pribadi: String(b.rekening_pribadi || '').trim(),
        note: b.note === 'Handover' ? 'Handover' : 'BSM',
        no_kpk_bpjstk: String(b.no_kpk_bpjstk || '').trim(),
        no_jkn_bpjs_kes: String(b.no_jkn_bpjs_kes || '').trim(),
        status_karyawan: 'aktif',
      });

      const settings = await getAppSettings(c.env);
      const durasi = Math.max(1, Number(b.pkwt1_durasi_bulan || 6));
      const tglMulai = String(b.pkwt1_tanggal_mulai).trim();
      const tglSelesai = b.pkwt1_tanggal_selesai ? String(b.pkwt1_tanggal_selesai).trim() : addMonthsISO(tglMulai, durasi);
      const countPkwt = (await sbCount(c.env, 'pkwt_contracts')) + 1;
      const nomorSurat =
        String(b.pkwt1_nomor_surat || '').trim() ||
        generateNomorSurat(office.kab_kota || office.kode_kantor, 1, tglMulai, countPkwt, settings);
      const upahPokok = Number(b.pkwt1_upah_pokok ?? settings.default_upah_pokok);
      const uangMakan = Number(b.pkwt1_uang_makan ?? settings.default_uang_makan);

      let pkwt1;
      try {
        pkwt1 = await sbInsert(c.env, 'pkwt_contracts', {
          employee_id: created.id,
          pkwt_ke: 1,
          nomor_surat: nomorSurat,
          tanggal_mulai: tglMulai,
          durasi_bulan: durasi,
          tanggal_selesai: tglSelesai,
          upah_pokok: upahPokok,
          uang_makan: uangMakan,
          keterangan: String(b.pkwt1_keterangan || 'Kontrak Awal PKWT 1').trim(),
        });
      } catch (pkwtErr) {
        // Rollback employee creation if PKWT 1 insert fails
        await sbDelete(c.env, 'employees', { id: eq(created.id) }).catch(() => {});
        throw pkwtErr;
      }

      await recordCfTransaction(c.env, {
        action_type: 'INSERT',
        entity_type: 'employee',
        entity_id: created.id,
        actor: c.get('authUser').name,
        summary: `Tambah karyawan: ${created.nama_karyawan} (${created.nib})`,
        before_snapshot: null,
        after_snapshot: { employee: created, pkwts: [pkwt1] },
      });
      pushDbOp(c, { op: 'INSERT', table: 'employees+pkwt', id: created.id });

      await logActivity(c.env, {
        event_type: 'employee_created',
        entity_type: 'employee',
        entity_id: created.id,
        employee_name: created.nama_karyawan,
        employee_nib: created.nib,
        actor: c.get('authUser').name,
        summary: `Karyawan baru ditambahkan: ${created.nama_karyawan}`,
        details: `${created.jabatan} · ${office.nama_area} · PKWT 1 (${durasi} bln)`,
      });
      notifyRealtimeChange(c, 'employees', 'insert', created.id);

      return c.json(hydrateEmployeeRow(created, [pkwt1], office, null, [], settings), 201);
    } catch (err) {
      if (isUniqueViolation(err)) {
        return c.json({ error: 'NIB atau No. KTP sudah terdaftar pada karyawan lain.' }, 409);
      }
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.put('/employees/:id', requireAuth, async (c) => {
    try {
      const id = Number(c.req.param('id'));
      const b = await c.req.json().catch(() => ({}));
      const before = await sbSelectOne(c.env, 'employees', { id: eq(id) });
      if (!before) return c.json({ error: 'Karyawan tidak ditemukan.' }, 404);

      const cleanKtp = String(b.no_ktp || '').trim();
      const cleanNib = String(b.nib || '').trim();
      if (!/^\d+$/.test(cleanKtp)) {
        return c.json({ error: 'No. KTP (NIK) wajib berisi angka saja.' }, 400);
      }
      if (!/^\d+([.-]\d+)*$/.test(cleanNib)) {
        return c.json(
          { error: 'NIB / NIK Kerja wajib berupa angka (diperbolehkan tanda titik pemisah, contoh: 20260401.0802).' },
          400
        );
      }

      const rows = await sbUpdate(
        c.env,
        'employees',
        { id: eq(id) },
        {
          office_id: Number(b.office_id),
          nama_karyawan: String(b.nama_karyawan).trim(),
          jabatan: String(b.jabatan).trim(),
          nib: cleanNib.toUpperCase(),
          no_ktp: cleanKtp,
          tempat_lahir: String(b.tempat_lahir).trim(),
          tanggal_lahir: String(b.tanggal_lahir).trim(),
          alamat: String(b.alamat).trim(),
          no_hp: String(b.no_hp).trim(),
          jenis_kelamin: b.jenis_kelamin || 'Laki-laki',
          agama: b.agama || 'Islam',
          status_pernikahan: b.status_pernikahan || 'Belum Menikah',
          bank: String(b.bank || '').trim(),
          no_rekening: String(b.no_rekening || '').trim(),
          rekening_pribadi: String(b.rekening_pribadi || '').trim(),
          note: b.note === 'Handover' ? 'Handover' : 'BSM',
          no_kpk_bpjstk: String(b.no_kpk_bpjstk || '').trim(),
          no_jkn_bpjs_kes: String(b.no_jkn_bpjs_kes || '').trim(),
          updated_at: new Date().toISOString(),
        }
      );
      if (rows.length === 0) return c.json({ error: 'Karyawan tidak ditemukan.' }, 404);

      pushDbOp(c, { op: 'UPDATE', table: 'employees', id });
      await recordCfTransaction(c.env, {
        action_type: 'UPDATE',
        entity_type: 'employee',
        entity_id: id,
        actor: c.get('authUser').name,
        summary: `Ubah data karyawan: ${rows[0].nama_karyawan} (${rows[0].nib})`,
        before_snapshot: { employee: before },
        after_snapshot: { employee: rows[0] },
      });

      const hydrated = await getHydratedEmployeeById(c.env, id);
      const changes = [];
      if (before.office_id !== hydrated.office_id) changes.push(`Area → ${hydrated.nama_area || hydrated.office_id}`);
      if (before.jabatan !== hydrated.jabatan) changes.push(`Jabatan → ${hydrated.jabatan}`);
      if (before.nama_karyawan !== hydrated.nama_karyawan) changes.push(`Nama → ${hydrated.nama_karyawan}`);

      await logActivity(c.env, {
        event_type: 'employee_updated',
        entity_type: 'employee',
        entity_id: id,
        employee_name: hydrated.nama_karyawan,
        employee_nib: hydrated.nib,
        actor: c.get('authUser').name,
        summary: `Data karyawan diperbarui: ${hydrated.nama_karyawan}`,
        details: changes.length > 0 ? changes.join(' · ') : `${hydrated.jabatan} · ${hydrated.nama_area || ''}`,
      });
      notifyRealtimeChange(c, 'employees', 'update', id);
      return c.json(hydrated);
    } catch (err) {
      if (isUniqueViolation(err)) {
        return c.json({ error: 'NIB atau No. KTP sudah digunakan karyawan lain.' }, 409);
      }
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.delete('/employees/:id', requireAuth, async (c) => {
    try {
      const id = Number(c.req.param('id'));
      const emp = await sbSelectOne(c.env, 'employees', { id: eq(id) });
      if (!emp) return c.json({ error: 'Karyawan tidak ditemukan.' }, 404);

      const [pkwts, resignation, resignation_history] = await Promise.all([
        sbSelect(c.env, 'pkwt_contracts', { employee_id: eq(id), order: 'pkwt_ke.asc' }),
        sbSelectOne(c.env, 'resignations', { employee_id: eq(id) }),
        sbSelect(c.env, 'resignation_history', { employee_id: eq(id), order: 'id.asc' }),
      ]);

      await sbDelete(c.env, 'employees', { id: eq(id) });
      pushDbOp(c, { op: 'DELETE', table: 'employees', id });
      const txId = await recordCfTransaction(c.env, {
        action_type: 'DELETE',
        entity_type: 'employee',
        entity_id: id,
        actor: c.get('authUser').name,
        summary: `Hapus karyawan: ${emp.nama_karyawan} (${emp.nib})`,
        before_snapshot: { employee: emp, pkwts, resignation, resignation_history },
        after_snapshot: null,
      });
      await logActivity(c.env, {
        event_type: 'employee_deleted',
        entity_type: 'employee',
        entity_id: id,
        employee_name: emp.nama_karyawan,
        employee_nib: emp.nib,
        actor: c.get('authUser').name,
        summary: `Data karyawan dihapus permanen: ${emp.nama_karyawan}`,
        details: `${emp.nib} · ${emp.jabatan}${txId ? ` · Undo TX: ${txId}` : ''}`,
      });
      notifyRealtimeChange(c, 'employees', 'delete', id);
      return c.json({ deleted: true, tx_id: txId });
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.post('/employees/:id/pkwt', requireAuth, async (c) => {
    try {
      const employeeId = Number(c.req.param('id'));
      const emp = await sbSelectOne(c.env, 'employees', { id: eq(employeeId) });
      if (!emp) return c.json({ error: 'Karyawan tidak ditemukan.' }, 404);

      const latestRows = await sbSelect(c.env, 'pkwt_contracts', {
        employee_id: eq(employeeId),
        select: 'pkwt_ke',
        order: 'pkwt_ke.desc',
        limit: 1,
      });
      const nextKe = (Number(latestRows[0]?.pkwt_ke) || 0) + 1;

      const body = await c.req.json().catch(() => ({}));
      const { tanggal_mulai, durasi_bulan, tanggal_selesai, nomor_surat, upah_pokok, uang_makan, keterangan } = body;
      if (!tanggal_mulai || !durasi_bulan) {
        return c.json({ error: 'Tanggal mulai dan durasi bulan wajib diisi.' }, 400);
      }
      if (!String(nomor_surat || '').trim()) {
        return c.json({ error: 'Nomor Surat PKWT wajib diisi sebelum memperpanjang kontrak.' }, 400);
      }

      const settings = await getAppSettings(c.env);
      const durasi = Math.max(1, Number(durasi_bulan));
      const endIso = tanggal_selesai ? String(tanggal_selesai).trim() : addMonthsISO(String(tanggal_mulai).trim(), durasi);
      const noSurat = String(nomor_surat).trim();

      const createdPkwt = normalizePkwtRow(
        await sbInsert(c.env, 'pkwt_contracts', {
          employee_id: employeeId,
          pkwt_ke: nextKe,
          nomor_surat: noSurat,
          tanggal_mulai: String(tanggal_mulai).trim(),
          durasi_bulan: durasi,
          tanggal_selesai: endIso,
          upah_pokok: Number(upah_pokok ?? settings.default_upah_pokok),
          uang_makan: Number(uang_makan ?? settings.default_uang_makan),
          keterangan: String(keterangan || `Perpanjangan PKWT ${nextKe}`).trim(),
        })
      );

      await logActivity(c.env, {
        event_type: 'pkwt_extended',
        entity_type: 'pkwt',
        entity_id: createdPkwt.id,
        employee_name: emp.nama_karyawan,
        employee_nib: emp.nib,
        actor: c.get('authUser').name,
        summary: `Perpanjangan PKWT ${nextKe}: ${emp.nama_karyawan}`,
        details: `No. ${noSurat} · ${tanggal_mulai} s.d. ${endIso} (${durasi} bln)`,
      });
      pushDbOp(c, { op: 'INSERT', table: 'pkwt_contracts', id: createdPkwt.id });
      await recordCfTransaction(c.env, {
        action_type: 'INSERT',
        entity_type: 'pkwt',
        entity_id: createdPkwt.id,
        actor: c.get('authUser').name,
        summary: `Tambah PKWT ${nextKe}: ${emp.nama_karyawan} (${noSurat})`,
        before_snapshot: null,
        after_snapshot: { pkwt: createdPkwt },
      });
      notifyRealtimeChange(c, 'pkwt_contracts', 'insert', createdPkwt.id);

      const hydrated = await getHydratedEmployeeById(c.env, employeeId);
      return c.json({ pkwt: createdPkwt, employee: hydrated }, 201);
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.put('/pkwt/:pkwtId', requireAuth, async (c) => {
    try {
      const pkwtId = Number(c.req.param('pkwtId'));
      const body = await c.req.json().catch(() => ({}));
      const { nomor_surat, tanggal_mulai, durasi_bulan, tanggal_selesai, upah_pokok, uang_makan, keterangan } = body;
      const durasi = Math.max(1, Number(durasi_bulan));
      const endIso = tanggal_selesai || addMonthsISO(tanggal_mulai, durasi);

      const before = await sbSelectOne(c.env, 'pkwt_contracts', { id: eq(pkwtId) });
      const rows = await sbUpdate(
        c.env,
        'pkwt_contracts',
        { id: eq(pkwtId) },
        {
          nomor_surat,
          tanggal_mulai,
          durasi_bulan: durasi,
          tanggal_selesai: endIso,
          upah_pokok: Number(upah_pokok ?? 2386305),
          uang_makan: Number(uang_makan ?? 20000),
          keterangan: keterangan || '',
        }
      );
      if (rows.length === 0) return c.json({ error: 'Data PKWT tidak ditemukan.' }, 404);
      const updatedPkwt = normalizePkwtRow(rows[0]);
      pushDbOp(c, { op: 'UPDATE', table: 'pkwt_contracts', id: pkwtId });
      await recordCfTransaction(c.env, {
        action_type: 'UPDATE',
        entity_type: 'pkwt',
        entity_id: pkwtId,
        actor: c.get('authUser').name,
        summary: `Ubah PKWT ${updatedPkwt.pkwt_ke}: ${updatedPkwt.nomor_surat}`,
        before_snapshot: before ? { pkwt: before } : null,
        after_snapshot: { pkwt: updatedPkwt },
      });
      notifyRealtimeChange(c, 'pkwt_contracts', 'update', pkwtId);
      const emp = await sbSelectOne(c.env, 'employees', { id: eq(updatedPkwt.employee_id) });

      await logActivity(c.env, {
        event_type: 'pkwt_updated',
        entity_type: 'pkwt',
        entity_id: pkwtId,
        employee_name: emp?.nama_karyawan || '',
        employee_nib: emp?.nib || '',
        actor: c.get('authUser').name,
        summary: `Kontrak PKWT ${updatedPkwt.pkwt_ke} diperbarui: ${emp?.nama_karyawan || ''}`,
        details: `${updatedPkwt.nomor_surat} · ${updatedPkwt.tanggal_mulai} s.d. ${updatedPkwt.tanggal_selesai}`,
      });
      return c.json(updatedPkwt);
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.delete('/pkwt/:pkwtId', requireAuth, async (c) => {
    try {
      const pkwtId = Number(c.req.param('pkwtId'));
      const target = await sbSelectOne(c.env, 'pkwt_contracts', { id: eq(pkwtId) });
      if (!target) return c.json({ error: 'PKWT tidak ditemukan.' }, 404);
      if (Number(target.pkwt_ke) === 1) {
        return c.json({ error: 'PKWT 1 tidak dapat dihapus karena menjadi sumber Join Date karyawan.' }, 400);
      }
      const emp = await sbSelectOne(c.env, 'employees', { id: eq(target.employee_id) });
      await sbDelete(c.env, 'pkwt_contracts', { id: eq(pkwtId) });
      pushDbOp(c, { op: 'DELETE', table: 'pkwt_contracts', id: pkwtId });
      const txId = await recordCfTransaction(c.env, {
        action_type: 'DELETE',
        entity_type: 'pkwt',
        entity_id: pkwtId,
        actor: c.get('authUser').name,
        summary: `Hapus PKWT ${target.pkwt_ke}: ${emp?.nama_karyawan || ''} (${target.nomor_surat})`,
        before_snapshot: { pkwt: target },
        after_snapshot: null,
      });

      await logActivity(c.env, {
        event_type: 'pkwt_deleted',
        entity_type: 'pkwt',
        entity_id: pkwtId,
        employee_name: emp?.nama_karyawan || '',
        employee_nib: emp?.nib || '',
        actor: c.get('authUser').name,
        summary: `Riwayat PKWT ${target.pkwt_ke} dihapus: ${emp?.nama_karyawan || ''}`,
        details: `${target.nomor_surat}${txId ? ` · Undo TX: ${txId}` : ''}`,
      });
      notifyRealtimeChange(c, 'pkwt_contracts', 'delete', pkwtId);
      return c.json({ deleted: true, tx_id: txId });
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.put('/resignations/:employeeId', requireAuth, async (c) => {
    try {
      const employeeId = Number(c.req.param('employeeId'));
      const emp = await sbSelectOne(c.env, 'employees', { id: eq(employeeId) });
      if (!emp) return c.json({ error: 'Karyawan tidak ditemukan.' }, 404);

      const body = await c.req.json().catch(() => ({}));
      const { kategori_keluar, tanggal_resign, alasan, keterangan_tambahan, diproses_oleh } = body;
      if (!tanggal_resign) return c.json({ error: 'Tanggal keluar wajib diisi.' }, 400);

      const kategori = VALID_EXIT_CATEGORIES.includes(kategori_keluar) ? kategori_keluar : 'Resign';
      const tgl = String(tanggal_resign).trim();
      const alasanStr = String(alasan || '').trim();
      const ketStr = String(keterangan_tambahan || '').trim();
      const actor = String(diproses_oleh || c.get('authUser')?.name || 'HR Admin').trim();

      const existing = await sbSelectOne(c.env, 'resignations', { employee_id: eq(employeeId) });
      if (!existing) return c.json({ error: 'Data keluar karyawan tidak ditemukan.' }, 404);

      await sbUpdate(
        c.env,
        'resignations',
        { employee_id: eq(employeeId) },
        {
          kategori_keluar: kategori,
          tanggal_resign: tgl,
          alasan: alasanStr,
          keterangan_tambahan: ketStr,
          diproses_oleh: actor,
        }
      );
      pushDbOp(c, { op: 'UPDATE', table: 'resignations', employeeId });
      await recordCfTransaction(c.env, {
        action_type: 'UPDATE',
        entity_type: 'resignation',
        entity_id: employeeId,
        actor,
        summary: `Ubah data keluar: ${emp.nama_karyawan} (${kategori})`,
        before_snapshot: { items: [{ employee: emp, resignation: existing }] },
        after_snapshot: { items: [{ employee: emp, resignation: { ...existing, kategori_keluar: kategori, tanggal_resign: tgl, alasan: alasanStr, keterangan_tambahan: ketStr, diproses_oleh: actor } }] },
      });
      notifyRealtimeChange(c, 'resignations', 'update', employeeId);

      const latestHist = await sbSelect(c.env, 'resignation_history', {
        employee_id: eq(employeeId),
        status_riwayat: eq('aktif_keluar'),
        order: 'id.desc',
        limit: 1,
      });
      if (latestHist[0]) {
        await sbUpdate(
          c.env,
          'resignation_history',
          { id: eq(latestHist[0].id) },
          {
            kategori_keluar: kategori,
            tanggal_resign: tgl,
            alasan: alasanStr,
            keterangan_tambahan: ketStr,
            diproses_oleh: actor,
          }
        );
      }

      await logActivity(c.env, {
        event_type: 'resign_updated',
        entity_type: 'resignation',
        entity_id: employeeId,
        employee_name: emp.nama_karyawan,
        employee_nib: emp.nib,
        actor,
        summary: `Data karyawan keluar diperbarui: ${emp.nama_karyawan}`,
        details: `${kategori} · Tgl ${tgl}${alasanStr ? ` · ${alasanStr}` : ''}`,
      });

      const hydrated = await getHydratedEmployeeById(c.env, employeeId);
      return c.json(hydrated);
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.post('/employees/:id/restore', requireAuth, async (c) => {
    try {
      const id = Number(c.req.param('id'));
      const emp = await sbSelectOne(c.env, 'employees', { id: eq(id) });
      if (!emp) return c.json({ error: 'Karyawan tidak ditemukan.' }, 404);
      if (emp.status_karyawan === 'aktif') {
        return c.json({ error: 'Karyawan sudah berstatus Aktif.' }, 400);
      }

      const body = await c.req.json().catch(() => ({}));
      const alasanPembatalan = String(body?.alasan_pembatalan || 'Pembatalan status keluar oleh HR Admin').trim();
      const actor = String(body?.diproses_oleh || c.get('authUser')?.name || 'HR Admin').trim();
      const nowIso = new Date().toISOString();

      const currentResign = await sbSelectOne(c.env, 'resignations', { employee_id: eq(id) });
      await sbUpdate(c.env, 'employees', { id: eq(id) }, { status_karyawan: 'aktif', updated_at: nowIso });

      const latestHist = await sbSelect(c.env, 'resignation_history', {
        employee_id: eq(id),
        status_riwayat: eq('aktif_keluar'),
        order: 'id.desc',
        limit: 1,
      });
      if (latestHist[0]) {
        await sbUpdate(
          c.env,
          'resignation_history',
          { id: eq(latestHist[0].id) },
          {
            status_riwayat: 'dibatalkan',
            dibatalkan_pada: nowIso,
            alasan_pembatalan: alasanPembatalan,
          }
        );
      } else if (currentResign) {
        await sbInsert(c.env, 'resignation_history', {
          employee_id: id,
          kategori_keluar: currentResign.kategori_keluar,
          tanggal_resign: currentResign.tanggal_resign,
          alasan: currentResign.alasan || '',
          keterangan_tambahan: currentResign.keterangan_tambahan || '',
          status_riwayat: 'dibatalkan',
          dibatalkan_pada: nowIso,
          alasan_pembatalan: alasanPembatalan,
          diproses_oleh: actor,
        });
      }

      await sbDelete(c.env, 'resignations', { employee_id: eq(id) });
      pushDbOp(c, { op: 'RESTORE', table: 'employees+resignations', id });
      await recordCfTransaction(c.env, {
        action_type: 'RESTORE',
        entity_type: 'resignation',
        entity_id: id,
        actor,
        summary: `Batalkan status keluar: ${emp.nama_karyawan} (${emp.nib})`,
        before_snapshot: { items: [{ employee: emp, resignation: currentResign || null }] },
        after_snapshot: { status_karyawan: 'aktif' },
      });

      await logActivity(c.env, {
        event_type: 'resign_cancelled',
        entity_type: 'employee',
        entity_id: id,
        employee_name: emp.nama_karyawan,
        employee_nib: emp.nib,
        actor,
        summary: `Status keluar dibatalkan — karyawan kembali aktif: ${emp.nama_karyawan}`,
        details: `${emp.nib} · ${alasanPembatalan}`,
      });
      notifyRealtimeChange(c, 'employees', 'restore', id);

      return c.json({ restored: true, employee_id: id, nib: emp.nib });
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  // ======================== DOWNLOADS (DOCX & CSV) ========================
  app.get('/pkwt/:pkwtId/download', requireAuth, async (c) => {
    try {
      const pkwtId = Number(c.req.param('pkwtId'));
      const pkwtRow = await sbSelectOne(c.env, 'pkwt_contracts', { id: eq(pkwtId) });
      if (!pkwtRow) return c.json({ error: 'Data PKWT tidak ditemukan.' }, 404);
      return await buildPkwtDownloadResponse(c, pkwtRow.employee_id, pkwtRow);
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.get('/employees/:id/pkwt-latest/download', requireAuth, async (c) => {
    try {
      const empId = Number(c.req.param('id'));
      const rows = await sbSelect(c.env, 'pkwt_contracts', {
        employee_id: eq(empId),
        order: 'pkwt_ke.desc',
        limit: 1,
      });
      if (!rows[0]) return c.json({ error: 'Karyawan belum memiliki data PKWT.' }, 404);
      return await buildPkwtDownloadResponse(c, empId, rows[0]);
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.get('/export/employees.csv', requireAuth, async (c) => {
    try {
      const status = c.req.query('status') || 'aktif';
      const officeId = c.req.query('office_id') ? Number(c.req.query('office_id')) : null;
      let { employees: list } = await getAllHydratedEmployees(c.env);
      if (status !== 'all') list = list.filter((e) => e.status_karyawan === status);
      if (officeId) list = list.filter((e) => e.office_id === officeId);

      const headers = [
        'Area', 'NIB', 'Nama Karyawan', 'Jabatan', 'No KTP', 'Tempat Lahir', 'Tanggal Lahir',
        'Jenis Kelamin', 'Agama', 'Status', 'No HP', 'Alamat', 'Bank', 'No Rekening',
        'Rekening Pribadi', 'Note', 'NO KPK BPJSTK', 'NO JKN BPJS KES',
        'Join Date (PKWT 1)', 'Masa Kerja', 'PKWT Aktif', 'Durasi (Bln)', 'Mulai Kontrak',
        'Selesai Kontrak', 'Sisa Kontrak (Hari)', 'Status Kontrak', 'Status Karyawan',
        'Kategori Keluar', 'Tanggal Resign', 'Alasan Keluar',
      ];
      const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const rows = list.map((e) =>
        [
          e.nama_area, e.nib, e.nama_karyawan, e.jabatan, e.no_ktp, e.tempat_lahir, e.tanggal_lahir,
          e.jenis_kelamin, e.agama, e.status_pernikahan, e.no_hp, e.alamat, e.bank, e.no_rekening,
          e.rekening_pribadi, e.note, e.no_kpk_bpjstk, e.no_jkn_bpjs_kes,
          e.join_date, e.masa_kerja, e.current_pkwt_label, e.current_durasi_bulan, e.current_tanggal_mulai,
          e.current_tanggal_selesai, e.sisa_kontrak_hari, e.status_sisa_kontrak, e.status_karyawan,
          e.kategori_keluar, e.tanggal_resign, e.alasan_keluar,
        ]
          .map(esc)
          .join(',')
      );

      const csv = '\uFEFF' + [headers.map(esc).join(','), ...rows].join('\r\n');
      const dateStamp = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
      return new Response(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="BSM_Karyawan_${status}_${dateStamp}.csv"`,
          'Cache-Control': 'no-store',
        },
      });
    } catch (err) {
      return c.json({ error: migrationHint(err) }, 500);
    }
  });

  app.all('*', (c) => {
    return c.json({ error: `Endpoint API tidak ditemukan: ${c.req.method} ${c.req.path}` }, 404);
  });

  return app;
}
