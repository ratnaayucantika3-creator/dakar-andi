import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  Plus,
  RefreshCw,
  Trash2,
  UserMinus,
  Users,
} from 'lucide-react';
import { api } from '../api';
import type { Employee, Office } from '../types';
import { formatShortDate, formatSisaKontrak, maskSensitive } from '../utils/format';
import { PaginationBar } from './PaginationBar';
import { PremiumDropdown } from './PremiumDropdown';
import { RowActionMenu } from './RowActionMenu';
import { SaasFilterBar, type ActiveFilterTag, type SearchSuggestion } from './SaasFilterBar';

interface EmployeesViewProps {
  employees: Employee[];
  offices: Office[];
  loading?: boolean;
  officeFilter: number | null;
  contractFilter: string;
  initialSearch?: string;
  onChangeOfficeFilter: (officeId: number | null) => void;
  onChangeContractFilter: (status: string) => void;
  onClearInitialSearch?: () => void;
  onOpenCreate: () => void;
  onOpenEdit: (emp: Employee) => void;
  onOpenDetail: (emp: Employee) => void;
  onOpenExtend: (emp: Employee) => void;
  onOpenPkwtPreview: (emp: Employee) => void;
  onOpenResignBatch: (selected: Employee[]) => void;
  onDeleteEmployee: (emp: Employee) => void;
  onOpenPdfReport?: () => void;
}

type SortKey = 'default' | 'nama' | 'pkwt_mulai' | 'pkwt_selesai' | 'sisa';

function parseDateValue(iso?: string | null): number | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  return Number.isNaN(ts) ? null : ts;
}

function compareDates(aIso: string | null | undefined, bIso: string | null | undefined, dir: 'asc' | 'desc'): number {
  const a = parseDateValue(aIso);
  const b = parseDateValue(bIso);
  if (a === null && b === null) return 0;
  if (a === null) return 1; // keep empty/invalid dates consistently at bottom
  if (b === null) return -1;
  return dir === 'asc' ? a - b : b - a;
}

const SortArrow: React.FC<{ active: boolean; dir: 'asc' | 'desc' }> = ({ active, dir }) => {
  if (!active) {
    return <ArrowUpDown className="h-3.5 w-3.5 opacity-45 transition-opacity group-hover:opacity-85" />;
  }
  return dir === 'asc' ? (
    <ArrowUp className="h-3.5 w-3.5 transition-transform duration-200" style={{ color: 'var(--brand-blue)' }} />
  ) : (
    <ArrowDown className="h-3.5 w-3.5 transition-transform duration-200" style={{ color: 'var(--brand-blue)' }} />
  );
};

