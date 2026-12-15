import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { api } from '../api';
import type { Employee, ExitCategory, Office } from '../types';
import { formatShortDate, maskSensitive } from '../utils/format';
import { PaginationBar } from './PaginationBar';
import { PremiumDropdown } from './PremiumDropdown';
import { RowActionMenu } from './RowActionMenu';
import { SaasFilterBar, type ActiveFilterTag, type SearchSuggestion } from './SaasFilterBar';

interface ResignArchiveViewProps {
  employees: Employee[];
  offices: Office[];
  loading?: boolean;
  officeFilter: number | null;
  onChangeOfficeFilter: (officeId: number | null) => void;
  onOpenDetail: (emp: Employee) => void;
  onOpenEditResign: (emp: Employee) => void;
  onOpenCancelResign: (emp: Employee) => void;
  onOpenPkwtPreview: (emp: Employee) => void;
  onDeleteEmployee: (emp: Employee) => void;
  onOpenPdfReport?: () => void;
}

type ResignSortKey = 'tanggal_keluar' | 'pkwt_mulai' | 'nama' | 'kategori';

function parseDateValue(iso?: string | null): number | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  return Number.isNaN(ts) ? null : ts;
}

function compareDates(aIso: string | null | undefined, bIso: string | null | undefined, dir: 'asc' | 'desc'): number {
  const a = parseDateValue(aIso);
  const b = parseDateValue(bIso);
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return dir === 'asc' ? a - b : b - a;
}

const SortArrow: React.FC<{ active: boolean; dir: 'asc' | 'desc' }> = ({ active, dir }) => {
  if (!active) return <ArrowUpDown className="h-3.5 w-3.5 opacity-45 group-hover:opacity-85" />;
  return dir === 'asc' ? (
    <ArrowUp className="h-3.5 w-3.5" style={{ color: 'var(--brand-blue)' }} />
  ) : (
    <ArrowDown className="h-3.5 w-3.5" style={{ color: 'var(--brand-blue)' }} />
  );
};

