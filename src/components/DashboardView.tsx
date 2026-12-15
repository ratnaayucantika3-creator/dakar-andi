import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Filter,
  RefreshCw,
  Sliders,
  TrendingUp,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  LabelList,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../api';
import type { ActivityLog, DashboardData, Employee, LiveConnectionState, Office } from '../types';
import { formatShortDate, formatSisaKontrak } from '../utils/format';
import { AnimatedNumber } from './AnimatedNumber';
import { IndonesiaMap } from './IndonesiaMap';
import { LiveActivityFeed } from './LiveActivityFeed';
import { PremiumDropdown } from './PremiumDropdown';

interface DashboardViewProps {
  data: DashboardData | null;
  loading: boolean;
  offices: Office[];
  activities: ActivityLog[];
  connectionState: LiveConnectionState;
  lastUpdated: Date | null;
  selectedOfficeId: number | null;
  monthsRange: number;
  onChangeOffice: (officeId: number | null) => void;
  onChangeMonths: (months: number) => void;
  onOpenExtendModal: (emp: Employee) => void;
  onOpenPkwtPreview: (emp: Employee) => void;
  onOpenDetail: (emp: Employee) => void;
  onOpenTerminate?: (emp: Employee) => void;
  onJumpToEmployees: (officeId: number | null, contractStatus?: string, jabatan?: string) => void;
  onJumpToResignArchive: (officeId: number | null) => void;
  onOpenSettings?: () => void;
}