export const EmployeesView: React.FC<EmployeesViewProps> = ({
  employees,
  offices,
  loading = false,
  officeFilter,
  contractFilter,
  initialSearch = '',
  onChangeOfficeFilter,
  onChangeContractFilter,
  onClearInitialSearch,
  onOpenCreate,
  onOpenEdit,
  onOpenDetail,
  onOpenExtend,
  onOpenPkwtPreview,
  onOpenResignBatch,
  onDeleteEmployee,
  onOpenPdfReport,
}) => {
  const [search, setSearch] = useState(initialSearch);
  const [noteFilter, setNoteFilter] = useState<'all' | 'BSM' | 'Handover'>('all');
  const [sortBy, setSortBy] = useState<SortKey>('default');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [maskAllSensitive, setMaskAllSensitive] = useState(true);
  const [revealedIds, setRevealedIds] = useState<number[]>([]);

  const isRowMasked = (id: number) => (maskAllSensitive ? !revealedIds.includes(id) : revealedIds.includes(id));
  const toggleRowMask = (id: number) => {
    setRevealedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  useEffect(() => {
    if (initialSearch) {
      setSearch(initialSearch);
      onClearInitialSearch?.();
    }
  }, [initialSearch, onClearInitialSearch]);

  const activeAll = useMemo(() => employees.filter((e) => e.status_karyawan === 'aktif'), [employees]);

  const suggestions = useMemo<SearchSuggestion[]>(() => {
    const out: SearchSuggestion[] = [];
    const seen = new Set<string>();
    for (const e of activeAll) {
      out.push({
        id: `emp-${e.id}`,
        label: e.nama_karyawan,
        sublabel: `${e.nib} · ${e.jabatan} · ${e.nama_area}`,
        category: 'Karyawan',
        value: e.nama_karyawan,
      });
      if (!seen.has(`jab-${e.jabatan}`)) {
        seen.add(`jab-${e.jabatan}`);
        out.push({
          id: `jab-${e.jabatan}`,
          label: e.jabatan,
          sublabel: 'Filter berdasarkan jabatan',
          category: 'Jabatan',
          value: e.jabatan,
        });
      }
    }
    return out;
  }, [activeAll]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = activeAll.filter((e) => {
      if (officeFilter && e.office_id !== officeFilter) return false;
      if (contractFilter !== 'all' && e.status_sisa_kontrak !== contractFilter) return false;
      if (noteFilter !== 'all' && e.note !== noteFilter) return false;
      if (q) {
        const hay = `${e.nama_karyawan} ${e.nib} ${e.no_ktp} ${e.jabatan} ${e.nama_area} ${e.no_hp} ${e.note} ${e.status_sisa_kontrak}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'pkwt_mulai') {
        return compareDates(a.current_tanggal_mulai || a.join_date, b.current_tanggal_mulai || b.join_date, sortDir);
      }
      if (sortBy === 'pkwt_selesai') {
        return compareDates(a.current_tanggal_selesai, b.current_tanggal_selesai, sortDir);
      }
      if (sortBy === 'nama') {
        return a.nama_karyawan.localeCompare(b.nama_karyawan, 'id') * (sortDir === 'asc' ? 1 : -1);
      }
      if (sortBy === 'sisa') {
        return ((a.sisa_kontrak_hari ?? 99999) - (b.sisa_kontrak_hari ?? 99999)) * (sortDir === 'asc' ? 1 : -1);
      }
      return (a.sisa_kontrak_hari ?? 99999) - (b.sisa_kontrak_hari ?? 99999);
    });
  }, [activeAll, officeFilter, contractFilter, noteFilter, search, sortBy, sortDir]);

  useEffect(() => {
    setPage(1);
  }, [search, officeFilter, contractFilter, noteFilter, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginated = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, safePage, pageSize]);

  const handleColumnSort = (col: SortKey) => {
    if (sortBy === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortDir('asc');
    }
  };

  const officeOptions = useMemo(
    () => [
      { value: '', label: `Semua Area (${offices.length})`, count: activeAll.length },
      ...offices.map((o) => ({
        value: String(o.id),
        label: `[${o.kode_kantor}] ${o.nama_area}`,
        sublabel: o.kab_kota,
        count: activeAll.filter((e) => e.office_id === o.id).length,
      })),
    ],
    [offices, activeAll]
  );

  const noteOptions = [
    { value: 'all', label: 'Semua Note', count: activeAll.length },
    { value: 'BSM', label: 'Note: BSM', count: activeAll.filter((e) => e.note === 'BSM').length },
    { value: 'Handover', label: 'Note: Handover', count: activeAll.filter((e) => e.note === 'Handover').length },
  ];

  const activeTags: ActiveFilterTag[] = [];
  if (search.trim()) activeTags.push({ key: 'q', label: `Cari: "${search.trim()}"`, onRemove: () => setSearch('') });
  if (officeFilter) {
    const off = offices.find((o) => o.id === officeFilter);
    activeTags.push({ key: 'office', label: `Area: ${off ? off.nama_area : officeFilter}`, onRemove: () => onChangeOfficeFilter(null) });
  }
  if (noteFilter !== 'all') activeTags.push({ key: 'note', label: `Note: ${noteFilter}`, onRemove: () => setNoteFilter('all') });
  if (contractFilter !== 'all') {
    const map: Record<string, string> = { merah: '< 7 Hari', kuning: '7–30 Hari', hijau: '> 30 Hari' };
    activeTags.push({ key: 'contract', label: `Kontrak: ${map[contractFilter] || contractFilter}`, onRemove: () => onChangeContractFilter('all') });
  }

  const allOnPageSelected = paginated.length > 0 && paginated.every((e) => selectedIds.includes(e.id));
  const togglePageAll = () => {
    if (allOnPageSelected) {
      setSelectedIds((prev) => prev.filter((id) => !paginated.some((e) => e.id === id)));
    } else {
      const ids = new Set([...selectedIds, ...paginated.map((e) => e.id)]);
      setSelectedIds([...ids]);
    }
  };
  const toggleOne = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectedEmployees = useMemo(
    () => activeAll.filter((e) => selectedIds.includes(e.id)),
    [activeAll, selectedIds]
  );

  const countRed = filtered.filter((e) => e.status_sisa_kontrak === 'merah').length;
  const countYellow = filtered.filter((e) => e.status_sisa_kontrak === 'kuning').length;
  const countGreen = filtered.filter((e) => e.status_sisa_kontrak === 'hijau').length;

  return (
    <div className="space-y-4">
      <div className="fl-panel flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <h2 className="font-display text-base font-bold" style={{ color: 'var(--text)' }}>
            Database Karyawan Aktif ({filtered.length})
          </h2>
          <p className="text-xs" style={{ color: 'var(--text-3)' }}>
            Kelola biodata karyawan, urutkan tanggal PKWT (ASC/DESC), perpanjang kontrak, atau proses pemberhentian sebelum habis kontrak.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setMaskAllSensitive((v) => !v);
              setRevealedIds([]);
            }}
            className={`fl-btn !text-xs ${maskAllSensitive ? 'fl-btn-secondary' : 'fl-btn-primary'}`}
            title={maskAllSensitive ? 'Tampilkan NIK Kerja, KTP, No. Rekening & BPJS' : 'Sembunyikan (sensor) NIK Kerja, KTP, No. Rekening & BPJS'}
          >
            {maskAllSensitive ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            {maskAllSensitive ? 'Tampilkan Data Sensitif' : 'Tutup Data Sensitif'}
          </button>
          {onOpenPdfReport && (
            <button type="button" onClick={onOpenPdfReport} className="fl-btn fl-btn-secondary !text-xs">
              <FileText className="h-3.5 w-3.5" style={{ color: 'var(--brand-blue)' }} /> Laporan PDF
            </button>
          )}
          <a href={api.getExportCsvUrl('aktif', officeFilter)} className="fl-btn fl-btn-secondary !text-xs">
            <Download className="h-3.5 w-3.5" /> Export Excel/CSV
          </a>
          <button type="button" onClick={onOpenCreate} className="fl-btn fl-btn-primary !text-xs">
            <Plus className="h-3.5 w-3.5" /> Tambah Karyawan
          </button>
        </div>
      </div>

      {selectedEmployees.length > 0 && (
        <div
          className="fl-panel bsm-stagger flex flex-wrap items-center justify-between gap-3 px-4 py-3"
          style={{ background: 'var(--red-bg)', borderColor: 'var(--red-border)' }}
        >
          <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--red-text)' }}>
            <UserMinus className="h-4 w-4" />
            <span>{selectedEmployees.length} karyawan dipilih untuk proses keluar / pemberhentian.</span>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setSelectedIds([])} className="fl-btn fl-btn-secondary !py-1.5 !text-xs">
              Batal Pilih
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenResignBatch(selectedEmployees);
                setSelectedIds([]);
              }}
              className="fl-btn fl-btn-danger !py-1.5 !text-xs"
            >
              <UserMinus className="h-3.5 w-3.5" /> Proses Keluar ({selectedEmployees.length})
            </button>
          </div>
        </div>
      )}

      <SaasFilterBar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Cari nama, NIB, No KTP, jabatan, area, no HP..."
        suggestions={suggestions}
        filters={
          <>
            <PremiumDropdown
              options={officeOptions}
              value={officeFilter ? String(officeFilter) : ''}
              onChange={(v) => onChangeOfficeFilter(v ? Number(v) : null)}
              searchable
              searchPlaceholder="Cari area..."
              clearable
              clearValue=""
              minWidth={195}
              ariaLabel="Filter Area"
            />
            <PremiumDropdown
              options={noteOptions}
              value={noteFilter}
              onChange={(v) => setNoteFilter(v as 'all' | 'BSM' | 'Handover')}
              clearable
              clearValue="all"
              minWidth={145}
              ariaLabel="Filter Note"
            />
          </>
        }
        rightSlot={
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => onChangeContractFilter('all')}
              className={`rounded-lg px-2.5 py-1 font-semibold cursor-pointer ${
                contractFilter === 'all' ? 'fl-btn-primary' : 'fl-btn-secondary'
              }`}
            >
              Semua
            </button>
            <button
              type="button"
              onClick={() => onChangeContractFilter(contractFilter === 'merah' ? 'all' : 'merah')}
              className={`rounded-lg px-2.5 py-1 font-mono-num font-semibold cursor-pointer ${
                contractFilter === 'merah' ? 'badge-merah ring-1 ring-[var(--red)]' : 'badge-merah opacity-85 hover:opacity-100'
              }`}
            >
              &lt;7 hr ({countRed})
            </button>
            <button
              type="button"
              onClick={() => onChangeContractFilter(contractFilter === 'kuning' ? 'all' : 'kuning')}
              className={`rounded-lg px-2.5 py-1 font-mono-num font-semibold cursor-pointer ${
                contractFilter === 'kuning' ? 'badge-kuning ring-1 ring-[var(--yellow)]' : 'badge-kuning opacity-85 hover:opacity-100'
              }`}
            >
              7–30 hr ({countYellow})
            </button>
            <button
              type="button"
              onClick={() => onChangeContractFilter(contractFilter === 'hijau' ? 'all' : 'hijau')}
              className={`rounded-lg px-2.5 py-1 font-mono-num font-semibold cursor-pointer ${
                contractFilter === 'hijau' ? 'badge-hijau ring-1 ring-[var(--green)]' : 'badge-hijau opacity-85 hover:opacity-100'
              }`}
            >
              &gt;30 hr ({countGreen})
            </button>
          </div>
        }
        activeTags={activeTags}
        onResetAll={() => {
          setSearch('');
          onChangeOfficeFilter(null);
          setNoteFilter('all');
          onChangeContractFilter('all');
        }}
        resultCount={filtered.length}
        totalCount={activeAll.length}
        resultLabel="karyawan aktif"
      />

      <div className="fl-panel overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr style={{ background: 'var(--surface-2)', borderBottom: '1px solid var(--line)', color: 'var(--text-3)' }}>
                <th className="w-10 px-3 py-3 text-center">
                  <input
                    type="checkbox"
                    checked={allOnPageSelected}
                    onChange={togglePageAll}
                    aria-label="Pilih semua di halaman ini"
                    className="h-3.5 w-3.5 accent-[#0056d6] cursor-pointer"
                  />
                </th>
                <th className="px-3 py-3 font-semibold">
                  <button
                    type="button"
                    onClick={() => handleColumnSort('nama')}
                    className="group inline-flex items-center gap-1.5 font-semibold hover:text-[var(--text)] cursor-pointer"
                    title="Klik untuk urutkan Nama Karyawan (ASC / DESC)"
                  >
                    <span>Karyawan / NIB</span>
                    <SortArrow active={sortBy === 'nama'} dir={sortDir} />
                  </button>
                </th>
                <th className="px-3 py-3 font-semibold">Area &amp; Jabatan</th>
                <th className="px-3 py-3 font-semibold">
                  <button
                    type="button"
                    onClick={() => handleColumnSort('pkwt_mulai')}
                    className="group inline-flex items-center gap-1.5 font-semibold hover:text-[var(--text)] cursor-pointer"
                    title={
                      sortBy === 'pkwt_mulai'
                        ? `Urut Tanggal Mulai PKWT (${sortDir === 'asc' ? 'Terlama → Terbaru' : 'Terbaru → Terlama'}) — Klik untuk balik`
                        : 'Klik untuk urutkan Tanggal Mulai PKWT berdasarkan tanggal sebenarnya'
                    }
                  >
                    <span style={sortBy === 'pkwt_mulai' ? { color: 'var(--brand-blue)' } : undefined}>
                      Mulai PKWT
                    </span>
                    <SortArrow active={sortBy === 'pkwt_mulai'} dir={sortDir} />
                  </button>
                </th>
                <th className="px-3 py-3 font-semibold">
                  <button
                    type="button"
                    onClick={() => handleColumnSort('pkwt_selesai')}
                    className="group inline-flex items-center gap-1.5 font-semibold hover:text-[var(--text)] cursor-pointer"
                    title={
                      sortBy === 'pkwt_selesai'
                        ? `Urut Tanggal Berakhir PKWT (${sortDir === 'asc' ? 'Terlama → Terbaru' : 'Terbaru → Terlama'}) — Klik untuk balik`
                        : 'Klik untuk urutkan Tanggal Berakhir PKWT berdasarkan tanggal sebenarnya'
                    }
                  >
                    <span style={sortBy === 'pkwt_selesai' ? { color: 'var(--brand-blue)' } : undefined}>
                      Berakhir PKWT
                    </span>
                    <SortArrow active={sortBy === 'pkwt_selesai'} dir={sortDir} />
                  </button>
                </th>
                <th className="px-3 py-3 font-semibold">
                  <button
                    type="button"
                    onClick={() => handleColumnSort('sisa')}
                    className="group inline-flex items-center gap-1.5 font-semibold hover:text-[var(--text)] cursor-pointer"
                    title="Urutkan berdasarkan Sisa Kontrak (hari)"
                  >
                    <span style={sortBy === 'sisa' ? { color: 'var(--brand-blue)' } : undefined}>Sisa Kontrak</span>
                    <SortArrow active={sortBy === 'sisa'} dir={sortDir} />
                  </button>
                </th>
                <th className="px-3 py-3 font-semibold">Rekening &amp; BPJS</th>
                <th className="px-4 py-3 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i} style={{ borderBottom: '1px solid var(--line)' }}>
                    <td colSpan={8} className="px-4 py-3.5">
                      <div className="bsm-skeleton h-8 w-full" />
                    </td>
                  </tr>
                ))
              ) : paginated.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center">
                    <div className="mx-auto flex max-w-sm flex-col items-center gap-2">
                      <Users className="h-7 w-7" style={{ color: 'var(--text-3)' }} />
                      <div className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
                        Tidak ada data karyawan yang sesuai
                      </div>
                      <p className="text-xs" style={{ color: 'var(--text-3)' }}>
                        Coba ubah kata kunci pencarian atau reset filter area / status kontrak yang sedang aktif.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                paginated.map((emp) => {
                  const checked = selectedIds.includes(emp.id);
                  const masked = isRowMasked(emp.id);
                  const badgeClass =
                    emp.status_sisa_kontrak === 'merah'
                      ? 'badge-merah'
                      : emp.status_sisa_kontrak === 'kuning'
                      ? 'badge-kuning'
                      : 'badge-hijau';

                  return (
                    <tr
                      key={emp.id}
                      className="transition hover:bg-[var(--surface-hover)]"
                      style={{
                        borderBottom: '1px solid var(--line)',
                        background: checked ? 'var(--brand-blue-soft)' : undefined,
                      }}
                    >
                      <td className="px-3 py-3 text-center">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleOne(emp.id)}
                          aria-label={`Pilih ${emp.nama_karyawan}`}
                          className="h-3.5 w-3.5 accent-[#0056d6] cursor-pointer"
                        />
                      </td>

                      <td className="px-3 py-3">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenDetail(emp)}
                            className="text-left font-semibold hover:underline cursor-pointer"
                            style={{ color: 'var(--text)' }}
                          >
                            {emp.nama_karyawan}
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleRowMask(emp.id)}
                            className="rounded p-1 opacity-65 transition hover:bg-black/5 hover:opacity-100 cursor-pointer"
                            style={{ color: masked ? 'var(--text-3)' : 'var(--brand-blue)' }}
                            title={masked ? 'Tampilkan NIB, KTP, Rekening & BPJS baris ini' : 'Sembunyikan NIB, KTP, Rekening & BPJS baris ini'}
                          >
                            {masked ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                          </button>
                        </div>
                        <div className="font-mono-num mt-0.5 text-[11px]" style={{ color: 'var(--text-3)' }}>
                          {masked ? maskSensitive(emp.nib, 4) : emp.nib} · KTP {masked ? maskSensitive(emp.no_ktp, 4) : emp.no_ktp}
                        </div>
                      </td>

                      <td className="px-3 py-3">
                        <div className="font-medium" style={{ color: 'var(--text)' }}>{emp.nama_area}</div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-3)' }}>
                          <span>{emp.jabatan}</span>
                          <span
                            className="rounded px-1.5 py-0.2 text-[10px] font-semibold"
                            style={{
                              background: emp.note === 'BSM' ? 'var(--brand-blue-soft)' : 'var(--surface-2)',
                              color: emp.note === 'BSM' ? 'var(--brand-blue)' : 'var(--text-2)',
                            }}
                          >
                            {emp.note}
                          </span>
                        </div>
                      </td>

                      <td className="px-3 py-3 font-mono-num">
                        <div className="font-medium" style={{ color: 'var(--text)' }}>
                          {formatShortDate(emp.current_tanggal_mulai || emp.join_date)}
                        </div>
                        <div className="text-[11px]" style={{ color: 'var(--text-3)' }}>
                          <span className="font-semibold" style={{ color: 'var(--brand-blue)' }}>{emp.current_pkwt_label}</span> · {emp.current_durasi_bulan} bln
                        </div>
                      </td>

                      <td className="px-3 py-3 font-mono-num">
                        <div className="font-medium" style={{ color: 'var(--text)' }}>
                          {formatShortDate(emp.current_tanggal_selesai)}
                        </div>
                        <div className="text-[11px]" style={{ color: 'var(--text-3)' }}>
                          Masa kerja {emp.masa_kerja}
                        </div>
                      </td>

                      <td className="px-3 py-3">
                        <span className={`font-mono-num inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${badgeClass}`}>
                          {formatSisaKontrak(emp.sisa_kontrak_hari)}
                        </span>
                      </td>

                      <td className="px-3 py-3 font-mono-num text-[11px]" style={{ color: 'var(--text-2)' }}>
                        <div>{emp.bank}: {masked ? maskSensitive(emp.no_rekening, 4) : emp.no_rekening}</div>
                        <div className="text-[10.5px]" style={{ color: 'var(--text-3)' }}>
                          TK: {masked ? maskSensitive(emp.no_kpk_bpjstk, 4) : (emp.no_kpk_bpjstk || '-')} · KES: {masked ? maskSensitive(emp.no_jkn_bpjs_kes, 4) : (emp.no_jkn_bpjs_kes || '-')}
                        </div>
                      </td>

                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenDetail(emp)}
                            className="fl-btn fl-btn-secondary !px-2.5 !py-1 !text-[11px]"
                            title="Buka Detail Karyawan"
                          >
                            <Eye className="h-3.5 w-3.5" /> Detail
                          </button>
                          <RowActionMenu
                            ariaLabel={`Aksi untuk ${emp.nama_karyawan}`}
                            items={[
                              { key: 'detail', label: 'Lihat Detail Drawer', icon: <Eye className="h-3.5 w-3.5" />, onClick: () => onOpenDetail(emp) },
                              { key: 'edit', label: 'Edit Data Karyawan', icon: <Edit3 className="h-3.5 w-3.5" />, onClick: () => onOpenEdit(emp) },
                              { key: 'extend', label: `Perpanjang ke PKWT ${emp.current_pkwt_ke + 1}`, icon: <RefreshCw className="h-3.5 w-3.5" />, onClick: () => onOpenExtend(emp) },
                              { key: 'pkwt', label: 'Preview & Download PKWT', icon: <FileText className="h-3.5 w-3.5" />, onClick: () => onOpenPkwtPreview(emp) },
                              { key: 'terminate', label: 'Berhentikan / Proses Keluar', icon: <UserMinus className="h-3.5 w-3.5" />, onClick: () => onOpenResignBatch([emp]), danger: true, dividerBefore: true },
                              { key: 'delete', label: 'Hapus Permanen', icon: <Trash2 className="h-3.5 w-3.5" />, onClick: () => onDeleteEmployee(emp), danger: true },
                            ]}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <PaginationBar
          totalItems={filtered.length}
          page={safePage}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          itemLabel="karyawan"
        />
      </div>
    </div>
  );
};
