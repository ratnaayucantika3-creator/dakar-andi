import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Download,
  Edit3,
  FileText,
  Hash,
  Printer,
  RefreshCw,
  Settings2,
  Type,
  User,
} from 'lucide-react';
import { api } from '../api';
import type { AppSettings, Employee, Office, PkwtDocFont, PkwtListItem, PkwtSignerConfig } from '../types';
import { formatRupiah, formatShortDate, toRoman } from '../utils/format';
import { PkwtDocumentSheet } from './PkwtDocumentSheet';
import { PremiumDropdown } from './PremiumDropdown';
import { RupiahInput } from './RupiahInput';
import { SaasFilterBar, type ActiveFilterTag, type SearchSuggestion } from './SaasFilterBar';

function compareDateIso(a?: string | null, b?: string | null, dir: 'asc' | 'desc' = 'asc'): number {
  const ta = a ? Date.parse(a) : Number.NaN;
  const tb = b ? Date.parse(b) : Number.NaN;
  const aValid = !Number.isNaN(ta);
  const bValid = !Number.isNaN(tb);
  if (!aValid && !bValid) return 0;
  if (!aValid) return 1;
  if (!bValid) return -1;
  return dir === 'asc' ? ta - tb : tb - ta;
}

interface CetakPkwtViewProps {
  employees: Employee[];
  offices: Office[];
  pkwtList: PkwtListItem[];
  signer: PkwtSignerConfig;
  settings?: AppSettings | null;
  docFont: PkwtDocFont;
  onChangeDocFont: (font: PkwtDocFont) => void;
  onChangeSigner: (next: PkwtSignerConfig) => void;
  onOpenExtend: (emp: Employee) => void;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, type?: 'ok' | 'err') => void;
}

