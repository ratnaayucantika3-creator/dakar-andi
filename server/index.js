import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import dotenv from 'dotenv';
import {
  db,
  addMonthsISO,
  generateNomorSurat,
  generateSessionToken,
  getAllHydratedEmployees,
  getAppSettings,
  getRecentActivities,
  getSyncState,
  hashPassword,
  hydrateEmployeeRow,
  logActivity,
  runInTransaction,
  updateAppSettings,
  verifyPassword,
} from './db.js';
import {
  getBackupDir,
  getStorageAndBackupStatus,
  listTransactions,
  recordTransaction,
  rollbackTransactionById,
  runTransactionBackup,
  startBackupScheduler,
} from './tx-manager.js';
import { buildPkwtDocxBuffer } from './pkwt-docx.js';
import { buildReportPdfBuffer } from './report-pdf.js';
import {
  deleteFromSupabaseInBackground,
  getSupabaseConfig,
  getSupabaseStatus,
  hydrateFromSupabaseIfEmpty,
  syncAllToSupabase,
  syncTableInBackground,
} from './supabase.js';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 3001);

app.use(cors());
app.use(express.json({ limit: '5mb' }));

const SENSITIVE_KEYS = new Set(['password', 'current_password', 'new_password', 'password_hash', 'token', 'access_token']);

function sanitizeForLog(val, depth = 0) {
  if (val === null || val === undefined || depth > 2) return val;
  if (typeof val === 'string') return val.length > 120 ? `${val.slice(0, 120)}...` : val;
  if (Array.isArray(val)) return { count: val.length, sample: val.slice(0, 3).map((v) => sanitizeForLog(v, depth + 1)) };
  if (typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (SENSITIVE_KEYS.has(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeForLog(v, depth + 1);
      }
    }
    return out;
  }
  return val;
}

app.use('/api', (req, res, next) => {
  req.authUser = getAuthUserFromReq(req);
  if (req.path === '/events') return next();
  const startedAt = Date.now();
  const reqId = crypto.randomUUID().slice(0, 8);
  res.locals.obs = { reqId, dbOps: [] };
  res.setHeader('X-Request-Id', reqId);

  const originalJson = res.json.bind(res);
  res.json = (body) => {
    res.locals.obs.responseSummary = Array.isArray(body)
      ? { type: 'array', count: body.length }
      : body && typeof body === 'object'
        ? { type: 'object', keys: Object.keys(body).slice(0, 8), error: body.error || undefined }
        : { type: typeof body };
    return originalJson(body);
  };

  res.on('finish', () => {
    const durationMs = Date.now() - startedAt;
    const isErr = res.statusCode >= 400;
    const logPayload = {
      ts: new Date().toISOString(),
      runtime: 'local-sqlite',
      level: isErr ? 'error' : 'info',
      reqId,
      method: req.method,
      path: req.originalUrl,
      status: res.statusCode,
      durationMs,
      actor: req.authUser?.email || 'anonymous',
      payload: ['POST', 'PUT', 'PATCH'].includes(req.method) ? sanitizeForLog(req.body) : undefined,
      dbOps: res.locals.obs.dbOps.length > 0 ? res.locals.obs.dbOps : undefined,
      response: res.locals.obs.responseSummary,
    };
    const line = JSON.stringify(logPayload);
    if (isErr) console.error('[BSM OBS ERROR]', line);
    else console.log('[BSM OBS]', line);
  });

  next();
});

const sseClients = new Set();

function broadcastRealtime(eventName, payload) {
  const serialized = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(serialized);
    } catch {
      sseClients.delete(res);
    }
  }
}

function recordAndBroadcast(entry) {
  const saved = logActivity(entry);
  broadcastRealtime('activity', { activity: saved, timestamp: new Date().toISOString() });
  syncTableInBackground(db, 'activity_logs', 'id');
  return saved;
}

app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  sseClients.add(res);
  res.write(`event: connected\ndata: ${JSON.stringify({ status: 'connected', timestamp: new Date().toISOString(), clients: sseClients.size })}\n\n`);

  const heartbeat = setInterval(() => {
    try {
      res.write(`event: heartbeat\ndata: ${JSON.stringify({ timestamp: new Date().toISOString() })}\n\n`);
    } catch {
      clearInterval(heartbeat);
      sseClients.delete(res);
    }
  }, 20000);

  req.on('close', () => {
    clearInterval(heartbeat);
    sseClients.delete(res);
  });
});

