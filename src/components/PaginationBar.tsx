import React from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';

interface PaginationBarProps {
  totalItems: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  pageSizeOptions?: number[];
  itemLabel?: string;
}

function buildPageNumbers(current: number, total: number): Array<number | 'ellipsis'> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);

  if (left > 2) pages.push('ellipsis');
  for (let p = left; p <= right; p++) pages.push(p);
  if (right < total - 1) pages.push('ellipsis');
  pages.push(total);
  return pages;
}

export const PaginationBar: React.FC<PaginationBarProps> = ({
  totalItems,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 25, 50, 100],
  itemLabel = 'data',
}) => {
  if (totalItems <= 0) return null;

  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const from = (safePage - 1) * pageSize + 1;
  const to = Math.min(safePage * pageSize, totalItems);
  const pageNumbers = buildPageNumbers(safePage, totalPages);

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
      style={{ background: 'var(--surface-2)', borderTop: '1px solid var(--line)', color: 'var(--text-2)' }}
    >
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-mono-num">
          Menampilkan <strong style={{ color: 'var(--text)' }}>{from}</strong>–
          <strong style={{ color: 'var(--text)' }}>{to}</strong> dari{' '}
          <strong style={{ color: 'var(--text)' }}>{totalItems}</strong> {itemLabel}
        </span>

        <div
          className="inline-flex items-center gap-1 rounded-lg p-0.5"
          style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
        >
          <span className="px-1.5 text-[11px]" style={{ color: 'var(--text-3)' }}>
            Baris:
          </span>
          {pageSizeOptions.map((sz) => (
            <button
              key={sz}
              type="button"
              onClick={() => onPageSizeChange(sz)}
              className="font-mono-num rounded-md px-2 py-0.5 text-[11px] font-semibold transition cursor-pointer"
              style={{
                background: pageSize === sz ? 'var(--brand-blue)' : 'transparent',
                color: pageSize === sz ? '#ffffff' : 'var(--text-2)',
              }}
            >
              {sz}
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => onPageChange(1)}
          className="fl-btn fl-btn-secondary !h-7 !w-7 !p-0 disabled:opacity-40"
          title="Halaman Pertama"
          aria-label="Halaman Pertama"
        >
          <ChevronsLeft className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => onPageChange(Math.max(1, safePage - 1))}
          className="fl-btn fl-btn-secondary !h-7 !w-7 !p-0 disabled:opacity-40"
          title="Sebelumnya"
          aria-label="Halaman Sebelumnya"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>

        <div className="mx-0.5 flex items-center gap-1">
          {pageNumbers.map((item, idx) =>
            item === 'ellipsis' ? (
              <span key={`e-${idx}`} className="px-1.5 text-xs select-none" style={{ color: 'var(--text-3)' }}>
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                onClick={() => onPageChange(item)}
                className="font-mono-num flex h-7 min-w-[28px] items-center justify-center rounded-lg px-2 text-xs font-semibold transition cursor-pointer"
                style={{
                  background: item === safePage ? 'var(--brand-blue)' : 'var(--surface)',
                  color: item === safePage ? '#ffffff' : 'var(--text-2)',
                  border: item === safePage ? '1px solid var(--brand-blue)' : '1px solid var(--line)',
                }}
              >
                {item}
              </button>
            )
          )}
        </div>

        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, safePage + 1))}
          className="fl-btn fl-btn-secondary !h-7 !w-7 !p-0 disabled:opacity-40"
          title="Berikutnya"
          aria-label="Halaman Berikutnya"
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(totalPages)}
          className="fl-btn fl-btn-secondary !h-7 !w-7 !p-0 disabled:opacity-40"
          title="Halaman Terakhir"
          aria-label="Halaman Terakhir"
        >
          <ChevronsRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
