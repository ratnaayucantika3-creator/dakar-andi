import type {
  ActivityLog,
  AppSettings,
  AuthMeta,
  AuthUser,
  BootstrapPayload,
  DashboardData,
  Employee,
  ExitCategory,
  Office,
  PkwtContract,
  PkwtDocFont,
  PkwtListItem,
  PkwtSignerConfig,
  PositionItem,
  ReligionItem,
  TransactionLogItem,
  TransactionStorageStatus,
} from './types';

const API_BASE = import.meta.env.VITE_API_URL || '/api';

export function getAuthToken(): string {
  try {
    return localStorage.getItem('bsm_auth_token') || '';
  } catch {
    return '';
  }
}

export function setAuthToken(token: string) {
  try {
    if (token) localStorage.setItem('bsm_auth_token', token);
    else localStorage.removeItem('bsm_auth_token');
  } catch {
  }
}

async function request<T>(endpoint: string, options?: RequestInit): Promise<T> {
  const token = getAuthToken();
  const { headers: extraHeaders, ...restOptions } = options || {};
  const res = await fetch(`${API_BASE}${endpoint}`, {
    ...restOptions,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(extraHeaders || {}),
    },
  });
  const contentType = res.headers.get('content-type') || '';
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    if (contentType.includes('application/json')) {
      try {
        const data = await res.json();
        if (data?.error) msg = data.error;
      } catch {
      }
    }
    throw new Error(msg);
  }
  if (!contentType.includes('application/json')) {
    throw new Error('Server API belum aktif atau versi server perlu direstart (respon bukan JSON).');
  }
  return res.json();
}

