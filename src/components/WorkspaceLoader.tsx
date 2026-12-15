import React, { useEffect, useState } from 'react';
import type { AppTheme, AuthUser } from '../types';

interface WorkspaceLoaderProps {
  theme: AppTheme;
  user: AuthUser;
  appName: string;
  onDone: () => void;
}

function getStageLabel(pct: number): string {
  if (pct < 28) return 'Memverifikasi sesi & hak akses...';
  if (pct < 62) return 'Memuat database karyawan & kontrak PKWT...';
  if (pct < 92) return 'Menyiapkan peta & analitik dashboard...';
  return 'Workspace siap digunakan';
}

export const WorkspaceLoader: React.FC<WorkspaceLoaderProps> = ({ theme, user, appName, onDone }) => {
  const [progress, setProgress] = useState(0);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const duration = 1450;
    const start = performance.now();
    let rafId = 0;
    let exitTimer = 0;
    let doneTimer = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = t < 0.7 ? (t / 0.7) * 0.78 : 0.78 + (1 - Math.pow(1 - (t - 0.7) / 0.3, 2)) * 0.22;
      const pct = Math.min(100, Math.round(eased * 100));
      setProgress(pct);

      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setProgress(100);
        exitTimer = window.setTimeout(() => setExiting(true), 180);
        doneTimer = window.setTimeout(() => onDone(), 420);
      }
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
    };
  }, [onDone]);

  const logoSrc = theme === 'dark' ? '/logo-bsm-dark.png' : '/logo-bsm.png';

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center p-6 transition-opacity duration-300"
      style={{
        background: theme === 'dark' ? '#0b1120' : '#ffffff',
        color: 'var(--text)',
        opacity: exiting ? 0 : 1,
      }}
    >
      <div
        className="bsm-modal-panel flex w-full max-w-sm flex-col items-center rounded-3xl p-8 text-center"
        style={{
          background: theme === 'dark' ? 'var(--surface)' : '#ffffff',
          border: `1px solid ${theme === 'dark' ? 'var(--line)' : '#e8eef6'}`,
          boxShadow:
            theme === 'dark'
              ? '0 24px 60px -16px rgba(2, 6, 23, 0.7)'
              : '0 20px 50px -20px rgba(15, 23, 42, 0.12)',
        }}
      >
        <img src={logoSrc} alt="Logo" className="h-12 w-auto object-contain" />

        <div className="mt-4 space-y-1">
          <div className="font-display text-lg font-bold tracking-tight" style={{ color: 'var(--text)' }}>
            Selamat Datang, {user.name}
          </div>
          <div className="flex items-center justify-center gap-2 text-xs" style={{ color: 'var(--text-3)' }}>
            <span>{appName}</span>
            <span>·</span>
            <span
              className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase"
              style={{ background: 'var(--brand-blue-soft)', color: 'var(--brand-blue)' }}
            >
              {user.role}
            </span>
          </div>
        </div>

        <div className="mt-6 w-full space-y-2.5">
          <div className="flex items-baseline justify-between">
            <span className="text-[11.5px] font-medium" style={{ color: 'var(--text-3)' }}>
              {getStageLabel(progress)}
            </span>
            <span className="font-mono-num text-xl font-extrabold tracking-tight" style={{ color: 'var(--brand-blue)' }}>
              {progress}%
            </span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full" style={{ background: 'var(--line)' }}>
            <div
              className="h-full rounded-full transition-[width] duration-75 ease-out"
              style={{
                width: `${progress}%`,
                background: 'linear-gradient(90deg, #0056d6 0%, #0ea5e9 100%)',
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
