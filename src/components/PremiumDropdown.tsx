import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface DropdownOption {
  value: string;
  label: string;
  sublabel?: string;
  count?: number;
  badgeColor?: string;
}

interface PremiumDropdownProps {
  options: DropdownOption[];
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  clearable?: boolean;
  clearValue?: string;
  icon?: React.ReactNode;
  className?: string;
  minWidth?: number;
  ariaLabel?: string;
}

export const PremiumDropdown: React.FC<PremiumDropdownProps> = ({
  options,
  value,
  onChange,
  placeholder = 'Pilih opsi...',
  searchable = false,
  searchPlaceholder = 'Cari opsi...',
  clearable = false,
  clearValue = '',
  icon,
  className = '',
  minWidth = 170,
  ariaLabel,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number; placeAbove: boolean }>({
    top: 0,
    left: 0,
    width: minWidth,
    placeAbove: false,
  });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const selectedOpt = useMemo(() => options.find((o) => o.value === value) || null, [options, value]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.sublabel && o.sublabel.toLowerCase().includes(q))
    );
  }, [options, query]);

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const estMenuHeight = Math.min(310, filtered.length * 38 + (searchable ? 54 : 16));
    const spaceBelow = window.innerHeight - rect.bottom;
    const placeAbove = spaceBelow < estMenuHeight + 14 && rect.top > estMenuHeight;
    const width = Math.max(rect.width, minWidth);
    const maxLeft = Math.max(12, window.innerWidth - width - 12);
    setCoords({
      top: placeAbove ? rect.top - 6 : rect.bottom + 6,
      left: Math.min(rect.left, maxLeft),
      width,
      placeAbove,
    });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const onScrollOrResize = () => updatePosition();
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [open, filtered.length]);

  useEffect(() => {
    if (open) {
      setQuery('');
      const idx = Math.max(0, options.findIndex((o) => o.value === value));
      setHighlightIdx(idx);
      if (searchable) {
        requestAnimationFrame(() => searchInputRef.current?.focus());
      }
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightIdx((i) => (filtered.length === 0 ? 0 : (i + 1) % filtered.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightIdx((i) => (filtered.length === 0 ? 0 : (i - 1 + filtered.length) % filtered.length));
      } else if (e.key === 'Enter' && filtered[highlightIdx]) {
        e.preventDefault();
        onChange(filtered[highlightIdx].value);
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open, filtered, highlightIdx, onChange]);

  const isCleared = value === clearValue;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => setOpen((v) => !v)}
        className={`group inline-flex items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition cursor-pointer ${className}`}
        style={{
          minWidth: `${minWidth}px`,
          background: open ? 'var(--surface)' : 'var(--surface-2)',
          border: open ? '1px solid var(--brand-blue)' : '1px solid var(--line)',
          color: selectedOpt && !isCleared ? 'var(--text)' : 'var(--text-2)',
          boxShadow: open ? '0 0 0 3px color-mix(in srgb, var(--brand-blue) 14%, transparent)' : 'none',
        }}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {icon && <span className="shrink-0" style={{ color: 'var(--text-3)' }}>{icon}</span>}
          <span className="truncate">{selectedOpt ? selectedOpt.label : placeholder}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1">
          {clearable && !isCleared && (
            <span
              role="button"
              tabIndex={-1}
              onClick={(e) => {
                e.stopPropagation();
                onChange(clearValue);
              }}
              className="flex h-4 w-4 items-center justify-center rounded-full transition hover:bg-black/10"
              style={{ color: 'var(--text-3)' }}
              title="Reset pilihan"
            >
              <X className="h-3 w-3" />
            </span>
          )}
          <ChevronDown
            className="h-3.5 w-3.5 transition-transform duration-200"
            style={{
              color: 'var(--text-3)',
              transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
            }}
          />
        </span>
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            className="bsm-dropdown-panel fixed z-[100] overflow-hidden rounded-xl"
            style={{
              top: coords.placeAbove ? undefined : `${coords.top}px`,
              bottom: coords.placeAbove ? `${window.innerHeight - coords.top}px` : undefined,
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              background: 'var(--elevated)',
              border: '1px solid var(--line-strong)',
            }}
          >
            {searchable && (
              <div className="p-2" style={{ borderBottom: '1px solid var(--line)' }}>
                <div className="saas-search-box !rounded-md">
                  <Search className="ml-2.5 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-3)' }} />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setHighlightIdx(0);
                    }}
                    placeholder={searchPlaceholder}
                    className="w-full bg-transparent px-2 py-1.5 text-xs outline-none"
                    style={{ color: 'var(--text)' }}
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      className="mr-1.5 rounded-full p-0.5 hover:bg-black/10 cursor-pointer"
                      style={{ color: 'var(--text-3)' }}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="max-h-[250px] overflow-y-auto p-1.5 space-y-0.5">
              {filtered.length === 0 ? (
                <div className="px-3 py-5 text-center text-xs" style={{ color: 'var(--text-3)' }}>
                  Tidak ada opsi yang cocok.
                </div>
              ) : (
                filtered.map((opt, idx) => {
                  const isSelected = opt.value === value;
                  const isHighlighted = idx === highlightIdx;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setHighlightIdx(idx)}
                      onClick={() => {
                        onChange(opt.value);
                        setOpen(false);
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition cursor-pointer"
                      style={{
                        background: isSelected
                          ? 'var(--brand-blue-soft)'
                          : isHighlighted
                          ? 'var(--surface-hover)'
                          : 'transparent',
                        color: isSelected ? 'var(--brand-blue)' : 'var(--text)',
                        fontWeight: isSelected ? 600 : 500,
                      }}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        {opt.badgeColor && (
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ background: opt.badgeColor }}
                          />
                        )}
                        <div className="min-w-0">
                          <div className="truncate">{opt.label}</div>
                          {opt.sublabel && (
                            <div className="truncate text-[10.5px] font-normal" style={{ color: 'var(--text-3)' }}>
                              {opt.sublabel}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {opt.count !== undefined && (
                          <span
                            className="font-mono-num rounded-full px-1.5 py-0.5 text-[10px] font-semibold"
                            style={{ background: 'var(--surface-2)', color: 'var(--text-3)' }}
                          >
                            {opt.count}
                          </span>
                        )}
                        {isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