export const CetakPkwtView: React.FC<CetakPkwtViewProps> = ({
  employees,
  offices,
  pkwtList,
  signer,
  settings,
  docFont,
  onChangeDocFont,
  onChangeSigner,
  onOpenExtend,
  onRefresh,
  onNotify,
}) => {
  const [selectMode, setSelectMode] = useState<'nama' | 'nomor'>('nama');
  const [officeFilter, setOfficeFilter] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const [sortBy, setSortBy] = useState<'nomor' | 'nama' | 'pkwt_ke' | 'tanggal_mulai' | 'tanggal_selesai'>('tanggal_mulai');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [empPkwtDir, setEmpPkwtDir] = useState<'asc' | 'desc'>('asc');

  const [selectedEmployeeId, setSelectedEmployeeId] = useState<number | null>(null);
  const [selectedPkwtId, setSelectedPkwtId] = useState<number | null>(null);

  const [editingMeta, setEditingMeta] = useState(false);
  const [editNomor, setEditNomor] = useState('');
  const [editUpah, setEditUpah] = useState(settings?.default_upah_pokok ?? 0);
  const [editMakan, setEditMakan] = useState(settings?.default_uang_makan ?? 0);
  const [savingMeta, setSavingMeta] = useState(false);
  const [showSignerSettings, setShowSignerSettings] = useState(false);

  const filteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = employees.filter((e) => {
      if (officeFilter && e.office_id !== officeFilter) return false;
      if (!q) return true;
      return `${e.nama_karyawan} ${e.nib} ${e.nama_area} ${e.jabatan}`.toLowerCase().includes(q);
    });
    const mult = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortBy === 'pkwt_ke') return (a.current_pkwt_ke - b.current_pkwt_ke) * mult;
      if (sortBy === 'tanggal_mulai') return compareDateIso(a.current_tanggal_mulai || a.join_date, b.current_tanggal_mulai || b.join_date, sortDir);
      if (sortBy === 'tanggal_selesai') return compareDateIso(a.current_tanggal_selesai, b.current_tanggal_selesai, sortDir);
      return a.nama_karyawan.localeCompare(b.nama_karyawan, 'id') * mult;
    });
  }, [employees, officeFilter, searchQuery, sortBy, sortDir]);

  const filteredPkwtNumbers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = pkwtList.filter((p) => {
      if (officeFilter && p.office_id !== officeFilter) return false;
      if (!q) return true;
      return `${p.nomor_surat} ${p.employee_nama} ${p.employee_nib} ${p.nama_area} pkwt ${p.pkwt_ke}`
        .toLowerCase()
        .includes(q);
    });
    const mult = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortBy === 'nama') return a.employee_nama.localeCompare(b.employee_nama, 'id') * mult;
      if (sortBy === 'pkwt_ke') return (a.pkwt_ke - b.pkwt_ke) * mult;
      if (sortBy === 'tanggal_mulai') return compareDateIso(a.tanggal_mulai, b.tanggal_mulai, sortDir);
      if (sortBy === 'tanggal_selesai') return compareDateIso(a.tanggal_selesai, b.tanggal_selesai, sortDir);
      return a.nomor_surat.localeCompare(b.nomor_surat, 'id', { numeric: true }) * mult;
    });
  }, [pkwtList, officeFilter, searchQuery, sortBy, sortDir]);

  useEffect(() => {
    if (!selectedPkwtId && pkwtList.length > 0) {
      const first = pkwtList[0];
      setSelectedPkwtId(first.id);
      setSelectedEmployeeId(first.employee_id);
    }
  }, [pkwtList, selectedPkwtId]);

  const activePkwtItem = useMemo(
    () => pkwtList.find((p) => p.id === selectedPkwtId) || null,
    [pkwtList, selectedPkwtId]
  );

  const activeEmployee = useMemo(() => {
    if (activePkwtItem) {
      return employees.find((e) => e.id === activePkwtItem.employee_id) || activePkwtItem.employee;
    }
    return employees.find((e) => e.id === selectedEmployeeId) || null;
  }, [activePkwtItem, employees, selectedEmployeeId]);

  const sortedEmployeePkwtHistory = useMemo(() => {
    if (!activeEmployee) return [];
    const mult = empPkwtDir === 'asc' ? 1 : -1;
    return [...activeEmployee.pkwt_history].sort((a, b) => (a.pkwt_ke - b.pkwt_ke) * mult);
  }, [activeEmployee, empPkwtDir]);

  const handleSelectEmployee = (empId: number) => {
    setSelectedEmployeeId(empId);
    const emp = employees.find((e) => e.id === empId);
    if (emp && emp.pkwt_history.length > 0) {
      const latest = emp.pkwt_history[emp.pkwt_history.length - 1];
      setSelectedPkwtId(latest.id);
    } else {
      setSelectedPkwtId(null);
    }
    setEditingMeta(false);
  };

  const handleSelectNomorSurat = (pkwtId: number) => {
    setSelectedPkwtId(pkwtId);
    const item = pkwtList.find((p) => p.id === pkwtId);
    if (item) setSelectedEmployeeId(item.employee_id);
    setEditingMeta(false);
  };

  const startEditMeta = () => {
    if (!activePkwtItem) return;
    setEditNomor(activePkwtItem.nomor_surat);
    setEditUpah(activePkwtItem.upah_pokok ?? settings?.default_upah_pokok ?? 0);
    setEditMakan(activePkwtItem.uang_makan ?? settings?.default_uang_makan ?? 0);
    setEditingMeta(true);
  };

  const saveEditMeta = async () => {
    if (!activePkwtItem || !editNomor.trim()) return;
    setSavingMeta(true);
    try {
      await api.updatePkwt(activePkwtItem.id, {
        nomor_surat: editNomor.trim(),
        tanggal_mulai: activePkwtItem.tanggal_mulai,
        durasi_bulan: activePkwtItem.durasi_bulan,
        tanggal_selesai: activePkwtItem.tanggal_selesai,
        upah_pokok: editUpah,
        uang_makan: editMakan,
        keterangan: activePkwtItem.keterangan,
      });
      await onRefresh();
      setEditingMeta(false);
      onNotify('Nomor Surat & rincian upah PKWT berhasil diperbarui.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Gagal memperbarui data PKWT.', 'err');
    } finally {
      setSavingMeta(false);
    }
  };

  const activeTags: ActiveFilterTag[] = [];
  if (searchQuery.trim()) {
    activeTags.push({ key: 'q', label: `Cari: "${searchQuery.trim()}"`, onRemove: () => setSearchQuery('') });
  }
  if (officeFilter) {
    const off = offices.find((o) => o.id === officeFilter);
    activeTags.push({
      key: 'office',
      label: `Area: ${off ? off.nama_area : officeFilter}`,
      onRemove: () => setOfficeFilter(null),
    });
  }

  const pkwtSuggestions = useMemo<SearchSuggestion[]>(() => {
    if (selectMode === 'nomor') {
      return pkwtList.map((p) => ({
        id: `pkwt-${p.id}`,
        label: p.nomor_surat,
        sublabel: `${p.employee_nama} · PKWT ${p.pkwt_ke} · ${p.nama_area}`,
        category: `PKWT ${p.pkwt_ke}`,
        value: p.nomor_surat,
      }));
    }
    return employees.map((e) => ({
      id: `emp-${e.id}`,
      label: e.nama_karyawan,
      sublabel: `${e.nib} · ${e.jabatan} · ${e.nama_area}`,
      category: e.current_pkwt_label,
      value: e.nama_karyawan,
    }));
  }, [selectMode, pkwtList, employees]);

  return (
    <div className="space-y-4">
      <div className="fl-panel flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex items-center gap-3">
          <div
            className="flex h-10 w-10 items-center justify-center rounded-lg"
            style={{ background: 'var(--brand-blue-soft)', color: 'var(--brand-blue)' }}
          >
            <FileText className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-base font-bold" style={{ color: 'var(--text)' }}>
              Cetak &amp; Download Surat PKWT (SPKWT Resmi PT BSM)
            </h2>
            <p className="text-xs" style={{ color: 'var(--text-3)' }}>
              Pilih berdasarkan <strong>Nama Karyawan → PKWT</strong> atau <strong>Nomor Surat PKWT</strong> ({pkwtList.length} surat tersimpan).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSignerSettings((v) => !v)}
            className="fl-btn fl-btn-secondary !text-xs"
          >
            <Settings2 className="h-3.5 w-3.5" /> Pihak Pertama: {signer.nama}
          </button>
          {activeEmployee && activeEmployee.status_karyawan === 'aktif' && (
            <button
              type="button"
              onClick={() => onOpenExtend(activeEmployee)}
              className="fl-btn fl-btn-primary !text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Input Perpanjangan PKWT Baru
            </button>
          )}
        </div>
      </div>

      {showSignerSettings && (
        <div className="fl-panel p-4">
          <div className="mb-2.5 text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--brand-blue)' }}>
            Pengaturan Pihak Pertama (PT. Bintang Service Management)
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Nama Pihak Pertama</label>
              <input
                value={signer.nama}
                onChange={(e) => onChangeSigner({ ...signer, nama: e.target.value })}
                className="fl-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Jabatan</label>
              <input
                value={signer.jabatan}
                onChange={(e) => onChangeSigner({ ...signer, jabatan: e.target.value })}
                className="fl-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Alamat Kantor Pusat BSM</label>
              <input
                value={signer.alamat}
                onChange={(e) => onChangeSigner({ ...signer, alamat: e.target.value })}
                className="fl-input"
              />
            </div>
          </div>
        </div>
      )}

      <SaasFilterBar
        search={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder={selectMode === 'nomor' ? 'Cari Nomor Surat PKWT, Nama Karyawan, Area...' : 'Cari Nama Karyawan, NIB, Jabatan...'}
        suggestions={pkwtSuggestions}
        filters={
          <PremiumDropdown
            options={[
              { value: '', label: `Semua Area (${offices.length})`, count: pkwtList.length },
              ...offices.map((o) => ({
                value: String(o.id),
                label: `[${o.kode_kantor}] ${o.nama_area}`,
                sublabel: o.kab_kota,
                count: pkwtList.filter((p) => p.office_id === o.id).length,
              })),
            ]}
            value={officeFilter ? String(officeFilter) : ''}
            onChange={(v) => setOfficeFilter(v ? Number(v) : null)}
            searchable
            searchPlaceholder="Cari area..."
            clearable
            clearValue=""
            minWidth={200}
            ariaLabel="Filter Area PKWT"
          />
        }
        sortOptions={[
          { value: 'tanggal_mulai', label: 'Tgl Mulai PKWT' },
          { value: 'tanggal_selesai', label: 'Tgl Berakhir PKWT' },
          { value: 'nomor', label: 'Nomor Surat' },
          { value: 'nama', label: 'Nama Karyawan' },
          { value: 'pkwt_ke', label: 'PKWT Ke-' },
        ]}
        sortBy={sortBy}
        onSortByChange={(v) => setSortBy(v as 'nomor' | 'nama' | 'pkwt_ke' | 'tanggal_mulai' | 'tanggal_selesai')}
        sortDir={sortDir}
        onToggleSortDir={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
        activeTags={activeTags}
        onResetAll={() => {
          setSearchQuery('');
          setOfficeFilter(null);
        }}
        resultCount={selectMode === 'nomor' ? filteredPkwtNumbers.length : filteredEmployees.length}
        totalCount={selectMode === 'nomor' ? pkwtList.length : employees.length}
        resultLabel={selectMode === 'nomor' ? 'surat PKWT' : 'karyawan'}
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="fl-panel flex flex-col overflow-hidden xl:col-span-4">
          <div className="grid grid-cols-2 gap-1.5 p-2" style={{ background: 'var(--surface-2)', borderBottom: '1px solid var(--line)' }}>
            <button
              type="button"
              onClick={() => setSelectMode('nama')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition cursor-pointer ${
                selectMode === 'nama' ? 'fl-btn-primary' : 'fl-btn-ghost'
              }`}
            >
              <User className="h-3.5 w-3.5" /> Pilih Nama → PKWT
            </button>
            <button
              type="button"
              onClick={() => setSelectMode('nomor')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition cursor-pointer ${
                selectMode === 'nomor' ? 'fl-btn-primary' : 'fl-btn-ghost'
              }`}
            >
              <Hash className="h-3.5 w-3.5" /> Pilih Nomor Surat
            </button>
          </div>

          {selectMode === 'nama' ? (
            <div className="flex flex-1 flex-col divide-y divide-[var(--line)]">
              <div className="space-y-2 p-3">
                <label className="block text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>
                  1. Pilih Nama Karyawan ({filteredEmployees.length})
                </label>
                <PremiumDropdown
                  options={filteredEmployees.map((emp) => ({
                    value: String(emp.id),
                    label: `${emp.nama_karyawan} (${emp.nib})`,
                    sublabel: `${emp.kode_kantor} · ${emp.jabatan}`,
                    count: emp.pkwt_count,
                  }))}
                  value={selectedEmployeeId ? String(selectedEmployeeId) : ''}
                  onChange={(v) => v && handleSelectEmployee(Number(v))}
                  searchable
                  searchPlaceholder="Cari nama atau NIB..."
                  className="w-full"
                  minWidth={240}
                  ariaLabel="Pilih Nama Karyawan"
                />
              </div>

              <div className="flex-1 space-y-2 overflow-y-auto p-3 max-h-[540px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>
                    2. Pilih PKWT ({activeEmployee?.pkwt_history.length || 0})
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setEmpPkwtDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md transition hover:bg-[var(--surface-hover)] cursor-pointer"
                      style={{
                        background: 'var(--surface-2)',
                        color: 'var(--brand-blue)',
                        border: '1px solid var(--line)',
                      }}
                      title={empPkwtDir === 'asc' ? 'Urutan naik (PKWT 1 → terbaru) — Klik untuk balik arah' : 'Urutan turun (terbaru → PKWT 1) — Klik untuk balik arah'}
                      aria-label="Ubah arah urutan PKWT"
                    >
                      {empPkwtDir === 'asc' ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />}
                    </button>
                    {activeEmployee && activeEmployee.status_karyawan === 'aktif' && (
                      <button
                        type="button"
                        onClick={() => onOpenExtend(activeEmployee)}
                        className="text-[11px] font-semibold hover:underline cursor-pointer"
                        style={{ color: 'var(--brand-blue)' }}
                      >
                        + PKWT {activeEmployee.current_pkwt_ke + 1}
                      </button>
                    )}
                  </div>
                </div>

                {sortedEmployeePkwtHistory.map((p) => {
                  const isSelected = p.id === selectedPkwtId;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedPkwtId(p.id)}
                      className="w-full rounded-lg p-3 text-left transition cursor-pointer"
                      style={{
                        background: isSelected ? 'var(--brand-blue-soft)' : 'var(--surface-2)',
                        border: isSelected ? '1px solid var(--brand-blue)' : '1px solid var(--line)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono-num text-xs font-bold" style={{ color: isSelected ? 'var(--brand-blue)' : 'var(--text)' }}>
                          PKWT {p.pkwt_ke} (PKWT {toRoman(p.pkwt_ke)})
                        </span>
                        <span className="font-mono-num text-[11px]" style={{ color: 'var(--text-3)' }}>
                          {p.durasi_bulan} Bulan
                        </span>
                      </div>
                      <div className="font-mono-num mt-1 break-all text-xs font-semibold" style={{ color: 'var(--text)' }}>
                        {p.nomor_surat}
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[11px]" style={{ color: 'var(--text-3)' }}>
                        <span>{formatShortDate(p.tanggal_mulai)} s.d. {formatShortDate(p.tanggal_selesai)}</span>
                        <span className="font-mono-num font-semibold" style={{ color: 'var(--text-2)' }}>
                          {formatRupiah(p.upah_pokok ?? 2386305)}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="flex-1 space-y-2 overflow-y-auto p-3 max-h-[620px]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>
                  Daftar Nomor Surat ({filteredPkwtNumbers.length})
                </span>
                <button
                  type="button"
                  onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md transition hover:bg-[var(--surface-hover)] cursor-pointer"
                  style={{ background: 'var(--surface-2)', color: 'var(--brand-blue)', border: '1px solid var(--line)' }}
                  title={sortDir === 'asc' ? 'Urutan naik — Klik untuk balik arah' : 'Urutan turun — Klik untuk balik arah'}
                  aria-label="Ubah arah urutan surat"
                >
                  {sortDir === 'asc' ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />}
                </button>
              </div>
              {filteredPkwtNumbers.length === 0 ? (
                <div className="py-8 text-center text-xs" style={{ color: 'var(--text-3)' }}>
                  Nomor surat tidak ditemukan.
                </div>
              ) : (
                filteredPkwtNumbers.map((item) => {
                  const isSelected = item.id === selectedPkwtId;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectNomorSurat(item.id)}
                      className="w-full rounded-lg p-3 text-left transition cursor-pointer"
                      style={{
                        background: isSelected ? 'var(--brand-blue-soft)' : 'var(--surface-2)',
                        border: isSelected ? '1px solid var(--brand-blue)' : '1px solid var(--line)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="rounded px-1.5 py-0.5 text-[10.5px] font-bold"
                          style={{ background: 'var(--surface)', color: 'var(--brand-blue)', border: '1px solid var(--line)' }}
                        >
                          PKWT {item.pkwt_ke} · {item.kode_kantor}
                        </span>
                        <span className="font-mono-num text-[11px]" style={{ color: 'var(--text-3)' }}>
                          {item.durasi_bulan} Bln
                        </span>
                      </div>
                      <div className="font-mono-num mt-1.5 break-all text-xs font-bold" style={{ color: 'var(--text)' }}>
                        {item.nomor_surat}
                      </div>
                      <div className="mt-1 flex items-center justify-between text-xs" style={{ color: 'var(--text-2)' }}>
                        <span className="font-semibold">{item.employee_nama}</span>
                        <span className="font-mono-num text-[11px]" style={{ color: 'var(--text-3)' }}>
                          {formatShortDate(item.tanggal_mulai)}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>

        <div className="fl-panel flex flex-col overflow-hidden xl:col-span-8">
          {activeEmployee && activePkwtItem ? (
            <>
              <div
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                style={{ background: 'var(--surface-2)', borderBottom: '1px solid var(--line)' }}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded px-2 py-0.5 text-[11px] font-bold" style={{ background: 'var(--brand-blue)', color: '#fff' }}>
                      PKWT {activePkwtItem.pkwt_ke}
                    </span>
                    <span className="font-mono-num truncate text-xs font-bold" style={{ color: 'var(--text)' }}>
                      {activePkwtItem.nomor_surat}
                    </span>
                  </div>
                  <div className="mt-0.5 text-xs" style={{ color: 'var(--text-3)' }}>
                    {activeEmployee.nama_karyawan} ({activeEmployee.nib}) · {activeEmployee.jabatan} · {activeEmployee.nama_area}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div
                    className="flex items-center gap-1 rounded-lg p-0.5"
                    style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
                    title="Pilih font resmi Surat PKWT & PDF"
                  >
                    <Type className="ml-1.5 h-3.5 w-3.5" style={{ color: 'var(--text-3)' }} />
                    {(['Calibri', 'Times New Roman'] as PkwtDocFont[]).map((f) => {
                      const active = docFont === f;
                      return (
                        <button
                          key={f}
                          type="button"
                          onClick={() => onChangeDocFont(f)}
                          className="rounded-md px-2 py-1 text-[11px] font-semibold transition cursor-pointer"
                          style={{
                            background: active ? 'var(--brand-blue)' : 'transparent',
                            color: active ? '#ffffff' : 'var(--text-2)',
                          }}
                        >
                          {f === 'Times New Roman' ? 'Times New Roman' : 'Calibri'}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={startEditMeta}
                    className="fl-btn fl-btn-secondary !py-1.5 !text-xs"
                  >
                    <Edit3 className="h-3.5 w-3.5" /> Edit No. Surat / Upah
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="fl-btn fl-btn-secondary !py-1.5 !text-xs"
                  >
                    <Printer className="h-3.5 w-3.5" /> Cetak / PDF
                  </button>
                  <a
                    href={api.getPkwtDownloadUrl(activePkwtItem.id, signer, docFont)}
                    className="fl-btn fl-btn-primary !py-1.5 !text-xs"
                  >
                    <Download className="h-3.5 w-3.5" /> Download Word (.DOCX)
                  </a>
                </div>
              </div>

              {editingMeta && (
                <div
                  className="grid grid-cols-1 gap-3 px-4 py-3 sm:grid-cols-12"
                  style={{ background: 'var(--brand-blue-soft)', borderBottom: '1px solid var(--brand-blue)' }}
                >
                  <div className="sm:col-span-5">
                    <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text)' }}>Nomor Surat PKWT</label>
                    <input
                      value={editNomor}
                      onChange={(e) => setEditNomor(e.target.value)}
                      className="fl-input font-mono-num !py-1.5 !text-xs"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text)' }}>
                      Upah Pokok / Bulan <span className="font-bold text-red-500">*</span>
                    </label>
                    <RupiahInput value={editUpah} onChange={setEditUpah} suffix="/ bln" />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text)' }}>
                      Uang Makan / Hari <span className="font-bold text-red-500">*</span>
                    </label>
                    <RupiahInput value={editMakan} onChange={setEditMakan} suffix="/ hari" />
                  </div>
                  <div className="flex items-start gap-1.5 pt-5 sm:col-span-2">
                    <button
                      type="button"
                      disabled={savingMeta}
                      onClick={saveEditMeta}
                      className="fl-btn fl-btn-primary flex-1 !py-1.5 !text-xs"
                    >
                      <Check className="h-3.5 w-3.5" /> Simpan
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingMeta(false)}
                      className="fl-btn fl-btn-secondary !px-2 !py-1.5 !text-xs"
                    >
                      Batal
                    </button>
                  </div>
                </div>
              )}

              <div className="overflow-y-auto p-4 sm:p-6 max-h-[780px]" style={{ background: 'var(--bg-subtle)' }}>
                <PkwtDocumentSheet
                  employee={activeEmployee}
                  pkwt={activePkwtItem}
                  signer={signer}
                  settings={settings}
                  docFont={docFont}
                />
              </div>
            </>
          ) : (
            <div className="flex h-96 items-center justify-center p-6 text-center text-xs" style={{ color: 'var(--text-3)' }}>
              Pilih Nama Karyawan atau Nomor Surat PKWT di panel kiri untuk menampilkan dan mengunduh Surat PKWT.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
