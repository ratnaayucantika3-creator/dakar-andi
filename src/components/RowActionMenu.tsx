import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal } from 'lucide-react';

export interface RowActionItem {
  key: string;
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
  dividerBefore?: boolean;
}

interface RowActionMenuProps {
  items: RowActionItem[];
  ariaLabel?: string;
}

export const RowActionMenu: React.FC<RowActionMenuProps> = ({ items, ariaLabel = 'Menu Aksi' }) => {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0, placeAbove: false });
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const updatePos = () => {
    const el = btnRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const menuW = 208;
    const estH = items.length * 36 + 16;
    const placeAbove = window.innerHeight - rect.bottom < estH + 12 && rect.top > estH;
    setPos({
      top: placeAbove ? rect.top - 6 : rect.bottom + 6,
      left: Math.max(12, Math.min(rect.right - menuW, window.innerWidth - menuW - 12)),
      placeAbove,
    });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePos();
    const fn = () => updatePos();
    window.addEventListener('resize', fn);
    window.addEventListener('scroll', fn, true);
    return () => {
      window.removeEventListener('resize', fn);
      window.removeEventListener('scroll', fn, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (btnRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className="fl-btn fl-btn-secondary !p-1.5"
        title="Aksi Lainnya"
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            className="bsm-dropdown-panel fixed z-[110] w-52 overflow-hidden rounded-xl p-1.5"
            style={{
              top: pos.placeAbove ? undefined : `${pos.top}px`,
              bottom: pos.placeAbove ? `${window.innerHeight - pos.top}px` : undefined,
              left: `${pos.left}px`,
              background: 'var(--elevated)',
              border: '1px solid var(--line-strong)',
            }}
          >
            {items.map((item) => (
              <React.Fragment key={item.key}>
                {item.dividerBefore && (
                  <div className="my-1 h-px" style={{ background: 'var(--line)' }} />
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpen(false);
                    item.onClick();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition cursor-pointer"
                  style={{
                    color: item.danger ? 'var(--red-text)' : 'var(--text)',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = item.danger ? 'var(--red-bg)' : 'var(--surface-hover)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = 'transparent';
                  }}
                >
                  <span style={{ color: item.danger ? 'var(--red)' : 'var(--text-3)' }}>{item.icon}</span>
                  <span>{item.label}</span>
                </button>
              </React.Fragment>
            ))}
          </div>,
          document.body
        )}
    </>
  );
};
