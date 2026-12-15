import React, { useMemo, useState } from 'react';
import {
  Activity,
  Building2,
  Edit3,
  FileText,
  Radio,
  RotateCcw,
  Trash2,
  UserMinus,
  UserPlus,
  WifiOff,
} from 'lucide-react';
import type { ActivityLog, LiveConnectionState } from '../types';

interface LiveActivityFeedProps {
  activities: ActivityLog[];
  connectionState: LiveConnectionState;
  lastUpdated: Date | null;
}

function formatRelativeTime(isoStr: string): string {
  if (!isoStr) return '';
  const normalized = isoStr.includes('T') ? isoStr : `${isoStr.replace(' ', 'T')}Z`;
  const dt = new Date(normalized);
  if (Number.isNaN(dt.getTime())) return isoStr;
  const diffSec = Math.max(0, Math.floor((Date.now() - dt.getTime()) / 1000));
  if (diffSec < 15) return 'Baru saja';
  if (diffSec < 60) return `${diffSec} dtk lalu`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} jam lalu`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay} hari lalu`;
  return dt.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
}

function getActivityMeta(eventType: string): {
  icon: React.ReactNode;
  bg: string;
  color: string;
  group: 'karyawan' | 'pkwt' | 'keluar' | 'kantor';
} {
  switch (eventType) {
    case 'employee_created':
      return { icon: <UserPlus className="h-3.5 w-3.5" />, bg: 'var(--green-bg)', color: 'var(--green)', group: 'karyawan' };
    case 'employee_updated':
      return { icon: <Edit3 className="h-3.5 w-3.5" />, bg: 'var(--brand-blue-soft)', color: 'var(--brand-blue)', group: 'karyawan' };
    case 'employee_deleted':
      return { icon: <Trash2 className="h-3.5 w-3.5" />, bg: 'var(--red-bg)', color: 'var(--red)', group: 'karyawan' };
    case 'employee_resigned':
      return { icon: <UserMinus className="h-3.5 w-3.5" />, bg: 'var(--red-bg)', color: 'var(--red)', group: 'keluar' };
    case 'resign_updated':
      return { icon: <Edit3 className="h-3.5 w-3.5" />, bg: 'var(--yellow-bg)', color: 'var(--yellow)', group: 'keluar' };
    case 'resign_cancelled':
      return { icon: <RotateCcw className="h-3.5 w-3.5" />, bg: 'var(--green-bg)', color: 'var(--green)', group: 'keluar' };
    case 'pkwt_extended':
    case 'pkwt_updated':
    case 'pkwt_deleted':
      return { icon: <FileText className="h-3.5 w-3.5" />, bg: 'var(--brand-cyan-soft)', color: 'var(--brand-cyan)', group: 'pkwt' };
    default:
      return { icon: <Building2 className="h-3.5 w-3.5" />, bg: 'var(--surface-2)', color: 'var(--text-2)', group: 'kantor' };
  }
}

