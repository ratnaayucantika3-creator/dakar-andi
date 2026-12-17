export interface Office {
  id: number;
  kode_kantor: string;
  nama_area: string;
  nama_kantor: string;
  nama_user?: string;
  alamat_user?: string;
  nama_jalan: string;
  nomor_jalan: string;
  desa: string;
  kecamatan: string;
  kab_kota: string;
  kode_pos: string;
  nama_pimpinan: string;
  no_telp_kacab: string;
  latitude: number;
  longitude: number;
  min_manpower?: number;
  deficit_manpower?: number;
  total_aktif?: number;
  total_resign?: number;
}

export interface PkwtContract {
  id: number;
  employee_id: number;
  pkwt_ke: number;
  nomor_surat: string;
  tanggal_mulai: string;
  durasi_bulan: number;
  tanggal_selesai: string;
  upah_pokok?: number;
  uang_makan?: number;
  keterangan: string;
  created_at?: string;
}

export interface PkwtListItem extends PkwtContract {
  employee_nama: string;
  employee_nib: string;
  employee_jabatan: string;
  employee_status: 'aktif' | 'keluar';
  office_id: number;
  nama_area: string;
  kode_kantor: string;
  employee: Employee;
}

export interface PkwtSignerConfig {
  nama: string;
  jabatan: string;
  alamat: string;
}

export type ExitCategory =
  | 'Resign'
  | 'Mengundurkan Diri'
  | 'Dikeluarkan'
  | 'Habis Kontrak'
  | 'Berhenti Sebelum Habis Kontrak';

export type PkwtDocFont = 'Calibri' | 'Times New Roman';
export type AppTheme = 'light' | 'dark';
export type LiveConnectionState = 'connected' | 'reconnecting' | 'disconnected';

export interface Resignation {
  id: number;
  employee_id: number;
  kategori_keluar: ExitCategory;
  tanggal_resign: string;
  alasan: string;
  keterangan_tambahan?: string;
  diproses_oleh: string;
}

export interface ResignationHistoryItem {
  id: number;
  employee_id: number;
  kategori_keluar: ExitCategory | string;
  tanggal_resign: string;
  alasan: string;
  keterangan_tambahan: string;
  status_riwayat: 'aktif_keluar' | 'dibatalkan';
  dibatalkan_pada: string | null;
  alasan_pembatalan: string;
  diproses_oleh: string;
  created_at: string;
}

export interface ActivityLog {
  id: number;
  event_type: string;
  entity_type: string;
  entity_id: number | null;
  employee_name: string;
  employee_nib: string;
  actor: string;
  summary: string;
  details: string;
  created_at: string;
}

export type ContractStatus = 'merah' | 'kuning' | 'hijau' | 'arsip';

export interface Employee {
  id: number;
  office_id: number;
  nama_karyawan: string;
  jabatan: string;
  nib: string;
  no_ktp: string;
  tempat_lahir: string;
  tanggal_lahir: string;
  alamat: string;
  no_hp: string;
  jenis_kelamin: 'Laki-laki' | 'Perempuan';
  agama: string;
  status_pernikahan: string;
  bank: string;
  no_rekening: string;
  rekening_pribadi: string;
  note: 'BSM' | 'Handover';
  no_kpk_bpjstk: string;
  no_jkn_bpjs_kes: string;
  status_karyawan: 'aktif' | 'keluar';

  kode_kantor: string;
  nama_area: string;
  nama_kantor: string;
  nama_pimpinan: string;
  no_telp_kacab: string;
  office: Office | null;
  join_date: string | null;
  masa_kerja: string;
  masa_kerja_hari: number;
  pkwt_count: number;
  current_pkwt: PkwtContract | null;
  current_pkwt_ke: number;
  current_pkwt_label: string;
  current_durasi_bulan: number;
  current_tanggal_mulai: string | null;
  current_tanggal_selesai: string | null;
  sisa_kontrak_hari: number | null;
  status_sisa_kontrak: ContractStatus;
  pkwt_history: PkwtContract[];
  resignation: Resignation | null;
  resignation_history?: ResignationHistoryItem[];
  kategori_keluar: Resignation['kategori_keluar'] | null;
  tanggal_resign: string | null;
  alasan_keluar: string | null;
  keterangan_keluar?: string;
}

