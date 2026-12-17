import React, { useEffect, useMemo, useState } from 'react';
import { Building2, Edit3, MapPin, Phone, Plus, Trash2, UserCheck, X } from 'lucide-react';
import type { AppSettings, Office } from '../types';
import { PaginationBar } from './PaginationBar';
import { SaasFilterBar, type ActiveFilterTag, type SearchSuggestion } from './SaasFilterBar';

interface OfficesViewProps {
  offices: Office[];
  settings?: AppSettings | null;
  onCreateOffice: (payload: Partial<Office>) => Promise<void>;
  onUpdateOffice: (id: number, payload: Partial<Office>) => Promise<void>;
  onDeleteOffice: (office: Office) => Promise<void>;
}

const CITY_PRESETS = [
  { label: 'Semarang', lat: -6.9845, lon: 110.4158 },
  { label: 'Jakarta', lat: -6.2088, lon: 106.8456 },
  { label: 'Bandung', lat: -6.9175, lon: 107.6191 },
  { label: 'Surabaya', lat: -7.2575, lon: 112.7521 },
  { label: 'Yogyakarta', lat: -7.7956, lon: 110.3695 },
  { label: 'Medan', lat: 3.5952, lon: 98.6722 },
  { label: 'Palembang', lat: -2.9761, lon: 104.7754 },
  { label: 'Denpasar', lat: -8.6705, lon: 115.2126 },
  { label: 'Balikpapan', lat: -1.2379, lon: 116.8529 },
  { label: 'Makassar', lat: -5.1477, lon: 119.4327 },
  { label: 'Manado', lat: 1.4748, lon: 124.8421 },
  { label: 'Jayapura', lat: -2.5916, lon: 140.669 },
];

const Req = () => <span className="ml-0.5 font-bold text-red-500">*</span>;

function buildEmptyOfficeForm(settings?: AppSettings | null): Partial<Office> {
  return {
    kode_kantor: '',
    nama_area: '',
    nama_kantor: '',
    nama_user: settings?.default_user_name || '',
    alamat_user: settings?.default_user_address || '',
    nama_jalan: '',
    nomor_jalan: '',
    desa: '',
    kecamatan: '',
    kab_kota: '',
    kode_pos: '',
    nama_pimpinan: '',
    no_telp_kacab: '',
    latitude: -6.9845,
    longitude: 110.4158,
    min_manpower: 0,
  };
}

