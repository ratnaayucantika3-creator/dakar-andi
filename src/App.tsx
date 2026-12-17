import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Building2,
  CheckCircle2,
  ChevronRight,
  Clock,
  Crown,
  Download,
  FileText,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Settings,
  Shield,
  ShieldCheck,
  Sun,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import { api, getAuthToken, setAuthToken } from './api';
import { AutocompleteCombobox, type ComboboxOption } from './components/AutocompleteCombobox';
import { CetakPkwtView } from './components/CetakPkwtView';
import { DashboardView } from './components/DashboardView';
import {
  CancelResignModal,
  EditResignModal,
  EmployeeDetailDrawer,
  EmployeeFormModal,
  ExtendPkwtModal,
  PkwtPreviewModal,
  ResignModal,
} from './components/EmployeeModals';
import { EmployeesView } from './components/EmployeesView';
import { LoginView } from './components/LoginView';
import { OfficesView } from './components/OfficesView';
import { PdfReportModal, type PdfReportDataset } from './components/PdfReportModal';
import { ResignArchiveView } from './components/ResignArchiveView';
import { SettingsView } from './components/SettingsView';
import { WorkspaceLoader } from './components/WorkspaceLoader';
import type {
  ActiveTab,
  ActivityLog,
  AppSettings,
  AppTheme,
  AuthUser,
  DashboardData,
  Employee,
  LiveConnectionState,
  Office,
  PkwtContract,
  PkwtDocFont,
  PkwtListItem,
  PkwtSignerConfig,
  PositionItem,
  ReligionItem,
} from './types';

interface NavItemConfig {
  id: ActiveTab;
  label: string;
  shortDesc: string;
  icon: React.ReactNode;
  badge?: number;
  group: 'main' | 'database' | 'system';
}

const PAGE_META: Record<ActiveTab, { title: string; crumb: string }> = {
  dashboard: { title: 'Dashboard Workforce', crumb: 'Ringkasan Nasional' },
  karyawan: { title: 'Data Karyawan Aktif', crumb: 'Database Karyawan' },
  'cetak-pkwt': { title: 'Cetak & Arsip Surat PKWT', crumb: 'Dokumen Kontrak' },
  resign: { title: 'Data Karyawan Keluar', crumb: 'Arsip & Manajemen Keluar' },
  kantor: { title: 'Database Kantor & Area', crumb: 'Master Lokasi' },
  pengaturan: { title: 'Pengaturan Sistem', crumb: 'Jabatan, PKWT & Akun' },
};

const EMPTY_SETTINGS: AppSettings = {
  app_name: 'Data Karyawan BSM',
  company_name: 'PT. Bintang Service Management',
  company_short: 'BSM',
  company_tagline: 'Service By Heart',
  company_website: 'one.bsmos.co.id',
  pihak1_nama: '',
  pihak1_jabatan: '',
  pihak1_alamat: '',
  default_user_name: '',
  default_user_address: '',
  default_user_code: '',
  pkwt_number_prefix: '',
  default_upah_pokok: 0,
  default_uang_makan: 0,
  contract_critical_days: 7,
  contract_warning_days: 30,
};

