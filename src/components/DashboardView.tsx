import React, { useEffect, useMemo, useState } from 'react';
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
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../api';
import type { ActivityLog, DashboardData, Employee, LiveConnectionState, Office } from '../types';
import { formatShortDate, formatSisaKontrak } from '../utils/format';
import { AnimatedNumber } from './AnimatedNumber';
import { AutocompleteCombobox, type ComboboxOption } from './AutocompleteCombobox';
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
  const [areaSearchText, setAreaSearchText] = useState('');

  useEffect(() => {
    if (selectedOfficeId === null) {
      setAreaSearchText('');
    } else {
      const found = offices.find((o) => o.id === selectedOfficeId);
      if (found) setAreaSearchText(`[${found.kode_kantor}] ${found.nama_area}`);
    }
  }, [selectedOfficeId, offices]);

  const areaComboboxOptions = useMemo<ComboboxOption[]>(
    () => [
      {
        id: 'area-all',
        label: `Semua Area (${offices.length} Kantor)`,
        sublabel: 'Tampilkan seluruh cabang nasional',
        category: `${offices.reduce((s, o) => s + (o.total_aktif ?? 0), 0)} MP`,
        value: '',
        meta: { officeId: null },
      },
      ...offices.map((o) => ({
        id: `area-${o.id}`,
        label: `[${o.kode_kantor}] ${o.nama_area}`,
        sublabel: o.kab_kota,
        category: `${o.total_aktif ?? 0} MP`,
        value: `[${o.kode_kantor}] ${o.nama_area}`,
        meta: { officeId: o.id },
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

  const shortAreaName = (name?: string | null) => {
    if (!name) return '-';
    return name
      .replace(/^PT\.?\s*BPR\s+BKK\s+JATENG\s*\(([^)]+)\)\s*$/i, '$1')
      .replace(/^PT\.?\s*BPR\s+BKK\s+JATENG\s*/i, '')
      .trim();
  };

  const { kpi } = data;
  const totalMonitored = Math.max(1, kpi.totalAktif);
  const pctHijau = Math.round((kpi.kontrakHijau / totalMonitored) * 100);

  const visibleUrgent = selectedJabatan
    ? data.urgentContracts.filter((e) => e.jabatan === selectedJabatan)
    : data.urgentContracts;

  return (
    <div className="space-y-5">
      <div className="fl-panel flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
          <span className="flex shrink-0 items-center gap-1.5 text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>
            <Filter className="h-3.5 w-3.5" /> Filter Area:
          </span>

          <div className="w-full min-w-[220px] sm:w-[270px]">
            <AutocompleteCombobox
              options={areaComboboxOptions}
              value={areaSearchText}
              onChange={(val) => {
                setAreaSearchText(val);
                if (!val.trim() && selectedOfficeId !== null) {
                  onChangeOffice(null);
                }
              }}
              onSelect={(opt) => {
                const oid = (opt.meta?.officeId as number | null | undefined) ?? null;
                onChangeOffice(oid);
                setAreaSearchText(oid ? opt.label : '');
              }}
              placeholder={`Semua Area (${offices.length} Kantor)`}
              openOnFocus
              compact
              maxVisible={12}
              headerLabel="Pilih Area Operasional"
              ariaLabel="Filter Area Operasional"
            />
          </div>

          <div className="hidden items-center gap-1.5 xl:flex">
            <button
              type="button"
              onClick={() => onChangeOffice(null)}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                selectedOfficeId === null ? 'fl-btn-primary' : 'fl-btn-secondary'
              }`}
            >
              Nasional
            </button>
            {offices.slice(0, 4).map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={() => onChangeOffice(selectedOfficeId === o.id ? null : o.id)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                  selectedOfficeId === o.id ? 'fl-btn-primary' : 'fl-btn-secondary'
                }`}
              >
                {o.kode_kantor}
              </button>
            ))}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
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

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="space-y-4 xl:col-span-8">
          <IndonesiaMap
            points={data.mapPoints}
            selectedOfficeId={selectedOfficeId}
            onSelectOffice={onChangeOffice}
            onJumpToEmployees={(officeId, contractStatus) => onJumpToEmployees(officeId, contractStatus)}
          />

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {(() => {
              const topAreas = [...data.mapPoints]
                .sort((a, b) => b.total_aktif - a.total_aktif)
                .slice(0, 3);
              const totalActiveAll = Math.max(1, data.mapPoints.reduce((s, p) => s + p.total_aktif, 0));
              const topAreaPct = topAreas[0] ? Math.round((topAreas[0].total_aktif / totalActiveAll) * 100) : 0;
              return (
                <div className="fl-panel flex flex-col justify-between p-4">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>
                      Area Terbesar
                    </div>
                    <div className="mt-1.5 flex items-baseline justify-between gap-2">
                      <span className="font-display text-2xl font-bold font-mono-num" style={{ color: 'var(--text)' }}>
                        {topAreaPct}%
                      </span>
                      <span className="truncate text-xs font-semibold" style={{ color: 'var(--brand-blue)' }}>
                        {shortAreaName(topAreas[0]?.nama_area)}
                      </span>
                    </div>
                  </div>
                  <div className="mt-3 space-y-2 pt-2.5" style={{ borderTop: '1px solid var(--line)' }}>
                    {topAreas.map((area, idx) => {
                      const pct = Math.round((area.total_aktif / totalActiveAll) * 100);
                      const dotColor = idx === 0 ? '#0056d6' : idx === 1 ? '#0ea5e9' : '#64748b';
                      return (
                        <button
                          key={area.id}
                          type="button"
                          onClick={() => onChangeOffice(selectedOfficeId === area.id ? null : area.id)}
                          className="flex w-full items-center justify-between gap-2 text-left text-xs transition hover:opacity-80 cursor-pointer"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: dotColor }} />
                            <span className="truncate font-medium" style={{ color: 'var(--text-2)' }}>
                              {shortAreaName(area.nama_area)}
                            </span>
                          </span>
                          <span className="font-mono-num shrink-0 font-semibold" style={{ color: 'var(--text)' }}>
                            {area.total_aktif} ({pct}%)
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {(() => {
              const topRoles = data.jabatanChart.slice(0, 3);
              const totalRoles = Math.max(1, kpi.totalAktif);
              const topRolePct = topRoles[0] ? Math.round((topRoles[0].total / totalRoles) * 100) : 0;
              return (
                <div className="fl-panel flex flex-col justify-between p-4">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>
                      Jabatan Dominan
                    </div>
                    <div className="mt-1.5 flex items-baseline justify-between gap-2">
                      <span className="font-display text-2xl font-bold font-mono-num" style={{ color: 'var(--text)' }}>
                        {topRolePct}%
                      </span>
                      <span className="truncate text-xs font-semibold" style={{ color: 'var(--brand-cyan)' }}>
                        {topRoles[0]?.jabatan || '-'}
                      </span>
                    </div>
                  </div>
                  <div className="mt-3 space-y-2 pt-2.5" style={{ borderTop: '1px solid var(--line)' }}>
                    {topRoles.length === 0 ? (
                      <div className="text-xs" style={{ color: 'var(--text-3)' }}>Belum ada data jabatan.</div>
                    ) : (
                      topRoles.map((r, idx) => {
                        const pct = Math.round((r.total / totalRoles) * 100);
                        const dotColor = idx === 0 ? '#0284c7' : idx === 1 ? '#2563eb' : '#16a34a';
                        return (
                          <button
                            key={r.jabatan}
                            type="button"
                            onClick={() => setSelectedJabatan((cur) => (cur === r.jabatan ? null : r.jabatan))}
                            className="flex w-full items-center justify-between gap-2 text-left text-xs transition hover:opacity-80 cursor-pointer"
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: dotColor }} />
                              <span className="truncate font-medium" style={{ color: 'var(--text-2)' }}>
                                {r.jabatan}
                              </span>
                            </span>
                            <span className="font-mono-num shrink-0 font-semibold" style={{ color: 'var(--text)' }}>
                              {r.total} ({pct}%)
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })()}

            {(() => {
              const exits = [...data.exitCategories].sort((a, b) => b.total - a.total).slice(0, 3);
              const totalExits = Math.max(1, kpi.totalResign);
              const healthPct = Math.round(((kpi.kontrakHijau + kpi.kontrakKuning) / Math.max(1, kpi.totalAktif)) * 100);
              return (
                <div className="fl-panel flex flex-col justify-between p-4">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>
                      Rasio Kontrak Sehat
                    </div>
                    <div className="mt-1.5 flex items-baseline justify-between gap-2">
                      <span className="font-display text-2xl font-bold font-mono-num" style={{ color: 'var(--green-text)' }}>
                        {healthPct}%
                      </span>
                      <span className="truncate text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
                        {kpi.totalResign} arsip keluar
                      </span>
                    </div>
                  </div>
                  <div className="mt-3 space-y-2 pt-2.5" style={{ borderTop: '1px solid var(--line)' }}>
                    {exits.length === 0 ? (
                      <div className="text-xs" style={{ color: 'var(--text-3)' }}>Belum ada data karyawan keluar.</div>
                    ) : (
                      exits.map((ex, idx) => {
                        const pct = Math.round((ex.total / totalExits) * 100);
                        const dotColor = idx === 0 ? '#dc2626' : idx === 1 ? '#d97706' : '#64748b';
                        return (
                          <div key={ex.kategori} className="flex items-center justify-between gap-2 text-xs">
                            <span className="flex min-w-0 items-center gap-2">
                              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: dotColor }} />
                              <span className="truncate font-medium" style={{ color: 'var(--text-2)' }}>
                                {ex.kategori}
                              </span>
                            </span>
                            <span className="font-mono-num shrink-0 font-semibold" style={{ color: 'var(--text)' }}>
                              {ex.total} ({pct}%)
                            </span>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>

        <div className="flex flex-col gap-4 xl:col-span-4">
          {(() => {
            const sourceData = [
              { name: 'BSM Direct', value: kpi.totalBsm, color: '#0056d6' },
              { name: 'Handover', value: kpi.totalHandover, color: '#0ea5e9' },
            ];
            const totalSrc = Math.max(1, kpi.totalBsm + kpi.totalHandover);
            return (
              <div className="fl-panel p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-display text-sm font-bold" style={{ color: 'var(--text)' }}>
                      Komposisi Manpower
                    </h3>
                    <p className="text-xs" style={{ color: 'var(--text-3)' }}>
                      Perbandingan karyawan BSM &amp; Handover
                    </p>
                  </div>
                  <span className="font-mono-num rounded-md px-2 py-0.5 text-[11px] font-bold" style={{ background: 'var(--surface-2)', color: 'var(--text-2)', border: '1px solid var(--line)' }}>
                    {kpi.totalAktif} MP
                  </span>
                </div>

                <div className="mt-2 grid grid-cols-2 items-center gap-2">
                  <div className="h-[150px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={sourceData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={38}
                          outerRadius={58}
                          paddingAngle={3}
                          stroke="none"
                        >
                          {sourceData.map((entry) => (
                            <Cell key={entry.name} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip content={<DarkSafeChartTooltip unit="MP" />} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="space-y-2.5">
                    {sourceData.map((s) => {
                      const pct = Math.round((s.value / totalSrc) * 100);
                      return (
                        <div key={s.name} className="rounded-lg p-2" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}>
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: 'var(--text-3)' }}>
                            <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
                            {s.name}
                          </div>
                          <div className="mt-0.5 flex items-baseline justify-between font-mono-num">
                            <span className="text-base font-bold" style={{ color: 'var(--text)' }}>{s.value}</span>
                            <span className="text-[11px] font-semibold" style={{ color: 'var(--brand-blue)' }}>{pct}%</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })()}

          <div className="fl-panel flex flex-1 flex-col p-4">
            <div className="mb-3 flex items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold" style={{ color: 'var(--text)' }}>
                  Distribusi Jabatan Aktif
                </h3>
                <p className="text-xs" style={{ color: 'var(--text-3)' }}>
                  Klik batang jabatan untuk cross-filter data.
                </p>
              </div>
              {selectedJabatan && (
                <button
                  type="button"
                  onClick={() => onJumpToEmployees(selectedOfficeId, 'all', selectedJabatan)}
                  className="fl-btn fl-btn-primary !px-2.5 !py-1 !text-[11px]"
                >
                  Lihat →
                </button>
              )}
            </div>

            <div className="min-h-[365px] flex-1 w-full">
              {data.jabatanChart.length === 0 ? (
                <div className="flex h-full items-center justify-center text-xs" style={{ color: 'var(--text-3)' }}>
                  Belum ada data manpower aktif.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.jabatanChart.slice(0, 8)} layout="vertical" margin={{ top: 4, right: 24, left: 6, bottom: 4 }}>
                    <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" horizontal={false} />
                    <XAxis type="number" allowDecimals={false} tick={{ fill: 'var(--text-3)', fontSize: 10.5 }} axisLine={false} tickLine={false} />
                    <YAxis
                      type="category"
                      dataKey="jabatan"
                      width={124}
                      tick={{ fill: 'var(--text-2)', fontSize: 11 }}
                      axisLine={{ stroke: 'var(--line)' }}
                      tickLine={false}
                    />
                    <Tooltip cursor={{ fill: 'var(--surface-hover)' }} content={<DarkSafeChartTooltip unit="karyawan" />} />
                    <Bar
                      dataKey="total"
                      name="Jumlah"
                      radius={[0, 5, 5, 0]}
                      maxBarSize={20}
                      className="cursor-pointer"
                      onClick={(barData) => {
                        const jab = barData?.jabatan;
                        if (!jab) return;
                        setSelectedJabatan((cur) => (cur === jab ? null : jab));
                      }}
                      onMouseLeave={() => setHoveredBarIdx(null)}
                    >
                      {data.jabatanChart.slice(0, 8).map((entry, idx) => {
                        const isDimmed =
                          (selectedJabatan !== null && selectedJabatan !== entry.jabatan) ||
                          (hoveredBarIdx !== null && hoveredBarIdx !== idx);
                        const baseColor = idx === 0 ? '#0056d6' : idx === 1 ? '#2563eb' : idx === 2 ? '#0ea5e9' : '#60a5fa';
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
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="fl-panel p-4 xl:col-span-7">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4" style={{ color: 'var(--brand-blue)' }} />
                <h3 className="font-display text-sm font-bold" style={{ color: 'var(--text)' }}>
                  Tren Karyawan PKWT vs Keluar
                </h3>
              </div>
              <p className="text-xs" style={{ color: 'var(--text-3)' }}>
                Perbandingan karyawan masuk PKWT 1 dengan karyawan keluar per bulan.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <PremiumDropdown
                options={[
                  { value: 'both', label: 'PKWT & Keluar' },
                  { value: 'join', label: 'PKWT Saja' },
                  { value: 'resign', label: 'Keluar Saja' },
                ]}
                value={trendMode}
                onChange={(v) => setTrendMode((v as 'both' | 'join' | 'resign') || 'both')}
                minWidth={145}
                className="!py-1 !text-xs"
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

          <div className="h-[245px] w-full">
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
                <XAxis dataKey="label" tick={{ fill: 'var(--text-2)', fontSize: 11 }} axisLine={{ stroke: 'var(--line)' }} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: 'var(--text-2)', fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip content={<DarkSafeChartTooltip />} />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px', color: 'var(--text-2)' }} />
                {trendMode !== 'resign' && (
                  <Area type="monotone" dataKey="join" fill="url(#joinAreaFill)" stroke="none" legendType="none" animationDuration={600} />
                )}
                {trendMode === 'resign' && (
                  <Area type="monotone" dataKey="resign" fill="url(#resignAreaFill)" stroke="none" legendType="none" animationDuration={600} />
                )}
                {trendMode !== 'resign' && (
                  <Bar dataKey="join" name="Join Date (PKWT 1)" fill="#2563eb" radius={[4, 4, 0, 0]} maxBarSize={24} />
                )}
                {trendMode !== 'join' && (
                  <Bar dataKey="resign" name="Resign / Keluar" fill="#ef4444" radius={[4, 4, 0, 0]} maxBarSize={24} />
                )}
                {trendMode !== 'resign' && (
                  <Line
                    type="monotone"
                    dataKey="join"
                    name="Tren PKWT Masuk"
                    stroke="#38bdf8"
                    strokeWidth={2}
                    dot={{ r: 3, fill: '#38bdf8', stroke: '#ffffff', strokeWidth: 1.5 }}
                    activeDot={{ r: 5, fill: '#2563eb', stroke: '#ffffff', strokeWidth: 2 }}
                  />
                )}
                {trendMode === 'resign' && (
                  <Line
                    type="monotone"
                    dataKey="resign"
                    name="Tren Karyawan Keluar"
                    stroke="#f87171"
                    strokeWidth={2}
                    dot={{ r: 3, fill: '#f87171', stroke: '#ffffff', strokeWidth: 1.5 }}
                    activeDot={{ r: 5, fill: '#dc2626', stroke: '#ffffff', strokeWidth: 2 }}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="xl:col-span-5">
          {(() => {
            const understaffed = data.understaffedAreas || [];
            const configuredCount = offices.filter((o) => (o.min_manpower ?? 0) > 0).length;
            return (
              <div
                className="fl-panel flex h-full flex-col overflow-hidden"
                style={understaffed.length > 0 ? { borderColor: 'var(--red-border)' } : undefined}
              >
                <div
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
                  style={{
                    background: understaffed.length > 0 ? 'var(--red-bg)' : 'var(--surface-2)',
                    borderBottom: '1px solid var(--line)',
                  }}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                      style={{
                        background: understaffed.length > 0 ? 'rgba(220,38,38,0.16)' : 'var(--green-bg)',
                        color: understaffed.length > 0 ? 'var(--red)' : 'var(--green)',
                      }}
                    >
                      {understaffed.length > 0 ? <AlertTriangle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-display truncate text-sm font-bold" style={{ color: 'var(--text)' }}>
                        Minimal Manpower Area
                      </h3>
                      <p className="truncate text-xs" style={{ color: 'var(--text-3)' }}>
                        {understaffed.length > 0
                          ? `${understaffed.length} area kurang · Defisit ${kpi.totalDeficitManpower ?? 0} MP`
                          : configuredCount > 0
                            ? `Semua ${configuredCount} area target terpenuhi`
                            : 'Target minimal belum diatur'}
                      </p>
                    </div>
                  </div>
                  {onOpenSettings && (
                    <button
                      type="button"
                      onClick={onOpenSettings}
                      className="fl-btn fl-btn-secondary shrink-0 !px-2.5 !py-1.5 !text-xs"
                    >
                      <Sliders className="h-3.5 w-3.5" /> Atur Target
                    </button>
                  )}
                </div>

                {understaffed.length > 0 ? (
                  <div className="max-h-[255px] flex-1 space-y-2 overflow-y-auto p-3.5">
                    {understaffed.map((area) => {
                      const pct = Math.min(100, Math.round((area.total_aktif / Math.max(1, area.min_manpower)) * 100));
                      return (
                        <button
                          key={area.id}
                          type="button"
                          onClick={() => onChangeOffice(selectedOfficeId === area.id ? null : area.id)}
                          className="fl-panel-muted flex w-full flex-col gap-1.5 rounded-xl p-3 text-left transition hover:border-[var(--red)] cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <span
                                className="font-mono-num shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold"
                                style={{ background: 'var(--surface)', color: 'var(--brand-blue)' }}
                              >
                                {area.kode_kantor}
                              </span>
                              <span className="truncate text-xs font-bold" style={{ color: 'var(--text)' }}>
                                {area.nama_area}
                              </span>
                            </div>
                            <span className="badge-merah font-mono-num shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-bold">
                              Kurang {area.deficit_manpower}
                            </span>
                          </div>
                          <div className="flex items-center gap-2.5">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full" style={{ background: 'var(--line)' }}>
                              <div className="h-full rounded-full transition-all duration-500" style={{ width: `${pct}%`, background: 'var(--red)' }} />
                            </div>
                            <span className="font-mono-num shrink-0 text-[11px]" style={{ color: 'var(--text-3)' }}>
                              {area.total_aktif}/{area.min_manpower} MP
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
                    <CheckCircle2 className="h-7 w-7" style={{ color: 'var(--green)' }} />
                    <div className="text-xs font-semibold" style={{ color: 'var(--text)' }}>
                      {configuredCount > 0 ? 'Semua Target Terpenuhi' : 'Belum Ada Target Minimal'}
                    </div>
                    <p className="max-w-xs text-[11.5px]" style={{ color: 'var(--text-3)' }}>
                      {configuredCount > 0
                        ? 'Tidak ada kantor cabang yang kekurangan manpower pada filter area ini.'
                        : 'Atur batas Minimal Manpower per cabang di Pengaturan agar defisit personil terpantau otomatis.'}
                    </p>
                  </div>
                )}
              </div>
            );
          })()}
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
