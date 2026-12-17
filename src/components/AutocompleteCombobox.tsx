import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Loader2, Search, X } from 'lucide-react';

export interface ComboboxOption {
  id: string;
  label: string;
  sublabel?: string;
  category?: string;
  value: string;
  meta?: Record<string, unknown>;
}

interface AutocompleteComboboxProps {
  options: ComboboxOption[];
  value: string;
  onChange: (val: string) => void;
  onSelect?: (option: ComboboxOption) => void;
  placeholder?: string;
  openOnFocus?: boolean;
  loading?: boolean;
  maxVisible?: number;
  emptyText?: string;
  headerLabel?: string;
  ariaLabel?: string;
  className?: string;
  compact?: boolean;
  shortcutHint?: string;
}

function highlightMatch(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'ig'));
  return parts.map((part, i) =>
    part.toLowerCase() === q.toLowerCase() ? (
      <mark key={i} className="bsm-hl">
        {part}
      </mark>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    )
  );
}

export const AutocompleteCombobox: React.FC<AutocompleteComboboxProps> = ({
  options,
  value,
  onChange,
  onSelect,
  placeholder = 'Cari atau pilih...',
  openOnFocus = true,
  loading = false,
  maxVisible = 9,
  emptyText = 'Tidak ada hasil yang cocok.',
  headerLabel,
  ariaLabel = 'Pencarian Autocomplete',
  className = '',
  compact = false,
  shortcutHint,
}) => {
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number; placeAbove: boolean }>({
    top: 0,
    left: 0,
    width: 280,
    placeAbove: false,
  });

  const listboxId = useId();
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const filtered = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) {
      return options.slice(0, maxVisible);
    }
    return options
      .filter(
        (opt) =>
          opt.label.toLowerCase().includes(q) ||
          (opt.sublabel && opt.sublabel.toLowerCase().includes(q)) ||
          (opt.category && opt.category.toLowerCase().includes(q)) ||
          opt.value.toLowerCase().includes(q)
      )
      .slice(0, maxVisible);
  }, [options, value, maxVisible]);

  const updatePosition = () => {
    const el = wrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const estHeight = Math.min(340, Math.max(120, filtered.length * 46 + 44));
    const spaceBelow = window.innerHeight - rect.bottom;
    const placeAbove = spaceBelow < estHeight + 16 && rect.top > estHeight;
    const width = Math.max(rect.width, 270);
    const maxLeft = Math.max(12, window.innerWidth - width - 12);
    setCoords({
      top: placeAbove ? rect.top - 8 : rect.bottom + 8,
      left: Math.min(rect.left, maxLeft),
      width,
      placeAbove,
    });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const onWinChange = () => updatePosition();
    window.addEventListener('resize', onWinChange);
    window.addEventListener('scroll', onWinChange, true);
    return () => {
      window.removeEventListener('resize', onWinChange);
      window.removeEventListener('scroll', onWinChange, true);
    };
  }, [open, filtered.length]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (wrapRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [open]);

  const commitOption = (opt: ComboboxOption) => {
    if (onSelect) {
      onSelect(opt);
    } else {
      onChange(opt.value);
    }
    setOpen(false);
  };

  const activeOption = filtered[activeIdx];
  const resolvedHeader =
    headerLabel ||
    (value.trim()
      ? `Hasil Cocok (${filtered.length})`
      : `Pilihan Cepat (${filtered.length}${options.length > maxVisible ? ` dari ${options.length}` : ''})`);

  return (
    <div ref={wrapRef} className={`relative ${className}`}>
      <div className="saas-search-box">
        {loading ? (
          <Loader2 className="ml-3 h-3.5 w-3.5 shrink-0 animate-spin" style={{ color: 'var(--brand-blue)' }} />
        ) : (
          <Search className="pointer-events-none ml-3 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-3)' }} />
        )}
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label={ariaLabel}
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          aria-activedescendant={open && activeOption ? `${listboxId}-opt-${activeIdx}` : undefined}
          value={value}
          onFocus={() => {
            if (openOnFocus) {
              setOpen(true);
              setActiveIdx(0);
            }
          }}
          onClick={() => {
            if (openOnFocus && !open) {
              setOpen(true);
              setActiveIdx(0);
            }
          }}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
            setActiveIdx(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              if (!open) {
                setOpen(true);
                setActiveIdx(0);
              } else if (filtered.length > 0) {
                setActiveIdx((i) => (i + 1) % filtered.length);
              }
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              if (!open) {
                setOpen(true);
                setActiveIdx(Math.max(0, filtered.length - 1));
              } else if (filtered.length > 0) {
                setActiveIdx((i) => (i - 1 + filtered.length) % filtered.length);
              }
            } else if (e.key === 'Home' && open && filtered.length > 0) {
              e.preventDefault();
              setActiveIdx(0);
            } else if (e.key === 'End' && open && filtered.length > 0) {
              e.preventDefault();
              setActiveIdx(filtered.length - 1);
            } else if (e.key === 'Enter' && open && filtered[activeIdx]) {
              e.preventDefault();
              commitOption(filtered[activeIdx]);
            } else if (e.key === 'Escape') {
              setOpen(false);
            }
          }}
          placeholder={placeholder}
          className={`w-full bg-transparent px-2.5 ${compact ? 'py-1.5' : 'py-2'} text-xs outline-none`}
          style={{ color: 'var(--text)' }}
        />

        {shortcutHint && !value && (
          <span
            className="mr-1.5 hidden rounded px-1.5 py-0.5 text-[10px] font-semibold font-mono-num sm:inline-block"
            style={{ background: 'var(--surface)', border: '1px solid var(--line)', color: 'var(--text-3)' }}
          >
            {shortcutHint}
          </span>
        )}

        {value ? (
          <button
            type="button"
            onClick={() => {
              onChange('');
              setActiveIdx(0);
              inputRef.current?.focus();
            }}
            className="mr-1.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition hover:bg-black/10 cursor-pointer"
            style={{ color: 'var(--text-3)' }}
            title="Hapus pencarian"
            aria-label="Hapus pencarian"
          >
            <X className="h-3 w-3" />
          </button>
        ) : (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => {
              if (open) setOpen(false);
              else {
                setOpen(true);
                inputRef.current?.focus();
              }
            }}
            className="mr-2 flex h-5 w-5 shrink-0 items-center justify-center rounded transition hover:bg-black/5 cursor-pointer"
            style={{ color: 'var(--text-3)' }}
            aria-label="Buka daftar pilihan"
          >
            <ChevronDown
              className="h-3.5 w-3.5 transition-transform duration-150"
              style={{ transform: open ? 'rotate(180deg)' : 'rotate(0deg)' }}
            />
          </button>
        )}
      </div>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            className="bsm-dropdown-panel fixed z-[110] overflow-hidden rounded-xl"
            style={{
              top: coords.placeAbove ? undefined : `${coords.top}px`,
              bottom: coords.placeAbove ? `${window.innerHeight - coords.top}px` : undefined,
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              background: 'var(--elevated)',
              border: '1px solid var(--line-strong)',
            }}
          >
            <div
              className="flex items-center justify-between gap-2 px-3 py-2 text-[10.5px] font-semibold uppercase tracking-wider leading-none"
              style={{ background: 'var(--surface-2)', borderBottom: '1px solid var(--line)', color: 'var(--text-3)' }}
            >
              <span className="truncate">{resolvedHeader}</span>
              <span className="shrink-0 font-normal normal-case">↑↓ pilih · Enter</span>
            </div>

            <div className="max-h-[290px] overflow-y-auto p-1.5 space-y-0.5">
              {filtered.length === 0 ? (
                <div className="px-3 py-5 text-center text-xs" style={{ color: 'var(--text-3)' }}>
                  {emptyText}
                </div>
              ) : (
                filtered.map((opt, idx) => {
                  const isActive = idx === activeIdx;
                  return (
                    <button
                      key={opt.id}
                      id={`${listboxId}-opt-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      onMouseEnter={() => setActiveIdx(idx)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => commitOption(opt)}
                      className="flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition cursor-pointer"
                      style={{
                        background: isActive ? 'var(--surface-hover)' : 'transparent',
                        color: 'var(--text)',
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold">{highlightMatch(opt.label, value)}</div>
                        {opt.sublabel && (
                          <div className="truncate text-[11px]" style={{ color: 'var(--text-3)' }}>
                            {highlightMatch(opt.sublabel, value)}
                          </div>
                        )}
                      </div>
                      {opt.category && (
                        <span
                          className="shrink-0 rounded-md px-2 py-0.5 text-[10px] font-semibold"
                          style={{
                            background: isActive ? 'var(--brand-blue-soft)' : 'var(--surface-2)',
                            color: isActive ? 'var(--brand-blue)' : 'var(--text-3)',
                            border: '1px solid var(--line)',
                          }}
                        >
                          {opt.category}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