const DarkSafeChartTooltip: React.FC<{
  active?: boolean;
  label?: string;
  payload?: Array<{ name?: string; value?: number; color?: string; fill?: string; dataKey?: string }>;
  unit?: string;
}> = ({ active, label, payload, unit = 'org' }) => {
  if (!active || !payload || payload.length === 0) return null;
  const seen = new Set<string>();
  const uniqueItems = payload.filter((p) => {
    const k = `${p.name}-${p.dataKey}`;
    if (seen.has(k) || !p.name) return false;
    seen.add(k);
    return true;
  });
  return (
    <div
      className="rounded-xl px-3.5 py-2.5 text-xs shadow-xl"
      style={{
        background: 'var(--elevated)',
        border: '1px solid var(--line-strong)',
        color: 'var(--text)',
      }}
    >
      {label && (
        <div className="mb-1.5 font-display font-bold" style={{ color: 'var(--text)' }}>
          {label}
        </div>
      )}
      <div className="space-y-1">
        {uniqueItems.map((item, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5" style={{ color: 'var(--text-2)' }}>
              <span
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ background: item.color || item.fill || '#3b82f6' }}
              />
              {item.name}
            </span>
            <span className="font-mono-num font-bold" style={{ color: 'var(--text)' }}>
              {item.value ?? 0} {unit}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

export const DashboardView: React.FC<DashboardViewProps> = ({
  data,
  loading,
  offices,
  activities,
  connectionState,
  lastUpdated,
  selectedOfficeId,
  monthsRange,
  onChangeOffice,
  onChangeMonths,
  onOpenExtendModal,
  onOpenPkwtPreview,
  onOpenDetail,
  onOpenTerminate,
  onJumpToEmployees,
  onJumpToResignArchive,
  onOpenSettings,
}) => {
  const [showResignDatabase, setShowResignDatabase] = useState(false);
  const [selectedJabatan, setSelectedJabatan] = useState<string | null>(null);
  const [hoveredBarIdx, setHoveredBarIdx] = useState<number | null>(null);
  const [trendMode, setTrendMode] = useState<'both' | 'join' | 'resign'>('both');

  const officeDropdownOptions = useMemo(
    () => [
      { value: '', label: `Semua Area (${offices.length} Kantor)`, count: offices.reduce((s, o) => s + (o.total_aktif ?? 0), 0) },
      ...offices.map((o) => ({
        value: String(o.id),
        label: `[${o.kode_kantor}] ${o.nama_area}`,
        sublabel: o.kab_kota,
        count: o.total_aktif ?? 0,
      })),
    ],
    [offices]
  );

  if (!data || loading) {
    return (
      <div className="space-y-5">
        <div className="fl-panel flex items-center justify-between p-4">
          <div className="bsm-skeleton h-8 w-64" />
          <div className="bsm-skeleton h-8 w-36" />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="fl-panel space-y-3 p-4">
              <div className="flex justify-between">
                <div className="bsm-skeleton h-4 w-28" />
                <div className="bsm-skeleton h-8 w-8 rounded-lg" />
              </div>
              <div className="bsm-skeleton h-9 w-20" />
              <div className="bsm-skeleton h-4 w-full" />
            </div>
          ))}
        </div>
        <div className="fl-panel p-4">
          <div className="bsm-skeleton h-[360px] w-full rounded-lg" />
        </div>
      </div>
    );
  }

  const { kpi } = data;
  const totalMonitored = Math.max(1, kpi.totalAktif);
  const pctHijau = Math.round((kpi.kontrakHijau / totalMonitored) * 100);

  const visibleUrgent = selectedJabatan
    ? data.urgentContracts.filter((e) => e.jabatan === selectedJabatan)
    : data.urgentContracts;

  return (
    <div className="space-y-5">
      <div className="fl-panel flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>
            <Filter className="h-3.5 w-3.5" /> Filter Area:
          </span>

          <PremiumDropdown
            options={officeDropdownOptions}
            value={selectedOfficeId ? String(selectedOfficeId) : ''}
            onChange={(v) => onChangeOffice(v ? Number(v) : null)}
            searchable
            searchPlaceholder="Cari kode atau nama area..."
            clearable
            clearValue=""
            minWidth={220}
            ariaLabel="Filter Area Operasional"
          />

          <div className="hidden items-center gap-1 xl:flex">
            <button
              type="button"
              onClick={() => onChangeOffice(null)}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                selectedOfficeId === null ? 'fl-btn-primary' : 'fl-btn-secondary'
              }`}
            >
              Nasional
            </button>
            {offices.slice(0, 5).map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={() => onChangeOffice(selectedOfficeId === o.id ? null : o.id)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                  selectedOfficeId === o.id ? 'fl-btn-primary' : 'fl-btn-secondary'
                }`}
              >
                {o.kode_kantor}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {selectedJabatan && (
            <span className="saas-chip">
              <span>Jabatan: {selectedJabatan}</span>
              <button
                type="button"
                onClick={() => setSelectedJabatan(null)}
                className="rounded-full p-0.5 hover:bg-black/10 cursor-pointer"
                title="Hapus filter jabatan"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}
          <button
            type="button"
            onClick={() => setShowResignDatabase((v) => !v)}
            className={`fl-btn !py-1.5 !text-xs ${showResignDatabase ? 'fl-btn-danger' : 'fl-btn-secondary'}`}
          >
            <Archive className="h-3.5 w-3.5" />
            {showResignDatabase ? 'Tutup Arsip Keluar' : `Filter Keluar (${kpi.totalResign})`}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => onJumpToEmployees(selectedOfficeId)}
          className="fl-panel fl-panel-interactive bsm-stagger group relative flex flex-col justify-between overflow-hidden p-4 text-left cursor-pointer"
          style={{ animationDelay: '0ms' }}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>
              Manpower Aktif
            </span>
            <span
              className="flex h-8 w-8 items-center justify-center rounded-lg"
              style={{ background: 'var(--brand-blue-soft)', color: 'var(--brand-blue)' }}
            >
              <Users className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <AnimatedNumber value={kpi.totalAktif} className="font-display text-3xl font-bold" style={{ color: 'var(--text)' }} />
            <span className="flex items-center gap-0.5 text-xs font-semibold" style={{ color: 'var(--brand-blue)' }}>
              Detail <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </span>
          </div>
          <div className="mt-3 flex items-center gap-2 pt-2.5 text-[11.5px] font-mono-num" style={{ borderTop: '1px solid var(--line)', color: 'var(--text-2)' }}>
            <span>BSM: <strong style={{ color: 'var(--brand-blue)' }}>{kpi.totalBsm}</strong></span>
            <span style={{ color: 'var(--line-strong)' }}>|</span>
            <span>Handover: <strong style={{ color: 'var(--text)' }}>{kpi.totalHandover}</strong></span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setShowResignDatabase((v) => !v)}
          className="fl-panel fl-panel-interactive bsm-stagger group relative flex flex-col justify-between overflow-hidden p-4 text-left cursor-pointer"
          style={{
            animationDelay: '45ms',
            ...(showResignDatabase ? { borderColor: 'var(--red)', background: 'var(--red-bg)' } : {}),
          }}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>
              Karyawan Keluar
            </span>
            <span
              className="flex h-8 w-8 items-center justify-center rounded-lg"
              style={{ background: 'var(--red-bg)', color: 'var(--red)' }}
            >
              <UserMinus className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <AnimatedNumber value={kpi.totalResign} className="font-display text-3xl font-bold" style={{ color: 'var(--text)' }} />
            <span className="text-xs font-semibold" style={{ color: 'var(--red-text)' }}>
              Buka Arsip →
            </span>
          </div>
          <div className="mt-3 flex items-center justify-between pt-2.5 text-[11.5px]" style={{ borderTop: '1px solid var(--line)', color: 'var(--text-3)' }}>
            <span>Resign &amp; berhenti dini</span>
            <span className="font-semibold" style={{ color: 'var(--text-2)' }}>Kelola</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onJumpToEmployees(selectedOfficeId, 'merah')}
          className="fl-panel fl-panel-interactive bsm-stagger relative flex flex-col justify-between overflow-hidden p-4 text-left cursor-pointer"
          style={{ animationDelay: '90ms' }}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--red-text)' }}>
              Sisa Kontrak &lt; 7 Hari
            </span>
            <span
              className="flex h-8 w-8 items-center justify-center rounded-lg"
              style={{ background: 'var(--red-bg)', color: 'var(--red)' }}
            >
              <AlertTriangle className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <AnimatedNumber value={kpi.kontrakMerah} className="font-display text-3xl font-bold" style={{ color: 'var(--red)' }} />
            <span className="badge-merah rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase">KRITIS</span>
          </div>
          <div className="mt-3 flex items-center justify-between pt-2.5 text-[11.5px]" style={{ borderTop: '1px solid var(--line)', color: 'var(--text-3)' }}>
            <span>Segera perpanjang PKWT</span>
            <span className="font-semibold" style={{ color: 'var(--red-text)' }}>Prioritas 1</span>
          </div>
        </button>

        <div className="fl-panel bsm-stagger relative flex flex-col justify-between overflow-hidden p-4" style={{ animationDelay: '135ms' }}>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>
              Warning &amp; Aman
            </span>
            <span
              className="flex h-8 w-8 items-center justify-center rounded-lg"
              style={{ background: 'var(--yellow-bg)', color: 'var(--yellow)' }}
            >
              <Clock className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onJumpToEmployees(selectedOfficeId, 'kuning')}
              className="badge-kuning rounded-lg px-2.5 py-1.5 text-left cursor-pointer transition hover:opacity-90"
            >
              <div className="text-[10px] font-semibold uppercase">7–30 Hari</div>
              <AnimatedNumber value={kpi.kontrakKuning} className="text-xl font-bold" />
            </button>
            <button
              type="button"
              onClick={() => onJumpToEmployees(selectedOfficeId, 'hijau')}
              className="badge-hijau rounded-lg px-2.5 py-1.5 text-left cursor-pointer transition hover:opacity-90"
            >
              <div className="text-[10px] font-semibold uppercase">&gt; 30 Hari</div>
              <AnimatedNumber value={kpi.kontrakHijau} className="text-xl font-bold" />
            </button>
          </div>
          <div className="mt-2.5 flex items-center justify-between pt-2 text-[11.5px]" style={{ borderTop: '1px solid var(--line)', color: 'var(--text-3)' }}>
            <span className="flex items-center gap-1"><CheckCircle2 className="h-3.5 w-3.5" style={{ color: 'var(--green)' }} /> Kesehatan Kontrak</span>
            <AnimatedNumber value={pctHijau} suffix="% Aman" className="font-semibold" style={{ color: 'var(--green-text)' }} />
          </div>
        </div>
      </div>

      {showResignDatabase && (
        <div className="fl-panel bsm-stagger overflow-hidden" style={{ borderColor: 'var(--red-border)' }}>
          <div
            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
            style={{ background: 'var(--red-bg)', borderBottom: '1px solid var(--red-border)' }}
          >
            <div>
              <h3 className="font-display text-sm font-bold" style={{ color: 'var(--red-text)' }}>
                Database Karyawan Keluar / Resign ({data.resignedPreview.length} Data)
              </h3>
              <p className="text-xs" style={{ color: 'var(--text-2)' }}>
                Menampilkan arsip karyawan keluar sesuai area terpilih. Klik halaman penuh untuk edit atau batalkan status keluar.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <a href={api.getExportCsvUrl('keluar', selectedOfficeId)} className="fl-btn fl-btn-secondary !py-1.5 !text-xs">
                <Download className="h-3.5 w-3.5" /> Export CSV
              </a>
              <button
                type="button"
                onClick={() => onJumpToResignArchive(selectedOfficeId)}
                className="fl-btn fl-btn-primary !py-1.5 !text-xs"
              >
                Kelola Data Keluar →
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr style={{ background: 'var(--surface-2)', borderBottom: '1px solid var(--line)', color: 'var(--text-3)' }}>
                  <th className="px-4 py-2.5 font-semibold">Karyawan &amp; NIB</th>
                  <th className="px-3 py-2.5 font-semibold">Area</th>
                  <th className="px-3 py-2.5 font-semibold">Jabatan</th>
                  <th className="px-3 py-2.5 font-semibold">Kategori Keluar</th>
                  <th className="px-3 py-2.5 font-semibold">Tanggal Keluar</th>
                  <th className="px-3 py-2.5 font-semibold">Alasan</th>
                </tr>
              </thead>
              <tbody>
                {data.resignedPreview.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center" style={{ color: 'var(--text-3)' }}>
                      Belum ada karyawan keluar pada area yang dipilih.
                    </td>
                  </tr>
                ) : (
                  data.resignedPreview.slice(0, 8).map((emp) => (
                    <tr
                      key={emp.id}
                      onClick={() => onOpenDetail(emp)}
                      className="cursor-pointer transition hover:bg-[var(--surface-hover)]"
                      style={{ borderBottom: '1px solid var(--line)' }}
                    >
                      <td className="px-4 py-2.5">
                        <div className="font-semibold" style={{ color: 'var(--text)' }}>{emp.nama_karyawan}</div>
                        <div className="font-mono-num text-[11px]" style={{ color: 'var(--text-3)' }}>{emp.nib}</div>
                      </td>
                      <td className="px-3 py-2.5" style={{ color: 'var(--text-2)' }}>{emp.nama_area}</td>
                      <td className="px-3 py-2.5" style={{ color: 'var(--text-2)' }}>{emp.jabatan}</td>
                      <td className="px-3 py-2.5">
                        <span className="badge-merah rounded-full px-2 py-0.5 text-[11px] font-semibold">
                          {emp.kategori_keluar || 'Resign'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-mono-num font-semibold" style={{ color: 'var(--red-text)' }}>
                        {formatShortDate(emp.tanggal_resign)}
                      </td>
                      <td className="max-w-[240px] truncate px-3 py-2.5" style={{ color: 'var(--text-3)' }}>
                        {emp.alasan_keluar || '-'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <IndonesiaMap
        points={data.mapPoints}
        selectedOfficeId={selectedOfficeId}
        onSelectOffice={onChangeOffice}
        onJumpToEmployees={(officeId, contractStatus) => onJumpToEmployees(officeId, contractStatus)}
      />

      {(() => {
        const understaffed = data.understaffedAreas || [];
        const configuredCount = offices.filter((o) => (o.min_manpower ?? 0) > 0).length;
        return (
          <div
            className="fl-panel overflow-hidden"
            style={understaffed.length > 0 ? { borderColor: 'var(--red-border)' } : undefined}
          >
            <div
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              style={{
                background: understaffed.length > 0 ? 'var(--red-bg)' : 'var(--surface-2)',
                borderBottom: '1px solid var(--line)',
              }}
            >
              <div className="flex items-center gap-2.5">
                <div
                  className="flex h-8 w-8 items-center justify-center rounded-lg"
                  style={{
                    background: understaffed.length > 0 ? 'rgba(220,38,38,0.16)' : 'var(--green-bg)',
                    color: understaffed.length > 0 ? 'var(--red)' : 'var(--green)',
                  }}
                >
                  {understaffed.length > 0 ? <AlertTriangle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-sm font-bold" style={{ color: 'var(--text)' }}>
                      Monitoring Minimal Manpower per Area
                    </h3>
                    {understaffed.length > 0 ? (
                      <span className="badge-merah font-mono-num rounded-full px-2.5 py-0.5 text-[11px] font-bold">
                        {understaffed.length} Area Kurang · Defisit {kpi.totalDeficitManpower ?? 0} MP
                      </span>
                    ) : (
                      <span className="badge-hijau rounded-full px-2.5 py-0.5 text-[11px] font-bold">
                        {configuredCount > 0 ? `Semua ${configuredCount} Area Target Terpenuhi` : 'Target Belum Diatur'}
                      </span>
                    )}
                  </div>
                  <p className="text-xs" style={{ color: 'var(--text-3)' }}>
                    {understaffed.length > 0
                      ? 'Daftar kantor cabang yang jumlah karyawan aktifnya di bawah batas Minimal Manpower.'
                      : configuredCount > 0
                        ? 'Tidak ada area yang kekurangan manpower berdasarkan target minimal di Pengaturan.'
                        : 'Atur batas Minimal Manpower per area di Pengaturan agar kekurangan personil otomatis terdeteksi di sini.'}
                  </p>
                </div>
              </div>
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="fl-btn fl-btn-secondary !py-1.5 !text-xs"
                >
                  <Sliders className="h-3.5 w-3.5" /> Atur Minimal Manpower
                </button>
              )}
            </div>

            {understaffed.length > 0 && (
              <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {understaffed.map((area) => {
                  const pct = Math.min(100, Math.round((area.total_aktif / Math.max(1, area.min_manpower)) * 100));
                  return (
                    <button
                      key={area.id}
                      type="button"
                      onClick={() => onChangeOffice(selectedOfficeId === area.id ? null : area.id)}
                      className="fl-panel-muted group flex flex-col justify-between gap-2 rounded-xl p-3 text-left transition hover:border-[var(--red)] cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span
                            className="font-mono-num rounded px-1.5 py-0.5 text-[10px] font-bold"
                            style={{ background: 'var(--surface)', color: 'var(--brand-blue)' }}
                          >
                            {area.kode_kantor}
                          </span>
                          <div className="mt-1 truncate text-xs font-bold" style={{ color: 'var(--text)' }}>
                            {area.nama_area}
                          </div>
                        </div>
                        <span className="badge-merah font-mono-num shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-bold">
                          Kurang {area.deficit_manpower}
                        </span>
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] font-mono-num">
                          <span style={{ color: 'var(--text-3)' }}>
                            Aktif <strong style={{ color: 'var(--text)' }}>{area.total_aktif}</strong> / Min{' '}
                            <strong style={{ color: 'var(--text)' }}>{area.min_manpower}</strong> MP
                          </span>
                          <span className="font-bold" style={{ color: 'var(--red-text)' }}>{pct}%</span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ background: 'var(--line)' }}>
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{ width: `${pct}%`, background: 'var(--red)' }}
                          />
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="fl-panel p-4 xl:col-span-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4" style={{ color: 'var(--brand-blue)' }} />
                <h3 className="font-display text-sm font-bold" style={{ color: 'var(--text)' }}>
                  Tren Karyawan PKWT vs Keluar
                </h3>
              </div>
              <p className="text-xs" style={{ color: 'var(--text-3)' }}>
                Pilih tampilan PKWT saja, Keluar saja, atau keduanya pada dropdown di kanan.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <PremiumDropdown
                options={[
                  { value: 'both', label: 'PKWT & Keluar (Keduanya)' },
                  { value: 'join', label: 'Karyawan PKWT Saja' },
                  { value: 'resign', label: 'Karyawan Keluar Saja' },
                ]}
                value={trendMode}
                onChange={(v) => setTrendMode((v as 'both' | 'join' | 'resign') || 'both')}
                minWidth={195}
                className="!py-1.5 !text-xs"
                ariaLabel="Filter seri grafik tren"
              />
              <div className="flex rounded-lg p-0.5" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                {[6, 12].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => onChangeMonths(m)}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold font-mono-num cursor-pointer ${
                      monthsRange === m ? 'fl-btn-primary' : 'fl-btn-ghost'
                    }`}
                  >
                    {m} Bln
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="h-[265px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={data.joinVsResignChart} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="joinAreaFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0ea5e9" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#0ea5e9" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="resignAreaFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#ef4444" stopOpacity={0.2} />
                    <stop offset="95%" stopColor="#ef4444" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" tick={{ fill: 'var(--text-2)', fontSize: 11, fontFamily: 'Inter, sans-serif' }} axisLine={{ stroke: 'var(--line)' }} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: 'var(--text-2)', fontSize: 11, fontFamily: 'Inter, sans-serif' }} axisLine={false} tickLine={false} />
                <Tooltip content={<DarkSafeChartTooltip />} />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px', color: 'var(--text-2)' }} />
                {trendMode !== 'resign' && (
                  <Area type="monotone" dataKey="join" fill="url(#joinAreaFill)" stroke="none" legendType="none" animationDuration={650} />
                )}
                {trendMode === 'resign' && (
                  <Area type="monotone" dataKey="resign" fill="url(#resignAreaFill)" stroke="none" legendType="none" animationDuration={650} />
                )}
                {trendMode !== 'resign' && (
                  <Bar dataKey="join" name="Join Date (PKWT 1)" fill="#2563eb" radius={[5, 5, 0, 0]} maxBarSize={26} animationDuration={550} />
                )}
                {trendMode !== 'join' && (
                  <Bar dataKey="resign" name="Resign / Keluar" fill="#ef4444" radius={[5, 5, 0, 0]} maxBarSize={26} animationDuration={550} />
                )}
                {trendMode !== 'resign' && (
                  <Line
                    type="monotone"
                    dataKey="join"
                    name="Tren PKWT Masuk"
                    stroke="#38bdf8"
                    strokeWidth={2.2}
                    dot={{ r: 3.5, fill: '#38bdf8', stroke: '#ffffff', strokeWidth: 1.5 }}
                    activeDot={{ r: 5.5, fill: '#2563eb', stroke: '#ffffff', strokeWidth: 2 }}
                    animationDuration={700}
                  />
                )}
                {trendMode === 'resign' && (
                  <Line
                    type="monotone"
                    dataKey="resign"
                    name="Tren Karyawan Keluar"
                    stroke="#f87171"
                    strokeWidth={2.2}
                    dot={{ r: 3.5, fill: '#f87171', stroke: '#ffffff', strokeWidth: 1.5 }}
                    activeDot={{ r: 5.5, fill: '#dc2626', stroke: '#ffffff', strokeWidth: 2 }}
                    animationDuration={700}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="fl-panel p-4 xl:col-span-5">
          <div className="mb-4 flex items-start justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold" style={{ color: 'var(--text)' }}>
                Distribusi Jabatan Aktif
              </h3>
              <p className="text-xs" style={{ color: 'var(--text-3)' }}>
                Klik batang jabatan untuk cross-filter atau drill-down ke Data Karyawan.
              </p>
            </div>
            {selectedJabatan && (
              <button
                type="button"
                onClick={() => onJumpToEmployees(selectedOfficeId, 'all', selectedJabatan)}
                className="fl-btn fl-btn-primary !px-2.5 !py-1 !text-[11px]"
              >
                Lihat {selectedJabatan} →
              </button>
            )}
          </div>

          <div className="h-[265px] w-full">
            {data.jabatanChart.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs" style={{ color: 'var(--text-3)' }}>
                Belum ada data manpower aktif.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.jabatanChart} layout="vertical" margin={{ top: 4, right: 36, left: 10, bottom: 4 }}>
                  <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} tick={{ fill: 'var(--text-2)', fontSize: 11, fontFamily: 'Inter, sans-serif' }} axisLine={false} tickLine={false} />
                  <YAxis
                    type="category"
                    dataKey="jabatan"
                    width={132}
                    tick={{ fill: 'var(--text)', fontSize: 11 }}
                    axisLine={{ stroke: 'var(--line)' }}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'var(--surface-hover)' }}
                    content={<DarkSafeChartTooltip unit="karyawan" />}
                  />
                  <Bar
                    dataKey="total"
                    name="Jumlah Karyawan"
                    radius={[0, 6, 6, 0]}
                    maxBarSize={22}
                    animationDuration={580}
                    className="cursor-pointer"
                    onClick={(barData) => {
                      const jab = barData?.jabatan;
                      if (!jab) return;
                      setSelectedJabatan((cur) => (cur === jab ? null : jab));
                    }}
                    onMouseLeave={() => setHoveredBarIdx(null)}
                  >
                    {data.jabatanChart.map((entry, idx) => {
                      const isDimmed =
                        (selectedJabatan !== null && selectedJabatan !== entry.jabatan) ||
                        (hoveredBarIdx !== null && hoveredBarIdx !== idx);
                      const baseColor = idx === 0 ? '#2563eb' : idx === 1 ? '#3b82f6' : idx === 2 ? '#0ea5e9' : '#60a5fa';
                      return (
                        <Cell
                          key={entry.jabatan}
                          fill={selectedJabatan === entry.jabatan ? '#0284c7' : baseColor}
                          fillOpacity={isDimmed ? 0.34 : 0.96}
                          onMouseEnter={() => setHoveredBarIdx(idx)}
                          style={{ transition: 'fill-opacity 200ms ease' }}
                        />
                      );
                    })}
                    <LabelList
                      dataKey="total"
                      position="right"
                      style={{ fill: 'var(--text)', fontSize: 11.5, fontWeight: 700, fontFamily: 'Inter, sans-serif' }}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="fl-panel overflow-hidden xl:col-span-7">
          <div
            className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
            style={{ borderBottom: '1px solid var(--line)' }}
          >
            <div>
              <h3 className="font-display text-sm font-bold" style={{ color: 'var(--text)' }}>
                Monitoring Kontrak Prioritas ({visibleUrgent.length})
              </h3>
              <p className="text-xs" style={{ color: 'var(--text-3)' }}>
                Kontrak &lt; 7 hari (Merah) &amp; 7–30 hari (Kuning){selectedJabatan ? ` · Filter: ${selectedJabatan}` : ''}.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onJumpToEmployees(selectedOfficeId, 'all', selectedJabatan || undefined)}
              className="fl-btn fl-btn-secondary !py-1.5 !text-xs"
            >
              Kelola Semua →
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr style={{ background: 'var(--surface-2)', borderBottom: '1px solid var(--line)', color: 'var(--text-3)' }}>
                  <th className="px-4 py-2.5 font-semibold">Karyawan</th>
                  <th className="px-3 py-2.5 font-semibold">Area &amp; Jabatan</th>
                  <th className="px-3 py-2.5 font-semibold">Selesai</th>
                  <th className="px-3 py-2.5 font-semibold">Sisa</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {visibleUrgent.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center" style={{ color: 'var(--green-text)' }}>
                      Semua kontrak aktif pada filter ini dalam kondisi AMAN (&gt; 30 hari).
                    </td>
                  </tr>
                ) : (
                  visibleUrgent.map((emp) => (
                    <tr
                      key={emp.id}
                      className="transition hover:bg-[var(--surface-hover)]"
                      style={{ borderBottom: '1px solid var(--line)' }}
                    >
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          onClick={() => onOpenDetail(emp)}
                          className="text-left font-semibold hover:underline cursor-pointer"
                          style={{ color: 'var(--text)' }}
                        >
                          {emp.nama_karyawan}
                        </button>
                        <div className="font-mono-num text-[11px]" style={{ color: 'var(--text-3)' }}>
                          {emp.nib} · {emp.current_pkwt_label}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div style={{ color: 'var(--text-2)' }}>{emp.nama_area}</div>
                        <div className="text-[11px]" style={{ color: 'var(--text-3)' }}>{emp.jabatan}</div>
                      </td>
                      <td className="px-3 py-2.5 font-mono-num" style={{ color: 'var(--text-2)' }}>
                        {formatShortDate(emp.current_tanggal_selesai)}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`font-mono-num inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            emp.status_sisa_kontrak === 'merah' ? 'badge-merah' : 'badge-kuning'
                          }`}
                        >
                          {formatSisaKontrak(emp.sisa_kontrak_hari)}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onOpenExtendModal(emp)}
                            className="fl-btn fl-btn-primary !px-2 !py-1 !text-[11px]"
                            title="Perpanjang PKWT"
                          >
                            <RefreshCw className="h-3 w-3" /> +PKWT
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenPkwtPreview(emp)}
                            className="fl-btn fl-btn-secondary !px-2 !py-1 !text-[11px]"
                            title="Preview & Download Surat PKWT"
                          >
                            <FileText className="h-3 w-3" />
                          </button>
                          {onOpenTerminate && (
                            <button
                              type="button"
                              onClick={() => onOpenTerminate(emp)}
                              className="fl-btn fl-btn-danger !px-2 !py-1 !text-[11px]"
                              title="Berhentikan sebelum habis kontrak"
                            >
                              <UserMinus className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="xl:col-span-5">
          <LiveActivityFeed
            activities={activities}
            connectionState={connectionState}
            lastUpdated={lastUpdated}
          />
        </div>
      </div>
    </div>
  );
};
