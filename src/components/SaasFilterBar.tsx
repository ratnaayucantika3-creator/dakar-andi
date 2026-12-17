import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { AutocompleteCombobox, type ComboboxOption } from './AutocompleteCombobox';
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

export type SearchSuggestion = ComboboxOption;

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
    }, 140);
    return () => clearTimeout(t);
  }, [localSearch, search, onSearchChange]);

  const showMetaRow =
    activeTags.length > 0 || (resultCount !== undefined && totalCount !== undefined);

  return (
    <div className="saas-filter-shell">
      <div className={`flex flex-wrap items-center gap-2.5 ${compact ? 'p-2.5' : 'p-3.5'}`}>
        {onSearchChange !== undefined && (
          <div className={`flex-1 ${compact ? 'min-w-[180px]' : 'min-w-[240px] max-w-md'}`}>
            <AutocompleteCombobox
              options={suggestions}
              value={localSearch}
              onChange={(val) => setLocalSearch(val)}
              onSelect={(opt) => {
                setLocalSearch(opt.value);
                onSearchChange(opt.value);
              }}
              placeholder={searchPlaceholder}
              openOnFocus
              loading={debouncing}
              compact={compact}
              ariaLabel={searchPlaceholder}
            />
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