function getInitialTheme(): AppTheme {
  try {
    const saved = localStorage.getItem('bsm_theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
  }
  return 'light';
}

export function App() {
  const [theme, setTheme] = useState<AppTheme>(getInitialTheme);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [showWorkspaceLoader, setShowWorkspaceLoader] = useState(false);

  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [connectionState, setConnectionState] = useState<LiveConnectionState>('reconnecting');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [activities, setActivities] = useState<ActivityLog[]>([]);

  const [settings, setSettings] = useState<AppSettings>(EMPTY_SETTINGS);
  const [offices, setOffices] = useState<Office[]>([]);
  const [positions, setPositions] = useState<PositionItem[]>([]);
  const [religions, setReligions] = useState<ReligionItem[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [pkwtList, setPkwtList] = useState<PkwtListItem[]>([]);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [docFont, setDocFont] = useState<PkwtDocFont>('Calibri');
  const [signer, setSigner] = useState<PkwtSignerConfig>({ nama: '', jabatan: '', alamat: '' });
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState<{ id: number; type: 'ok' | 'err'; title: string; text: string } | null>(null);

  const [selectedOfficeId, setSelectedOfficeId] = useState<number | null>(null);
  const [contractFilter, setContractFilter] = useState<string>('all');
  const [jabatanJumpFilter, setJabatanJumpFilter] = useState<string>('');
  const [monthsRange, setMonthsRange] = useState<number>(12);

  const [empFormOpen, setEmpFormOpen] = useState(false);
  const [editingEmp, setEditingEmp] = useState<Employee | null>(null);
  const [detailEmp, setDetailEmp] = useState<Employee | null>(null);
  const [extendEmp, setExtendEmp] = useState<Employee | null>(null);
  const [resignTargets, setResignTargets] = useState<Employee[]>([]);
  const [editingResignEmp, setEditingResignEmp] = useState<Employee | null>(null);
  const [cancelResignEmp, setCancelResignEmp] = useState<Employee | null>(null);
  const [previewState, setPreviewState] = useState<{ emp: Employee; pkwt: PkwtContract | null } | null>(null);
  const [pdfReportOpen, setPdfReportOpen] = useState(false);
  const [pdfReportDataset, setPdfReportDataset] = useState<PdfReportDataset>('active');

  const [globalQuery, setGlobalQuery] = useState('');
  const [screenLocked, setScreenLocked] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('bsm_screen_locked') === '1';
    } catch {
      return false;
    }
  });
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockError, setUnlockError] = useState('');

  const reqIdRef = useRef(0);
  const bootstrapEtagRef = useRef<string>('');
  const versionEtagRef = useRef<string>('');
  const lastSyncCheckRef = useRef<number>(0);
  const [runtimeMode, setRuntimeMode] = useState<'local-sqlite' | 'cloudflare-pages'>('local-sqlite');

  const notify = useCallback((text: string, type: 'ok' | 'err' = 'ok', title?: string) => {
    const id = Date.now();
    const resolvedTitle =
      title ||
      (type === 'err'
        ? 'Terjadi Kendala'
        : /hapus/i.test(text)
          ? 'Data Dihapus'
          : /perpanjang/i.test(text)
            ? 'PKWT Diperpanjang'
            : /keluar|offboarding|pemberhentian/i.test(text)
              ? 'Status Keluar Diproses'
              : /diperbarui|disimpan/i.test(text)
                ? 'Perubahan Tersimpan'
                : 'Aksi Berhasil');
    setToast({ id, text, type, title: resolvedTitle });
    window.setTimeout(() => setToast((cur) => (cur?.id === id ? null : cur)), 4300);
  }, []);

  useEffect(() => {
    const token = getAuthToken();
    if (!token) {
      setAuthChecking(false);
      return;
    }
    api
      .getMe()
      .then((res) => {
        setAuthUser(res.user);
      })
      .catch(() => {
        setAuthToken('');
        setAuthUser(null);
      })
      .finally(() => setAuthChecking(false));
  }, []);

  const handleAuthenticated = useCallback((user: AuthUser) => {
    setAuthUser(user);
    setShowWorkspaceLoader(true);
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
    }
    setAuthToken('');
    setAuthUser(null);
    setShowWorkspaceLoader(false);
    setActiveTab('dashboard');
  }, []);

  const openPdfReport = useCallback((dataset: PdfReportDataset = 'active') => {
    setPdfReportDataset(dataset);
    setPdfReportOpen(true);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('bsm_theme', theme);
    } catch {
    }
  }, [theme]);

  const refreshAll = useCallback(
    async (silent = false, force = false) => {
      if (!authUser) return;
      const currentReq = ++reqIdRef.current;
      if (!silent) setSyncing(true);
      try {
        const res = await api.getBootstrap(
          selectedOfficeId,
          monthsRange,
          force ? undefined : bootstrapEtagRef.current || undefined
        );
        if (currentReq !== reqIdRef.current) return;

        if (!res.notModified) {
          bootstrapEtagRef.current = res.etag;
          versionEtagRef.current = `"bsm-v${res.data.syncVersion}"`;
          if (res.data.runtime === 'cloudflare-pages' || res.data.runtime === 'local-sqlite') {
            setRuntimeMode(res.data.runtime);
          }
          setOffices(res.data.offices);
          setEmployees(res.data.employees);
          setPkwtList(res.data.pkwts);
          setDashboard(res.data.dashboard);
          setActivities(res.data.activities);
          setSettings(res.data.settings);
          setPositions(res.data.positions);
          setReligions(res.data.religions);
          setSigner({
            nama: res.data.settings.pihak1_nama,
            jabatan: res.data.settings.pihak1_jabatan,
            alamat: res.data.settings.pihak1_alamat,
          });
          setLastUpdated(new Date());
        }
        setConnectionState('connected');
      } catch (err: unknown) {
        if (currentReq !== reqIdRef.current) return;
        setConnectionState('disconnected');
        notify(err instanceof Error ? err.message : 'Gagal memuat data server.', 'err');
      } finally {
        if (currentReq === reqIdRef.current) {
          setLoading(false);
          setSyncing(false);
        }
      }
    },
    [authUser, selectedOfficeId, monthsRange, notify]
  );

  useEffect(() => {
    if (authUser) {
      refreshAll(false, true);
    }
  }, [authUser, refreshAll]);

  const refreshRef = useRef(refreshAll);
  refreshRef.current = refreshAll;

  const checkForRemoteChanges = useCallback(async () => {
    if (!authUser || document.visibilityState === 'hidden') return;
    const now = Date.now();
    if (now - lastSyncCheckRef.current < 12000) return;
    lastSyncCheckRef.current = now;
    try {
      const status = await api.checkSyncVersion(versionEtagRef.current || undefined);
      setConnectionState('connected');
      if (status.changed) {
        versionEtagRef.current = status.etag;
        await refreshRef.current(true, true);
      }
    } catch {
      if (!navigator.onLine) setConnectionState('disconnected');
    }
  }, [authUser]);

  useEffect(() => {
    if (!authUser) return;
    let es: EventSource | null = null;
    let ws: WebSocket | null = null;
    let wsHb: number | null = null;
    let syncTimer: number | null = null;
    let cancelled = false;

    const triggerDebouncedRefresh = () => {
      if (syncTimer !== null) window.clearTimeout(syncTimer);
      syncTimer = window.setTimeout(() => {
        refreshRef.current(true, true);
      }, 220);
    };

    const startSyncTransport = async () => {
      try {
        const health = await api.getHealth();
        if (cancelled) return;
        const runtime = health.runtime === 'cloudflare-pages' ? 'cloudflare-pages' : 'local-sqlite';
        setRuntimeMode(runtime);
        if (health.syncVersion) {
          versionEtagRef.current = `"bsm-v${health.syncVersion}"`;
        }

        if (runtime === 'local-sqlite') {
          es = new EventSource(api.getEventsStreamUrl());
          es.addEventListener('open', () => setConnectionState('connected'));
          es.addEventListener('connected', () => {
            setConnectionState('connected');
            setLastUpdated(new Date());
          });
          es.addEventListener('heartbeat', () => setConnectionState('connected'));
          es.addEventListener('activity', (ev) => {
            try {
              const parsed = JSON.parse((ev as MessageEvent).data);
              if (parsed?.activity) {
                setActivities((prev) => {
                  if (prev.some((a) => a.id === parsed.activity.id)) return prev;
                  return [parsed.activity, ...prev].slice(0, 50);
                });
              }
              setLastUpdated(new Date());
              triggerDebouncedRefresh();
            } catch {
            }
          });
          es.onerror = () => setConnectionState(navigator.onLine ? 'reconnecting' : 'disconnected');
        } else {
          // Cloudflare Pages mode: zero polling loop! Only listen to Supabase Realtime Broadcast + ETag on focus
          setConnectionState('connected');
          if (health.realtimeEnabled && health.supabaseUrl && health.supabasePublishableKey) {
            const wsUrl = `${health.supabaseUrl.replace(/^http/, 'ws')}/realtime/v1/websocket?apikey=${encodeURIComponent(
              health.supabasePublishableKey
            )}&vsn=1.0.0`;
            ws = new WebSocket(wsUrl);
            let refId = 1;
            ws.onopen = () => {
              ws?.send(
                JSON.stringify({
                  topic: 'realtime:bsm-hris-sync',
                  event: 'phx_join',
                  payload: { config: { broadcast: { self: false } } },
                  ref: String(refId++),
                })
              );
              setConnectionState('connected');
              wsHb = window.setInterval(() => {
                if (ws?.readyState === WebSocket.OPEN) {
                  ws.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(refId++) }));
                }
              }, 25000);
            };
            ws.onmessage = (msg) => {
              try {
                const pkt = JSON.parse(msg.data);
                if (pkt?.event === 'broadcast' && pkt?.payload?.event === 'db_change') {
                  triggerDebouncedRefresh();
                }
              } catch {
              }
            };
            ws.onclose = () => {
              if (!cancelled) setConnectionState(navigator.onLine ? 'connected' : 'disconnected');
            };
          }
        }
      } catch {
        setConnectionState(navigator.onLine ? 'reconnecting' : 'disconnected');
      }
    };

    void startSyncTransport();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkForRemoteChanges();
      }
    };
    const onFocus = () => void checkForRemoteChanges();
    const onOffline = () => setConnectionState('disconnected');
    const onOnline = () => {
      setConnectionState('reconnecting');
      void checkForRemoteChanges();
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);

    return () => {
      cancelled = true;
      if (syncTimer !== null) window.clearTimeout(syncTimer);
      if (wsHb !== null) window.clearInterval(wsHb);
      if (es) es.close();
      if (ws) ws.close();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [authUser, checkForRemoteChanges]);

  useEffect(() => {
    if (detailEmp) {
      const updated = employees.find((e) => e.id === detailEmp.id);
      if (updated) setDetailEmp(updated);
    }
  }, [employees]);

  const activeEmployees = useMemo(
    () => employees.filter((e) => e.status_karyawan === 'aktif'),
    [employees]
  );
  const activeCount = activeEmployees.length;
  const resignCount = employees.length - activeCount;
  const criticalCount = activeEmployees.filter((e) => e.status_sisa_kontrak === 'merah').length;
  const warningCount = activeEmployees.filter((e) => e.status_sisa_kontrak === 'kuning').length;
  const selectedOffice = offices.find((o) => o.id === selectedOfficeId) || null;

  const lockWebsite = useCallback(() => {
    setScreenLocked(true);
    setUnlockPassword('');
    setUnlockError('');
    try {
      sessionStorage.setItem('bsm_screen_locked', '1');
    } catch {
    }
  }, []);

  const handleUnlockWebsite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlockPassword.trim()) {
      setUnlockError('Masukkan password akun Anda untuk membuka kunci.');
      return;
    }
    setUnlockBusy(true);
    setUnlockError('');
    try {
      await api.verifyScreenLock(unlockPassword);
      setScreenLocked(false);
      setUnlockPassword('');
      try {
        sessionStorage.removeItem('bsm_screen_locked');
      } catch {
      }
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : 'Password tidak valid.');
    } finally {
      setUnlockBusy(false);
    }
  };

  useEffect(() => {
    if (!authUser) return;
    const onShortcut = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        lockWebsite();
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, [authUser, lockWebsite]);

  const globalSearchOptions = useMemo<ComboboxOption[]>(() => {
    const out: ComboboxOption[] = [];
    for (const o of offices) {
      out.push({
        id: `go-office-${o.id}`,
        label: `[${o.kode_kantor}] ${o.nama_area}`,
        sublabel: `${o.kab_kota} · ${o.total_aktif ?? 0} aktif`,
        category: 'Area',
        value: o.nama_area,
        meta: { type: 'office', officeId: o.id },
      });
    }
    for (const emp of employees.slice(0, 120)) {
      out.push({
        id: `go-emp-${emp.id}`,
        label: emp.nama_karyawan,
        sublabel: `${emp.nib} · ${emp.jabatan} · ${emp.nama_area}`,
        category: emp.status_karyawan === 'aktif' ? 'Karyawan' : 'Keluar',
        value: emp.nama_karyawan,
        meta: { type: 'employee', employee: emp },
      });
    }
    for (const pos of positions) {
      out.push({
        id: `go-pos-${pos.id}`,
        label: pos.nama_jabatan,
        sublabel: `Filter karyawan jabatan ${pos.nama_jabatan}`,
        category: 'Jabatan',
        value: pos.nama_jabatan,
        meta: { type: 'position', jabatan: pos.nama_jabatan },
      });
    }
    const pages: Array<{ id: ActiveTab; label: string; desc: string }> = [
      { id: 'dashboard', label: 'Dashboard Workforce', desc: 'Ringkasan peta & analitik nasional' },
      { id: 'karyawan', label: 'Data Karyawan Aktif', desc: 'Tabel & filter manpower aktif' },
      { id: 'cetak-pkwt', label: 'Cetak & Arsip Surat PKWT', desc: 'Generator DOCX & PDF kontrak' },
      { id: 'resign', label: 'Arsip Karyawan Keluar', desc: 'Riwayat & pembatalan status keluar' },
      { id: 'kantor', label: 'Database Kantor & Area', desc: 'Master lokasi cabang' },
      { id: 'pengaturan', label: 'Pengaturan & Rollback Transaksi', desc: 'Master jabatan, transaksi & backup' },
    ];
    for (const p of pages) {
      out.push({
        id: `go-tab-${p.id}`,
        label: p.label,
        sublabel: p.desc,
        category: 'Halaman',
        value: p.label,
        meta: { type: 'tab', tab: p.id },
      });
    }
    return out;
  }, [offices, employees, positions]);

  const handleGlobalSearchSelect = (opt: ComboboxOption) => {
    const meta = opt.meta || {};
    if (meta.type === 'employee' && meta.employee) {
      setDetailEmp(meta.employee as Employee);
    } else if (meta.type === 'office' && typeof meta.officeId === 'number') {
      setSelectedOfficeId(meta.officeId);
    } else if (meta.type === 'position' && typeof meta.jabatan === 'string') {
      setJabatanJumpFilter(meta.jabatan);
      setActiveTab('karyawan');
    } else if (meta.type === 'tab' && typeof meta.tab === 'string') {
      setActiveTab(meta.tab as ActiveTab);
    }
    setGlobalQuery('');
  };

  const navItems: NavItemConfig[] = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      shortDesc: 'Peta & Analitik',
      icon: <LayoutDashboard className="h-[18px] w-[18px] shrink-0" />,
      group: 'main',
    },
    {
      id: 'karyawan',
      label: 'Data Karyawan',
      shortDesc: 'Karyawan Aktif',
      icon: <Users className="h-[18px] w-[18px] shrink-0" />,
      badge: activeCount,
      group: 'main',
    },
    {
      id: 'cetak-pkwt',
      label: 'Cetak PKWT',
      shortDesc: 'SPKWT Word & PDF',
      icon: <FileText className="h-[18px] w-[18px] shrink-0" />,
      badge: pkwtList.length,
      group: 'main',
    },
    {
      id: 'resign',
      label: 'Karyawan Keluar',
      shortDesc: 'Arsip & Pembatalan',
      icon: <Archive className="h-[18px] w-[18px] shrink-0" />,
      badge: resignCount,
      group: 'database',
    },
    {
      id: 'kantor',
      label: 'Database Kantor',
      shortDesc: 'Area & Cabang',
      icon: <Building2 className="h-[18px] w-[18px] shrink-0" />,
      badge: offices.length,
      group: 'database',
    },
    {
      id: 'pengaturan',
      label: 'Pengaturan',
      shortDesc: 'Jabatan, PKWT & Akun',
      icon: <Settings className="h-[18px] w-[18px] shrink-0" />,
      group: 'system',
    },
  ];

  const mainNav = navItems.filter((n) => n.group === 'main');
  const dbNav = navItems.filter((n) => n.group === 'database');
  const sysNav = navItems.filter((n) => n.group === 'system');

  const handleSelectTab = (tab: ActiveTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  const handleDeleteEmployee = async (emp: Employee) => {
    if (!window.confirm(`Hapus permanen data ${emp.nama_karyawan} (${emp.nib})? Tindakan ini tidak dapat dibatalkan. Untuk menonaktifkan sementara, gunakan fitur Berhentikan / Arsip Keluar.`)) return;
    try {
      await api.deleteEmployee(emp.id);
      if (detailEmp?.id === emp.id) setDetailEmp(null);
      await refreshAll();
      notify(`Data ${emp.nama_karyawan} (${emp.nib}) berhasil dihapus.`);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Gagal menghapus data karyawan.', 'err');
    }
  };

  const handleDeletePkwt = async (pkwtId: number, employeeId: number) => {
    if (!window.confirm('Hapus riwayat perpanjangan PKWT ini?')) return;
    try {
      await api.deletePkwt(pkwtId);
      await refreshAll();
      const updated = await api.getEmployee(employeeId);
      setDetailEmp(updated);
      notify('Riwayat PKWT dihapus.');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Gagal menghapus PKWT.', 'err');
    }
  };

  const handleDeleteOffice = async (office: Office) => {
    if (!window.confirm(`Hapus database kantor "${office.nama_area}"?`)) return;
    try {
      await api.deleteOffice(office.id);
      await refreshAll();
      notify(`Kantor ${office.nama_area} dihapus.`);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Gagal menghapus kantor.', 'err');
    }
  };

  const currentPage = PAGE_META[activeTab];
  const logoSrc = theme === 'dark' ? '/logo-bsm-dark.png' : '/logo-bsm.png';

  const liveBadgeConfig =
    connectionState === 'connected'
      ? { cls: 'bsm-live-connected', dot: '#16a34a', label: 'LIVE', title: `Koneksi real-time aktif · Diperbarui ${lastUpdated ? lastUpdated.toLocaleTimeString('id-ID', { hour12: false }) : '--:--:--'} WIB` }
      : connectionState === 'reconnecting'
      ? { cls: 'bsm-live-reconnecting', dot: '#d97706', label: 'Reconnecting', title: 'Menyambungkan ulang koneksi real-time...' }
      : { cls: 'bsm-live-disconnected', dot: '#dc2626', label: 'Offline', title: 'Koneksi ke server terputus' };

  const renderSidebarContent = (isMobile = false) => {
    const compact = !isMobile && sidebarCollapsed;

    const renderNavButton = (item: NavItemConfig) => {
      const isActive = activeTab === item.id;
      return (
        <button
          key={item.id}
          type="button"
          onClick={() => handleSelectTab(item.id)}
          title={compact ? item.label : undefined}
          className={`bsm-nav-item ${isActive ? 'bsm-nav-item-active' : ''} ${
            compact ? 'justify-center !px-2' : ''
          }`}
        >
          <span style={{ color: isActive ? 'var(--brand-blue)' : 'var(--text-3)' }}>{item.icon}</span>
          {!compact && (
            <>
              <div className="min-w-0 flex-1">
                <div className="truncate leading-tight">{item.label}</div>
                <div className="truncate text-[11px] font-normal" style={{ color: 'var(--text-3)' }}>
                  {item.shortDesc}
                </div>
              </div>
              {item.badge !== undefined && (
                <span
                  className="font-mono-num shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold"
                  style={{
                    background: isActive ? 'var(--brand-blue)' : 'var(--surface-2)',
                    color: isActive ? '#ffffff' : 'var(--text-2)',
                  }}
                >
                  {item.badge}
                </span>
              )}
            </>
          )}
        </button>
      );
    };

    return (
      <div className="flex h-full flex-col">
        <div
          className={`flex h-[68px] shrink-0 items-center ${compact ? 'justify-center px-2' : 'justify-between px-4'}`}
          style={{ borderBottom: '1px solid var(--sidebar-border)' }}
        >
          {compact ? (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              className="flex items-center justify-center rounded-lg p-1 transition hover:opacity-85 cursor-pointer"
              title="Data Karyawan BSM — Perbesar Sidebar"
            >
              <img
                src={logoSrc}
                alt="Logo BSM"
                className="h-8 w-auto max-w-[54px] object-contain"
              />
            </button>
          ) : (
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <img
                src={logoSrc}
                alt="Logo PT Bintang Service Management"
                className="h-8 w-auto shrink-0 object-contain"
              />
              <div className="min-w-0">
                <div
                  className="font-display truncate text-[13.5px] font-extrabold leading-tight tracking-tight"
                  style={{ color: 'var(--sidebar-text)' }}
                >
                  {settings.app_name}
                </div>
                <div className="truncate text-[10.5px] font-medium" style={{ color: 'var(--sidebar-text-muted)' }}>
                  Enterprise HRIS &amp; PKWT
                </div>
              </div>
              {isMobile ? (
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="fl-btn fl-btn-ghost ml-auto !p-1.5"
                  aria-label="Tutup Menu"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setSidebarCollapsed(true)}
                  className="fl-btn fl-btn-ghost ml-auto !p-1.5"
                  title="Perkecil Sidebar"
                >
                  <PanelLeftClose className="h-4 w-4" />
                </button>
              )}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {compact && !isMobile && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              className="fl-btn fl-btn-ghost mx-auto flex h-9 w-9 !p-0"
              title="Perbesar Sidebar"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          )}

          <div>
            {!compact && (
              <div
                className="mb-2 px-3 text-[10.5px] font-bold uppercase tracking-wider"
                style={{ color: 'var(--text-3)' }}
              >
                Menu Utama
              </div>
            )}
            <nav className="space-y-1">{mainNav.map(renderNavButton)}</nav>
          </div>

          <div>
            {!compact && (
              <div
                className="mb-2 px-3 text-[10.5px] font-bold uppercase tracking-wider"
                style={{ color: 'var(--text-3)' }}
              >
                Database &amp; Arsip
              </div>
            )}
            <nav className="space-y-1">{dbNav.map(renderNavButton)}</nav>
          </div>

          <div>
            {!compact && (
              <div
                className="mb-2 px-3 text-[10.5px] font-bold uppercase tracking-wider"
                style={{ color: 'var(--text-3)' }}
              >
                Sistem
              </div>
            )}
            <nav className="space-y-1">{sysNav.map(renderNavButton)}</nav>
          </div>

          {!compact && (
            <div
              className="rounded-xl p-3 space-y-2.5"
              style={{
                background: 'var(--sidebar-card-bg)',
                border: '1px solid var(--sidebar-card-border)',
              }}
            >
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--text)' }}>
                  <ShieldCheck className="h-3.5 w-3.5" style={{ color: 'var(--brand-blue)' }} />
                  Radar Kontrak
                </span>
                <span className={`bsm-live-status !px-2 !py-0.5 !text-[9.5px] ${liveBadgeConfig.cls}`}>
                  <span className="bsm-live-dot !h-1.5 !w-1.5">
                    {connectionState === 'connected' && (
                      <span className="bsm-live-dot-ring" style={{ background: liveBadgeConfig.dot }} />
                    )}
                    <span className="bsm-live-dot-core !h-1.5 !w-1.5" style={{ background: liveBadgeConfig.dot }} />
                  </span>
                  {liveBadgeConfig.label}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setContractFilter('merah');
                    handleSelectTab('karyawan');
                  }}
                  className="badge-merah rounded-lg p-2 text-left transition hover:opacity-90 cursor-pointer"
                >
                  <div className="flex items-center gap-1 text-[10.5px] font-medium">
                    <AlertTriangle className="h-3 w-3" /> &lt; 7 Hr
                  </div>
                  <div className="font-mono-num mt-0.5 text-lg font-bold">{criticalCount}</div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setContractFilter('kuning');
                    handleSelectTab('karyawan');
                  }}
                  className="badge-kuning rounded-lg p-2 text-left transition hover:opacity-90 cursor-pointer"
                >
                  <div className="flex items-center gap-1 text-[10.5px] font-medium">
                    <Clock className="h-3 w-3" /> 7–30 Hr
                  </div>
                  <div className="font-mono-num mt-0.5 text-lg font-bold">{warningCount}</div>
                </button>
              </div>
            </div>
          )}
        </div>

        <div
          className={`shrink-0 ${compact ? 'p-2.5' : 'px-3.5 py-3'}`}
          style={{ borderTop: '1px solid var(--sidebar-border)', background: 'var(--sidebar-bg-accent)' }}
        >
          {compact ? (
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="fl-btn fl-btn-ghost !p-1.5 hover:!text-[var(--red)]"
                title={`Keluar (${authUser?.name || 'User'})`}
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <div
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold uppercase"
                  style={{ background: 'var(--brand-blue-soft)', color: 'var(--brand-blue)' }}
                >
                  {(authUser?.name || 'B').slice(0, 2)}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-bold" style={{ color: 'var(--text)' }}>
                      {authUser?.name}
                    </span>
                    <span
                      className="inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase"
                      style={{
                        background: authUser?.role === 'master' ? 'var(--brand-blue-soft)' : 'var(--surface-2)',
                        color: authUser?.role === 'master' ? 'var(--brand-blue)' : 'var(--text-2)',
                      }}
                    >
                      {authUser?.role === 'master' ? <Crown className="h-2.5 w-2.5" /> : <Shield className="h-2.5 w-2.5" />}
                      {authUser?.role}
                    </span>
                  </div>
                  <div className="truncate text-[10.5px]" style={{ color: 'var(--text-3)' }}>
                    {authUser?.email}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="fl-btn fl-btn-ghost shrink-0 !p-1.5 hover:!text-[var(--red)]"
                title="Keluar / Logout"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  if (authChecking) {
    return (
      <div
        className="flex min-h-screen items-center justify-center p-4"
        style={{ background: 'var(--bg)', color: 'var(--text)' }}
      >
        <div className="flex flex-col items-center gap-3">
          <img src={logoSrc} alt="BSM" className="h-12 w-auto object-contain" />
          <div className="h-1 w-32 overflow-hidden rounded-full" style={{ background: 'var(--surface-2)' }}>
            <div className="h-full w-1/2 animate-pulse rounded-full" style={{ background: 'var(--brand-blue)' }} />
          </div>
        </div>
      </div>
    );
  }

  if (!authUser) {
    return (
      <LoginView
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  if (showWorkspaceLoader) {
    return (
      <WorkspaceLoader
        theme={theme}
        user={authUser}
        appName={settings.app_name}
        onDone={() => setShowWorkspaceLoader(false)}
      />
    );
  }

  return (
    <div className="flex min-h-screen w-full max-w-full overflow-x-clip" style={{ background: 'var(--bg)', color: 'var(--text)' }}>
      <aside
        className={`bsm-sidebar hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:flex-col ${
          sidebarCollapsed ? 'lg:w-[76px]' : 'lg:w-[264px]'
        }`}
      >
        {renderSidebarContent(false)}
      </aside>

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="bsm-modal-backdrop fixed inset-0" onClick={() => setMobileMenuOpen(false)} />
          <aside className="bsm-sidebar relative z-10 flex w-[276px] max-w-[85vw] flex-col shadow-2xl">
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      <div
        className={`flex min-h-screen flex-1 flex-col transition-[padding-left] duration-250 ease-out ${
          sidebarCollapsed ? 'lg:pl-[76px]' : 'lg:pl-[264px]'
        }`}
      >
        <header className="bsm-topbar sticky top-0 z-20">
          <div className="mx-auto flex h-[64px] max-w-[1440px] items-center justify-between gap-3 px-4 lg:px-7">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="fl-btn fl-btn-secondary !p-2 lg:hidden"
                aria-label="Buka Menu Navigasi"
              >
                <Menu className="h-4 w-4" />
              </button>

              <div className="flex items-center gap-2 lg:hidden">
                <img src={logoSrc} alt="BSM" className="h-7 w-auto object-contain" />
              </div>

              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] font-medium" style={{ color: 'var(--text-3)' }}>
                  <span style={{ color: 'var(--brand-blue)' }} className="font-semibold">
                    {settings.app_name}
                  </span>
                  <ChevronRight className="h-3 w-3" />
                  <span className="truncate">{currentPage.crumb}</span>
                </div>
                <h1 className="font-display truncate text-[15px] font-bold sm:text-base" style={{ color: 'var(--text)' }}>
                  {currentPage.title}
                </h1>
              </div>
            </div>

            <div className="hidden w-full max-w-[300px] md:block lg:max-w-[330px]">
              <AutocompleteCombobox
                options={globalSearchOptions}
                value={globalQuery}
                onChange={setGlobalQuery}
                onSelect={handleGlobalSearchSelect}
                placeholder="Cari karyawan, NIB, area, atau menu..."
                openOnFocus
                compact
                headerLabel="Pencarian Cepat HRIS"
                ariaLabel="Pencarian Cepat HRIS"
              />
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {selectedOffice && (
                <div className="saas-chip hidden xl:inline-flex">
                  <span>{selectedOffice.kode_kantor}</span>
                  <span className="max-w-[110px] truncate">{selectedOffice.nama_area}</span>
                  <button
                    type="button"
                    onClick={() => setSelectedOfficeId(null)}
                    className="rounded-full p-0.5 transition hover:bg-black/10 cursor-pointer"
                    title="Reset Filter Area"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}

              <div
                className="hidden items-center gap-2 rounded-lg px-2.5 py-1 text-xs sm:inline-flex"
                style={{
                  background: 'var(--surface-2)',
                  border: '1px solid var(--line)',
                }}
                title={`${liveBadgeConfig.title} · Mode: ${runtimeMode === 'cloudflare-pages' ? 'Event-Driven ETag' : 'Local SSE'}`}
              >
                <span className={`bsm-live-status !border-0 !bg-transparent !p-0 ${liveBadgeConfig.cls}`}>
                  <span className="bsm-live-dot !h-2 !w-2">
                    <span className="bsm-live-dot-core !h-2 !w-2" style={{ background: liveBadgeConfig.dot }} />
                  </span>
                  <span>{connectionState === 'connected' ? (runtimeMode === 'cloudflare-pages' ? 'Sinkron' : 'Live') : liveBadgeConfig.label}</span>
                </span>
                <span className="font-mono-num text-[11px] font-medium" style={{ color: 'var(--text-3)' }}>
                  {lastUpdated ? lastUpdated.toLocaleTimeString('id-ID', { hour12: false }) : '--:--:--'}
                </span>
              </div>

              <button
                type="button"
                onClick={() =>
                  openPdfReport(
                    activeTab === 'resign'
                      ? 'resigned'
                      : activeTab === 'cetak-pkwt'
                        ? 'pkwt'
                        : activeTab === 'kantor'
                          ? 'offices'
                          : 'active'
                  )
                }
                className="fl-btn fl-btn-secondary !px-2.5 !py-1.5 !text-xs"
                title="Download Laporan Database PDF (Ceklis Kolom)"
              >
                <Download className="h-3.5 w-3.5" style={{ color: 'var(--brand-blue)' }} />
                <span className="hidden lg:inline">PDF</span>
              </button>

              <button
                type="button"
                onClick={() => refreshAll(false, true)}
                className="fl-btn fl-btn-secondary !px-2.5 !py-1.5 !text-xs"
                title="Cek & Sinkronkan Data Terbaru"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span className="hidden lg:inline">Sync</span>
              </button>

              <button
                type="button"
                onClick={lockWebsite}
                className="fl-btn fl-btn-secondary !px-2.5 !py-1.5 !text-xs"
                title="Kunci Website (Ctrl+Shift+L)"
                aria-label="Kunci Layar Website"
              >
                <Lock className="h-3.5 w-3.5" style={{ color: 'var(--text-2)' }} />
                <span className="hidden xl:inline">Kunci</span>
              </button>

              <button
                type="button"
                role="switch"
                aria-checked={theme === 'dark'}
                data-mode={theme}
                onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
                className="bsm-theme-toggle"
                title={theme === 'light' ? 'Mode Terang aktif — Klik untuk Dark Mode' : 'Mode Gelap aktif — Klik untuk Light Mode'}
                aria-label="Ganti Tema Light / Dark Mode"
              >
                <span className="bsm-theme-thumb" />
                <span
                  className="bsm-theme-icon"
                  style={{
                    color: theme === 'light' ? '#ffffff' : 'var(--text-3)',
                    transform: theme === 'light' ? 'scale(1) rotate(0deg)' : 'scale(0.85) rotate(-25deg)',
                  }}
                >
                  <Sun className="h-3.5 w-3.5" />
                </span>
                <span
                  className="bsm-theme-icon"
                  style={{
                    color: theme === 'dark' ? '#ffffff' : 'var(--text-3)',
                    transform: theme === 'dark' ? 'scale(1) rotate(0deg)' : 'scale(0.85) rotate(25deg)',
                  }}
                >
                  <Moon className="h-3.5 w-3.5" />
                </span>
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-5 lg:px-7 lg:py-6">
          <div key={activeTab} className="bsm-page-enter">
            {activeTab === 'dashboard' && (
              <DashboardView
                data={dashboard}
                loading={loading}
                offices={offices}
                activities={activities}
                connectionState={connectionState}
                lastUpdated={lastUpdated}
                selectedOfficeId={selectedOfficeId}
                monthsRange={monthsRange}
                onChangeOffice={setSelectedOfficeId}
                onChangeMonths={setMonthsRange}
                onOpenExtendModal={(emp) => setExtendEmp(emp)}
                onOpenPkwtPreview={(emp) => setPreviewState({ emp, pkwt: emp.current_pkwt })}
                onOpenDetail={(emp) => setDetailEmp(emp)}
                onOpenTerminate={(emp) => setResignTargets([emp])}
                onJumpToEmployees={(officeId, contractStatus, jabatan) => {
                  setSelectedOfficeId(officeId);
                  setContractFilter(contractStatus || 'all');
                  setJabatanJumpFilter(jabatan || '');
                  setActiveTab('karyawan');
                }}
                onJumpToResignArchive={(officeId) => {
                  setSelectedOfficeId(officeId);
                  setActiveTab('resign');
                }}
                onOpenSettings={() => setActiveTab('pengaturan')}
              />
            )}

            {activeTab === 'karyawan' && (
              <EmployeesView
                employees={employees}
                offices={offices}
                loading={loading}
                officeFilter={selectedOfficeId}
                contractFilter={contractFilter}
                initialSearch={jabatanJumpFilter}
                onChangeOfficeFilter={setSelectedOfficeId}
                onChangeContractFilter={setContractFilter}
                onClearInitialSearch={() => setJabatanJumpFilter('')}
                onOpenCreate={() => {
                  setEditingEmp(null);
                  setEmpFormOpen(true);
                }}
                onOpenEdit={(emp) => {
                  setEditingEmp(emp);
                  setEmpFormOpen(true);
                }}
                onOpenDetail={(emp) => setDetailEmp(emp)}
                onOpenExtend={(emp) => setExtendEmp(emp)}
                onOpenPkwtPreview={(emp) => setPreviewState({ emp, pkwt: emp.current_pkwt })}
                onOpenResignBatch={(selected) => setResignTargets(selected)}
                onDeleteEmployee={handleDeleteEmployee}
                onOpenPdfReport={() => openPdfReport('active')}
              />
            )}

            {activeTab === 'cetak-pkwt' && (
              <CetakPkwtView
                employees={employees}
                offices={offices}
                pkwtList={pkwtList}
                signer={signer}
                settings={settings}
                docFont={docFont}
                onChangeDocFont={setDocFont}
                onChangeSigner={setSigner}
                onOpenExtend={(emp) => setExtendEmp(emp)}
                onRefresh={() => refreshAll(true)}
                onNotify={notify}
              />
            )}

            {activeTab === 'resign' && (
              <ResignArchiveView
                employees={employees}
                offices={offices}
                loading={loading}
                officeFilter={selectedOfficeId}
                onChangeOfficeFilter={setSelectedOfficeId}
                onOpenDetail={(emp) => setDetailEmp(emp)}
                onOpenEditResign={(emp) => setEditingResignEmp(emp)}
                onOpenCancelResign={(emp) => setCancelResignEmp(emp)}
                onOpenPkwtPreview={(emp) => setPreviewState({ emp, pkwt: emp.current_pkwt })}
                onDeleteEmployee={handleDeleteEmployee}
                onOpenPdfReport={() => openPdfReport('resigned')}
              />
            )}

            {activeTab === 'kantor' && (
              <OfficesView
                offices={offices}
                settings={settings}
                onCreateOffice={async (payload) => {
                  await api.createOffice(payload);
                  await refreshAll(true);
                  notify('Database kantor cabang baru berhasil disimpan.');
                }}
                onUpdateOffice={async (id, payload) => {
                  await api.updateOffice(id, payload);
                  await refreshAll(true);
                  notify('Perubahan database kantor berhasil disimpan.');
                }}
                onDeleteOffice={handleDeleteOffice}
              />
            )}

            {activeTab === 'pengaturan' && (
              <SettingsView
                settings={settings}
                authUser={authUser}
                positions={positions}
                religions={religions}
                offices={offices}
                onSaveSettings={async (payload) => {
                  const next = await api.updateSettings(payload);
                  setSettings(next);
                  setSigner({
                    nama: next.pihak1_nama,
                    jabatan: next.pihak1_jabatan,
                    alamat: next.pihak1_alamat,
                  });
                  await refreshAll(true);
                  notify('Pengaturan sistem berhasil disimpan.');
                }}
                onPositionsChanged={async () => {
                  const latest = await api.getPositions();
                  setPositions(latest);
                }}
                onReligionsChanged={async () => {
                  const latest = await api.getReligions();
                  setReligions(latest);
                }}
                onOfficesChanged={async () => {
                  await refreshAll(true, true);
                }}
                onDataChanged={async () => {
                  await refreshAll(true, true);
                }}
                onOpenOffices={() => setActiveTab('kantor')}
                onNotify={(msg, type) => notify(msg, type === 'error' ? 'err' : 'ok')}
              />
            )}
          </div>
        </main>
      </div>

      <EmployeeFormModal
        open={empFormOpen}
        editing={editingEmp}
        offices={offices}
        positions={positions}
        religions={religions}
        settings={settings}
        onClose={() => setEmpFormOpen(false)}
        onSaved={async () => {
          await refreshAll(true);
          notify(editingEmp ? 'Data karyawan berhasil diperbarui.' : 'Karyawan baru & PKWT 1 berhasil disimpan.');
        }}
      />

      <PdfReportModal
        open={pdfReportOpen}
        initialDataset={pdfReportDataset}
        employees={employees}
        offices={offices}
        pkwtList={pkwtList}
        settings={settings}
        authUser={authUser}
        onClose={() => setPdfReportOpen(false)}
        onNotify={(msg, type) => notify(msg, type)}
      />

      <ExtendPkwtModal
        employee={extendEmp}
        settings={settings}
        onClose={() => setExtendEmp(null)}
        onExtended={async (updatedEmp, openPreviewAfter) => {
          await refreshAll(true);
          notify(`Berhasil memperpanjang ${updatedEmp.nama_karyawan} ke ${updatedEmp.current_pkwt_label}.`);
          if (openPreviewAfter) {
            setPreviewState({ emp: updatedEmp, pkwt: updatedEmp.current_pkwt });
          }
        }}
      />

      <ResignModal
        targets={resignTargets}
        onClose={() => setResignTargets([])}
        onProcessed={async () => {
          await refreshAll(true);
          notify('Pemberhentian / offboarding karyawan berhasil diproses ke Database Keluar.');
        }}
      />

      <EditResignModal
        employee={editingResignEmp}
        onClose={() => setEditingResignEmp(null)}
        onSaved={async () => {
          await refreshAll(true);
          notify('Data karyawan keluar berhasil diperbarui.');
        }}
      />

      <CancelResignModal
        employee={cancelResignEmp}
        onClose={() => setCancelResignEmp(null)}
        onConfirmed={async (emp) => {
          await refreshAll(true);
          notify(`Status keluar dibatalkan — ${emp.nama_karyawan} (${emp.nib}) kembali Aktif tanpa duplikasi.`);
        }}
      />

      <EmployeeDetailDrawer
        employee={detailEmp}
        onClose={() => setDetailEmp(null)}
        onOpenEdit={(emp) => {
          setDetailEmp(null);
          setEditingEmp(emp);
          setEmpFormOpen(true);
        }}
        onOpenExtend={(emp) => setExtendEmp(emp)}
        onOpenTerminate={(emp) => {
          setDetailEmp(null);
          setResignTargets([emp]);
        }}
        onOpenEditResign={(emp) => {
          setDetailEmp(null);
          setEditingResignEmp(emp);
        }}
        onOpenCancelResign={(emp) => {
          setDetailEmp(null);
          setCancelResignEmp(emp);
        }}
        onOpenPkwtPreview={(emp, pkwt) => setPreviewState({ emp, pkwt: pkwt || emp.current_pkwt })}
        onDeletePkwt={handleDeletePkwt}
      />

      <PkwtPreviewModal
        employee={previewState?.emp || null}
        initialPkwt={previewState?.pkwt || null}
        signer={signer}
        settings={settings}
        docFont={docFont}
        onChangeDocFont={setDocFont}
        onClose={() => setPreviewState(null)}
      />

      {toast && (
        <div
          key={toast.id}
          role="status"
          aria-live="polite"
          className="bsm-crud-popup fixed top-5 left-1/2 z-[70] w-[calc(100%-2rem)] max-w-md overflow-hidden rounded-2xl shadow-2xl"
          style={{
            background: 'var(--elevated)',
            border: `1.5px solid ${toast.type === 'err' ? 'var(--red-border)' : 'var(--green-border)'}`,
            boxShadow: 'var(--shadow-float)',
          }}
        >
          <div className="flex items-start gap-3.5 p-4">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
              style={{
                background: toast.type === 'err' ? 'var(--red-bg)' : 'var(--green-bg)',
                color: toast.type === 'err' ? 'var(--red)' : 'var(--green)',
              }}
            >
              {toast.type === 'err' ? <AlertTriangle className="h-5 w-5" /> : <CheckCircle2 className="h-5 w-5" />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-display text-sm font-bold" style={{ color: 'var(--text)' }}>
                {toast.title}
              </div>
              <p className="mt-0.5 text-xs leading-relaxed" style={{ color: 'var(--text-2)' }}>
                {toast.text}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="fl-btn fl-btn-ghost shrink-0 !p-1"
              aria-label="Tutup notifikasi"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="h-1 w-full" style={{ background: 'var(--line)' }}>
            <div
              className="bsm-crud-progress h-full w-full"
              style={{ background: toast.type === 'err' ? 'var(--red)' : 'var(--green)' }}
            />
          </div>
        </div>
      )}

      {screenLocked && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center p-4"
          style={{
            background: 'color-mix(in srgb, var(--bg) 82%, rgba(11, 17, 32, 0.72))',
            backdropFilter: 'blur(14px)',
            WebkitBackdropFilter: 'blur(14px)',
          }}
        >
          <div className="fl-panel bsm-modal-panel w-full max-w-sm space-y-4 p-6">
            <div className="flex items-center gap-3">
              <div
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
                style={{ background: 'var(--brand-blue-soft)', color: 'var(--brand-blue)' }}
              >
                <Lock className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-base font-bold" style={{ color: 'var(--text)' }}>
                  Website Dikunci
                </h2>
                <p className="truncate text-xs" style={{ color: 'var(--text-3)' }}>
                  {authUser.name} · {authUser.email}
                </p>
              </div>
            </div>

            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-2)' }}>
              Sesi kerja Anda tetap tersimpan aman. Masukkan password akun untuk membuka kembali tampilan HRIS.
            </p>

            <form onSubmit={handleUnlockWebsite} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
                  Password Akun
                </label>
                <input
                  type="password"
                  autoFocus
                  value={unlockPassword}
                  onChange={(e) => setUnlockPassword(e.target.value)}
                  placeholder="Masukkan password..."
                  className="fl-input"
                />
              </div>

              {unlockError && (
                <div className="badge-merah rounded-lg px-3 py-2 text-xs font-medium">
                  {unlockError}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="fl-btn fl-btn-ghost !px-2.5 !py-2 !text-xs"
                >
                  <LogOut className="h-3.5 w-3.5" /> Keluar Akun
                </button>
                <button type="submit" disabled={unlockBusy} className="fl-btn fl-btn-primary !px-4 !py-2 !text-xs">
                  <Unlock className="h-3.5 w-3.5" />
                  {unlockBusy ? 'Memverifikasi...' : 'Buka Kunci'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
