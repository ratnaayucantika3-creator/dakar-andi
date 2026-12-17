import React, { useEffect, useState } from 'react';
import {
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Crown,
  Database,
  Download,
  Edit3,
  ExternalLink,
  FileSignature,
  Globe2,
  HardDrive,
  History,
  KeyRound,
  Lock,
  MapPin,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  Sliders,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { api } from '../api';
import type {
  AppSettings,
  AuthUser,
  Office,
  PositionItem,
  ReligionItem,
  TransactionLogItem,
  TransactionStorageStatus,
} from '../types';
import { AutocompleteCombobox } from './AutocompleteCombobox';
import { RupiahInput } from './RupiahInput';

interface SettingsViewProps {
  settings: AppSettings;
  authUser: AuthUser;
  positions: PositionItem[];
  religions: ReligionItem[];
  offices: Office[];
  onSaveSettings: (payload: Partial<AppSettings>) => Promise<void>;
  onPositionsChanged: () => Promise<void>;
  onReligionsChanged: () => Promise<void>;
  onOfficesChanged?: () => Promise<void>;
  onDataChanged?: () => Promise<void>;
  onOpenOffices?: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const Req = () => <span className="ml-0.5 font-bold text-red-500">*</span>;

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  authUser,
  positions,
  religions,
  offices,
  onSaveSettings,
  onPositionsChanged,
  onReligionsChanged,
  onOfficesChanged,
  onDataChanged,
  onOpenOffices,
  onNotify,
}) => {
  const [form, setForm] = useState<AppSettings>(settings);
  const [saving, setSaving] = useState(false);

  const [minMpMap, setMinMpMap] = useState<Record<number, number>>({});
  const [savingMinMp, setSavingMinMp] = useState(false);
  const [areaSearch, setAreaSearch] = useState('');

  useEffect(() => {
    const next: Record<number, number> = {};
    for (const o of offices) {
      next[o.id] = o.min_manpower ?? 0;
    }
    setMinMpMap(next);
  }, [offices]);

  const handleSaveMinManpower = async () => {
    setSavingMinMp(true);
    try {
      const items = offices.map((o) => ({
        id: o.id,
        min_manpower: Math.max(0, Math.round(Number(minMpMap[o.id]) || 0)),
      }));
      await api.updateOfficesMinManpower(items);
      if (onOfficesChanged) await onOfficesChanged();
      onNotify(`Target Minimal Manpower untuk ${items.length} area berhasil disimpan.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menyimpan target minimal manpower.', 'error');
    } finally {
      setSavingMinMp(false);
    }
  };

  const [newJabatan, setNewJabatan] = useState('');
  const [newDept, setNewDept] = useState('Operasional');
  const [posBusy, setPosBusy] = useState(false);
  const [editingPosId, setEditingPosId] = useState<number | null>(null);
  const [editPosNama, setEditPosNama] = useState('');
  const [editPosDept, setEditPosDept] = useState('');

  const [newAgama, setNewAgama] = useState('');
  const [relBusy, setRelBusy] = useState(false);
  const [editingRelId, setEditingRelId] = useState<number | null>(null);
  const [editRelNama, setEditRelNama] = useState('');

  const [users, setUsers] = useState<AuthUser[]>([]);
  const [masterMeta, setMasterMeta] = useState({ masterCount: 1, maxMaster: 2 });
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [userActionId, setUserActionId] = useState<number | null>(null);
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserRole, setNewUserRole] = useState<'admin' | 'master'>('admin');
  const [creatingUser, setCreatingUser] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwBusy, setPwBusy] = useState(false);

  const [txItems, setTxItems] = useState<TransactionLogItem[]>([]);
  const [txStorage, setTxStorage] = useState<TransactionStorageStatus | null>(null);
  const [txLoading, setTxLoading] = useState(false);
  const [txFilter, setTxFilter] = useState<string>('all');
  const [rollingBackId, setRollingBackId] = useState<string | null>(null);
  const [backingUpTx, setBackingUpTx] = useState(false);

  const isMaster = authUser.role === 'master';

  const loadTransactions = async (entityFilter = txFilter) => {
    setTxLoading(true);
    try {
      const res = await api.getTransactions(50, entityFilter);
      setTxItems(res.items || []);
      setTxStorage(res.storage || null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal memuat riwayat transaksi.', 'error');
    } finally {
      setTxLoading(false);
    }
  };

  useEffect(() => {
    void loadTransactions(txFilter);
  }, [txFilter]);

  const handleRollbackTx = async (tx: TransactionLogItem) => {
    if (!window.confirm(`Rollback transaksi ${tx.tx_id}?\n"${tx.summary}"\n\nData akan dikembalikan ke kondisi sebelum aksi ini dilakukan.`)) {
      return;
    }
    setRollingBackId(tx.tx_id);
    try {
      const res = await api.rollbackTransaction(tx.tx_id);
      onNotify(`Rollback berhasil: ${res.summary}`);
      await loadTransactions(txFilter);
      if (onDataChanged) await onDataChanged();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal melakukan rollback transaksi.', 'error');
    } finally {
      setRollingBackId(null);
    }
  };

  const handleBackupTransactions = async () => {
    setBackingUpTx(true);
    try {
      const res = await api.runTransactionBackup(true);
      if (res.status) setTxStorage(res.status);
      if (res.backupDoc && res.filename) {
        const blob = new Blob([JSON.stringify(res.backupDoc, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = res.filename;
        a.click();
        URL.revokeObjectURL(url);
      }
      await loadTransactions(txFilter);
      onNotify(`Backup transaksi selesai (${res.filename || 'tersimpan'}, ${res.archivedCount ?? 0} transaksi).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal membuat backup transaksi.', 'error');
    } finally {
      setBackingUpTx(false);
    }
  };

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const loadUsers = async () => {
    if (!isMaster) return;
    setLoadingUsers(true);
    try {
      const [userList, meta] = await Promise.all([api.getUsers(), api.getAuthMeta()]);
      setUsers(userList || []);
      setMasterMeta({ masterCount: meta.masterCount, maxMaster: meta.maxMaster });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal memuat daftar akun.', 'error');
    } finally {
      setLoadingUsers(false);
    }
  };

  useEffect(() => {
    if (isMaster) {
      void loadUsers();
    }
  }, [isMaster]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveSettings(form);
    } finally {
      setSaving(false);
    }
  };

  const handleAddPosition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newJabatan.trim()) return;
    setPosBusy(true);
    try {
      await api.createPosition({
        nama_jabatan: newJabatan.trim(),
        departemen: newDept.trim() || 'Operasional',
      });
      setNewJabatan('');
      setNewDept('Operasional');
      await onPositionsChanged();
      onNotify('Jabatan baru berhasil ditambahkan.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menambah jabatan.', 'error');
    } finally {
      setPosBusy(false);
    }
  };

  const handleSaveEditPosition = async (id: number) => {
    if (!editPosNama.trim()) return;
    setPosBusy(true);
    try {
      await api.updatePosition(id, {
        nama_jabatan: editPosNama.trim(),
        departemen: editPosDept.trim() || 'Operasional',
      });
      setEditingPosId(null);
      await onPositionsChanged();
      onNotify('Data jabatan diperbarui.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal memperbarui jabatan.', 'error');
    } finally {
      setPosBusy(false);
    }
  };

  const handleDeletePosition = async (pos: PositionItem) => {
    if (!window.confirm(`Hapus jabatan "${pos.nama_jabatan}" dari daftar master jabatan?`)) return;
    setPosBusy(true);
    try {
      await api.deletePosition(pos.id);
      await onPositionsChanged();
      onNotify(`Jabatan "${pos.nama_jabatan}" dihapus.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menghapus jabatan.', 'error');
    } finally {
      setPosBusy(false);
    }
  };

  const handleAddReligion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAgama.trim()) return;
    setRelBusy(true);
    try {
      await api.createReligion({ nama_agama: newAgama.trim() });
      setNewAgama('');
      await onReligionsChanged();
      onNotify('Data agama baru berhasil ditambahkan.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menambah data agama.', 'error');
    } finally {
      setRelBusy(false);
    }
  };

  const handleSaveEditReligion = async (id: number) => {
    if (!editRelNama.trim()) return;
    setRelBusy(true);
    try {
      await api.updateReligion(id, { nama_agama: editRelNama.trim() });
      setEditingRelId(null);
      await onReligionsChanged();
      onNotify('Data agama diperbarui.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal memperbarui data agama.', 'error');
    } finally {
      setRelBusy(false);
    }
  };

  const handleDeleteReligion = async (rel: ReligionItem) => {
    if (!window.confirm(`Hapus "${rel.nama_agama}" dari daftar master agama?`)) return;
    setRelBusy(true);
    try {
      await api.deleteReligion(rel.id);
      await onReligionsChanged();
      onNotify(`Agama "${rel.nama_agama}" dihapus.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menghapus agama.', 'error');
    } finally {
      setRelBusy(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUserName.trim() || !newUserEmail.trim() || newUserPassword.length < 6) {
      onNotify('Nama, username/email, dan password (min. 6 karakter) wajib diisi.', 'error');
      return;
    }
    setCreatingUser(true);
    try {
      const created = await api.createUser({
        name: newUserName.trim(),
        email: newUserEmail.trim(),
        password: newUserPassword,
        role: newUserRole,
      });
      setNewUserName('');
      setNewUserEmail('');
      setNewUserPassword('');
      setNewUserRole('admin');
      await loadUsers();
      onNotify(`Akun ${created.role.toUpperCase()} "${created.name}" (${created.email}) berhasil dibuat dan langsung aktif.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal membuat akun baru.', 'error');
    } finally {
      setCreatingUser(false);
    }
  };

  const handleApproveUser = async (user: AuthUser) => {
    setUserActionId(user.id);
    try {
      await api.approveUser(user.id);
      await loadUsers();
      onNotify(`Akun Admin "${user.name}" disetujui dan sekarang aktif.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menyetujui akun.', 'error');
    } finally {
      setUserActionId(null);
    }
  };

  const handleToggleUser = async (user: AuthUser) => {
    const nextStatus = user.status === 'active' ? 'disabled' : 'active';
    const verb = nextStatus === 'disabled' ? 'menonaktifkan' : 'mengaktifkan kembali';
    if (!window.confirm(`Yakin ingin ${verb} akun "${user.name}" (${user.email})?`)) return;
    setUserActionId(user.id);
    try {
      await api.toggleUserStatus(user.id);
      await loadUsers();
      onNotify(`Akun "${user.name}" berhasil ${nextStatus === 'disabled' ? 'dinonaktifkan' : 'diaktifkan kembali'}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal mengubah status akun.', 'error');
    } finally {
      setUserActionId(null);
    }
  };

  const handleDeleteUser = async (user: AuthUser) => {
    if (!window.confirm(`Hapus permanen akun "${user.name}" (${user.email})?`)) return;
    setUserActionId(user.id);
    try {
      await api.deleteUser(user.id);
      await loadUsers();
      onNotify(`Akun "${user.name}" telah dihapus permanen.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menghapus akun.', 'error');
    } finally {
      setUserActionId(null);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      onNotify('Password baru minimal 6 karakter.', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      onNotify('Konfirmasi password baru tidak sama.', 'error');
      return;
    }
    setPwBusy(true);
    try {
      const res = await api.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onNotify(res.message || 'Password berhasil diperbarui.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal memperbarui password.', 'error');
    } finally {
      setPwBusy(false);
    }
  };

  const pendingUsers = users.filter((u) => u.status === 'pending');

  return (
    <div className="space-y-5">
      <div className="fl-panel flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex items-center gap-3">
          <div
            className="flex h-10 w-10 items-center justify-center rounded-xl"
            style={{ background: 'var(--brand-blue-soft)', color: 'var(--brand-blue)' }}
          >
            <Sliders className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-base font-bold" style={{ color: 'var(--text)' }}>
              Pengaturan Sistem, Master Jabatan &amp; Manajemen Akses
            </h2>
            <p className="text-xs" style={{ color: 'var(--text-3)' }}>
              Atur identitas perusahaan, default kontrak SPKWT, master daftar jabatan, serta kelola persetujuan &amp; keamanan akun.
            </p>
          </div>
        </div>
        <div
          className="inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold"
          style={{
            background: isMaster ? 'var(--brand-blue-soft)' : 'var(--surface-2)',
            color: isMaster ? 'var(--brand-blue)' : 'var(--text-2)',
            border: '1px solid var(--line)',
          }}
        >
          {isMaster ? <Crown className="h-3.5 w-3.5" /> : <Shield className="h-3.5 w-3.5" />}
          <span>{authUser.name}</span>
          <span className="rounded px-1.5 py-0.5 text-[10px] font-bold uppercase" style={{ background: 'var(--surface)' }}>
            {authUser.role}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <form onSubmit={handleSave} className="space-y-4 xl:col-span-7">
          <div className="fl-panel space-y-4 p-5">
            <div className="flex items-center gap-2.5 pb-2" style={{ borderBottom: '1px solid var(--line)' }}>
              <Building2 className="h-4 w-4" style={{ color: 'var(--brand-blue)' }} />
              <div>
                <h3 className="font-display text-sm font-bold" style={{ color: 'var(--text)' }}>
                  1. Identitas Perusahaan &amp; Aplikasi
                </h3>
                <p className="text-[11px]" style={{ color: 'var(--text-3)' }}>
                  Nama aplikasi, nama badan hukum resmi, tagline, dan portal perusahaan.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
                  Nama Aplikasi (Sidebar)<Req />
                </label>
                <input
                  required
                  value={form.app_name}
                  onChange={(e) => setForm({ ...form, app_name: e.target.value })}
                  className="fl-input"
                  placeholder="Data Karyawan BSM"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
                  Singkatan Perusahaan<Req />
                </label>
                <input
                  required
                  value={form.company_short}
                  onChange={(e) => setForm({ ...form, company_short: e.target.value })}
                  className="fl-input"
                  placeholder="BSM"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
                  Nama Resmi Perusahaan (Kop &amp; Isi SPKWT)<Req />
                </label>
                <input
                  required
                  value={form.company_name}
                  onChange={(e) => setForm({ ...form, company_name: e.target.value })}
                  className="fl-input"
                  placeholder="PT. Bintang Service Management"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
                  Tagline / Subjudul
                </label>
                <input
                  value={form.company_tagline}
                  onChange={(e) => setForm({ ...form, company_tagline: e.target.value })}
                  className="fl-input"
                  placeholder="Service By Heart"
                />
              </div>
            </div>
          </div>

          <div className="fl-panel space-y-4 p-5">
            <div className="flex items-center gap-2.5 pb-2" style={{ borderBottom: '1px solid var(--line)' }}>
              <FileSignature className="h-4 w-4" style={{ color: 'var(--brand-blue)' }} />
              <div>
                <h3 className="font-display text-sm font-bold" style={{ color: 'var(--text)' }}>
                  2. Penandatangan Pihak Pertama (SPKWT)
                </h3>
                <p className="text-[11px]" style={{ color: 'var(--text-3)' }}>
                  Otomatis diisikan pada Pihak Pertama &amp; kolom tanda tangan surat kontrak PKWT (.docx &amp; PDF).
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
                  Nama Pihak Pertama<Req />
                </label>
                <input
                  required
                  value={form.pihak1_nama}
                  onChange={(e) => setForm({ ...form, pihak1_nama: e.target.value })}
                  className="fl-input"
                  placeholder="Nama penandatangan Pihak Pertama"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
                  Jabatan Pihak Pertama<Req />
                </label>
                <input
                  required
                  value={form.pihak1_jabatan}
                  onChange={(e) => setForm({ ...form, pihak1_jabatan: e.target.value })}
                  className="fl-input"
                  placeholder="HR Manager"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
                  Alamat Kantor Pusat / Pihak Pertama<Req />
                </label>
                <textarea
                  rows={2}
                  required
                  value={form.pihak1_alamat}
                  onChange={(e) => setForm({ ...form, pihak1_alamat: e.target.value })}
                  className="fl-input"
                  placeholder="Alamat kantor pusat / Pihak Pertama"
                />
              </div>
            </div>
          </div>

          <div className="fl-panel space-y-4 p-5">
            <div className="flex items-center gap-2.5 pb-2" style={{ borderBottom: '1px solid var(--line)' }}>
              <Sliders className="h-4 w-4" style={{ color: 'var(--brand-blue)' }} />
              <div>
                <h3 className="font-display text-sm font-bold" style={{ color: 'var(--text)' }}>
                  3. Default Mitra / User, Nomor Surat &amp; Upah SPKWT
                </h3>
                <p className="text-[11px]" style={{ color: 'var(--text-3)' }}>
                  Nilai awal ketika menambah karyawan, perpanjangan kontrak PKWT, atau menambah kantor cabang baru.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
                  Nama Mitra / User Default<Req />
                </label>
                <input
                  required
                  value={form.default_user_name}
                  onChange={(e) => setForm({ ...form, default_user_name: e.target.value })}
                  className="fl-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
                  Kode Mitra di Nomor Surat<Req />
                </label>
                <input
                  required
                  value={form.default_user_code}
                  onChange={(e) => setForm({ ...form, default_user_code: e.target.value })}
                  className="fl-input font-mono-num"
                  placeholder="Kode mitra pada nomor surat"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
                  Alamat Kantor Pusat Mitra / User (Pasal 2.2)<Req />
                </label>
                <input
                  required
                  value={form.default_user_address}
                  onChange={(e) => setForm({ ...form, default_user_address: e.target.value })}
                  className="fl-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
                  Prefix Kode Nomor SPKWT<Req />
                </label>
                <input
                  required
                  value={form.pkwt_number_prefix}
                  onChange={(e) => setForm({ ...form, pkwt_number_prefix: e.target.value })}
                  className="fl-input font-mono-num"
                  placeholder="SHRD-SPKWT"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
                  Default Upah Pokok<Req />
                </label>
                <RupiahInput
                  required
                  value={form.default_upah_pokok}
                  onChange={(v) => setForm({ ...form, default_upah_pokok: v })}
                  suffix="/ bln"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
                  Default Uang Makan<Req />
                </label>
                <RupiahInput
                  required
                  value={form.default_uang_makan}
                  onChange={(v) => setForm({ ...form, default_uang_makan: v })}
                  suffix="/ hari"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
                    Kritis (Hari)<Req />
                  </label>
                  <input
                    required
                    type="number"
                    min={1}
                    max={90}
                    value={form.contract_critical_days}
                    onChange={(e) => setForm({ ...form, contract_critical_days: Number(e.target.value) || 14 })}
                    className="fl-input font-mono-num"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
                    Peringatan (Hari)<Req />
                  </label>
                  <input
                    required
                    type="number"
                    min={1}
                    max={180}
                    value={form.contract_warning_days}
                    onChange={(e) => setForm({ ...form, contract_warning_days: Number(e.target.value) || 30 })}
                    className="fl-input font-mono-num"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-2" style={{ borderTop: '1px solid var(--line)' }}>
              <button type="submit" disabled={saving} className="fl-btn fl-btn-primary">
                <Save className="h-4 w-4" />
                {saving ? 'Menyimpan...' : 'Simpan Pengaturan Sistem'}
              </button>
            </div>
          </div>
        </form>

        <div className="space-y-4 xl:col-span-5">
          <div className="fl-panel space-y-4 p-5">
            <div className="flex items-center justify-between pb-2" style={{ borderBottom: '1px solid var(--line)' }}>
              <div className="flex items-center gap-2.5">
                <Briefcase className="h-4 w-4" style={{ color: 'var(--brand-blue)' }} />
                <div>
                  <h3 className="font-display text-sm font-bold" style={{ color: 'var(--text)' }}>
                    Master Daftar Jabatan ({positions.length})
                  </h3>
                  <p className="text-[11px]" style={{ color: 'var(--text-3)' }}>
                    Daftar pilihan jabatan pada form input karyawan &amp; kontrak SPKWT.
                  </p>
                </div>
              </div>
            </div>

            <form onSubmit={handleAddPosition} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
              <div className="sm:col-span-6">
                <input
                  required
                  value={newJabatan}
                  onChange={(e) => setNewJabatan(e.target.value)}
                  placeholder="Nama jabatan baru..."
                  className="fl-input !py-2 text-xs"
                />
              </div>
              <div className="sm:col-span-4">
                <input
                  value={newDept}
                  onChange={(e) => setNewDept(e.target.value)}
                  placeholder="Departemen"
                  className="fl-input !py-2 text-xs"
                />
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={posBusy || !newJabatan.trim()}
                  className="fl-btn fl-btn-primary w-full justify-center !px-2.5 !py-2 text-xs"
                  title="Tambah Jabatan"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </form>

            <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
              {positions.map((pos) => {
                const isEditing = editingPosId === pos.id;
                return (
                  <div
                    key={pos.id}
                    className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs transition"
                    style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}
                  >
                    {isEditing ? (
                      <div className="flex flex-1 flex-wrap items-center gap-1.5">
                        <input
                          value={editPosNama}
                          onChange={(e) => setEditPosNama(e.target.value)}
                          className="fl-input flex-1 !py-1 text-xs"
                          autoFocus
                        />
                        <input
                          value={editPosDept}
                          onChange={(e) => setEditPosDept(e.target.value)}
                          className="fl-input w-28 !py-1 text-xs"
                          placeholder="Departemen"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveEditPosition(pos.id)}
                          disabled={posBusy}
                          className="fl-btn fl-btn-primary !p-1.5"
                          title="Simpan"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingPosId(null)}
                          className="fl-btn fl-btn-ghost !p-1.5"
                          title="Batal"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="min-w-0">
                          <div className="truncate font-semibold" style={{ color: 'var(--text)' }}>
                            {pos.nama_jabatan}
                          </div>
                          <div className="text-[10.5px]" style={{ color: 'var(--text-3)' }}>
                            {pos.departemen || 'Operasional'}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPosId(pos.id);
                              setEditPosNama(pos.nama_jabatan);
                              setEditPosDept(pos.departemen || 'Operasional');
                            }}
                            className="fl-btn fl-btn-ghost !p-1.5"
                            title="Edit Jabatan"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeletePosition(pos)}
                            className="fl-btn fl-btn-ghost !p-1.5 hover:!text-[var(--red)]"
                            title="Hapus Jabatan"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="fl-panel space-y-4 p-5">
            <div className="flex items-center justify-between pb-2" style={{ borderBottom: '1px solid var(--line)' }}>
              <div className="flex items-center gap-2.5">
                <Globe2 className="h-4 w-4" style={{ color: 'var(--brand-blue)' }} />
                <div>
                  <h3 className="font-display text-sm font-bold" style={{ color: 'var(--text)' }}>
                    Master Daftar Agama ({religions.length})
                  </h3>
                  <p className="text-[11px]" style={{ color: 'var(--text-3)' }}>
                    Pilihan agama dinamis untuk formulir biodata karyawan &amp; SPKWT.
                  </p>
                </div>
              </div>
            </div>

            <form onSubmit={handleAddReligion} className="flex items-center gap-2">
              <input
                required
                value={newAgama}
                onChange={(e) => setNewAgama(e.target.value)}
                placeholder="Tambah agama baru..."
                className="fl-input flex-1 !py-2 text-xs"
              />
              <button
                type="submit"
                disabled={relBusy || !newAgama.trim()}
                className="fl-btn fl-btn-primary !px-3 !py-2 text-xs"
                title="Tambah Agama"
              >
                <Plus className="h-4 w-4" /> Tambah
              </button>
            </form>

            <div className="flex flex-wrap gap-2">
              {religions.map((rel) => {
                const isEditing = editingRelId === rel.id;
                if (isEditing) {
                  return (
                    <div
                      key={rel.id}
                      className="flex items-center gap-1 rounded-xl px-2 py-1 text-xs"
                      style={{ background: 'var(--surface-2)', border: '1px solid var(--brand-blue)' }}
                    >
                      <input
                        value={editRelNama}
                        onChange={(e) => setEditRelNama(e.target.value)}
                        className="fl-input w-32 !py-0.5 text-xs"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveEditReligion(rel.id)}
                        disabled={relBusy}
                        className="fl-btn fl-btn-primary !p-1"
                        title="Simpan"
                      >
                        <Check className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingRelId(null)}
                        className="fl-btn fl-btn-ghost !p-1"
                        title="Batal"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  );
                }
                return (
                  <div
                    key={rel.id}
                    className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium"
                    style={{ background: 'var(--surface-2)', border: '1px solid var(--line)', color: 'var(--text)' }}
                  >
                    <span>{rel.nama_agama}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingRelId(rel.id);
                        setEditRelNama(rel.nama_agama);
                      }}
                      className="rounded p-0.5 opacity-60 transition hover:opacity-100"
                      title="Edit Agama"
                    >
                      <Edit3 className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteReligion(rel)}
                      className="rounded p-0.5 opacity-60 transition hover:text-[var(--red)] hover:opacity-100"
                      title="Hapus Agama"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="fl-panel space-y-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2" style={{ borderBottom: '1px solid var(--line)' }}>
              <div className="flex items-center gap-2.5">
                <MapPin className="h-4 w-4" style={{ color: 'var(--brand-blue)' }} />
                <div>
                  <h3 className="font-display text-sm font-bold" style={{ color: 'var(--text)' }}>
                    Minimal Manpower &amp; List Area ({offices.length})
                  </h3>
                  <p className="text-[11px]" style={{ color: 'var(--text-3)' }}>
                    Atur batas Minimal Manpower tiap cabang. Cabang yang kurang akan otomatis muncul di Dashboard.
                  </p>
                </div>
              </div>
              {onOpenOffices && (
                <button
                  type="button"
                  onClick={onOpenOffices}
                  className="fl-btn fl-btn-secondary !px-2.5 !py-1.5 text-[11px]"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Kelola Kantor
                </button>
              )}
            </div>

            <AutocompleteCombobox
              options={offices.map((o) => ({
                id: `set-off-${o.id}`,
                label: `[${o.kode_kantor}] ${o.nama_area}`,
                sublabel: `${o.kab_kota} · Min ${o.min_manpower ?? 0} MP`,
                category: `${o.total_aktif ?? 0} Aktif`,
                value: o.nama_area,
              }))}
              value={areaSearch}
              onChange={setAreaSearch}
              placeholder="Cari cabang atau kode kantor..."
              openOnFocus
              compact
              ariaLabel="Cari cabang minimal manpower"
            />

            <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
              {offices
                .filter((o) => {
                  const q = areaSearch.trim().toLowerCase();
                  if (!q) return true;
                  return `${o.kode_kantor} ${o.nama_area} ${o.kab_kota}`.toLowerCase().includes(q);
                })
                .map((o) => {
                  const minVal = minMpMap[o.id] ?? o.min_manpower ?? 0;
                  const aktifVal = o.total_aktif ?? 0;
                  const kurang = minVal > 0 && aktifVal < minVal ? minVal - aktifVal : 0;
                  return (
                    <div
                      key={o.id}
                      className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[11.5px]"
                      style={{
                        background: kurang > 0 ? 'var(--red-bg)' : 'var(--surface-2)',
                        border: `1px solid ${kurang > 0 ? 'var(--red-border)' : 'var(--line)'}`,
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate">
                          <span className="font-mono-num mr-1.5 font-bold" style={{ color: 'var(--brand-blue)' }}>
                            {o.kode_kantor}
                          </span>
                          <span className="font-semibold" style={{ color: 'var(--text)' }}>
                            {o.nama_area}
                          </span>
                        </div>
                        <div className="font-mono-num mt-0.5 flex items-center gap-2 text-[10.5px]" style={{ color: 'var(--text-3)' }}>
                          <span>Aktif: <strong style={{ color: 'var(--text)' }}>{aktifVal}</strong> org</span>
                          {kurang > 0 && (
                            <span className="badge-merah rounded-full px-1.5 py-0.2 text-[9.5px] font-bold">
                              Kurang {kurang} MP
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className="text-[10.5px] font-medium" style={{ color: 'var(--text-3)' }}>Min:</span>
                        <input
                          type="number"
                          min={0}
                          max={999}
                          value={minVal}
                          onChange={(e) =>
                            setMinMpMap((prev) => ({
                              ...prev,
                              [o.id]: Math.max(0, Math.round(Number(e.target.value) || 0)),
                            }))
                          }
                          className="fl-input font-mono-num w-16 !px-2 !py-1 text-center text-xs"
                          aria-label={`Minimal manpower ${o.nama_area}`}
                        />
                      </div>
                    </div>
                  );
                })}
            </div>

            <div className="flex justify-end pt-1" style={{ borderTop: '1px solid var(--line)' }}>
              <button
                type="button"
                disabled={savingMinMp}
                onClick={() => void handleSaveMinManpower()}
                className="fl-btn fl-btn-primary !py-1.5 text-xs"
              >
                <Save className="h-3.5 w-3.5" />
                {savingMinMp ? 'Menyimpan...' : 'Simpan Minimal Manpower'}
              </button>
            </div>
          </div>

          {isMaster && (
            <div className="fl-panel space-y-4 p-5">
              <div className="flex items-center justify-between gap-2 pb-2" style={{ borderBottom: '1px solid var(--line)' }}>
                <div className="flex items-center gap-2.5">
                  <Users className="h-4 w-4" style={{ color: 'var(--brand-blue)' }} />
                  <div>
                    <h3 className="font-display text-sm font-bold" style={{ color: 'var(--text)' }}>
                      Manajemen Akun &amp; Buat Admin
                    </h3>
                    <p className="text-[11px]" style={{ color: 'var(--text-3)' }}>
                      Kuota Master: <strong className="font-mono-num">{masterMeta.masterCount}/{masterMeta.maxMaster}</strong> · Admin dibuat langsung oleh Master (password otomatis ter-hash).
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void loadUsers()}
                  disabled={loadingUsers}
                  className="fl-btn fl-btn-ghost !p-1.5"
                  title="Muat ulang daftar akun"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingUsers ? 'animate-spin' : ''}`} />
                </button>
              </div>

              <form
                onSubmit={handleCreateUser}
                className="space-y-2.5 rounded-xl p-3.5"
                style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold" style={{ color: 'var(--text)' }}>
                    <UserPlus className="h-3.5 w-3.5" style={{ color: 'var(--brand-blue)' }} />
                    Buat Akun Baru
                  </span>
                  <div className="flex items-center gap-1 rounded-lg p-0.5" style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}>
                    <button
                      type="button"
                      onClick={() => setNewUserRole('admin')}
                      className="rounded-md px-2.5 py-1 text-[10.5px] font-bold transition cursor-pointer"
                      style={{
                        background: newUserRole === 'admin' ? 'var(--brand-blue)' : 'transparent',
                        color: newUserRole === 'admin' ? '#fff' : 'var(--text-2)',
                      }}
                    >
                      Admin
                    </button>
                    <button
                      type="button"
                      disabled={masterMeta.masterCount >= masterMeta.maxMaster}
                      onClick={() => setNewUserRole('master')}
                      className="rounded-md px-2.5 py-1 text-[10.5px] font-bold transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
                      style={{
                        background: newUserRole === 'master' ? 'var(--brand-blue)' : 'transparent',
                        color: newUserRole === 'master' ? '#fff' : 'var(--text-2)',
                      }}
                      title={masterMeta.masterCount >= masterMeta.maxMaster ? 'Kuota Master sudah penuh (2/2)' : 'Buat Master ke-2'}
                    >
                      Master ({masterMeta.masterCount}/{masterMeta.maxMaster})
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    required
                    value={newUserName}
                    onChange={(e) => setNewUserName(e.target.value)}
                    placeholder="Nama lengkap *"
                    className="fl-input !py-2 text-xs"
                  />
                  <input
                    required
                    value={newUserEmail}
                    onChange={(e) => setNewUserEmail(e.target.value)}
                    placeholder="Username / email *"
                    className="fl-input !py-2 text-xs"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <input
                    required
                    type="password"
                    minLength={6}
                    value={newUserPassword}
                    onChange={(e) => setNewUserPassword(e.target.value)}
                    placeholder="Password awal (min. 6 karakter) *"
                    className="fl-input flex-1 !py-2 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={creatingUser}
                    className="fl-btn fl-btn-primary shrink-0 !px-3.5 !py-2 text-xs"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {creatingUser ? 'Membuat...' : `Buat ${newUserRole === 'master' ? 'Master' : 'Admin'}`}
                  </button>
                </div>
              </form>

              {pendingUsers.length > 0 && (
                <div className="badge-kuning flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium">
                  <Clock className="h-4 w-4 shrink-0" />
                  <span>
                    Ada <strong>{pendingUsers.length}</strong> pendaftaran Admin baru menunggu persetujuan Anda.
                  </span>
                </div>
              )}

              <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {users.map((u) => {
                  const isSelf = u.id === authUser.id;
                  const busy = userActionId === u.id;
                  return (
                    <div
                      key={u.id}
                      className="rounded-xl p-3 text-xs transition"
                      style={{
                        background: u.status === 'pending' ? 'var(--amber-bg)' : 'var(--surface-2)',
                        border: `1px solid ${u.status === 'pending' ? 'var(--amber-border)' : 'var(--line)'}`,
                      }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate font-bold" style={{ color: 'var(--text)' }}>
                              {u.name}
                            </span>
                            {isSelf && (
                              <span className="rounded px-1.5 py-0.5 text-[9.5px] font-bold" style={{ background: 'var(--brand-blue-soft)', color: 'var(--brand-blue)' }}>
                                Anda
                              </span>
                            )}
                            <span
                              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9.5px] font-bold uppercase"
                              style={{
                                background: u.role === 'master' ? 'var(--brand-blue-soft)' : 'var(--surface)',
                                color: u.role === 'master' ? 'var(--brand-blue)' : 'var(--text-2)',
                                border: '1px solid var(--line)',
                              }}
                            >
                              {u.role === 'master' ? <Crown className="h-2.5 w-2.5" /> : <Shield className="h-2.5 w-2.5" />}
                              {u.role}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[9.5px] font-bold ${
                                u.status === 'active'
                                  ? 'badge-hijau'
                                  : u.status === 'pending'
                                    ? 'badge-kuning'
                                    : 'badge-merah'
                              }`}
                            >
                              {u.status === 'active' ? 'Aktif' : u.status === 'pending' ? 'Pending ACC' : 'Nonaktif'}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate text-[11px]" style={{ color: 'var(--text-3)' }}>
                            {u.email} · {u.approved_by ? `Dibuat oleh ${u.approved_by}` : 'Akun Sistem'}
                          </div>
                        </div>

                        {!isSelf && (
                          <div className="flex shrink-0 items-center gap-1">
                            {u.status === 'pending' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleApproveUser(u)}
                                className="fl-btn fl-btn-primary !px-2.5 !py-1 text-[11px]"
                                title="Setujui pendaftaran Admin"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" /> Setujui
                              </button>
                            )}
                            {u.status !== 'pending' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleToggleUser(u)}
                                className="fl-btn fl-btn-secondary !px-2 !py-1 text-[11px]"
                                title={u.status === 'active' ? 'Nonaktifkan Akun' : 'Aktifkan Kembali Akun'}
                              >
                                {u.status === 'active' ? (
                                  <>
                                    <UserX className="h-3.5 w-3.5" /> Nonaktifkan
                                  </>
                                ) : (
                                  <>
                                    <UserCheck className="h-3.5 w-3.5" /> Aktifkan
                                  </>
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDeleteUser(u)}
                              className="fl-btn fl-btn-ghost !p-1.5 hover:!text-[var(--red)]"
                              title="Hapus Akun"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="fl-panel space-y-3.5 p-5">
            <div className="flex items-center gap-2.5 pb-2" style={{ borderBottom: '1px solid var(--line)' }}>
              <KeyRound className="h-4 w-4" style={{ color: 'var(--brand-blue)' }} />
              <div>
                <h3 className="font-display text-sm font-bold" style={{ color: 'var(--text)' }}>
                  Ganti Password Mandiri
                </h3>
                <p className="text-[11px]" style={{ color: 'var(--text-3)' }}>
                  Baik Master maupun Admin dapat mengganti password akunnya sendiri kapan saja. Password selalu tersimpan dalam bentuk hash <code className="font-mono-num">scrypt</code>.
                </p>
              </div>
            </div>

            <form onSubmit={handleChangePassword} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
                  Password Saat Ini<Req />
                </label>
                <input
                  required
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Masukkan password saat ini"
                  className="fl-input"
                />
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
                    Password Baru<Req />
                  </label>
                  <input
                    required
                    type="password"
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    className="fl-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
                    Konfirmasi Password<Req />
                  </label>
                  <input
                    required
                    type="password"
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Ulangi password baru"
                    className="fl-input"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button type="submit" disabled={pwBusy} className="fl-btn fl-btn-secondary !text-xs">
                  <Lock className="h-3.5 w-3.5" />
                  {pwBusy ? 'Memperbarui...' : 'Perbarui Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>

      <div className="fl-panel space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3" style={{ borderBottom: '1px solid var(--line)' }}>
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-9 w-9 items-center justify-center rounded-xl"
              style={{ background: 'var(--brand-blue-soft)', color: 'var(--brand-blue)' }}
            >
              <History className="h-4 w-4" />
            </div>
            <div>
              <h3 className="font-display text-sm font-bold" style={{ color: 'var(--text)' }}>
                Transaksi Database, Rollback &amp; Backup Otomatis
              </h3>
              <p className="text-[11px]" style={{ color: 'var(--text-3)' }}>
                Pulihkan data yang tidak sengaja terhapus dengan 1-klik rollback, dan arsipkan log transaksi ke file otomatis setelah 30 hari atau saat disk penuh.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadTransactions(txFilter)}
              disabled={txLoading}
              className="fl-btn fl-btn-secondary !px-2.5 !py-1.5 !text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${txLoading ? 'animate-spin' : ''}`} /> Refresh
            </button>
            <button
              type="button"
              onClick={() => void handleBackupTransactions()}
              disabled={backingUpTx}
              className="fl-btn fl-btn-primary !px-3 !py-1.5 !text-xs"
            >
              <Database className="h-3.5 w-3.5" />
              {backingUpTx ? 'Membuat Backup...' : 'Backup Transaksi Sekarang'}
            </button>
          </div>
        </div>

        {txStorage && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="fl-panel-muted p-3">
              <div className="flex items-center justify-between text-[11px] font-semibold" style={{ color: 'var(--text-3)' }}>
                <span>Total Log Transaksi</span>
                <History className="h-3.5 w-3.5" />
              </div>
              <div className="mt-1 font-display text-xl font-bold font-mono-num" style={{ color: 'var(--text)' }}>
                {txStorage.totalTransactions}
              </div>
              <div className="text-[11px]" style={{ color: 'var(--text-3)' }}>
                Usia &gt; 30 hari: <strong style={{ color: txStorage.olderThan30DaysCount > 0 ? 'var(--yellow-text)' : 'var(--text-2)' }}>{txStorage.olderThan30DaysCount}</strong>
              </div>
            </div>

            <div className="fl-panel-muted p-3">
              <div className="flex items-center justify-between text-[11px] font-semibold" style={{ color: 'var(--text-3)' }}>
                <span>Kapasitas Disk &amp; DB</span>
                <HardDrive className="h-3.5 w-3.5" />
              </div>
              <div className="mt-1 font-display text-xl font-bold font-mono-num" style={{ color: 'var(--text)' }}>
                {txStorage.runtime === 'local-sqlite' ? `${txStorage.dbSizeMb} MB` : 'Cloud'}
              </div>
              <div className="text-[11px]" style={{ color: txStorage.disk.lowSpace ? 'var(--red-text)' : 'var(--text-3)' }}>
                {txStorage.runtime === 'local-sqlite'
                  ? `Sisa disk ${txStorage.disk.freePct}% · Batas DB ${txStorage.dbThresholdMb} MB`
                  : 'Supabase Cloud + Download JSON'}
              </div>
            </div>

            <div className="fl-panel-muted p-3">
              <div className="flex items-center justify-between text-[11px] font-semibold" style={{ color: 'var(--text-3)' }}>
                <span>Status Auto-Backup</span>
                <Database className="h-3.5 w-3.5" />
              </div>
              <div className="mt-1.5">
                <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${txStorage.needsBackup ? 'badge-kuning' : 'badge-hijau'}`}>
                  {txStorage.needsBackup ? `Perlu Backup (${txStorage.triggerReason})` : 'Aman Terkendali'}
                </span>
              </div>
              <div className="mt-1 truncate text-[11px]" style={{ color: 'var(--text-3)' }}>
                {txStorage.backupDir}
              </div>
            </div>

            <div className="fl-panel-muted p-3">
              <div className="flex items-center justify-between text-[11px] font-semibold" style={{ color: 'var(--text-3)' }}>
                <span>Arsip File Backup</span>
                <Download className="h-3.5 w-3.5" />
              </div>
              {txStorage.files.length === 0 ? (
                <div className="mt-2 text-[11px]" style={{ color: 'var(--text-3)' }}>
                  Belum ada arsip file lokal. Klik Backup untuk ekspor.
                </div>
              ) : (
                <div className="mt-1.5 space-y-1 max-h-14 overflow-y-auto">
                  {txStorage.files.slice(0, 3).map((f) => (
                    <a
                      key={f.filename}
                      href={api.getTransactionBackupDownloadUrl(f.filename)}
                      className="flex items-center justify-between text-[11px] font-medium hover:underline"
                      style={{ color: 'var(--brand-blue)' }}
                    >
                      <span className="truncate">{f.filename}</span>
                      <span className="font-mono-num ml-2 shrink-0">{Math.max(1, Math.round(f.sizeBytes / 1024))} KB</span>
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          {[
            ['all', 'Semua'],
            ['employee', 'Karyawan'],
            ['pkwt', 'PKWT'],
            ['office', 'Kantor'],
            ['resignation', 'Resign'],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTxFilter(key)}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                txFilter === key ? 'fl-btn-primary' : 'fl-btn-secondary'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto rounded-lg" style={{ border: '1px solid var(--line)' }}>
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr style={{ background: 'var(--surface-2)', borderBottom: '1px solid var(--line)', color: 'var(--text-3)' }}>
                <th className="px-3 py-2 font-semibold">ID Transaksi</th>
                <th className="px-3 py-2 font-semibold">Aksi</th>
                <th className="px-3 py-2 font-semibold">Ringkasan Perubahan</th>
                <th className="px-3 py-2 font-semibold">Oleh &amp; Waktu</th>
                <th className="px-3 py-2 text-right font-semibold">Rollback</th>
              </tr>
            </thead>
            <tbody>
              {txItems.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center" style={{ color: 'var(--text-3)' }}>
                    Belum ada log transaksi yang tercatat. Setiap tambah/ubah/hapus data otomatis direkam di sini.
                  </td>
                </tr>
              ) : (
                txItems.map((tx) => (
                  <tr key={tx.tx_id} style={{ borderBottom: '1px solid var(--line)' }}>
                    <td className="px-3 py-2 font-mono-num text-[11px]" style={{ color: 'var(--text-3)' }}>
                      {tx.tx_id}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          tx.action_type === 'DELETE'
                            ? 'badge-merah'
                            : tx.action_type === 'INSERT'
                              ? 'badge-hijau'
                              : 'badge-kuning'
                        }`}
                      >
                        {tx.action_type} · {tx.entity_type}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-medium" style={{ color: 'var(--text)' }}>
                      {tx.summary}
                    </td>
                    <td className="px-3 py-2 text-[11px]" style={{ color: 'var(--text-3)' }}>
                      <div>{tx.actor}</div>
                      <div className="font-mono-num">{new Date(tx.created_at.includes('T') ? tx.created_at : `${tx.created_at.replace(' ', 'T')}Z`).toLocaleString('id-ID')}</div>
                    </td>
                    <td className="px-3 py-2 text-right">
                      {tx.rolled_back ? (
                        <span className="badge-hijau inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold">
                          <Check className="h-3 w-3" /> Sudah Rollback
                        </span>
                      ) : tx.can_rollback ? (
                        <button
                          type="button"
                          disabled={rollingBackId === tx.tx_id}
                          onClick={() => void handleRollbackTx(tx)}
                          className="fl-btn fl-btn-secondary !px-2.5 !py-1 !text-[11px]"
                        >
                          <RotateCcw className="h-3 w-3" />
                          {rollingBackId === tx.tx_id ? 'Memulihkan...' : 'Rollback'}
                        </button>
                      ) : (
                        <span className="text-[11px]" style={{ color: 'var(--text-3)' }}>-</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