export const api = {
  getHealth() {
    return request<{
      status: string;
      runtime?: 'local-sqlite' | 'cloudflare-pages' | string;
      syncVersion?: number;
      realtimeEnabled?: boolean;
      supabaseUrl?: string;
      supabasePublishableKey?: string;
      pkwtDefaults?: {
        pihak1Nama: string;
        pihak1Jabatan: string;
        pihak1Alamat: string;
        defaultUserName: string;
        defaultUserAddress: string;
        defaultUpahPokok: number;
        defaultUangMakan: number;
      };
    }>('/health');
  },

  async checkSyncVersion(etag?: string): Promise<
    | { changed: false; etag: string }
    | { changed: true; version: number; etag: string; lastTable: string; updatedAt: string; runtime: string }
  > {
    const token = getAuthToken();
    const res = await fetch(`${API_BASE}/sync/version`, {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(etag ? { 'If-None-Match': etag } : {}),
      },
    });
    if (res.status === 304) {
      return { changed: false, etag: res.headers.get('etag') || etag || '' };
    }
    if (!res.ok) {
      throw new Error(`Sync check failed (${res.status})`);
    }
    const data = await res.json();
    return {
      changed: true,
      version: data.version,
      etag: res.headers.get('etag') || data.etag || `"bsm-v${data.version}"`,
      lastTable: data.lastTable,
      updatedAt: data.updatedAt,
      runtime: data.runtime || 'local-sqlite',
    };
  },

  async getBootstrap(
    officeId?: number | null,
    months = 12,
    etag?: string
  ): Promise<{ notModified: true; etag: string } | { notModified: false; etag: string; data: BootstrapPayload }> {
    const token = getAuthToken();
    const qs = new URLSearchParams();
    if (officeId) qs.set('office_id', String(officeId));
    qs.set('months', String(months));
    const res = await fetch(`${API_BASE}/bootstrap?${qs.toString()}`, {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(etag ? { 'If-None-Match': etag } : {}),
      },
    });
    if (res.status === 304) {
      return { notModified: true, etag: res.headers.get('etag') || etag || '' };
    }
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok) {
      let msg = `Bootstrap failed (${res.status})`;
      if (contentType.includes('application/json')) {
        try {
          const err = await res.json();
          if (err?.error) msg = err.error;
        } catch {
        }
      }
      throw new Error(msg);
    }
    const data: BootstrapPayload = await res.json();
    return {
      notModified: false,
      etag: res.headers.get('etag') || data.etag || '',
      data,
    };
  },

  getAllPkwt(params?: { search?: string; office_id?: number | null }) {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.office_id) qs.set('office_id', String(params.office_id));
    const q = qs.toString();
    return request<PkwtListItem[]>(`/pkwt${q ? `?${q}` : ''}`);
  },

  updatePkwt(
    pkwtId: number,
    payload: {
      nomor_surat: string;
      tanggal_mulai: string;
      durasi_bulan: number;
      tanggal_selesai?: string;
      upah_pokok?: number;
      uang_makan?: number;
      keterangan?: string;
    }
  ) {
    return request<PkwtContract>(`/pkwt/${pkwtId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  getDashboard(officeId?: number | null, months = 12) {
    const qs = new URLSearchParams();
    if (officeId) qs.set('office_id', String(officeId));
    qs.set('months', String(months));
    return request<DashboardData>(`/dashboard?${qs.toString()}`);
  },

  getOffices() {
    return request<Office[]>('/offices');
  },
  createOffice(payload: Partial<Office>) {
    return request<Office>('/offices', { method: 'POST', body: JSON.stringify(payload) });
  },
  updateOffice(id: number, payload: Partial<Office>) {
    return request<Office>(`/offices/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  },
  updateOfficesMinManpower(items: Array<{ id: number; min_manpower: number }>) {
    return request<{ updated: number }>('/offices/min-manpower', {
      method: 'PUT',
      body: JSON.stringify({ items }),
    });
  },
  deleteOffice(id: number) {
    return request<{ deleted: boolean }>(`/offices/${id}`, { method: 'DELETE' });
  },

  getEmployees(params: {
    status?: 'aktif' | 'keluar' | 'all';
    office_id?: number | null;
    contract_status?: string;
    note?: string;
    search?: string;
  }) {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.office_id) qs.set('office_id', String(params.office_id));
    if (params.contract_status && params.contract_status !== 'all') qs.set('contract_status', params.contract_status);
    if (params.note && params.note !== 'all') qs.set('note', params.note);
    if (params.search) qs.set('search', params.search);
    return request<Employee[]>(`/employees?${qs.toString()}`);
  },
  getEmployee(id: number) {
    return request<Employee>(`/employees/${id}`);
  },
  createEmployee(payload: Record<string, unknown>) {
    return request<Employee>('/employees', { method: 'POST', body: JSON.stringify(payload) });
  },
  updateEmployee(id: number, payload: Record<string, unknown>) {
    return request<Employee>(`/employees/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  },
  deleteEmployee(id: number) {
    return request<{ deleted: boolean }>(`/employees/${id}`, { method: 'DELETE' });
  },

  extendPkwt(
    employeeId: number,
    payload: {
      tanggal_mulai: string;
      durasi_bulan: number;
      tanggal_selesai?: string;
      nomor_surat: string;
      upah_pokok?: number;
      uang_makan?: number;
      keterangan?: string;
    }
  ) {
    return request<{ pkwt: PkwtContract; employee: Employee }>(`/employees/${employeeId}/pkwt`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  deletePkwt(pkwtId: number) {
    return request<{ deleted: boolean }>(`/pkwt/${pkwtId}`, { method: 'DELETE' });
  },

  getAuthMeta() {
    return request<AuthMeta>('/auth/meta');
  },
  getMe() {
    return request<{ user: AuthUser }>('/auth/me');
  },
  login(payload: { email: string; password: string }) {
    return request<{ token: string; user: AuthUser }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  register(payload: { name: string; email: string; password: string; role: 'master' | 'admin' }) {
    return request<{ token?: string; user: AuthUser; pending: boolean; message?: string }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  authWithGoogle(payload: { access_token: string; role: 'master' | 'admin' }) {
    return request<{ token?: string; user: AuthUser; pending: boolean; message?: string }>('/auth/google', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  changePassword(payload: { current_password?: string; new_password: string }) {
    return request<{ updated: boolean; message: string }>('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  resetPassword(payload: { email: string; new_password: string }) {
    return request<{ reset: boolean; auth_provider: string; message: string }>('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  logout() {
    return request<{ loggedOut: boolean }>('/auth/logout', { method: 'POST' });
  },
  verifyScreenLock(password: string) {
    return request<{ unlocked: boolean; user: AuthUser }>('/auth/verify-lock', {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
  },
  getTransactions(limit = 60, entityType = 'all') {
    const qs = new URLSearchParams({ limit: String(limit), entity_type: entityType });
    return request<{ items: TransactionLogItem[]; storage: TransactionStorageStatus }>(`/transactions?${qs.toString()}`);
  },
  rollbackTransaction(txId: string) {
    return request<{ rolledBack: boolean; tx_id: string; summary: string }>(`/transactions/${encodeURIComponent(txId)}/rollback`, {
      method: 'POST',
    });
  },
  runTransactionBackup(force = true) {
    return request<{
      backedUp: boolean;
      filename?: string;
      archivedCount?: number;
      prunedCount?: number;
      backupDoc?: unknown;
      status: TransactionStorageStatus;
    }>('/transactions/backup', {
      method: 'POST',
      body: JSON.stringify({ force }),
    });
  },
  getTransactionBackupDownloadUrl(filename: string) {
    const token = getAuthToken();
    const qs = new URLSearchParams();
    if (token) qs.set('token', token);
    return `${API_BASE}/transactions/backups/${encodeURIComponent(filename)}?${qs.toString()}`;
  },

  getUsers() {
    return request<AuthUser[]>('/users');
  },
  createUser(payload: { name: string; email: string; password: string; role: 'master' | 'admin' }) {
    return request<AuthUser>('/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  approveUser(id: number) {
    return request<AuthUser>(`/users/${id}/approve`, { method: 'POST' });
  },
  toggleUserStatus(id: number) {
    return request<AuthUser>(`/users/${id}/toggle`, { method: 'POST' });
  },
  deleteUser(id: number) {
    return request<{ deleted: boolean }>(`/users/${id}`, { method: 'DELETE' });
  },

  getPositions() {
    return request<PositionItem[]>('/positions');
  },
  createPosition(payload: { nama_jabatan: string; departemen?: string }) {
    return request<PositionItem>('/positions', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updatePosition(id: number, payload: { nama_jabatan: string; departemen?: string }) {
    return request<PositionItem>(`/positions/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  deletePosition(id: number) {
    return request<{ deleted: boolean }>(`/positions/${id}`, { method: 'DELETE' });
  },

  getReligions() {
    return request<ReligionItem[]>('/religions');
  },
  createReligion(payload: { nama_agama: string }) {
    return request<ReligionItem>('/religions', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateReligion(id: number, payload: { nama_agama: string }) {
    return request<ReligionItem>(`/religions/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  deleteReligion(id: number) {
    return request<{ deleted: boolean }>(`/religions/${id}`, { method: 'DELETE' });
  },

  getSettings() {
    return request<AppSettings>('/settings');
  },
  updateSettings(payload: Partial<AppSettings>) {
    return request<AppSettings>('/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  getActivities(limit = 40, type = 'all') {
    const qs = new URLSearchParams({ limit: String(limit), type });
    return request<ActivityLog[]>(`/activities?${qs.toString()}`);
  },
  getEventsStreamUrl() {
    const token = getAuthToken();
    const qs = new URLSearchParams();
    if (token) qs.set('token', token);
    const q = qs.toString();
    return `${API_BASE}/events${q ? `?${q}` : ''}`;
  },

  processResign(payload: {
    employee_ids: number[];
    kategori_keluar: ExitCategory;
    tanggal_resign: string;
    alasan: string;
    keterangan_tambahan?: string;
    diproses_oleh?: string;
  }) {
    return request<{ processed: number }>('/employees/resign', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateResignation(
    employeeId: number,
    payload: {
      kategori_keluar: ExitCategory;
      tanggal_resign: string;
      alasan: string;
      keterangan_tambahan?: string;
      diproses_oleh?: string;
    }
  ) {
    return request<Employee>(`/resignations/${employeeId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  restoreEmployee(id: number, alasanPembatalan?: string) {
    return request<{ restored: boolean; employee_id: number; nib: string }>(`/employees/${id}/restore`, {
      method: 'POST',
      body: JSON.stringify({ alasan_pembatalan: alasanPembatalan || '' }),
    });
  },

  getPkwtDownloadUrl(pkwtId: number, signer?: PkwtSignerConfig, font: PkwtDocFont = 'Calibri') {
    const qs = new URLSearchParams();
    if (signer?.nama) qs.set('p1_nama', signer.nama);
    if (signer?.jabatan) qs.set('p1_jabatan', signer.jabatan);
    if (signer?.alamat) qs.set('p1_alamat', signer.alamat);
    if (font) qs.set('font', font);
    const token = getAuthToken();
    if (token) qs.set('token', token);
    const q = qs.toString();
    return `${API_BASE}/pkwt/${pkwtId}/download${q ? `?${q}` : ''}`;
  },
  getLatestPkwtDownloadUrl(employeeId: number) {
    const token = getAuthToken();
    const qs = new URLSearchParams();
    if (token) qs.set('token', token);
    const q = qs.toString();
    return `${API_BASE}/employees/${employeeId}/pkwt-latest/download${q ? `?${q}` : ''}`;
  },
  getExportCsvUrl(status: 'aktif' | 'keluar' | 'all', officeId?: number | null) {
    const qs = new URLSearchParams({ status });
    if (officeId) qs.set('office_id', String(officeId));
    const token = getAuthToken();
    if (token) qs.set('token', token);
    return `${API_BASE}/export/employees.csv?${qs.toString()}`;
  },
  async downloadReportPdf(payload: Record<string, unknown>): Promise<{ blob: Blob; filename: string }> {
    const token = getAuthToken();
    const res = await fetch(`${API_BASE}/reports/pdf`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      let msg = `Gagal membuat PDF (${res.status})`;
      try {
        const err = await res.json();
        if (err?.error) msg = err.error;
      } catch {
      }
      throw new Error(msg);
    }
    const cd = res.headers.get('content-disposition') || '';
    const match = /filename="([^"]+)"/.exec(cd);
    const filename = match ? match[1] : `Laporan_Database_${new Date().toISOString().slice(0, 10)}.pdf`;
    const blob = await res.blob();
    return { blob, filename };
  },
};
