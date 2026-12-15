import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, EyeOff, Lock, Moon, Sun, User } from 'lucide-react';
import { api, setAuthToken } from '../api';
import type { AppTheme, AuthMeta, AuthUser } from '../types';

interface LoginViewProps {
  theme: AppTheme;
  onToggleTheme: () => void;
  onAuthenticated: (user: AuthUser) => void;
}

export const LoginView: React.FC<LoginViewProps> = ({ theme, onToggleTheme, onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [meta, setMeta] = useState<AuthMeta | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const logoSrc = theme === 'dark' ? '/logo-bsm-dark.png' : '/logo-bsm.png';
  const allowRegister = meta !== null && meta.masterSlotsLeft > 0;

  useEffect(() => {
    api
      .getAuthMeta()
      .then((m) => {
        setMeta(m);
        if (m.masterSlotsLeft === 0) setMode('login');
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');

    if (mode === 'register') {
      if (password.length < 6) {
        setError('Password minimal 6 karakter.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Konfirmasi password tidak sama.');
        return;
      }
    }

    setBusy(true);
    try {
      if (mode === 'login') {
        const res = await api.login({ email: email.trim(), password });
        setAuthToken(res.token);
        onAuthenticated(res.user);
      } else {
        const res = await api.register({
          name: name.trim(),
          email: email.trim(),
          password,
          role: 'master',
        });
        if (res.token) {
          setAuthToken(res.token);
          onAuthenticated(res.user);
        } else {
          setInfo('Akun berhasil dibuat. Silakan masuk.');
          setMode('login');
        }
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke sistem.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="relative flex min-h-screen flex-col items-center justify-center px-4 py-10"
      style={{
        background: theme === 'dark' ? '#0b1120' : '#ffffff',
        color: 'var(--text)',
      }}
    >
      <div className="fixed top-5 right-5 z-20">
        <button
          type="button"
          role="switch"
          aria-checked={theme === 'dark'}
          data-mode={theme}
          onClick={onToggleTheme}
          className="bsm-theme-toggle"
          title={theme === 'light' ? 'Ganti ke Dark Mode' : 'Ganti ke Light Mode'}
        >
          <span className="bsm-theme-thumb" />
          <span className="bsm-theme-icon" style={{ color: theme === 'light' ? '#fff' : 'var(--text-3)' }}>
            <Sun className="h-3.5 w-3.5" />
          </span>
          <span className="bsm-theme-icon" style={{ color: theme === 'dark' ? '#fff' : 'var(--text-3)' }}>
            <Moon className="h-3.5 w-3.5" />
          </span>
        </button>
      </div>

      <div
        className="bsm-modal-panel w-full max-w-[400px] rounded-3xl p-8 sm:p-9"
        style={{
          background: theme === 'dark' ? 'var(--surface)' : '#ffffff',
          border: `1px solid ${theme === 'dark' ? 'var(--line)' : '#e8eef6'}`,
          boxShadow:
            theme === 'dark'
              ? '0 24px 60px -16px rgba(2, 6, 23, 0.7)'
              : '0 20px 50px -20px rgba(15, 23, 42, 0.12), 0 1px 3px rgba(15, 23, 42, 0.04)',
        }}
      >
        <div className="mb-8 flex flex-col items-center text-center">
          <img src={logoSrc} alt="Logo" className="h-12 w-auto object-contain" />
          <h1 className="font-display mt-4 text-xl font-bold tracking-tight" style={{ color: 'var(--text)' }}>
            {mode === 'login' ? 'Masuk ke Akun' : 'Buat Akun Baru'}
          </h1>
          <p className="mt-1 text-xs" style={{ color: 'var(--text-3)' }}>
            {mode === 'login' ? 'Silakan masukkan kredensial Anda untuk melanjutkan.' : 'Lengkapi data akun Anda di bawah ini.'}
          </p>
        </div>

        {error && (
          <div className="badge-merah mb-5 flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-xs font-medium">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {info && (
          <div className="badge-hijau mb-5 flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-xs font-medium">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{info}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <div>
              <label className="mb-1.5 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
                Nama Lengkap <span className="font-bold text-red-500">*</span>
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2" style={{ color: 'var(--text-3)' }} />
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Masukkan nama lengkap"
                  className="fl-input !rounded-xl !py-2.5 !pl-10"
                />
              </div>
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
              Username / Email <span className="font-bold text-red-500">*</span>
            </label>
            <div className="relative">
              <User className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2" style={{ color: 'var(--text-3)' }} />
              <input
                required
                type="text"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Masukkan username atau email"
                className="fl-input !rounded-xl !py-2.5 !pl-10"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
              Password <span className="font-bold text-red-500">*</span>
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2" style={{ color: 'var(--text-3)' }} />
              <input
                required
                type={showPw ? 'text' : 'password'}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                minLength={mode === 'register' ? 6 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan password"
                className="fl-input !rounded-xl !py-2.5 !pl-10 !pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                className="absolute top-1/2 right-3 -translate-y-1/2 rounded-lg p-1 hover:bg-black/5 cursor-pointer"
                style={{ color: 'var(--text-3)' }}
                tabIndex={-1}
                aria-label={showPw ? 'Sembunyikan password' : 'Tampilkan password'}
              >
                {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {mode === 'register' && (
            <div>
              <label className="mb-1.5 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
                Konfirmasi Password <span className="font-bold text-red-500">*</span>
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2" style={{ color: 'var(--text-3)' }} />
                <input
                  required
                  type={showPw ? 'text' : 'password'}
                  autoComplete="new-password"
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Ulangi password"
                  className="fl-input !rounded-xl !py-2.5 !pl-10"
                />
              </div>
            </div>
          )}

          <button type="submit" disabled={busy} className="fl-btn fl-btn-primary mt-2 w-full !rounded-xl !py-3 text-sm font-semibold">
            {busy ? 'Memproses...' : mode === 'login' ? 'Masuk' : 'Buat Akun'}
          </button>
        </form>

        {allowRegister && (
          <div className="mt-6 text-center text-xs" style={{ color: 'var(--text-3)' }}>
            {mode === 'login' ? (
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError('');
                  setInfo('');
                }}
                className="font-semibold transition hover:underline cursor-pointer"
                style={{ color: 'var(--brand-blue)' }}
              >
                Buat akun baru
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                  setInfo('');
                }}
                className="font-semibold transition hover:underline cursor-pointer"
                style={{ color: 'var(--brand-blue)' }}
              >
                Kembali ke halaman masuk
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