export const LiveActivityFeed: React.FC<LiveActivityFeedProps> = ({
  activities,
  connectionState,
  lastUpdated,
}) => {
  const [filterGroup, setFilterGroup] = useState<'all' | 'karyawan' | 'pkwt' | 'keluar'>('all');

  const filtered = useMemo(() => {
    if (filterGroup === 'all') return activities;
    return activities.filter((a) => getActivityMeta(a.event_type).group === filterGroup);
  }, [activities, filterGroup]);

  const latestItem = activities[0] || null;
  const isConnected = connectionState === 'connected';
  const isReconnecting = connectionState === 'reconnecting';

  return (
    <div className="fl-panel overflow-hidden">
      <div
        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
        style={{
          borderBottom: '1px solid var(--line)',
          background: isConnected
            ? 'linear-gradient(90deg, rgba(220, 38, 38, 0.08) 0%, transparent 55%)'
            : 'var(--surface-2)',
        }}
      >
        <div className="flex items-center gap-3">
          {isConnected ? (
            <span className="bsm-live-broadcast shrink-0" title="Koneksi Real-time SSE Aktif">
              <span className="bsm-live-broadcast-dot" />
              <span>LIVE</span>
            </span>
          ) : isReconnecting ? (
            <span className="bsm-live-status bsm-live-reconnecting shrink-0 !px-3 !py-1.5 !text-xs">
              <span className="bsm-live-dot">
                <span className="bsm-live-dot-core" style={{ background: '#d97706' }} />
              </span>
              RECONNECTING
            </span>
          ) : (
            <span className="bsm-live-status bsm-live-disconnected shrink-0 !px-3 !py-1.5 !text-xs">
              <WifiOff className="h-3.5 w-3.5" />
              OFFLINE
            </span>
          )}

          <div>
            <div className="flex items-center gap-1.5">
              <Radio className="h-4 w-4" style={{ color: isConnected ? '#ef4444' : 'var(--text-3)' }} />
              <h3 className="font-display text-sm font-extrabold tracking-tight" style={{ color: 'var(--text)' }}>
                LIVE REPORT · Aktivitas HRIS
              </h3>
            </div>
            <p className="font-mono-num text-[11px]" style={{ color: 'var(--text-3)' }}>
              {isConnected ? 'Siaran data real-time aktif' : 'Menunggu sambungan server'}
              {lastUpdated ? ` · Update ${lastUpdated.toLocaleTimeString('id-ID', { hour12: false })} WIB` : ''}
            </p>
          </div>
        </div>

        <div
          className="flex items-center gap-1 rounded-lg p-0.5 text-[11px]"
          style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}
        >
          {(
            [
              ['all', 'Semua'],
              ['karyawan', 'Karyawan'],
              ['pkwt', 'PKWT'],
              ['keluar', 'Keluar'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setFilterGroup(val)}
              className="rounded-md px-2.5 py-1 font-semibold transition cursor-pointer"
              style={{
                background: filterGroup === val ? 'var(--brand-blue)' : 'transparent',
                color: filterGroup === val ? '#ffffff' : 'var(--text-2)',
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {latestItem && (
        <div
          className="flex items-center gap-2.5 px-4 py-2 text-xs"
          style={{
            background: 'var(--surface-2)',
            borderBottom: '1px solid var(--line)',
          }}
        >
          <span
            className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white"
            style={{ background: isConnected ? '#dc2626' : 'var(--brand-blue)' }}
          >
            TERBARU
          </span>
          <span className="truncate font-semibold" style={{ color: 'var(--text)' }}>
            {latestItem.summary}
          </span>
          <span className="font-mono-num ml-auto shrink-0 text-[10.5px]" style={{ color: 'var(--text-3)' }}>
            {formatRelativeTime(latestItem.created_at)}
          </span>
        </div>
      )}

      <div className="max-h-[300px] overflow-y-auto divide-y divide-[var(--line)]">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
            <Activity className="h-6 w-6" style={{ color: 'var(--text-3)' }} />
            <div className="text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
              Belum ada aktivitas tercatat
            </div>
            <p className="max-w-xs text-[11.5px]" style={{ color: 'var(--text-3)' }}>
              Setiap penambahan, perubahan, perpanjangan PKWT, pemberhentian, atau pembatalan status keluar akan muncul di sini secara real-time.
            </p>
          </div>
        ) : (
          filtered.slice(0, 25).map((item, idx) => {
            const meta = getActivityMeta(item.event_type);
            return (
              <div
                key={item.id}
                className="bsm-stagger flex items-start gap-3 px-4 py-3 transition hover:bg-[var(--surface-hover)]"
                style={{ animationDelay: `${Math.min(idx * 35, 240)}ms` }}
              >
                <div
                  className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
                  style={{ background: meta.bg, color: meta.color }}
                >
                  {meta.icon}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold" style={{ color: 'var(--text)' }}>
                      {item.summary}
                    </span>
                    <span className="font-mono-num shrink-0 text-[11px]" style={{ color: 'var(--text-3)' }}>
                      {formatRelativeTime(item.created_at)}
                    </span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px]" style={{ color: 'var(--text-3)' }}>
                    {item.employee_nib && (
                      <span
                        className="font-mono-num rounded px-1.5 py-0.5 text-[10px] font-semibold"
                        style={{ background: 'var(--surface-2)', color: 'var(--text-2)' }}
                      >
                        {item.employee_nib}
                      </span>
                    )}
                    {item.details && <span className="truncate">{item.details}</span>}
                    <span>· oleh {item.actor}</span>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