export interface MapPoint extends Office {
  min_manpower: number;
  deficit_manpower: number;
  total_aktif: number;
  total_resign: number;
  kontrak_merah: number;
  kontrak_kuning: number;
  kontrak_hijau: number;
  bsm_count: number;
  handover_count: number;
  severity: 'merah' | 'kuning' | 'hijau';
}

export interface DashboardData {
  liveAt: string;
  filterOfficeId: number | null;
  kpi: {
    totalAktif: number;
    totalResign: number;
    totalBsm: number;
    totalHandover: number;
    kontrakMerah: number;
    kontrakKuning: number;
    kontrakHijau: number;
    totalArea: number;
    totalUnderstaffed?: number;
    totalDeficitManpower?: number;
  };
  mapPoints: MapPoint[];
  understaffedAreas?: MapPoint[];
  jabatanChart: Array<{ jabatan: string; total: number }>;
  joinVsResignChart: Array<{ key: string; label: string; join: number; resign: number }>;
  exitCategories: Array<{ kategori: string; total: number }>;
  urgentContracts: Employee[];
  resignedPreview: Employee[];
}

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  avatar_url: string;
  auth_provider: 'google' | 'email';
  role: 'master' | 'admin';
  status: 'active' | 'pending' | 'disabled';
  approved_by: string;
  approved_at: string | null;
  created_at: string;
}

export interface AuthMeta {
  masterCount: number;
  maxMaster: number;
  masterSlotsLeft: number;
  googleOAuthEnabled: boolean;
  supabaseUrl: string;
}

export interface PositionItem {
  id: number;
  nama_jabatan: string;
  departemen: string;
  created_at?: string;
}

export interface ReligionItem {
  id: number;
  nama_agama: string;
  created_at?: string;
}

export interface AppSettings {
  app_name: string;
  company_name: string;
  company_short: string;
  company_tagline: string;
  company_website: string;
  pihak1_nama: string;
  pihak1_jabatan: string;
  pihak1_alamat: string;
  default_user_name: string;
  default_user_address: string;
  default_user_code: string;
  pkwt_number_prefix: string;
  default_upah_pokok: number;
  default_uang_makan: number;
  contract_critical_days: number;
  contract_warning_days: number;
}

export type ActiveTab = 'dashboard' | 'karyawan' | 'cetak-pkwt' | 'resign' | 'kantor' | 'pengaturan';

export interface TransactionLogItem {
  id: number;
  tx_id: string;
  action_type: 'INSERT' | 'UPDATE' | 'DELETE' | 'RESIGN' | 'RESTORE' | string;
  entity_type: string;
  entity_id: number | null;
  actor: string;
  summary: string;
  rolled_back: boolean;
  can_rollback: boolean;
  rolled_back_at: string | null;
  rolled_back_by: string;
  archived_to_file?: string;
  created_at: string;
}

export interface TransactionBackupFile {
  filename: string;
  sizeBytes: number;
  createdAt: string;
}

export interface TransactionStorageStatus {
  runtime: 'local-sqlite' | 'cloudflare-pages' | string;
  backupDir: string;
  disk: {
    totalBytes: number;
    freeBytes: number;
    usedBytes: number;
    freePct: number;
    usedPct: number;
    lowSpace: boolean;
  };
  dbSizeMb: number;
  dbThresholdMb: number;
  totalTransactions: number;
  olderThan30DaysCount: number;
  oldestTransactionAt: string | null;
  needsBackup: boolean;
  triggerReason: string | null;
  files: TransactionBackupFile[];
}

export interface BootstrapPayload {
  syncVersion: number;
  etag: string;
  runtime: 'local-sqlite' | 'cloudflare-pages' | string;
  offices: Office[];
  employees: Employee[];
  pkwts: PkwtListItem[];
  dashboard: DashboardData;
  activities: ActivityLog[];
  settings: AppSettings;
  positions: PositionItem[];
  religions: ReligionItem[];
}