export const ResignArchiveView: React.FC<ResignArchiveViewProps> = ({
  employees,
  offices,
  loading = false,
  officeFilter,
  onChangeOfficeFilter,
  onOpenDetail,
  onOpenEditResign,
  onOpenCancelResign,
  onOpenPkwtPreview,
  onDeleteEmployee,
  onOpenPdfReport,
}) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [sortBy, setSortBy] = useState<ResignSortKey>('tanggal_keluar');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [maskAllSensitive, setMaskAllSensitive] = useState(true);
  const [revealedIds, setRevealedIds] = useState<number[]>([]);

  const isRowMasked = (id: number) => (maskAllSensitive ? !revealedIds.includes(id) : revealedIds.includes(id));
  const toggleRowMask = (id: number) => {
    setRevealedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const allKeluar = useMemo(() => employees.filter((e) => e.status_karyawan === 'keluar'), [employees]);

  const suggestions = useMemo<SearchSuggestion[]>(
    () =>
      allKeluar.map((e) => ({
        id: `res-${e.id}`,
        label: e.nama_karyawan,
        sublabel: `${e.nib} · ${e.kategori_keluar || 'Resign'} · ${e.nama_area}`,
        category: 'Keluar',
        value: e.nama_karyawan,
      })),
    [allKeluar]
  );

  const archived = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = allKeluar
      .filter((e) => (!officeFilter ? true : e.office_id === officeFilter))
      .filter((e) => (categoryFilter === 'all' ? true : e.kategori_keluar === categoryFilter))
      .filter((e) => {
        if (!q) return true;
        return `${e.nama_karyawan} ${e.nib} ${e.no_ktp} ${e.jabatan} ${e.nama_area} ${e.alasan_keluar || ''} ${e.keterangan_keluar || ''}`
          .toLowerCase()
          .includes(q);
      });

    return [...list].sort((a, b) => {
      if (sortBy === 'pkwt_mulai') return compareDates(a.join_date, b.join_date, sortDir);
      if (sortBy === 'nama') return a.nama_karyawan.localeCompare(b.nama_karyawan, 'id') * (sortDir === 'asc' ? 1 : -1);
      if (sortBy === 'kategori') return (a.kategori_keluar || '').localeCompare(b.kategori_keluar || '', 'id') * (sortDir === 'asc' ? 1 : -1);
      return compareDates(a.tanggal_resign, b.tanggal_resign, sortDir);
    });
  }, [allKeluar, officeFilter, categoryFilter, search, sortBy, sortDir]);

  useEffect(() => {
    setPage(1);
  }, [search, officeFilter, categoryFilter, pageSize]);

  const totalPages = Math.max(1, Math.ceil(archived.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginated = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return archived.slice(start, start + pageSize);
  }, [archived, safePage, pageSize]);

  const handleColumnSort = (col: ResignSortKey) => {
    if (sortBy === col) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortBy(col);
      setSortDir('asc');
    }
  };

  const countByCat = (cat: string) =>
    allKeluar.filter((e) => (!officeFilter || e.office_id === officeFilter) && e.kategori_keluar === cat).length;

  const exitCategories: ExitCategory[] = [
    'Berhenti Sebelum Habis Kontrak',
    'Resign',
    'Mengundurkan Diri',
    'Dikeluarkan',
    'Habis Kontrak',
  ];

  const officeOptions = useMemo(
    () => [
      { value: '', label: `Semua Area (${offices.length})`, count: allKeluar.length },
      ...offices.map((o) => ({
        value: String(o.id),
        label: `[${o.kode_kantor}] ${o.nama_area}`,
        sublabel: o.kab_kota,
        count: allKeluar.filter((e) => e.office_id === o.id).length,
      })),
    ],
    [offices, allKeluar]
  );

  const catOptions = [
    { value: 'all', label: 'Semua Kategori', count: allKeluar.length },
    ...exitCategories.map((c) => ({ value: c, label: c, count: countByCat(c) })),
  ];

  const activeTags: ActiveFilterTag[] = [];
  if (search.trim()) activeTags.push({ key: 'q', label: `Cari: "${search.trim()}"`, onRemove: () => setSearch('') });
  if (officeFilter) {
    const off = offices.find((o) => o.id === officeFilter);
    activeTags.push({ key: 'office', label: `Area: ${off ? off.nama_area : officeFilter}`, onRemove: () => onChangeOfficeFilter(null) });
  }
  if (categoryFilter !== 'all') {
    activeTags.push({ key: 'cat', label: `Kategori: ${categoryFilter}`, onRemove: () => setCategoryFilter('all') });
  }

  return (
    <div className="space-y-4">
      <div className="fl-panel flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex items-center gap-3">
          <div
            className="flex h-10 w-10 items-center justify-center rounded-lg"
            style={{ background: 'var(--red-bg)', color: 'var(--red-text)', border: '1px solid var(--red-border)' }}
          >
            <Archive className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-base font-bold" style={{ color: 'var(--text)' }}>
              Manajemen Data Karyawan Keluar ({archived.length})
            </h2>
            <p className="text-xs" style={{ color: 'var(--text-3)' }}>
              Lihat detail, edit informasi keluar (tanggal, kategori, alasan, keterangan), batalkan status keluar untuk aktifkan kembali tanpa duplikasi, atau hapus arsip.
            </p>
          </div>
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
          <a href={api.getExportCsvUrl('keluar', officeFilter)} className="fl-btn fl-btn-secondary !text-xs">
            <Download className="h-3.5 w-3.5" /> Export Arsip CSV
          </a>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {exitCategories.map((cat, idx) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategoryFilter(categoryFilter === cat ? 'all' : cat)}
            className="fl-panel fl-panel-interactive bsm-stagger p-3 text-left cursor-pointer"
            style={{
              animationDelay: `${idx * 35}ms`,
              ...(categoryFilter === cat ? { borderColor: 'var(--red)', background: 'var(--red-bg)' } : {}),
            }}
          >
            <div className="text-[11px] font-semibold leading-snug" style={{ color: 'var(--text-3)' }}>{cat}</div>
            <div className="font-mono-num mt-1 text-2xl font-bold" style={{ color: 'var(--text)' }}>
              {countByCat(cat)}
            </div>
          </button>
        ))}
      </div>

      <SaasFilterBar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Cari nama, NIB, KTP, alasan keluar, catatan..."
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
              ariaLabel="Filter Area Arsip"
            />
            <PremiumDropdown
              options={catOptions}
              value={categoryFilter}
              onChange={setCategoryFilter}
              clearable
              clearValue="all"
              minWidth={195}
              ariaLabel="Filter Kategori Keluar"
            />
          </>
        }
        activeTags={activeTags}
        onResetAll={() => {
          setSearch('');
          onChangeOfficeFilter(null);
          setCategoryFilter('all');
        }}
        resultCount={archived.length}
        totalCount={allKeluar.length}
        resultLabel="karyawan keluar"
      />

      <div className="fl-panel overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr style={{ background: 'var(--surface-2)', borderBottom: '1px solid var(--line)', color: 'var(--text-3)' }}>
                <th className="px-4 py-3 font-semibold">
                  <button
                    type="button"
                    onClick={() => handleColumnSort('nama')}
                    className="group inline-flex items-center gap-1.5 font-semibold hover:text-[var(--text)] cursor-pointer"
                    title="Urutkan berdasarkan Nama Karyawan"
                  >
                    <span>Karyawan &amp; NIB</span>
                    <SortArrow active={sortBy === 'nama'} dir={sortDir} />
                  </button>
                </th>
                <th className="px-3 py-3 font-semibold">Area &amp; Jabatan</th>
                <th className="px-3 py-3 font-semibold">Kategori Keluar</th>
                <th className="px-3 py-3 font-semibold">
                  <button
                    type="button"
                    onClick={() => handleColumnSort('pkwt_mulai')}
                    className="group inline-flex items-center gap-1.5 font-semibold hover:text-[var(--text)] cursor-pointer"
                    title="Urutkan berdasarkan Tanggal Mulai PKWT 1 (Join Date)"
                  >
                    <span style={sortBy === 'pkwt_mulai' ? { color: 'var(--brand-blue)' } : undefined}>Mulai PKWT 1</span>
                    <SortArrow active={sortBy === 'pkwt_mulai'} dir={sortDir} />
                  </button>
                </th>
                <th className="px-3 py-3 font-semibold">
                  <button
                    type="button"
                    onClick={() => handleColumnSort('tanggal_keluar')}
                    className="group inline-flex items-center gap-1.5 font-semibold hover:text-[var(--text)] cursor-pointer"
                    title="Urutkan berdasarkan Tanggal Keluar / Resign sebenarnya"
                  >
                    <span style={sortBy === 'tanggal_keluar' ? { color: 'var(--brand-blue)' } : undefined}>Tanggal Keluar</span>
                    <SortArrow active={sortBy === 'tanggal_keluar'} dir={sortDir} />
                  </button>
                </th>
                <th className="px-3 py-3 font-semibold">Alasan &amp; Catatan</th>
                <th className="px-4 py-3 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i} style={{ borderBottom: '1px solid var(--line)' }}>
                    <td colSpan={7} className="px-4 py-3.5">
                      <div className="bsm-skeleton h-8 w-full" />
                    </td>
                  </tr>
                ))
              ) : paginated.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center" style={{ color: 'var(--text-3)' }}>
                    Belum ada data karyawan keluar yang sesuai filter.
                  </td>
                </tr>
              ) : (
                paginated.map((emp) => {
                  const masked = isRowMasked(emp.id);
                  return (
                  <tr
                    key={emp.id}
                    className="transition hover:bg-[var(--surface-hover)]"
                    style={{ borderBottom: '1px solid var(--line)' }}
                  >
                    <td className="px-4 py-3">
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
                      <div className="font-mono-num text-[11px]" style={{ color: 'var(--text-3)' }}>
                        {masked ? maskSensitive(emp.nib, 4) : emp.nib} · KTP {masked ? maskSensitive(emp.no_ktp, 4) : emp.no_ktp}
                      </div>
                      {(emp.no_kpk_bpjstk || (emp.no_rekening && emp.no_rekening !== '-')) && (
                        <div className="font-mono-num text-[10.5px]" style={{ color: 'var(--text-3)' }}>
                          {emp.no_rekening && emp.no_rekening !== '-' ? `Rek: ${masked ? maskSensitive(emp.no_rekening, 4) : emp.no_rekening}` : ''}
                          {emp.no_rekening && emp.no_rekening !== '-' && emp.no_kpk_bpjstk ? ' · ' : ''}
                          {emp.no_kpk_bpjstk ? `BPJS: ${masked ? maskSensitive(emp.no_kpk_bpjstk, 4) : emp.no_kpk_bpjstk}` : ''}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <div style={{ color: 'var(--text)' }}>{emp.nama_area}</div>
                      <div className="text-[11px]" style={{ color: 'var(--text-3)' }}>{emp.jabatan} · {emp.note}</div>
                    </td>
                    <td className="px-3 py-3">
                      <span className="badge-merah inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
                        {emp.kategori_keluar || 'Resign'}
                      </span>
                    </td>
                    <td className="px-3 py-3 font-mono-num" style={{ color: 'var(--text-2)' }}>
                      {formatShortDate(emp.join_date)}
                    </td>
                    <td className="px-3 py-3 font-mono-num font-semibold" style={{ color: 'var(--red-text)' }}>
                      {formatShortDate(emp.tanggal_resign)}
                    </td>
                    <td className="max-w-[240px] px-3 py-3">
                      <div className="line-clamp-2" style={{ color: 'var(--text-2)' }}>{emp.alasan_keluar || '-'}</div>
                      {emp.keterangan_keluar && (
                        <div className="mt-0.5 truncate text-[11px]" style={{ color: 'var(--text-3)' }}>
                          Catatan: {emp.keterangan_keluar}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenCancelResign(emp)}
                          className="fl-btn fl-btn-secondary !px-2.5 !py-1 !text-[11px]"
                          title="Batalkan Status Keluar & Aktifkan Kembali"
                        >
                          <RotateCcw className="h-3 w-3" /> Aktifkan
                        </button>
                        <RowActionMenu
                          ariaLabel={`Aksi untuk arsip ${emp.nama_karyawan}`}
                          items={[
                            { key: 'detail', label: 'Lihat Detail Drawer', icon: <Eye className="h-3.5 w-3.5" />, onClick: () => onOpenDetail(emp) },
                            { key: 'edit', label: 'Edit Data Keluar', icon: <Edit3 className="h-3.5 w-3.5" />, onClick: () => onOpenEditResign(emp) },
                            { key: 'cancel', label: 'Batalkan Status Keluar', icon: <RotateCcw className="h-3.5 w-3.5" />, onClick: () => onOpenCancelResign(emp) },
                            { key: 'pkwt', label: 'Surat PKWT Terakhir', icon: <FileText className="h-3.5 w-3.5" />, onClick: () => onOpenPkwtPreview(emp) },
                            { key: 'delete', label: 'Hapus Permanen', icon: <Trash2 className="h-3.5 w-3.5" />, onClick: () => onDeleteEmployee(emp), danger: true, dividerBefore: true },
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
          totalItems={archived.length}
          page={safePage}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          itemLabel="arsip keluar"
        />
      </div>
    </div>
  );
};