app.get('/api/activities', (req, res) => {
  try {
    const limit = Number(req.query.limit || 50);
    const type = String(req.query.type || 'all');
    res.json(getRecentActivities(limit, type));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const MAX_MASTER_ACCOUNTS = 2;

function sanitizeUser(u) {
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

function createSessionForUser(userId) {
  const token = generateSessionToken();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, userId, expiresAt);
  return { token, expiresAt };
}

function getAuthUserFromReq(req) {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return null;
  const row = db
    .prepare(`
      SELECT u.*, s.expires_at FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token = ?
    `)
    .get(token);
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  return row;
}

function requireAuth(req, res, next) {
  const user = getAuthUserFromReq(req);
  if (!user) return res.status(401).json({ error: 'Sesi tidak valid atau telah berakhir. Silakan login kembali.' });
  if (user.status === 'pending') return res.status(403).json({ error: 'Akun Admin Anda masih menunggu persetujuan Master.', code: 'PENDING_APPROVAL' });
  if (user.status === 'disabled') return res.status(403).json({ error: 'Akun Anda telah dinonaktifkan oleh Master.', code: 'ACCOUNT_DISABLED' });
  req.authUser = user;
  next();
}

function requireMaster(req, res, next) {
  requireAuth(req, res, () => {
    if (req.authUser.role !== 'master') {
      return res.status(403).json({ error: 'Akses khusus role Master.' });
    }
    next();
  });
}

app.get('/api/auth/meta', (_req, res) => {
  const masterCount = db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'master'").get()?.cnt || 0;
  const sb = getSupabaseConfig();
  res.json({
    masterCount,
    maxMaster: MAX_MASTER_ACCOUNTS,
    masterSlotsLeft: Math.max(0, MAX_MASTER_ACCOUNTS - masterCount),
    googleOAuthEnabled: Boolean(sb.url && sb.publishableKey),
    supabaseUrl: sb.url,
  });
});

app.get('/api/auth/me', (req, res) => {
  const user = getAuthUserFromReq(req);
  if (!user) return res.status(401).json({ error: 'Belum login.' });
  if (user.status !== 'active') {
    return res.status(403).json({
      error: user.status === 'pending' ? 'Menunggu persetujuan Master.' : 'Akun dinonaktifkan oleh Master.',
      code: user.status === 'pending' ? 'PENDING_APPROVAL' : 'ACCOUNT_DISABLED',
      user: sanitizeUser(user),
    });
  }
  res.json({ user: sanitizeUser(user) });
});

app.post('/api/auth/verify-lock', requireAuth, (req, res) => {
  const password = String(req.body?.password || '');
  if (!password) return res.status(400).json({ error: 'Password wajib diisi untuk membuka kunci.' });
  if (req.authUser.password_hash && !verifyPassword(password, req.authUser.password_hash)) {
    return res.status(401).json({ error: 'Password salah. Layar tetap terkunci.' });
  }
  res.json({ unlocked: true, user: sanitizeUser(req.authUser) });
});

app.post('/api/auth/register', (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const name = String(req.body?.name || '').trim();
    const password = String(req.body?.password || '');

    const masterCount = db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'master'").get()?.cnt || 0;
    if (masterCount >= MAX_MASTER_ACCOUNTS) {
      return res.status(403).json({
        error: `Kuota akun Master sudah penuh (${MAX_MASTER_ACCOUNTS}/${MAX_MASTER_ACCOUNTS}). Pembuatan akun Admin dilakukan oleh Master di menu Pengaturan.`,
      });
    }

    if (!email || email.length < 3 || /\s/.test(email)) {
      return res.status(400).json({ error: 'Username atau email minimal 3 karakter dan tanpa spasi.' });
    }
    if (!name) return res.status(400).json({ error: 'Nama lengkap wajib diisi.' });
    if (password.length < 6) return res.status(400).json({ error: 'Password minimal 6 karakter.' });

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) return res.status(409).json({ error: 'Username / email sudah terdaftar. Silakan langsung masuk.' });

    const ins = db.prepare(`
      INSERT INTO users (email, name, password_hash, auth_provider, role, status, approved_by, approved_at)
      VALUES (?, ?, ?, 'email', 'master', 'active', 'SELF_MASTER_2', datetime('now'))
    `).run(email, name, hashPassword(password));

    const created = db.prepare('SELECT * FROM users WHERE id = ?').get(ins.lastInsertRowid);
    recordAndBroadcast({
      event_type: 'user_registered',
      entity_type: 'user',
      entity_id: created.id,
      employee_name: created.name,
      employee_nib: 'MASTER',
      actor: created.name,
      summary: `Akun Master ke-2 terdaftar: ${created.name}`,
      details: created.email,
    });
    syncTableInBackground(db, 'users', 'email');

    const session = createSessionForUser(created.id);
    return res.status(201).json({ token: session.token, user: sanitizeUser(created), pending: false });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/login', (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!email || !password) return res.status(400).json({ error: 'Username / email dan password wajib diisi.' });

    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: 'Username / email atau password salah.' });
    }
    if (user.status === 'pending') {
      return res.status(403).json({
        error: 'Akun Anda belum aktif. Hubungi Master untuk mengaktifkan akun.',
        code: 'PENDING_APPROVAL',
        user: sanitizeUser(user),
      });
    }
    if (user.status === 'disabled') {
      return res.status(403).json({
        error: 'Akun Anda dinonaktifkan oleh Master. Hubungi Master untuk mengaktifkan kembali.',
        code: 'ACCOUNT_DISABLED',
      });
    }

    const session = createSessionForUser(user.id);
    res.json({ token: session.token, user: sanitizeUser(user) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/google', async (req, res) => {
  try {
    const accessToken = String(req.body?.access_token || '').trim();
    const requestedRole = req.body?.role === 'master' ? 'master' : 'admin';
    if (!accessToken) return res.status(400).json({ error: 'Token Google OAuth tidak ditemukan.' });

    const sb = getSupabaseConfig();
    if (!sb.url || !sb.publishableKey) {
      return res.status(500).json({ error: 'Konfigurasi Google Auth (Supabase) belum diatur.' });
    }

    const gRes = await fetch(`${sb.url}/auth/v1/user`, {
      headers: {
        apikey: sb.publishableKey,
        Authorization: `Bearer ${accessToken}`,
      },
    });
    if (!gRes.ok) {
      return res.status(401).json({ error: 'Verifikasi akun Google gagal atau sesi Google kedaluwarsa.' });
    }
    const gUser = await gRes.json();
    const email = String(gUser?.email || '').trim().toLowerCase();
    const name = String(gUser?.user_metadata?.full_name || gUser?.user_metadata?.name || email.split('@')[0] || 'Pengguna Google').trim();
    const avatarUrl = String(gUser?.user_metadata?.avatar_url || gUser?.user_metadata?.picture || '').trim();
    const googleSub = String(gUser?.id || '').trim();

    if (!email) return res.status(400).json({ error: 'Akun Google tidak memiliki alamat email.' });

    let user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user) {
      let finalRole = requestedRole;
      if (finalRole === 'master') {
        const masterCount = db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'master'").get()?.cnt || 0;
        if (masterCount >= MAX_MASTER_ACCOUNTS) {
          return res.status(409).json({
            error: `Kuota akun Master sudah penuh (maksimal ${MAX_MASTER_ACCOUNTS} akun). Silakan daftar dengan role Admin.`,
          });
        }
      }
      const status = finalRole === 'master' ? 'active' : 'pending';
      const ins = db.prepare(`
        INSERT INTO users (email, name, avatar_url, auth_provider, google_sub, role, status, approved_by, approved_at)
        VALUES (?, ?, ?, 'google', ?, ?, ?, ?, ?)
      `).run(
        email,
        name,
        avatarUrl,
        googleSub,
        finalRole,
        status,
        finalRole === 'master' ? 'GOOGLE_MASTER' : '',
        finalRole === 'master' ? new Date().toISOString() : null
      );
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(ins.lastInsertRowid);
      recordAndBroadcast({
        event_type: 'user_registered',
        entity_type: 'user',
        entity_id: user.id,
        employee_name: user.name,
        employee_nib: user.role.toUpperCase(),
        actor: user.name,
        summary: finalRole === 'master' ? `Akun Master (Google) terdaftar: ${user.name}` : `Pendaftaran Admin via Google menunggu persetujuan Master: ${user.name}`,
        details: user.email,
      });
    } else {
      db.prepare("UPDATE users SET avatar_url = ?, auth_provider = 'google', google_sub = ?, updated_at = datetime('now') WHERE id = ?")
        .run(avatarUrl || user.avatar_url, googleSub || user.google_sub, user.id);
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
    }

    if (user.status === 'pending') {
      return res.status(200).json({
        pending: true,
        user: sanitizeUser(user),
        message: 'Akun Google Anda terdaftar sebagai Admin dan sedang menunggu persetujuan Master.',
      });
    }
    if (user.status === 'disabled') {
      return res.status(403).json({ error: 'Akun Anda dinonaktifkan oleh Master.', code: 'ACCOUNT_DISABLED' });
    }

    const session = createSessionForUser(user.id);
    res.json({ token: session.token, user: sanitizeUser(user), pending: false });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/change-password', requireAuth, (req, res) => {
  try {
    const newPassword = String(req.body?.new_password || '');
    if (newPassword.length < 6) return res.status(400).json({ error: 'Password baru minimal 6 karakter.' });

    const currentPassword = String(req.body?.current_password || '');
    if (!currentPassword) return res.status(400).json({ error: 'Password saat ini wajib diisi.' });
    if (req.authUser.password_hash && !verifyPassword(currentPassword, req.authUser.password_hash)) {
      return res.status(400).json({ error: 'Password saat ini tidak sesuai.' });
    }

    db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?")
      .run(hashPassword(newPassword), req.authUser.id);
    syncTableInBackground(db, 'users', 'email');
    res.json({ updated: true, message: 'Password berhasil diperbarui dan disimpan aman (ter-hash).' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/reset-password', (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const newPassword = String(req.body?.new_password || '');
    if (!email || !email.includes('@')) return res.status(400).json({ error: 'Masukkan email akun yang terdaftar.' });
    if (newPassword.length < 6) return res.status(400).json({ error: 'Password baru minimal 6 karakter.' });

    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user) return res.status(404).json({ error: 'Email tersebut tidak terdaftar.' });

    db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?")
      .run(hashPassword(newPassword), user.id);
    res.json({
      reset: true,
      auth_provider: user.auth_provider,
      message: 'Password login lokal berhasil direset tanpa persetujuan Master. Jika login via Google, password Google dapat dikelola langsung di myaccount.google.com.',
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/logout', (req, res) => {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  res.json({ loggedOut: true });
});

app.get('/api/users', requireMaster, (_req, res) => {
  try {
    const rows = db
      .prepare("SELECT * FROM users ORDER BY CASE role WHEN 'master' THEN 0 ELSE 1 END, CASE status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 ELSE 2 END, id ASC")
      .all();
    res.json(rows.map(sanitizeUser));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/users', requireMaster, (req, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const role = req.body?.role === 'master' ? 'master' : 'admin';

    if (!name) return res.status(400).json({ error: 'Nama lengkap wajib diisi.' });
    if (!email || email.length < 3 || /\s/.test(email)) {
      return res.status(400).json({ error: 'Username / email minimal 3 karakter dan tanpa spasi.' });
    }
    if (password.length < 6) return res.status(400).json({ error: 'Password awal minimal 6 karakter.' });

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) return res.status(409).json({ error: 'Username / email tersebut sudah digunakan.' });

    if (role === 'master') {
      const masterCount = db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'master'").get()?.cnt || 0;
      if (masterCount >= MAX_MASTER_ACCOUNTS) {
        return res.status(409).json({ error: `Kuota akun Master sudah penuh (${MAX_MASTER_ACCOUNTS}/${MAX_MASTER_ACCOUNTS}).` });
      }
    }

    const ins = db.prepare(`
      INSERT INTO users (email, name, password_hash, auth_provider, role, status, approved_by, approved_at)
      VALUES (?, ?, ?, 'email', ?, 'active', ?, datetime('now'))
    `).run(email, name, hashPassword(password), role, req.authUser.name);

    const created = db.prepare('SELECT * FROM users WHERE id = ?').get(ins.lastInsertRowid);
    recordAndBroadcast({
      event_type: 'user_created',
      entity_type: 'user',
      entity_id: created.id,
      employee_name: created.name,
      employee_nib: created.role.toUpperCase(),
      actor: req.authUser.name,
      summary: `Akun ${role === 'master' ? 'Master' : 'Admin'} baru dibuat oleh Master: ${created.name}`,
      details: created.email,
    });
    syncTableInBackground(db, 'users', 'email');
    res.status(201).json(sanitizeUser(created));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/users/:id/approve', requireMaster, (req, res) => {
  const id = Number(req.params.id);
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!target) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
  db.prepare("UPDATE users SET status = 'active', approved_by = ?, approved_at = datetime('now'), updated_at = datetime('now') WHERE id = ?")
    .run(req.authUser.name, id);
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  recordAndBroadcast({
    event_type: 'user_approved',
    entity_type: 'user',
    entity_id: id,
    employee_name: updated.name,
    employee_nib: updated.role.toUpperCase(),
    actor: req.authUser.name,
    summary: `Pendaftaran Admin disetujui: ${updated.name}`,
    details: updated.email,
  });
  res.json(sanitizeUser(updated));
});

app.post('/api/users/:id/toggle', requireMaster, (req, res) => {
  const id = Number(req.params.id);
  if (id === req.authUser.id) return res.status(400).json({ error: 'Tidak dapat menonaktifkan akun Anda sendiri.' });
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!target) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
  const nextStatus = target.status === 'active' ? 'disabled' : 'active';
  db.prepare("UPDATE users SET status = ?, updated_at = datetime('now') WHERE id = ?").run(nextStatus, id);
  if (nextStatus === 'disabled') {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  }
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  recordAndBroadcast({
    event_type: 'user_status_changed',
    entity_type: 'user',
    entity_id: id,
    employee_name: updated.name,
    employee_nib: updated.role.toUpperCase(),
    actor: req.authUser.name,
    summary: `Akun ${updated.name} ${nextStatus === 'active' ? 'diaktifkan kembali' : 'dinonaktifkan'} oleh Master`,
    details: updated.email,
  });
  syncTableInBackground(db, 'users', 'email');
  res.json(sanitizeUser(updated));
});

app.delete('/api/users/:id', requireMaster, (req, res) => {
  const id = Number(req.params.id);
  if (id === req.authUser.id) return res.status(400).json({ error: 'Tidak dapat menghapus akun Master Anda sendiri.' });
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!target) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  deleteFromSupabaseInBackground('users', 'email', target.email);
  recordAndBroadcast({
    event_type: 'user_deleted',
    entity_type: 'user',
    entity_id: id,
    employee_name: target.name,
    employee_nib: target.role.toUpperCase(),
    actor: req.authUser.name,
    summary: `Akun pengguna dihapus oleh Master: ${target.name}`,
    details: target.email,
  });
  res.json({ deleted: true });
});

app.get('/api/positions', (_req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM positions ORDER BY nama_jabatan ASC').all();
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/positions', (req, res) => {
  try {
    const nama = String(req.body?.nama_jabatan || '').trim();
    const dept = String(req.body?.departemen || 'Operasional').trim();
    if (!nama) return res.status(400).json({ error: 'Nama jabatan wajib diisi.' });
    const actor = req.authUser?.name || 'HR Admin';
    const created = runInTransaction(() => {
      const ins = db.prepare('INSERT INTO positions (nama_jabatan, departemen) VALUES (?, ?)').run(nama, dept);
      const row = db.prepare('SELECT * FROM positions WHERE id = ?').get(ins.lastInsertRowid);
      recordTransaction({
        action_type: 'INSERT',
        entity_type: 'position',
        entity_id: row.id,
        actor,
        summary: `Tambah jabatan: ${row.nama_jabatan}`,
        before_snapshot: null,
        after_snapshot: { position: row },
      });
      return row;
    }, 'positions');
    res.locals.obs?.dbOps.push({ op: 'INSERT', table: 'positions', id: created.id });
    recordAndBroadcast({
      event_type: 'position_created',
      entity_type: 'settings',
      entity_id: created.id,
      employee_name: created.nama_jabatan,
      employee_nib: 'JABATAN',
      actor,
      summary: `Master Jabatan ditambahkan: ${created.nama_jabatan}`,
      details: created.departemen,
    });
    syncTableInBackground(db, 'positions', 'id');
    res.status(201).json(created);
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Nama jabatan tersebut sudah terdaftar.' });
    }
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/positions/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const nama = String(req.body?.nama_jabatan || '').trim();
    const dept = String(req.body?.departemen || 'Operasional').trim();
    if (!nama) return res.status(400).json({ error: 'Nama jabatan wajib diisi.' });
    const actor = req.authUser?.name || 'HR Admin';
    const updated = runInTransaction(() => {
      const before = db.prepare('SELECT * FROM positions WHERE id = ?').get(id);
      if (!before) return null;
      db.prepare('UPDATE positions SET nama_jabatan = ?, departemen = ? WHERE id = ?').run(nama, dept, id);
      const after = db.prepare('SELECT * FROM positions WHERE id = ?').get(id);
      recordTransaction({
        action_type: 'UPDATE',
        entity_type: 'position',
        entity_id: id,
        actor,
        summary: `Ubah jabatan: ${before.nama_jabatan} -> ${after.nama_jabatan}`,
        before_snapshot: { position: before },
        after_snapshot: { position: after },
      });
      return after;
    }, 'positions');
    if (!updated) return res.status(404).json({ error: 'Jabatan tidak ditemukan.' });
    res.locals.obs?.dbOps.push({ op: 'UPDATE', table: 'positions', id });
    syncTableInBackground(db, 'positions', 'id');
    res.json(updated);
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Nama jabatan sudah digunakan.' });
    }
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/positions/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const actor = req.authUser?.name || 'HR Admin';
    const deleted = runInTransaction(() => {
      const before = db.prepare('SELECT * FROM positions WHERE id = ?').get(id);
      if (!before) return null;
      db.prepare('DELETE FROM positions WHERE id = ?').run(id);
      recordTransaction({
        action_type: 'DELETE',
        entity_type: 'position',
        entity_id: id,
        actor,
        summary: `Hapus jabatan: ${before.nama_jabatan}`,
        before_snapshot: { position: before },
        after_snapshot: null,
      });
      return before;
    }, 'positions');
    if (!deleted) return res.status(404).json({ error: 'Jabatan tidak ditemukan.' });
    res.locals.obs?.dbOps.push({ op: 'DELETE', table: 'positions', id });
    deleteFromSupabaseInBackground('positions', 'id', id);
    res.json({ deleted: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/religions', (_req, res) => {
  try {
    res.json(db.prepare('SELECT * FROM religions ORDER BY id ASC').all());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/religions', (req, res) => {
  try {
    const nama = String(req.body?.nama_agama || '').trim();
    if (!nama) return res.status(400).json({ error: 'Nama agama wajib diisi.' });
    const actor = req.authUser?.name || 'HR Admin';
    const created = runInTransaction(() => {
      const ins = db.prepare('INSERT INTO religions (nama_agama) VALUES (?)').run(nama);
      const row = db.prepare('SELECT * FROM religions WHERE id = ?').get(ins.lastInsertRowid);
      recordTransaction({
        action_type: 'INSERT',
        entity_type: 'religion',
        entity_id: row.id,
        actor,
        summary: `Tambah agama: ${row.nama_agama}`,
        before_snapshot: null,
        after_snapshot: { religion: row },
      });
      return row;
    }, 'religions');
    res.locals.obs?.dbOps.push({ op: 'INSERT', table: 'religions', id: created.id });
    recordAndBroadcast({
      event_type: 'settings_updated',
      entity_type: 'religion',
      entity_id: created.id,
      employee_name: created.nama_agama,
      employee_nib: 'AGAMA',
      actor,
      summary: `Master Agama ditambahkan: ${created.nama_agama}`,
    });
    syncTableInBackground(db, 'religions', 'id');
    res.status(201).json(created);
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Agama tersebut sudah terdaftar.' });
    }
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/religions/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const nama = String(req.body?.nama_agama || '').trim();
    if (!nama) return res.status(400).json({ error: 'Nama agama wajib diisi.' });
    const actor = req.authUser?.name || 'HR Admin';
    const updated = runInTransaction(() => {
      const before = db.prepare('SELECT * FROM religions WHERE id = ?').get(id);
      if (!before) return null;
      db.prepare('UPDATE religions SET nama_agama = ? WHERE id = ?').run(nama, id);
      const after = db.prepare('SELECT * FROM religions WHERE id = ?').get(id);
      recordTransaction({
        action_type: 'UPDATE',
        entity_type: 'religion',
        entity_id: id,
        actor,
        summary: `Ubah agama: ${before.nama_agama} -> ${after.nama_agama}`,
        before_snapshot: { religion: before },
        after_snapshot: { religion: after },
      });
      return after;
    }, 'religions');
    if (!updated) return res.status(404).json({ error: 'Data agama tidak ditemukan.' });
    res.locals.obs?.dbOps.push({ op: 'UPDATE', table: 'religions', id });
    syncTableInBackground(db, 'religions', 'id');
    res.json(updated);
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Nama agama sudah digunakan.' });
    }
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/religions/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const actor = req.authUser?.name || 'HR Admin';
    const deleted = runInTransaction(() => {
      const before = db.prepare('SELECT * FROM religions WHERE id = ?').get(id);
      if (!before) return null;
      db.prepare('DELETE FROM religions WHERE id = ?').run(id);
      recordTransaction({
        action_type: 'DELETE',
        entity_type: 'religion',
        entity_id: id,
        actor,
        summary: `Hapus agama: ${before.nama_agama}`,
        before_snapshot: { religion: before },
        after_snapshot: null,
      });
      return before;
    }, 'religions');
    if (!deleted) return res.status(404).json({ error: 'Data agama tidak ditemukan.' });
    res.locals.obs?.dbOps.push({ op: 'DELETE', table: 'religions', id });
    deleteFromSupabaseInBackground('religions', 'id', id);
    res.json({ deleted: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/health', (_req, res) => {
  const settings = getAppSettings();
  const syncState = getSyncState();
  res.json({
    status: 'live',
    runtime: 'local-sqlite',
    syncVersion: syncState.version,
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
});

app.get('/api/sync/version', (req, res) => {
  const state = getSyncState();
  const etag = `"bsm-v${state.version}"`;
  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', 'no-cache');
  if (req.headers['if-none-match'] === etag) {
    return res.status(304).end();
  }
  res.json({
    version: state.version,
    etag,
    lastTable: state.last_table,
    updatedAt: state.updated_at,
    runtime: 'local-sqlite',
  });
});

app.get('/api/settings', (_req, res) => {
  try {
    res.json(getAppSettings());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/settings', (req, res) => {
  try {
    const actor = req.authUser?.name || 'HR Admin';
    const beforeSettings = getAppSettings();
    const updated = updateAppSettings(req.body || {});
    runInTransaction(() => {
      recordTransaction({
        action_type: 'UPDATE',
        entity_type: 'settings',
        entity_id: null,
        actor,
        summary: 'Pengaturan aplikasi & default PKWT diperbarui',
        before_snapshot: { settings: beforeSettings },
        after_snapshot: { settings: updated },
      });
    }, 'app_settings');
    res.locals.obs?.dbOps.push({ op: 'UPDATE', table: 'app_settings' });
    recordAndBroadcast({
      event_type: 'settings_updated',
      entity_type: 'settings',
      entity_id: null,
      employee_name: updated.company_name,
      employee_nib: updated.company_short,
      actor,
      summary: 'Pengaturan aplikasi & default PKWT diperbarui',
      details: `Pihak 1: ${updated.pihak1_nama} · Kritis < ${updated.contract_critical_days} hr · Warning ≤ ${updated.contract_warning_days} hr`,
    });
    syncTableInBackground(db, 'app_settings', 'setting_key');
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/transactions', requireAuth, (req, res) => {
  try {
    const limit = Number(req.query.limit || 60);
    const entityType = String(req.query.entity_type || 'all');
    const items = listTransactions(limit, entityType);
    const storage = getStorageAndBackupStatus();
    res.json({ items, storage });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/transactions/:txId/rollback', requireAuth, (req, res) => {
  try {
    const txId = String(req.params.txId || '').trim();
    const actor = req.authUser?.name || 'HR Admin';
    const result = rollbackTransactionById(txId, actor);
    res.locals.obs?.dbOps.push({ op: 'ROLLBACK', txId, tables: result.affectedTables });
    for (const tbl of result.affectedTables) {
      syncTableInBackground(db, tbl, tbl === 'app_settings' ? 'setting_key' : 'id');
    }
    recordAndBroadcast({
      event_type: 'transaction_rollback',
      entity_type: result.entity_type,
      entity_id: result.entity_id,
      employee_name: result.tx_id,
      employee_nib: 'ROLLBACK',
      actor,
      summary: result.summary,
      details: `Transaksi ${result.tx_id} berhasil di-rollback`,
    });
    res.json({ rolledBack: true, ...result });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.post('/api/transactions/backup', requireAuth, (req, res) => {
  try {
    const force = req.body?.force !== false;
    const result = runTransactionBackup({ force, reason: 'manual' });
    res.locals.obs?.dbOps.push({ op: 'TX_BACKUP', filename: result.filename, count: result.archivedCount });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/transactions/backups/:filename', requireAuth, (req, res) => {
  try {
    const safeName = path.basename(String(req.params.filename || ''));
    if (!safeName || (!safeName.endsWith('.json.gz') && !safeName.endsWith('.json'))) {
      return res.status(400).json({ error: 'Nama file backup tidak valid.' });
    }
    const fullPath = path.join(getBackupDir(), safeName);
    if (!fs.existsSync(fullPath)) {
      return res.status(404).json({ error: 'File backup tidak ditemukan.' });
    }
    res.setHeader('Content-Type', safeName.endsWith('.gz') ? 'application/gzip' : 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.sendFile(fullPath);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/supabase/status', async (_req, res) => {
  try {
    const status = await getSupabaseStatus();
    res.json(status);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/supabase/sync', async (_req, res) => {
  try {
    const result = await syncAllToSupabase(db);
    recordAndBroadcast({
      event_type: 'supabase_synced',
      entity_type: 'system',
      entity_id: null,
      employee_name: 'Supabase Cloud',
      employee_nib: 'SYNC',
      summary: 'Sinkronisasi penuh database ke Supabase selesai',
      details: result.results.map((r) => `${r.table}: ${r.synced}`).join(' · '),
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/pkwt', (req, res) => {
  try {
    const q = String(req.query.search || '').trim().toLowerCase();
    const officeId = req.query.office_id ? Number(req.query.office_id) : null;
    const allEmps = getAllHydratedEmployees();
    const empMap = new Map(allEmps.map((e) => [e.id, e]));
    const rows = db.prepare('SELECT * FROM pkwt_contracts ORDER BY id DESC').all();

    let enriched = rows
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

    if (officeId) {
      enriched = enriched.filter((r) => r.office_id === officeId);
    }
    if (q) {
      enriched = enriched.filter(
        (r) =>
          r.nomor_surat.toLowerCase().includes(q) ||
          r.employee_nama.toLowerCase().includes(q) ||
          r.employee_nib.toLowerCase().includes(q) ||
          r.nama_area.toLowerCase().includes(q)
      );
    }

    res.json(enriched);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

function buildDashboardPayload(officeIdFilter, monthsRange, preloadedOffices = null, preloadedEmployees = null) {
  const offices = preloadedOffices || db.prepare('SELECT * FROM offices ORDER BY id ASC').all();
  const allEmployees = preloadedEmployees || getAllHydratedEmployees();

  const mapPoints = offices.map((o) => {
    const areaEmps = allEmployees.filter((e) => e.office_id === o.id);
    const aktif = areaEmps.filter((e) => e.status_karyawan === 'aktif');
    const keluar = areaEmps.filter((e) => e.status_karyawan === 'keluar');
    const merah = aktif.filter((e) => e.status_sisa_kontrak === 'merah').length;
    const kuning = aktif.filter((e) => e.status_sisa_kontrak === 'kuning').length;
    const hijau = aktif.filter((e) => e.status_sisa_kontrak === 'hijau').length;

    const minMp = Math.max(0, Number(o.min_manpower) || 0);
    const deficit = minMp > 0 ? Math.max(0, minMp - aktif.length) : 0;

    return {
      ...o,
      min_manpower: minMp,
      deficit_manpower: deficit,
      total_aktif: aktif.length,
      total_resign: keluar.length,
      kontrak_merah: merah,
      kontrak_kuning: kuning,
      kontrak_hijau: hijau,
      bsm_count: aktif.filter((e) => e.note === 'BSM').length,
      handover_count: aktif.filter((e) => e.note === 'Handover').length,
      severity: merah > 0 ? 'merah' : kuning > 0 ? 'kuning' : 'hijau',
    };
  });

  const understaffedAreas = mapPoints
    .filter((m) => (!officeIdFilter || m.id === officeIdFilter) && m.min_manpower > 0 && m.total_aktif < m.min_manpower)
    .sort((a, b) => b.deficit_manpower - a.deficit_manpower || a.nama_area.localeCompare(b.nama_area));

  const scoped = officeIdFilter
    ? allEmployees.filter((e) => e.office_id === officeIdFilter)
    : allEmployees;

  const activeList = scoped.filter((e) => e.status_karyawan === 'aktif');
  const resignedList = scoped.filter((e) => e.status_karyawan === 'keluar');

  const kontrakMerah = activeList.filter((e) => e.status_sisa_kontrak === 'merah');
  const kontrakKuning = activeList.filter((e) => e.status_sisa_kontrak === 'kuning');
  const kontrakHijau = activeList.filter((e) => e.status_sisa_kontrak === 'hijau');

  const jabatanMap = new Map();
  for (const emp of activeList) {
    jabatanMap.set(emp.jabatan, (jabatanMap.get(emp.jabatan) || 0) + 1);
  }
  const jabatanChart = [...jabatanMap.entries()]
    .map(([jabatan, total]) => ({ jabatan, total }))
    .sort((a, b) => b.total - a.total);

  const now = new Date();
  const monthLabels = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const buckets = [];
  for (let i = monthsRange - 1; i >= 0; i--) {
    const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    buckets.push({
      key,
      label: `${monthLabels[dt.getMonth()]} ${String(dt.getFullYear()).slice(-2)}`,
      join: 0,
      resign: 0,
    });
  }
  const bucketMap = new Map(buckets.map((b) => [b.key, b]));

  for (const emp of scoped) {
    if (emp.join_date) {
      const joinKey = emp.join_date.slice(0, 7);
      if (bucketMap.has(joinKey)) bucketMap.get(joinKey).join += 1;
    }
    if (emp.status_karyawan === 'keluar' && emp.tanggal_resign) {
      const resignKey = emp.tanggal_resign.slice(0, 7);
      if (bucketMap.has(resignKey)) bucketMap.get(resignKey).resign += 1;
    }
  }

  const exitCategoryMap = new Map();
  for (const r of resignedList) {
    const cat = r.kategori_keluar || 'Resign';
    exitCategoryMap.set(cat, (exitCategoryMap.get(cat) || 0) + 1);
  }

  const urgentContracts = [...kontrakMerah, ...kontrakKuning]
    .sort((a, b) => (a.sisa_kontrak_hari ?? 9999) - (b.sisa_kontrak_hari ?? 9999))
    .slice(0, 12);

  return {
    liveAt: new Date().toISOString(),
    filterOfficeId: officeIdFilter,
    kpi: {
      totalAktif: activeList.length,
      totalResign: resignedList.length,
      totalBsm: activeList.filter((e) => e.note === 'BSM').length,
      totalHandover: activeList.filter((e) => e.note === 'Handover').length,
      kontrakMerah: kontrakMerah.length,
      kontrakKuning: kontrakKuning.length,
      kontrakHijau: kontrakHijau.length,
      totalArea: offices.length,
      totalUnderstaffed: understaffedAreas.length,
      totalDeficitManpower: understaffedAreas.reduce((sum, m) => sum + m.deficit_manpower, 0),
    },
    mapPoints,
    understaffedAreas,
    jabatanChart,
    joinVsResignChart: buckets,
    exitCategories: [...exitCategoryMap.entries()].map(([kategori, total]) => ({ kategori, total })),
    urgentContracts,
    resignedPreview: resignedList.sort((a, b) => (b.tanggal_resign || '').localeCompare(a.tanggal_resign || '')),
  };
}

app.get('/api/bootstrap', (req, res) => {
  try {
    const officeIdFilter = req.query.office_id ? Number(req.query.office_id) : null;
    const monthsRange = Math.min(24, Math.max(3, Number(req.query.months || 12)));
    const state = getSyncState();
    const etag = `"bsm-v${state.version}-o${officeIdFilter || 0}-m${monthsRange}"`;
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'no-cache');
    if (req.headers['if-none-match'] === etag) {
      res.locals.obs?.dbOps.push({ op: 'CACHE_HIT_304', version: state.version });
      return res.status(304).end();
    }

    const rawOffices = db.prepare('SELECT * FROM offices ORDER BY id ASC').all();
    const allEmps = getAllHydratedEmployees();
    const offices = rawOffices.map((o) => {
      const emps = allEmps.filter((e) => e.office_id === o.id);
      return {
        ...o,
        total_aktif: emps.filter((e) => e.status_karyawan === 'aktif').length,
        total_resign: emps.filter((e) => e.status_karyawan === 'keluar').length,
      };
    });
    const empMap = new Map(allEmps.map((e) => [e.id, e]));
    const pkwtRows = db.prepare('SELECT * FROM pkwt_contracts ORDER BY id DESC').all();
    const pkwts = pkwtRows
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

    res.locals.obs?.dbOps.push({ op: 'BOOTSTRAP', version: state.version, employees: allEmps.length, offices: offices.length });
    res.json({
      syncVersion: state.version,
      etag,
      runtime: 'local-sqlite',
      offices,
      employees: allEmps,
      pkwts,
      dashboard: buildDashboardPayload(officeIdFilter, monthsRange, rawOffices, allEmps),
      activities: getRecentActivities(40),
      settings: getAppSettings(),
      positions: db.prepare('SELECT * FROM positions ORDER BY nama_jabatan ASC').all(),
      religions: db.prepare('SELECT * FROM religions ORDER BY id ASC').all(),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/dashboard', (req, res) => {
  try {
    const officeIdFilter = req.query.office_id ? Number(req.query.office_id) : null;
    const monthsRange = Math.min(24, Math.max(3, Number(req.query.months || 12)));
    res.json(buildDashboardPayload(officeIdFilter, monthsRange));
  } catch (err) {
    console.error('Dashboard error:', err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/offices', (_req, res) => {
  try {
    const offices = db.prepare('SELECT * FROM offices ORDER BY id ASC').all();
    const allEmps = getAllHydratedEmployees();
    const enriched = offices.map((o) => {
      const emps = allEmps.filter((e) => e.office_id === o.id);
      return {
        ...o,
        total_aktif: emps.filter((e) => e.status_karyawan === 'aktif').length,
        total_resign: emps.filter((e) => e.status_karyawan === 'keluar').length,
      };
    });
    res.json(enriched);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/offices', (req, res) => {
  try {
    const b = req.body;
    const required = ['kode_kantor', 'nama_area', 'nama_kantor', 'nama_jalan', 'nomor_jalan', 'desa', 'kecamatan', 'kab_kota', 'kode_pos', 'nama_pimpinan', 'no_telp_kacab'];
    for (const f of required) {
      if (!String(b[f] || '').trim()) {
        return res.status(400).json({ error: `Field "${f}" wajib diisi.` });
      }
    }
    const actor = req.authUser?.name || 'HR Admin';
    const settings = getAppSettings();
    const created = runInTransaction(() => {
      const stmt = db.prepare(`
        INSERT INTO offices (
          kode_kantor, nama_area, nama_kantor, nama_user, alamat_user, nama_jalan, nomor_jalan,
          desa, kecamatan, kab_kota, kode_pos, nama_pimpinan, no_telp_kacab,
          latitude, longitude, min_manpower
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const result = stmt.run(
        String(b.kode_kantor).trim().toUpperCase(),
        String(b.nama_area).trim(),
        String(b.nama_kantor).trim(),
        String(b.nama_user || settings.default_user_name).trim(),
        String(b.alamat_user || settings.default_user_address).trim(),
        String(b.nama_jalan).trim(),
        String(b.nomor_jalan).trim(),
        String(b.desa).trim(),
        String(b.kecamatan).trim(),
        String(b.kab_kota).trim(),
        String(b.kode_pos).trim(),
        String(b.nama_pimpinan).trim(),
        String(b.no_telp_kacab).trim(),
        Number(b.latitude ?? -6.9667),
        Number(b.longitude ?? 110.4167),
        Math.max(0, Math.round(Number(b.min_manpower) || 0))
      );
      const row = db.prepare('SELECT * FROM offices WHERE id = ?').get(result.lastInsertRowid);
      recordTransaction({
        action_type: 'INSERT',
        entity_type: 'office',
        entity_id: row.id,
        actor,
        summary: `Tambah kantor: ${row.nama_area} (${row.kode_kantor})`,
        before_snapshot: null,
        after_snapshot: { office: row },
      });
      return row;
    }, 'offices');
    res.locals.obs?.dbOps.push({ op: 'INSERT', table: 'offices', id: created.id });
    recordAndBroadcast({
      event_type: 'office_created',
      entity_type: 'office',
      entity_id: created.id,
      employee_name: created.nama_area,
      employee_nib: created.kode_kantor,
      actor,
      summary: `Kantor area baru ditambahkan: ${created.nama_area} (${created.kode_kantor})`,
      details: `${created.nama_kantor} · Kacab: ${created.nama_pimpinan}`,
    });
    syncTableInBackground(db, 'offices', 'id');
    res.status(201).json(created);
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Kode Kantor atau Nama Area sudah terdaftar.' });
    }
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/offices/min-manpower', (req, res) => {
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (items.length === 0) {
      return res.status(400).json({ error: 'Daftar target minimal manpower kosong.' });
    }
    const stmt = db.prepare("UPDATE offices SET min_manpower = ?, updated_at = datetime('now') WHERE id = ?");
    let updatedCount = 0;
    runInTransaction(() => {
      for (const it of items) {
        const id = Number(it.id);
        const minMp = Math.max(0, Math.round(Number(it.min_manpower) || 0));
        if (id > 0) {
          const info = stmt.run(minMp, id);
          updatedCount += info.changes;
        }
      }
    });
    recordAndBroadcast({
      event_type: 'office_updated',
      entity_type: 'office',
      entity_id: null,
      employee_name: 'Target Minimal Manpower',
      employee_nib: 'MANPOWER',
      summary: `Target minimal manpower diperbarui untuk ${updatedCount} area/cabang`,
    });
    syncTableInBackground(db, 'offices', 'id');
    res.json({ updated: updatedCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/offices/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const b = req.body;
    const actor = req.authUser?.name || 'HR Admin';
    const settings = getAppSettings();
    const updatedOffice = runInTransaction(() => {
      const before = db.prepare('SELECT * FROM offices WHERE id = ?').get(id);
      if (!before) return null;
      db.prepare(`
        UPDATE offices SET
          kode_kantor = ?, nama_area = ?, nama_kantor = ?, nama_user = ?, alamat_user = ?,
          nama_jalan = ?, nomor_jalan = ?, desa = ?, kecamatan = ?, kab_kota = ?, kode_pos = ?,
          nama_pimpinan = ?, no_telp_kacab = ?, latitude = ?, longitude = ?, min_manpower = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(
        String(b.kode_kantor).trim().toUpperCase(),
        String(b.nama_area).trim(),
        String(b.nama_kantor).trim(),
        String(b.nama_user || settings.default_user_name).trim(),
        String(b.alamat_user || settings.default_user_address).trim(),
        String(b.nama_jalan).trim(),
        String(b.nomor_jalan).trim(),
        String(b.desa).trim(),
        String(b.kecamatan).trim(),
        String(b.kab_kota).trim(),
        String(b.kode_pos).trim(),
        String(b.nama_pimpinan).trim(),
        String(b.no_telp_kacab).trim(),
        Number(b.latitude ?? -6.9667),
        Number(b.longitude ?? 110.4167),
        Math.max(0, Math.round(Number(b.min_manpower) || 0)),
        id
      );
      const after = db.prepare('SELECT * FROM offices WHERE id = ?').get(id);
      recordTransaction({
        action_type: 'UPDATE',
        entity_type: 'office',
        entity_id: id,
        actor,
        summary: `Ubah kantor: ${after.nama_area} (${after.kode_kantor})`,
        before_snapshot: { office: before },
        after_snapshot: { office: after },
      });
      return after;
    }, 'offices');
    if (!updatedOffice) return res.status(404).json({ error: 'Data kantor tidak ditemukan.' });
    res.locals.obs?.dbOps.push({ op: 'UPDATE', table: 'offices', id });
    recordAndBroadcast({
      event_type: 'office_updated',
      entity_type: 'office',
      entity_id: id,
      employee_name: updatedOffice.nama_area,
      employee_nib: updatedOffice.kode_kantor,
      actor,
      summary: `Data kantor diperbarui: ${updatedOffice.nama_area}`,
      details: `Pimpinan: ${updatedOffice.nama_pimpinan}`,
    });
    syncTableInBackground(db, 'offices', 'id');
    res.json(updatedOffice);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/offices/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const used = db.prepare('SELECT COUNT(*) AS cnt FROM employees WHERE office_id = ?').get(id);
    if (used && used.cnt > 0) {
      return res.status(400).json({ error: `Tidak dapat menghapus kantor: masih ada ${used.cnt} karyawan terdaftar di area ini.` });
    }
    const actor = req.authUser?.name || 'HR Admin';
    const targetOffice = runInTransaction(() => {
      const before = db.prepare('SELECT * FROM offices WHERE id = ?').get(id);
      if (!before) return null;
      db.prepare('DELETE FROM offices WHERE id = ?').run(id);
      recordTransaction({
        action_type: 'DELETE',
        entity_type: 'office',
        entity_id: id,
        actor,
        summary: `Hapus kantor: ${before.nama_area} (${before.kode_kantor})`,
        before_snapshot: { office: before },
        after_snapshot: null,
      });
      return before;
    }, 'offices');
    res.locals.obs?.dbOps.push({ op: 'DELETE', table: 'offices', id });
    deleteFromSupabaseInBackground('offices', 'id', id);
    if (targetOffice) {
      recordAndBroadcast({
        event_type: 'office_deleted',
        entity_type: 'office',
        entity_id: id,
        employee_name: targetOffice.nama_area,
        employee_nib: targetOffice.kode_kantor,
        actor,
        summary: `Kantor dihapus: ${targetOffice.nama_area} (${targetOffice.kode_kantor})`,
      });
    }
    res.json({ deleted: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/employees', (req, res) => {
  try {
    const { status, office_id, contract_status, note, search } = req.query;
    let list = getAllHydratedEmployees();

    if (status && status !== 'all') {
      list = list.filter((e) => e.status_karyawan === status);
    }
    if (office_id) {
      list = list.filter((e) => e.office_id === Number(office_id));
    }
    if (contract_status && contract_status !== 'all') {
      list = list.filter((e) => e.status_sisa_kontrak === contract_status);
    }
    if (note && note !== 'all') {
      list = list.filter((e) => e.note === note);
    }
    if (search && String(search).trim()) {
      const q = String(search).toLowerCase().trim();
      list = list.filter(
        (e) =>
          e.nama_karyawan.toLowerCase().includes(q) ||
          e.nib.toLowerCase().includes(q) ||
          e.no_ktp.toLowerCase().includes(q) ||
          e.jabatan.toLowerCase().includes(q) ||
          e.nama_area.toLowerCase().includes(q) ||
          e.no_hp.toLowerCase().includes(q)
      );
    }

    if (status === 'keluar') {
      list.sort((a, b) => (b.tanggal_resign || '').localeCompare(a.tanggal_resign || ''));
    } else {
      list.sort((a, b) => (a.sisa_kontrak_hari ?? 99999) - (b.sisa_kontrak_hari ?? 99999));
    }

    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/employees/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const emp = db.prepare('SELECT * FROM employees WHERE id = ?').get(id);
    if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan.' });
    syncTableInBackground(db, 'resignations', 'employee_id');
    syncTableInBackground(db, 'resignation_history', 'id');

    const office = db.prepare('SELECT * FROM offices WHERE id = ?').get(emp.office_id);
    const pkwts = db.prepare('SELECT * FROM pkwt_contracts WHERE employee_id = ? ORDER BY pkwt_ke ASC').all(id);
    const resign = db.prepare('SELECT * FROM resignations WHERE employee_id = ?').get(id);
    const history = db.prepare('SELECT * FROM resignation_history WHERE employee_id = ? ORDER BY id DESC').all(id);
    res.json(hydrateEmployeeRow(emp, pkwts, office, resign, history));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/employees', (req, res) => {
  try {
    const b = req.body;
    const office = db.prepare('SELECT * FROM offices WHERE id = ?').get(Number(b.office_id));
    if (!office) return res.status(400).json({ error: 'Area / Kantor tidak valid.' });

    const required = ['nama_karyawan', 'jabatan', 'nib', 'no_ktp', 'tempat_lahir', 'tanggal_lahir', 'alamat', 'no_hp', 'pkwt1_tanggal_mulai', 'pkwt1_durasi_bulan'];
    for (const f of required) {
      if (!String(b[f] || '').trim()) {
        return res.status(400).json({ error: `Field "${f}" wajib diisi.` });
      }
    }

    const cleanKtp = String(b.no_ktp).trim();
    const cleanNib = String(b.nib).trim();
    if (!/^\d+$/.test(cleanKtp)) {
      return res.status(400).json({ error: 'No. KTP (NIK) wajib berisi angka saja.' });
    }
    if (!/^\d+([.-]\d+)*$/.test(cleanNib)) {
      return res.status(400).json({ error: 'NIB / NIK Kerja wajib berupa angka (diperbolehkan tanda titik pemisah, contoh: 20260401.0802).' });
    }

    const activeDupKtp = db
      .prepare("SELECT id, nama_karyawan FROM employees WHERE no_ktp = ? AND status_karyawan = 'aktif'")
      .get(cleanKtp);
    if (activeDupKtp) {
      return res.status(409).json({ error: `No. KTP sudah terdaftar pada karyawan aktif (${activeDupKtp.nama_karyawan}).` });
    }

    const settings = getAppSettings();
    const actor = req.authUser?.name || 'HR Admin';
    const durasi = Math.max(1, Number(b.pkwt1_durasi_bulan || 6));
    const tglMulai = String(b.pkwt1_tanggal_mulai).trim();
    const tglSelesai = b.pkwt1_tanggal_selesai ? String(b.pkwt1_tanggal_selesai).trim() : addMonthsISO(tglMulai, durasi);
    const upahPokok = Number(b.pkwt1_upah_pokok ?? settings.default_upah_pokok);
    const uangMakan = Number(b.pkwt1_uang_makan ?? settings.default_uang_makan);

    const { created, pkwts } = runInTransaction(() => {
      const insertEmp = db.prepare(`
        INSERT INTO employees (
          office_id, nama_karyawan, jabatan, nib, no_ktp, tempat_lahir, tanggal_lahir,
          alamat, no_hp, jenis_kelamin, agama, status_pernikahan, bank, no_rekening,
          rekening_pribadi, note, no_kpk_bpjstk, no_jkn_bpjs_kes, status_karyawan
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'aktif')
      `);

      const empRes = insertEmp.run(
        Number(b.office_id),
        String(b.nama_karyawan).trim(),
        String(b.jabatan).trim(),
        String(b.nib).trim().toUpperCase(),
        String(b.no_ktp).trim(),
        String(b.tempat_lahir).trim(),
        String(b.tanggal_lahir).trim(),
        String(b.alamat).trim(),
        String(b.no_hp).trim(),
        b.jenis_kelamin || 'Laki-laki',
        b.agama || 'Islam',
        b.status_pernikahan || 'Belum Menikah',
        String(b.bank || '').trim(),
        String(b.no_rekening || '').trim(),
        String(b.rekening_pribadi || '').trim(),
        b.note === 'Handover' ? 'Handover' : 'BSM',
        String(b.no_kpk_bpjstk || '').trim(),
        String(b.no_jkn_bpjs_kes || '').trim()
      );

      const empId = Number(empRes.lastInsertRowid);
      const countPkwt = db.prepare('SELECT COUNT(*) AS cnt FROM pkwt_contracts').get().cnt + 1;
      const nomorSurat = String(b.pkwt1_nomor_surat || '').trim() || generateNomorSurat(office.kab_kota || office.kode_kantor, 1, tglMulai, countPkwt);

      db.prepare(`
        INSERT INTO pkwt_contracts (employee_id, pkwt_ke, nomor_surat, tanggal_mulai, durasi_bulan, tanggal_selesai, upah_pokok, uang_makan, keterangan)
        VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?)
      `).run(empId, nomorSurat, tglMulai, durasi, tglSelesai, upahPokok, uangMakan, String(b.pkwt1_keterangan || 'Kontrak Awal PKWT 1').trim());

      const empRow = db.prepare('SELECT * FROM employees WHERE id = ?').get(empId);
      const pkwtRows = db.prepare('SELECT * FROM pkwt_contracts WHERE employee_id = ? ORDER BY pkwt_ke ASC').all(empId);
      recordTransaction({
        action_type: 'INSERT',
        entity_type: 'employee',
        entity_id: empId,
        actor,
        summary: `Tambah karyawan: ${empRow.nama_karyawan} (${empRow.nib})`,
        before_snapshot: null,
        after_snapshot: { employee: empRow, pkwts: pkwtRows },
      });
      return { created: empRow, pkwts: pkwtRows };
    }, 'employees');

    res.locals.obs?.dbOps.push({ op: 'INSERT', table: 'employees+pkwt', id: created.id });
    recordAndBroadcast({
      event_type: 'employee_created',
      entity_type: 'employee',
      entity_id: created.id,
      employee_name: created.nama_karyawan,
      employee_nib: created.nib,
      actor,
      summary: `Karyawan baru ditambahkan: ${created.nama_karyawan}`,
      details: `${created.jabatan} · ${office.nama_area} · PKWT 1 (${durasi} bln)`,
    });
    syncTableInBackground(db, 'employees', 'id');
    syncTableInBackground(db, 'pkwt_contracts', 'id');
    res.status(201).json(hydrateEmployeeRow(created, pkwts, office, null, []));
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'NIB atau No. KTP sudah terdaftar pada karyawan lain.' });
    }
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/employees/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const b = req.body;
    const before = db.prepare('SELECT * FROM employees WHERE id = ?').get(id);
    if (!before) return res.status(404).json({ error: 'Karyawan tidak ditemukan.' });

    const cleanKtp = String(b.no_ktp || '').trim();
    const cleanNib = String(b.nib || '').trim();
    if (!/^\d+$/.test(cleanKtp)) {
      return res.status(400).json({ error: 'No. KTP (NIK) wajib berisi angka saja.' });
    }
    if (!/^\d+([.-]\d+)*$/.test(cleanNib)) {
      return res.status(400).json({ error: 'NIB / NIK Kerja wajib berupa angka (diperbolehkan tanda titik pemisah, contoh: 20260401.0802).' });
    }
    const actor = req.authUser?.name || 'HR Admin';
    const emp = runInTransaction(() => {
      db.prepare(`
        UPDATE employees SET
          office_id = ?, nama_karyawan = ?, jabatan = ?, nib = ?, no_ktp = ?,
          tempat_lahir = ?, tanggal_lahir = ?, alamat = ?, no_hp = ?, jenis_kelamin = ?,
          agama = ?, status_pernikahan = ?, bank = ?, no_rekening = ?, rekening_pribadi = ?,
          note = ?, no_kpk_bpjstk = ?, no_jkn_bpjs_kes = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(
        Number(b.office_id),
        String(b.nama_karyawan).trim(),
        String(b.jabatan).trim(),
        String(b.nib).trim().toUpperCase(),
        String(b.no_ktp).trim(),
        String(b.tempat_lahir).trim(),
        String(b.tanggal_lahir).trim(),
        String(b.alamat).trim(),
        String(b.no_hp).trim(),
        b.jenis_kelamin || 'Laki-laki',
        b.agama || 'Islam',
        b.status_pernikahan || 'Belum Menikah',
        String(b.bank || '').trim(),
        String(b.no_rekening || '').trim(),
        String(b.rekening_pribadi || '').trim(),
        b.note === 'Handover' ? 'Handover' : 'BSM',
        String(b.no_kpk_bpjstk || '').trim(),
        String(b.no_jkn_bpjs_kes || '').trim(),
        id
      );
      const after = db.prepare('SELECT * FROM employees WHERE id = ?').get(id);
      recordTransaction({
        action_type: 'UPDATE',
        entity_type: 'employee',
        entity_id: id,
        actor,
        summary: `Ubah data karyawan: ${after.nama_karyawan} (${after.nib})`,
        before_snapshot: { employee: before },
        after_snapshot: { employee: after },
      });
      return after;
    }, 'employees');
    if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan.' });
    res.locals.obs?.dbOps.push({ op: 'UPDATE', table: 'employees', id });
    syncTableInBackground(db, 'resignations', 'employee_id');
    syncTableInBackground(db, 'resignation_history', 'id');

    const office = db.prepare('SELECT * FROM offices WHERE id = ?').get(emp.office_id);
    const pkwts = db.prepare('SELECT * FROM pkwt_contracts WHERE employee_id = ? ORDER BY pkwt_ke ASC').all(id);
    const resign = db.prepare('SELECT * FROM resignations WHERE employee_id = ?').get(id);
    const history = db.prepare('SELECT * FROM resignation_history WHERE employee_id = ? ORDER BY id DESC').all(id);

    const changes = [];
    if (before.office_id !== emp.office_id) changes.push(`Area → ${office?.nama_area || emp.office_id}`);
    if (before.jabatan !== emp.jabatan) changes.push(`Jabatan → ${emp.jabatan}`);
    if (before.nama_karyawan !== emp.nama_karyawan) changes.push(`Nama → ${emp.nama_karyawan}`);

    recordAndBroadcast({
      event_type: 'employee_updated',
      entity_type: 'employee',
      entity_id: id,
      employee_name: emp.nama_karyawan,
      employee_nib: emp.nib,
      summary: `Data karyawan diperbarui: ${emp.nama_karyawan}`,
      details: changes.length > 0 ? changes.join(' · ') : `${emp.jabatan} · ${office?.nama_area || ''}`,
    });
    syncTableInBackground(db, 'employees', 'id');
    res.json(hydrateEmployeeRow(emp, pkwts, office, resign, history));
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'NIB atau No. KTP sudah digunakan karyawan lain.' });
    }
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/employees/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const actor = req.authUser?.name || 'HR Admin';
    const snapshot = runInTransaction(() => {
      const emp = db.prepare('SELECT * FROM employees WHERE id = ?').get(id);
      if (!emp) return null;
      const pkwts = db.prepare('SELECT * FROM pkwt_contracts WHERE employee_id = ? ORDER BY pkwt_ke ASC').all(id);
      const resignation = db.prepare('SELECT * FROM resignations WHERE employee_id = ?').get(id) || null;
      const resignation_history = db.prepare('SELECT * FROM resignation_history WHERE employee_id = ? ORDER BY id ASC').all(id);

      db.prepare('DELETE FROM employees WHERE id = ?').run(id);
      const txId = recordTransaction({
        action_type: 'DELETE',
        entity_type: 'employee',
        entity_id: id,
        actor,
        summary: `Hapus karyawan: ${emp.nama_karyawan} (${emp.nib})`,
        before_snapshot: { employee: emp, pkwts, resignation, resignation_history },
        after_snapshot: null,
      });
      return { emp, txId };
    }, 'employees');

    if (!snapshot) return res.status(404).json({ error: 'Karyawan tidak ditemukan.' });
    res.locals.obs?.dbOps.push({ op: 'DELETE', table: 'employees', id, txId: snapshot.txId });
    deleteFromSupabaseInBackground('employees', 'id', id);
    recordAndBroadcast({
      event_type: 'employee_deleted',
      entity_type: 'employee',
      entity_id: id,
      employee_name: snapshot.emp.nama_karyawan,
      employee_nib: snapshot.emp.nib,
      actor,
      summary: `Data karyawan dihapus permanen: ${snapshot.emp.nama_karyawan}`,
      details: `${snapshot.emp.nib} · ${snapshot.emp.jabatan} · Undo TX: ${snapshot.txId}`,
    });
    res.json({ deleted: true, tx_id: snapshot.txId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/employees/:id/pkwt', (req, res) => {
  try {
    const employeeId = Number(req.params.id);
    const emp = db.prepare('SELECT * FROM employees WHERE id = ?').get(employeeId);
    if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan.' });
    syncTableInBackground(db, 'resignations', 'employee_id');
    syncTableInBackground(db, 'resignation_history', 'id');

    const office = db.prepare('SELECT * FROM offices WHERE id = ?').get(emp.office_id);

    const last = db.prepare('SELECT MAX(pkwt_ke) AS max_ke FROM pkwt_contracts WHERE employee_id = ?').get(employeeId);
    const nextKe = (last?.max_ke || 0) + 1;

    const { tanggal_mulai, durasi_bulan, tanggal_selesai, nomor_surat, upah_pokok, uang_makan, keterangan } = req.body;
    if (!tanggal_mulai || !durasi_bulan) {
      return res.status(400).json({ error: 'Tanggal mulai dan durasi bulan wajib diisi.' });
    }
    if (!String(nomor_surat || '').trim()) {
      return res.status(400).json({ error: 'Nomor Surat PKWT wajib diisi sebelum memperpanjang kontrak.' });
    }

    const settings = getAppSettings();
    const durasi = Math.max(1, Number(durasi_bulan));
    const endIso = tanggal_selesai ? String(tanggal_selesai).trim() : addMonthsISO(String(tanggal_mulai).trim(), durasi);
    const noSurat = String(nomor_surat).trim();
    const upahVal = Number(upah_pokok ?? settings.default_upah_pokok);
    const makanVal = Number(uang_makan ?? settings.default_uang_makan);

    const actor = req.authUser?.name || 'HR Admin';
    const createdPkwt = runInTransaction(() => {
      const ins = db.prepare(`
        INSERT INTO pkwt_contracts (employee_id, pkwt_ke, nomor_surat, tanggal_mulai, durasi_bulan, tanggal_selesai, upah_pokok, uang_makan, keterangan)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        employeeId,
        nextKe,
        noSurat,
        String(tanggal_mulai).trim(),
        durasi,
        endIso,
        upahVal,
        makanVal,
        String(keterangan || `Perpanjangan PKWT ${nextKe}`).trim()
      );
      const row = db.prepare('SELECT * FROM pkwt_contracts WHERE id = ?').get(ins.lastInsertRowid);
      recordTransaction({
        action_type: 'INSERT',
        entity_type: 'pkwt',
        entity_id: row.id,
        actor,
        summary: `Tambah PKWT ${nextKe}: ${emp.nama_karyawan} (${noSurat})`,
        before_snapshot: null,
        after_snapshot: { pkwt: row },
      });
      return row;
    }, 'pkwt_contracts');
    res.locals.obs?.dbOps.push({ op: 'INSERT', table: 'pkwt_contracts', id: createdPkwt.id });
    const pkwts = db.prepare('SELECT * FROM pkwt_contracts WHERE employee_id = ? ORDER BY pkwt_ke ASC').all(employeeId);
    const resign = db.prepare('SELECT * FROM resignations WHERE employee_id = ?').get(employeeId);
    const history = db.prepare('SELECT * FROM resignation_history WHERE employee_id = ? ORDER BY id DESC').all(employeeId);

    recordAndBroadcast({
      event_type: 'pkwt_extended',
      entity_type: 'pkwt',
      entity_id: createdPkwt.id,
      employee_name: emp.nama_karyawan,
      employee_nib: emp.nib,
      summary: `Perpanjangan PKWT ${nextKe}: ${emp.nama_karyawan}`,
      details: `No. ${noSurat} · ${tanggal_mulai} s.d. ${endIso} (${durasi} bln)`,
    });
    syncTableInBackground(db, 'pkwt_contracts', 'id');

    res.status(201).json({
      pkwt: createdPkwt,
      employee: hydrateEmployeeRow(emp, pkwts, office, resign, history),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/pkwt/:pkwtId', (req, res) => {
  try {
    const pkwtId = Number(req.params.pkwtId);
    const { nomor_surat, tanggal_mulai, durasi_bulan, tanggal_selesai, upah_pokok, uang_makan, keterangan } = req.body;
    const durasi = Math.max(1, Number(durasi_bulan));
    const endIso = tanggal_selesai || addMonthsISO(tanggal_mulai, durasi);
    const actor = req.authUser?.name || 'HR Admin';
    const updatedPkwt = runInTransaction(() => {
      const before = db.prepare('SELECT * FROM pkwt_contracts WHERE id = ?').get(pkwtId);
      if (!before) return null;
      db.prepare(`
        UPDATE pkwt_contracts SET nomor_surat = ?, tanggal_mulai = ?, durasi_bulan = ?, tanggal_selesai = ?, upah_pokok = ?, uang_makan = ?, keterangan = ?
        WHERE id = ?
      `).run(
        nomor_surat,
        tanggal_mulai,
        durasi,
        endIso,
        Number(upah_pokok ?? 2386305),
        Number(uang_makan ?? 20000),
        keterangan || '',
        pkwtId
      );
      const after = db.prepare('SELECT * FROM pkwt_contracts WHERE id = ?').get(pkwtId);
      recordTransaction({
        action_type: 'UPDATE',
        entity_type: 'pkwt',
        entity_id: pkwtId,
        actor,
        summary: `Ubah PKWT ${after.pkwt_ke}: ${after.nomor_surat}`,
        before_snapshot: { pkwt: before },
        after_snapshot: { pkwt: after },
      });
      return after;
    }, 'pkwt_contracts');
    if (!updatedPkwt) return res.status(404).json({ error: 'Data PKWT tidak ditemukan.' });
    res.locals.obs?.dbOps.push({ op: 'UPDATE', table: 'pkwt_contracts', id: pkwtId });
    const emp = db.prepare('SELECT * FROM employees WHERE id = ?').get(updatedPkwt.employee_id);
    recordAndBroadcast({
      event_type: 'pkwt_updated',
      entity_type: 'pkwt',
      entity_id: pkwtId,
      employee_name: emp?.nama_karyawan || '',
      employee_nib: emp?.nib || '',
      actor,
      summary: `Kontrak PKWT ${updatedPkwt.pkwt_ke} diperbarui: ${emp?.nama_karyawan || ''}`,
      details: `${updatedPkwt.nomor_surat} · ${updatedPkwt.tanggal_mulai} s.d. ${updatedPkwt.tanggal_selesai}`,
    });
    syncTableInBackground(db, 'pkwt_contracts', 'id');
    res.json(updatedPkwt);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/pkwt/:pkwtId', (req, res) => {
  try {
    const pkwtId = Number(req.params.pkwtId);
    const actor = req.authUser?.name || 'HR Admin';
    const result = runInTransaction(() => {
      const target = db.prepare('SELECT * FROM pkwt_contracts WHERE id = ?').get(pkwtId);
      if (!target) return { notFound: true };
      if (target.pkwt_ke === 1) return { forbidden: true };
      const emp = db.prepare('SELECT * FROM employees WHERE id = ?').get(target.employee_id);
      db.prepare('DELETE FROM pkwt_contracts WHERE id = ?').run(pkwtId);
      const txId = recordTransaction({
        action_type: 'DELETE',
        entity_type: 'pkwt',
        entity_id: pkwtId,
        actor,
        summary: `Hapus PKWT ${target.pkwt_ke}: ${emp?.nama_karyawan || ''} (${target.nomor_surat})`,
        before_snapshot: { pkwt: target },
        after_snapshot: null,
      });
      return { target, emp, txId };
    }, 'pkwt_contracts');
    if (result.notFound) return res.status(404).json({ error: 'PKWT tidak ditemukan.' });
    if (result.forbidden) return res.status(400).json({ error: 'PKWT 1 tidak dapat dihapus karena menjadi sumber Join Date karyawan.' });
    res.locals.obs?.dbOps.push({ op: 'DELETE', table: 'pkwt_contracts', id: pkwtId, txId: result.txId });
    deleteFromSupabaseInBackground('pkwt_contracts', 'id', pkwtId);
    recordAndBroadcast({
      event_type: 'pkwt_deleted',
      entity_type: 'pkwt',
      entity_id: pkwtId,
      employee_name: result.emp?.nama_karyawan || '',
      employee_nib: result.emp?.nib || '',
      actor,
      summary: `Riwayat PKWT ${result.target.pkwt_ke} dihapus: ${result.emp?.nama_karyawan || ''}`,
      details: `${result.target.nomor_surat} · Undo TX: ${result.txId}`,
    });
    res.json({ deleted: true, tx_id: result.txId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/employees/resign', (req, res) => {
  try {
    const { employee_ids, kategori_keluar, tanggal_resign, alasan, keterangan_tambahan, diproses_oleh } = req.body;
    if (!Array.isArray(employee_ids) || employee_ids.length === 0) {
      return res.status(400).json({ error: 'Pilih minimal 1 karyawan untuk diproses keluar.' });
    }
    if (!tanggal_resign) {
      return res.status(400).json({ error: 'Tanggal resign / keluar wajib diisi.' });
    }
    const validCategories = ['Resign', 'Mengundurkan Diri', 'Dikeluarkan', 'Habis Kontrak', 'Berhenti Sebelum Habis Kontrak'];
    const kategori = validCategories.includes(kategori_keluar) ? kategori_keluar : 'Resign';
    const actor = String(diproses_oleh || 'HR Admin').trim();
    const tgl = String(tanggal_resign).trim();
    const alasanStr = String(alasan || '').trim();
    const ketStr = String(keterangan_tambahan || '').trim();

    const processedEmps = runInTransaction(() => {
      const updateEmp = db.prepare(`UPDATE employees SET status_karyawan = 'keluar', updated_at = datetime('now') WHERE id = ?`);
      const upsertResign = db.prepare(`
        INSERT INTO resignations (employee_id, kategori_keluar, tanggal_resign, alasan, keterangan_tambahan, diproses_oleh)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(employee_id) DO UPDATE SET
          kategori_keluar = excluded.kategori_keluar,
          tanggal_resign = excluded.tanggal_resign,
          alasan = excluded.alasan,
          keterangan_tambahan = excluded.keterangan_tambahan,
          diproses_oleh = excluded.diproses_oleh
      `);
      const insertHist = db.prepare(`
        INSERT INTO resignation_history (employee_id, kategori_keluar, tanggal_resign, alasan, keterangan_tambahan, status_riwayat, diproses_oleh)
        VALUES (?, ?, ?, ?, ?, 'aktif_keluar', ?)
      `);

      const list = [];
      const beforeItems = [];
      for (const rawId of employee_ids) {
        const id = Number(rawId);
        const emp = db.prepare('SELECT * FROM employees WHERE id = ?').get(id);
        if (!emp) continue;
        const prevResign = db.prepare('SELECT * FROM resignations WHERE employee_id = ?').get(id) || null;
        beforeItems.push({ employee: emp, resignation: prevResign });
        updateEmp.run(id);
        upsertResign.run(id, kategori, tgl, alasanStr, ketStr, actor);
        insertHist.run(id, kategori, tgl, alasanStr, ketStr, actor);
        list.push(emp);
      }
      if (beforeItems.length > 0) {
        recordTransaction({
          action_type: 'RESIGN',
          entity_type: 'resignation',
          entity_id: beforeItems[0].employee.id,
          actor,
          summary: `Proses keluar (${kategori}) untuk ${beforeItems.length} karyawan`,
          before_snapshot: { items: beforeItems },
          after_snapshot: { kategori_keluar: kategori, tanggal_resign: tgl },
        });
      }
      return list;
    }, 'resignations');

    for (const emp of processedEmps) {
      recordAndBroadcast({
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

    syncTableInBackground(db, 'employees', 'id');
    syncTableInBackground(db, 'resignations', 'employee_id');
    syncTableInBackground(db, 'resignation_history', 'id');

    res.json({ processed: processedEmps.length, kategori_keluar: kategori, tanggal_resign: tgl });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/resignations/:employeeId', (req, res) => {
  try {
    const employeeId = Number(req.params.employeeId);
    const emp = db.prepare('SELECT * FROM employees WHERE id = ?').get(employeeId);
    if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan.' });

    const { kategori_keluar, tanggal_resign, alasan, keterangan_tambahan, diproses_oleh } = req.body;
    if (!tanggal_resign) {
      return res.status(400).json({ error: 'Tanggal keluar wajib diisi.' });
    }
    const validCategories = ['Resign', 'Mengundurkan Diri', 'Dikeluarkan', 'Habis Kontrak', 'Berhenti Sebelum Habis Kontrak'];
    const kategori = validCategories.includes(kategori_keluar) ? kategori_keluar : 'Resign';
    const tgl = String(tanggal_resign).trim();
    const alasanStr = String(alasan || '').trim();
    const ketStr = String(keterangan_tambahan || '').trim();
    const actor = String(diproses_oleh || 'HR Admin').trim();

    runInTransaction(() => {
      const existing = db.prepare('SELECT * FROM resignations WHERE employee_id = ?').get(employeeId);
      if (!existing) {
        throw new Error('Data keluar karyawan tidak ditemukan.');
      }
      db.prepare(`
        UPDATE resignations
        SET kategori_keluar = ?, tanggal_resign = ?, alasan = ?, keterangan_tambahan = ?, diproses_oleh = ?
        WHERE employee_id = ?
      `).run(kategori, tgl, alasanStr, ketStr, actor, employeeId);

      const afterResign = db.prepare('SELECT * FROM resignations WHERE employee_id = ?').get(employeeId);
      recordTransaction({
        action_type: 'UPDATE',
        entity_type: 'resignation',
        entity_id: employeeId,
        actor,
        summary: `Ubah data keluar: ${emp.nama_karyawan} (${kategori})`,
        before_snapshot: { items: [{ employee: emp, resignation: existing }] },
        after_snapshot: { items: [{ employee: emp, resignation: afterResign }] },
      });

      const latestHist = db
        .prepare("SELECT id FROM resignation_history WHERE employee_id = ? AND status_riwayat = 'aktif_keluar' ORDER BY id DESC LIMIT 1")
        .get(employeeId);
      if (latestHist) {
        db.prepare(`
          UPDATE resignation_history
          SET kategori_keluar = ?, tanggal_resign = ?, alasan = ?, keterangan_tambahan = ?, diproses_oleh = ?
          WHERE id = ?
        `).run(kategori, tgl, alasanStr, ketStr, actor, latestHist.id);
      }
    }, 'resignations');

    recordAndBroadcast({
      event_type: 'resign_updated',
      entity_type: 'resignation',
      entity_id: employeeId,
      employee_name: emp.nama_karyawan,
      employee_nib: emp.nib,
      actor,
      summary: `Data karyawan keluar diperbarui: ${emp.nama_karyawan}`,
      details: `${kategori} · Tgl ${tgl}${alasanStr ? ` · ${alasanStr}` : ''}`,
    });

    syncTableInBackground(db, 'resignations', 'employee_id');
    syncTableInBackground(db, 'resignation_history', 'id');

    const office = db.prepare('SELECT * FROM offices WHERE id = ?').get(emp.office_id);
    const pkwts = db.prepare('SELECT * FROM pkwt_contracts WHERE employee_id = ? ORDER BY pkwt_ke ASC').all(employeeId);
    const resign = db.prepare('SELECT * FROM resignations WHERE employee_id = ?').get(employeeId);
    const history = db.prepare('SELECT * FROM resignation_history WHERE employee_id = ? ORDER BY id DESC').all(employeeId);
    res.json(hydrateEmployeeRow(emp, pkwts, office, resign, history));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/employees/:id/restore', (req, res) => {
  try {
    const id = Number(req.params.id);
    const emp = db.prepare('SELECT * FROM employees WHERE id = ?').get(id);
    if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan.' });
    if (emp.status_karyawan === 'aktif') {
      return res.status(400).json({ error: 'Karyawan sudah berstatus Aktif.' });
    }

    const alasanPembatalan = String(req.body?.alasan_pembatalan || 'Pembatalan status keluar oleh HR Admin').trim();
    const actor = String(req.body?.diproses_oleh || 'HR Admin').trim();

    runInTransaction(() => {
      const currentResign = db.prepare('SELECT * FROM resignations WHERE employee_id = ?').get(id);
      db.prepare(`UPDATE employees SET status_karyawan = 'aktif', updated_at = datetime('now') WHERE id = ?`).run(id);

      const latestHist = db
        .prepare("SELECT id FROM resignation_history WHERE employee_id = ? AND status_riwayat = 'aktif_keluar' ORDER BY id DESC LIMIT 1")
        .get(id);
      if (latestHist) {
        db.prepare(`
          UPDATE resignation_history
          SET status_riwayat = 'dibatalkan', dibatalkan_pada = datetime('now'), alasan_pembatalan = ?
          WHERE id = ?
        `).run(alasanPembatalan, latestHist.id);
      } else if (currentResign) {
        db.prepare(`
          INSERT INTO resignation_history (
            employee_id, kategori_keluar, tanggal_resign, alasan, keterangan_tambahan,
            status_riwayat, dibatalkan_pada, alasan_pembatalan, diproses_oleh
          ) VALUES (?, ?, ?, ?, ?, 'dibatalkan', datetime('now'), ?, ?)
        `).run(
          id,
          currentResign.kategori_keluar,
          currentResign.tanggal_resign,
          currentResign.alasan || '',
          currentResign.keterangan_tambahan || '',
          alasanPembatalan,
          actor
        );
      }

      db.prepare('DELETE FROM resignations WHERE employee_id = ?').run(id);
      recordTransaction({
        action_type: 'RESTORE',
        entity_type: 'resignation',
        entity_id: id,
        actor,
        summary: `Batalkan status keluar: ${emp.nama_karyawan} (${emp.nib})`,
        before_snapshot: { items: [{ employee: emp, resignation: currentResign || null }] },
        after_snapshot: { status_karyawan: 'aktif' },
      });
    }, 'resignations');

    recordAndBroadcast({
      event_type: 'resign_cancelled',
      entity_type: 'employee',
      entity_id: id,
      employee_name: emp.nama_karyawan,
      employee_nib: emp.nib,
      actor,
      summary: `Status keluar dibatalkan — karyawan kembali aktif: ${emp.nama_karyawan}`,
      details: `${emp.nib} · ${alasanPembatalan}`,
    });

    syncTableInBackground(db, 'employees', 'id');
    syncTableInBackground(db, 'resignation_history', 'id');
    deleteFromSupabaseInBackground('resignations', 'employee_id', id);

    res.json({ restored: true, employee_id: id, nib: emp.nib });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

async function streamPkwtDocx(req, res, employeeId, pkwtRow) {
  const emp = db.prepare('SELECT * FROM employees WHERE id = ?').get(employeeId);
  if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan.' });
  const office = db.prepare('SELECT * FROM offices WHERE id = ?').get(emp.office_id);
  const pkwts = db.prepare('SELECT * FROM pkwt_contracts WHERE employee_id = ? ORDER BY pkwt_ke ASC').all(employeeId);
  const resign = db.prepare('SELECT * FROM resignations WHERE employee_id = ?').get(employeeId);
  const hydrated = hydrateEmployeeRow(emp, pkwts, office, resign);

  const settings = getAppSettings();
  const pihakPertama = {
    nama: req.query.p1_nama ? String(req.query.p1_nama) : settings.pihak1_nama,
    jabatan: req.query.p1_jabatan ? String(req.query.p1_jabatan) : settings.pihak1_jabatan,
    alamat: req.query.p1_alamat ? String(req.query.p1_alamat) : settings.pihak1_alamat,
  };
  const fontFamily = req.query.font === 'Times New Roman' ? 'Times New Roman' : 'Calibri';

  const buffer = await buildPkwtDocxBuffer({ employee: hydrated, pkwt: pkwtRow, office, pihakPertama, settings, fontFamily });
  const safeName = emp.nama_karyawan.replace(/[^a-zA-Z0-9]+/g, '_');
  const safeNo = String(pkwtRow.nomor_surat || '').replace(/[^a-zA-Z0-9_-]+/g, '-');
  const filename = `SPKWT_PKWT${pkwtRow.pkwt_ke}_${safeName}_${safeNo}.docx`;

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(buffer);
}

app.get('/api/pkwt/:pkwtId/download', async (req, res) => {
  try {
    const pkwtId = Number(req.params.pkwtId);
    const pkwtRow = db.prepare('SELECT * FROM pkwt_contracts WHERE id = ?').get(pkwtId);
    if (!pkwtRow) return res.status(404).json({ error: 'Data PKWT tidak ditemukan.' });
    await streamPkwtDocx(req, res, pkwtRow.employee_id, pkwtRow);
  } catch (err) {
    console.error('DOCX Error:', err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/employees/:id/pkwt-latest/download', async (req, res) => {
  try {
    const empId = Number(req.params.id);
    const pkwtRow = db.prepare('SELECT * FROM pkwt_contracts WHERE employee_id = ? ORDER BY pkwt_ke DESC LIMIT 1').get(empId);
    if (!pkwtRow) return res.status(404).json({ error: 'Karyawan belum memiliki data PKWT.' });
    await streamPkwtDocx(req, res, empId, pkwtRow);
  } catch (err) {
    console.error('DOCX Error:', err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/export/employees.csv', (req, res) => {
  try {
    const status = req.query.status || 'aktif';
    const officeId = req.query.office_id ? Number(req.query.office_id) : null;
    let list = getAllHydratedEmployees();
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
    const rows = list.map((e) => [
      e.nama_area, e.nib, e.nama_karyawan, e.jabatan, e.no_ktp, e.tempat_lahir, e.tanggal_lahir,
      e.jenis_kelamin, e.agama, e.status_pernikahan, e.no_hp, e.alamat, e.bank, e.no_rekening,
      e.rekening_pribadi, e.note, e.no_kpk_bpjstk, e.no_jkn_bpjs_kes,
      e.join_date, e.masa_kerja, e.current_pkwt_label, e.current_durasi_bulan, e.current_tanggal_mulai,
      e.current_tanggal_selesai, e.sisa_kontrak_hari, e.status_sisa_kontrak, e.status_karyawan,
      e.kategori_keluar, e.tanggal_resign, e.alasan_keluar,
    ].map(esc).join(','));

    const csv = '\uFEFF' + [headers.map(esc).join(','), ...rows].join('\r\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="BSM_Karyawan_${status}_${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(csv);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/reports/pdf', async (req, res) => {
  try {
    const body = req.body || {};
    if (!Array.isArray(body.columns) || body.columns.length === 0) {
      return res.status(400).json({ error: 'Pilih minimal 1 kolom untuk membuat laporan PDF.' });
    }
    const buf = await buildReportPdfBuffer(body);
    const safeTitle = String(body.title || 'Laporan_Database')
      .replace(/[^A-Za-z0-9\-_ ]+/g, '')
      .trim()
      .replace(/\s+/g, '_')
      .slice(0, 60) || 'Laporan_Database';
    const fileName = `${safeTitle}_${new Date().toISOString().slice(0, 10)}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Content-Length', String(buf.length));
    res.send(buf);
  } catch (err) {
    console.error('PDF report error:', err);
    res.status(500).json({ error: err.message || 'Gagal membuat file PDF.' });
  }
});

app.all('/api/*', (req, res) => {
  res.status(404).json({ error: `Endpoint API tidak ditemukan: ${req.method} ${req.originalUrl}` });
});

app.use((err, _req, res, _next) => {
  console.error('[ONE BSM API UNHANDLED ERROR]', err);
  res.status(err?.status || 500).json({ error: err?.message || 'Terjadi kesalahan internal pada server.' });
});

const distDir = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

hydrateFromSupabaseIfEmpty(db).then((res) => {
  if (res.hydrated) {
    console.log('[ONE BSM API] Hydrated from Supabase:', res.counts);
  }
  startBackupScheduler();
  app.listen(PORT, () => {
    console.log(`[ONE BSM API] Running on http://localhost:${PORT} (SQLite + Supabase sync + TX Rollback active)`);
  });
});