export const OfficesView: React.FC<OfficesViewProps> = ({
  offices,
  settings,
  onCreateOffice,
  onUpdateOffice,
  onDeleteOffice,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Office | null>(null);
  const [form, setForm] = useState<Partial<Office>>(() => buildEmptyOfficeForm(settings));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'nama' | 'kode' | 'aktif'>('nama');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(9);

  const filteredOffices = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = offices.filter((o) => {
      if (!q) return true;
      return `${o.kode_kantor} ${o.nama_area} ${o.nama_kantor} ${o.nama_pimpinan} ${o.kab_kota}`.toLowerCase().includes(q);
    });
    const mult = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortBy === 'kode') return a.kode_kantor.localeCompare(b.kode_kantor) * mult;
      if (sortBy === 'aktif') return ((a.total_aktif ?? 0) - (b.total_aktif ?? 0)) * mult;
      return a.nama_area.localeCompare(b.nama_area, 'id') * mult;
    });
  }, [offices, search, sortBy, sortDir]);

  useEffect(() => {
    setPage(1);
  }, [search, sortBy, sortDir, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredOffices.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedOffices = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredOffices.slice(start, start + pageSize);
  }, [filteredOffices, safePage, pageSize]);

  const officeSuggestions = useMemo<SearchSuggestion[]>(
    () =>
      offices.map((o) => ({
        id: `off-${o.id}`,
        label: `[${o.kode_kantor}] ${o.nama_area}`,
        sublabel: `${o.kab_kota} · Kacab: ${o.nama_pimpinan}`,
        category: `${o.total_aktif ?? 0} MP`,
        value: o.nama_area,
      })),
    [offices]
  );

  const activeTags: ActiveFilterTag[] = search.trim()
    ? [{ key: 'q', label: `Cari: "${search.trim()}"`, onRemove: () => setSearch('') }]
    : [];

  const openCreate = () => {
    setEditing(null);
    setForm(buildEmptyOfficeForm(settings));
    setError('');
    setModalOpen(true);
  };

  const openEdit = (office: Office) => {
    setEditing(office);
    setForm({ ...office });
    setError('');
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      if (editing) {
        await onUpdateOffice(editing.id, form);
      } else {
        await onCreateOffice(form);
      }
      setModalOpen(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan data kantor.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="fl-panel flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex items-center gap-3">
          <div
            className="flex h-9 w-9 items-center justify-center rounded-md"
            style={{ background: 'var(--brand-blue-soft)', color: 'var(--brand-cyan)', border: '1px solid var(--line-strong)' }}
          >
            <Building2 className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-display text-base font-bold" style={{ color: 'var(--text)' }}>
              Database Kantor Cabang &amp; Area ({offices.length} Lokasi)
            </h2>
            <p className="text-xs" style={{ color: 'var(--text-3)' }}>
              Sumber alamat lengkap, pimpinan Kacab, dan nomor telepon untuk pembuatan otomatis file Surat PKWT serta titik lokasi peta.
            </p>
          </div>
        </div>
        <button type="button" onClick={openCreate} className="fl-btn fl-btn-primary !text-xs">
          <Plus className="h-3.5 w-3.5" /> Tambah Kantor / Area
        </button>
      </div>

      <SaasFilterBar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Cari kode kantor, nama area, cabang, pimpinan Kacab, kota..."
        suggestions={officeSuggestions}
        sortOptions={[
          { value: 'nama', label: 'Nama Area' },
          { value: 'kode', label: 'Kode Kantor' },
          { value: 'aktif', label: 'Jumlah Aktif' },
        ]}
        sortBy={sortBy}
        onSortByChange={(v) => setSortBy(v as 'nama' | 'kode' | 'aktif')}
        sortDir={sortDir}
        onToggleSortDir={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
        activeTags={activeTags}
        onResetAll={() => setSearch('')}
        resultCount={filteredOffices.length}
        totalCount={offices.length}
        resultLabel="kantor cabang"
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {paginatedOffices.map((o) => {
          const minMp = o.min_manpower ?? 0;
          const aktif = o.total_aktif ?? 0;
          const kurang = minMp > 0 && aktif < minMp ? minMp - aktif : 0;
          return (
          <div key={o.id} className="fl-panel fl-panel-interactive flex flex-col justify-between p-4" style={kurang > 0 ? { borderColor: 'var(--red-border)' } : undefined}>
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span
                    className="font-mono-num inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-semibold"
                    style={{ background: 'var(--brand-blue-soft)', color: 'var(--brand-cyan)' }}
                  >
                    {o.kode_kantor}
                  </span>
                  <h3 className="font-display mt-1.5 text-sm font-bold" style={{ color: 'var(--text)' }}>
                    {o.nama_area}
                  </h3>
                  <p className="text-xs font-medium" style={{ color: 'var(--text-2)' }}>
                    {o.nama_kantor}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEdit(o)}
                    className="fl-btn fl-btn-ghost !p-1.5"
                    title="Edit Kantor"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteOffice(o)}
                    className="fl-btn fl-btn-ghost !p-1.5 hover:!text-[var(--red)]"
                    title="Hapus Kantor"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="fl-panel-muted space-y-1 p-3 text-xs">
                <div className="font-medium" style={{ color: 'var(--text)' }}>
                  {o.nama_jalan} {o.nomor_jalan}
                </div>
                <div style={{ color: 'var(--text-2)' }}>
                  Desa/Kel. {o.desa}, Kec. {o.kecamatan}
                </div>
                <div style={{ color: 'var(--text-2)' }}>
                  {o.kab_kota} — Kode Pos <span className="font-mono-num font-semibold">{o.kode_pos}</span>
                </div>
              </div>

              <div className="space-y-1.5 text-xs">
                <div className="flex items-center gap-2" style={{ color: 'var(--text-2)' }}>
                  <UserCheck className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--brand-cyan)' }} />
                  <span style={{ color: 'var(--text-3)' }}>Pimpinan:</span>
                  <span className="font-semibold" style={{ color: 'var(--text)' }}>{o.nama_pimpinan}</span>
                </div>
                <div className="flex items-center gap-2 font-mono-num" style={{ color: 'var(--text-2)' }}>
                  <Phone className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--brand-cyan)' }} />
                  <span>{o.no_telp_kacab}</span>
                </div>
                <div className="flex items-center gap-2 font-mono-num text-[11px]" style={{ color: 'var(--text-3)' }}>
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  <span>Lat {o.latitude.toFixed(4)}, Lon {o.longitude.toFixed(4)}</span>
                </div>
              </div>
            </div>

            <div
              className="mt-4 flex flex-wrap items-center justify-between gap-2 pt-3 text-xs font-mono-num"
              style={{ borderTop: '1px solid var(--line)', color: 'var(--text-3)' }}
            >
              <div className="flex items-center gap-2">
                <span>Aktif: <strong style={{ color: 'var(--text)' }}>{aktif}</strong> org</span>
                {minMp > 0 && (
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${kurang > 0 ? 'badge-merah' : 'badge-hijau'}`}>
                    {kurang > 0 ? `Kurang ${kurang} (Min ${minMp})` : `Min ${minMp} OK`}
                  </span>
                )}
              </div>
              <span>Keluar: <strong style={{ color: 'var(--text-2)' }}>{o.total_resign ?? 0}</strong></span>
            </div>
          </div>
          );
        })}
      </div>

      <div className="fl-panel overflow-hidden">
        <PaginationBar
          totalItems={filteredOffices.length}
          page={safePage}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          pageSizeOptions={[9, 18, 36]}
          itemLabel="kantor cabang"
        />
      </div>

      {modalOpen && (
        <div className="bsm-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fl-panel max-h-[92vh] w-full max-w-2xl overflow-y-auto" style={{ borderColor: 'var(--line-strong)' }}>
            <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: '1px solid var(--line)' }}>
              <div>
                <h3 className="font-display text-base font-bold" style={{ color: 'var(--text)' }}>
                  {editing ? `Edit Database Kantor — ${editing.nama_area}` : 'Tambah Kantor Cabang & Area Baru'}
                </h3>
                <p className="text-xs" style={{ color: 'var(--text-3)' }}>
                  Data ini akan langsung digunakan pada Kop &amp; Pihak Pertama Surat PKWT serta pin Interactive Map.
                </p>
              </div>
              <button type="button" onClick={() => setModalOpen(false)} className="fl-btn fl-btn-ghost !p-1.5">
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 p-5">
              {error && (
                <div className="badge-merah rounded-md px-3 py-2 text-xs">{error}</div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Kode Kantor<Req /></label>
                  <input
                    required
                    value={form.kode_kantor || ''}
                    onChange={(e) => setForm({ ...form, kode_kantor: e.target.value.toUpperCase() })}
                    placeholder="SMG / JKT / YGY"
                    className="fl-input font-mono-num uppercase"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Nama Area<Req /></label>
                  <input
                    required
                    value={form.nama_area || ''}
                    onChange={(e) => setForm({ ...form, nama_area: e.target.value })}
                    placeholder="Area Yogyakarta"
                    className="fl-input"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Nama Kantor / Cabang Penempatan<Req /></label>
                <input
                  required
                  value={form.nama_kantor || ''}
                  onChange={(e) => setForm({ ...form, nama_kantor: e.target.value })}
                  placeholder="PT. BPR BKK Jateng (Perseroda) Cabang Rembang"
                  className="fl-input"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Perusahaan User / Mitra (Pasal 2.2)</label>
                  <input
                    value={form.nama_user || ''}
                    onChange={(e) => setForm({ ...form, nama_user: e.target.value })}
                    placeholder="Nama perusahaan mitra / user"
                    className="fl-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Alamat Kantor Pusat User (Pasal 2.2)</label>
                  <input
                    value={form.alamat_user || ''}
                    onChange={(e) => setForm({ ...form, alamat_user: e.target.value })}
                    placeholder="Alamat kantor pusat mitra / user"
                    className="fl-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Nama Jalan<Req /></label>
                  <input
                    required
                    value={form.nama_jalan || ''}
                    onChange={(e) => setForm({ ...form, nama_jalan: e.target.value })}
                    placeholder="Jl. Malioboro"
                    className="fl-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Nomor Jalan<Req /></label>
                  <input
                    required
                    value={form.nomor_jalan || ''}
                    onChange={(e) => setForm({ ...form, nomor_jalan: e.target.value })}
                    placeholder="No. 45 / Kav. 12"
                    className="fl-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Desa / Kelurahan<Req /></label>
                  <input
                    required
                    value={form.desa || ''}
                    onChange={(e) => setForm({ ...form, desa: e.target.value })}
                    placeholder="Sosromenduran"
                    className="fl-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Kecamatan<Req /></label>
                  <input
                    required
                    value={form.kecamatan || ''}
                    onChange={(e) => setForm({ ...form, kecamatan: e.target.value })}
                    placeholder="Gedongtengen"
                    className="fl-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Kabupaten / Kota<Req /></label>
                  <input
                    required
                    value={form.kab_kota || ''}
                    onChange={(e) => setForm({ ...form, kab_kota: e.target.value })}
                    placeholder="Kota Yogyakarta"
                    className="fl-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Kode Pos<Req /></label>
                  <input
                    required
                    value={form.kode_pos || ''}
                    onChange={(e) => setForm({ ...form, kode_pos: e.target.value })}
                    placeholder="55271"
                    className="fl-input font-mono-num"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Nama Pimpinan / Kacab<Req /></label>
                  <input
                    required
                    value={form.nama_pimpinan || ''}
                    onChange={(e) => setForm({ ...form, nama_pimpinan: e.target.value })}
                    placeholder="Nama Kepala Cabang"
                    className="fl-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Minimal Manpower</label>
                  <input
                    type="number"
                    min={0}
                    max={999}
                    value={form.min_manpower ?? 0}
                    onChange={(e) => setForm({ ...form, min_manpower: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
                    placeholder="0 = nonaktif"
                    className="fl-input font-mono-num"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Nomor Telepon Kacab<Req /></label>
                <input
                  required
                  inputMode="numeric"
                  value={form.no_telp_kacab || ''}
                  onChange={(e) => setForm({ ...form, no_telp_kacab: e.target.value.replace(/[^0-9+\- ]/g, '') })}
                  placeholder="0812-xxxx-xxxx"
                  className="fl-input font-mono-num"
                />
              </div>

              <div className="fl-panel-muted space-y-2 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
                    Koordinat Peta Interaktif (Latitude / Longitude)
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {CITY_PRESETS.slice(0, 6).map((c) => (
                      <button
                        key={c.label}
                        type="button"
                        onClick={() => setForm({ ...form, latitude: c.lat, longitude: c.lon })}
                        className="rounded px-1.5 py-0.5 text-[10px] font-medium cursor-pointer"
                        style={{ background: 'var(--surface)', border: '1px solid var(--line)', color: 'var(--text-2)' }}
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[11px]" style={{ color: 'var(--text-3)' }}>Latitude</label>
                    <input
                      type="number"
                      step="0.0001"
                      value={form.latitude ?? -6.9845}
                      onChange={(e) => setForm({ ...form, latitude: Number(e.target.value) })}
                      className="fl-input font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px]" style={{ color: 'var(--text-3)' }}>Longitude</label>
                    <input
                      type="number"
                      step="0.0001"
                      value={form.longitude ?? 110.4158}
                      onChange={(e) => setForm({ ...form, longitude: Number(e.target.value) })}
                      className="fl-input font-mono-num"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setModalOpen(false)} className="fl-btn fl-btn-secondary">
                  Batal
                </button>
                <button type="submit" disabled={saving} className="fl-btn fl-btn-primary">
                  {saving ? 'Menyimpan...' : editing ? 'Simpan Perubahan' : 'Simpan Data Kantor'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
