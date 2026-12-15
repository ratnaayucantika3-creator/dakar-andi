import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Loader2, RotateCcw, Search, SlidersHorizontal, X } from 'lucide-react';
import { PremiumDropdown } from './PremiumDropdown';

export interface ActiveFilterTag {
  key: string;
  label: string;
  onRemove: () => void;
}

export interface SortOption {
  value: string;
  label: string;
}

export interface SearchSuggestion {
  id: string;
  label: string;
  sublabel?: string;
  category?: string;
  value: string;
}

interface SaasFilterBarProps {
  search?: string;
  onSearchChange?: (val: string) => void;
  searchPlaceholder?: string;
  suggestions?: SearchSuggestion[];
  filters?: React.ReactNode;
  rightSlot?: React.ReactNode;
  sortOptions?: SortOption[];
  sortBy?: string;
  onSortByChange?: (val: string) => void;
  sortDir?: 'asc' | 'desc';
  onToggleSortDir?: () => void;
  activeTags?: ActiveFilterTag[];
  onResetAll?: () => void;
  resultCount?: number;
  totalCount?: number;
  resultLabel?: string;
  compact?: boolean;
}

function highlightText(text: string, query: string): React.ReactNode {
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

export const SaasFilterBar: React.FC<SaasFilterBarProps> = ({
  search = '',
  onSearchChange,
  searchPlaceholder = 'Cari data...',
  suggestions = [],
  filters,
  rightSlot,
  sortOptions,
  sortBy,
  onSortByChange,
  sortDir = 'asc',
  onToggleSortDir,
  activeTags = [],
  onResetAll,
  resultCount,
  totalCount,
  resultLabel = 'data',
  compact = false,
}) => {
  const [localSearch, setLocalSearch] = useState(search);
  const [debouncing, setDebouncing] = useState(false);
  const [showSug, setShowSug] = useState(false);
  const [sugIdx, setSugIdx] = useState(0);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setLocalSearch(search);
  }, [search]);

  useEffect(() => {
    if (!onSearchChange) return;
    if (localSearch === search) {
      setDebouncing(false);
      return;
    }
    setDebouncing(true);
    const t = setTimeout(() => {
      onSearchChange(localSearch);
      setDebouncing(false);
    }, 160);
    return () => clearTimeout(t);
  }, [localSearch, search, onSearchChange]);

  const matchingSuggestions = useMemo(() => {
    const q = localSearch.trim().toLowerCase();
    if (!q || suggestions.length === 0) return [];
    return suggestions
      .filter(
        (s) =>
          s.label.toLowerCase().includes(q) ||
          (s.sublabel && s.sublabel.toLowerCase().includes(q)) ||
          s.value.toLowerCase().includes(q)
      )
      .slice(0, 7);
  }, [localSearch, suggestions]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) {
        setShowSug(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const showMetaRow =
    activeTags.length > 0 || (resultCount !== undefined && totalCount !== undefined);

  return (
    <div className="saas-filter-shell">
      <div className={`flex flex-wrap items-center gap-2.5 ${compact ? 'p-2.5' : 'p-3.5'}`}>
        {onSearchChange !== undefined && (
          <div ref={wrapRef} className={`relative flex-1 ${compact ? 'min-w-[180px]' : 'min-w-[240px] max-w-md'}`}>
            <div className="saas-search-box">
              {debouncing ? (
                <Loader2 className="ml-3 h-3.5 w-3.5 shrink-0 animate-spin" style={{ color: 'var(--brand-blue)' }} />
              ) : (
                <Search className="pointer-events-none ml-3 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-3)' }} />
              )}
              <input
                type="text"
                value={localSearch}
                onFocus={() => setShowSug(true)}
                onChange={(e) => {
                  setLocalSearch(e.target.value);
                  setShowSug(true);
                  setSugIdx(0);
                }}
                onKeyDown={(e) => {
                  if (!showSug || matchingSuggestions.length === 0) return;
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setSugIdx((i) => (i + 1) % matchingSuggestions.length);
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setSugIdx((i) => (i - 1 + matchingSuggestions.length) % matchingSuggestions.length);
                  } else if (e.key === 'Enter' && matchingSuggestions[sugIdx]) {
                    e.preventDefault();
                    const pick = matchingSuggestions[sugIdx].value;
                    setLocalSearch(pick);
                    onSearchChange(pick);
                    setShowSug(false);
                  } else if (e.key === 'Escape') {
                    setShowSug(false);
                  }
                }}
                placeholder={searchPlaceholder}
                className="w-full bg-transparent px-2.5 py-2 text-xs outline-none"
                style={{ color: 'var(--text)' }}
              />
              {localSearch && (
                <button
                  type="button"
                  onClick={() => {
                    setLocalSearch('');
                    onSearchChange('');
                    setShowSug(false);
                  }}
                  className="mr-2 flex h-5 w-5 items-center justify-center rounded-full transition hover:bg-black/10 cursor-pointer"
                  style={{ color: 'var(--text-3)' }}
                  title="Hapus pencarian"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            {showSug && matchingSuggestions.length > 0 && (
              <div
                className="bsm-dropdown-panel absolute top-full right-0 left-0 z-50 mt-1.5 overflow-hidden rounded-xl p-1.5"
                style={{ background: 'var(--elevated)', border: '1px solid var(--line-strong)' }}
              >
                <div className="px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>
                  Saran Pencarian ({matchingSuggestions.length})
                </div>
                {matchingSuggestions.map((sug, idx) => (
                  <button
                    key={sug.id}
                    type="button"
                    onMouseEnter={() => setSugIdx(idx)}
                    onClick={() => {
                      setLocalSearch(sug.value);
                      onSearchChange(sug.value);
                      setShowSug(false);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition cursor-pointer"
                    style={{
                      background: idx === sugIdx ? 'var(--surface-hover)' : 'transparent',
                      color: 'var(--text)',
                    }}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium">{highlightText(sug.label, localSearch)}</div>
                      {sug.sublabel && (
                        <div className="truncate text-[11px]" style={{ color: 'var(--text-3)' }}>
                          {highlightText(sug.sublabel, localSearch)}
                        </div>
                      )}
                    </div>
                    {sug.category && (
                      <span
                        className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                        style={{ background: 'var(--surface-2)', color: 'var(--text-3)' }}
                      >
                        {sug.category}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {filters && <div className="flex flex-wrap items-center gap-2">{filters}</div>}

        {sortOptions && sortOptions.length > 0 && onSortByChange && onToggleSortDir && (
          <div className="flex items-center gap-1">
            <PremiumDropdown
              options={sortOptions}
              value={sortBy || sortOptions[0].value}
              onChange={onSortByChange}
              icon={<SlidersHorizontal className="h-3.5 w-3.5" />}
              minWidth={150}
              ariaLabel="Urutkan berdasarkan"
            />
            <button
              type="button"
              onClick={onToggleSortDir}
              className="fl-btn fl-btn-secondary !h-[32px] !w-[32px] !p-0"
              title={
                sortDir === 'asc'
                  ? 'Urutan naik (Terlama → Terbaru) — Klik untuk balik arah'
                  : 'Urutan turun (Terbaru → Terlama) — Klik untuk balik arah'
              }
              aria-label={sortDir === 'asc' ? 'Urutan naik' : 'Urutan turun'}
            >
              {sortDir === 'asc' ? (
                <ArrowUp className="h-3.5 w-3.5 transition-transform duration-200" style={{ color: 'var(--brand-blue)' }} />
              ) : (
                <ArrowDown className="h-3.5 w-3.5 transition-transform duration-200" style={{ color: 'var(--brand-blue)' }} />
              )}
            </button>
          </div>
        )}

        {rightSlot && <div className="ml-auto flex flex-wrap items-center gap-2">{rightSlot}</div>}
      </div>

      {showMetaRow && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-b-[10px] ${
            compact ? 'px-2.5 py-2' : 'px-3.5 py-2'
          }`}
          style={{ background: 'var(--surface-2)', borderTop: '1px solid var(--line)' }}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {activeTags.length > 0 ? (
              <>
                <span className="text-[11px] font-medium" style={{ color: 'var(--text-3)' }}>
                  Filter aktif:
                </span>
                {activeTags.map((tag) => (
                  <span key={tag.key} className="saas-chip">
                    <span>{tag.label}</span>
                    <button
                      type="button"
                      onClick={tag.onRemove}
                      className="rounded-full p-0.5 transition hover:bg-black/10 cursor-pointer"
                      aria-label={`Hapus filter ${tag.label}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
                {onResetAll && (
                  <button
                    type="button"
                    onClick={onResetAll}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold transition hover:underline cursor-pointer"
                    style={{ color: 'var(--text-2)' }}
                  >
                    <RotateCcw className="h-3 w-3" /> Reset semua
                  </button>
                )}
              </>
            ) : (
              <span className="text-[11px]" style={{ color: 'var(--text-3)' }}>
                Ketik untuk pencarian cepat dengan autocomplete atau pilih filter.
              </span>
            )}
          </div>

          {resultCount !== undefined && totalCount !== undefined && (
            <div className="font-mono-num text-[11.5px] font-medium" style={{ color: 'var(--text-3)' }}>
              Menampilkan <strong style={{ color: 'var(--text)' }}>{resultCount}</strong> dari{' '}
              <strong style={{ color: 'var(--text-2)' }}>{totalCount}</strong> {resultLabel}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
