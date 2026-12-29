import React, { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useOverlayBack } from '../../lib/useOverlayBack';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface MenuOption { value: string; label: string; group?: string; disabled?: boolean }

interface SelectMenuProps {
  id?: string;
  /** Accessible name; also the title of the open list. */
  label: string;
  value: string;
  options: MenuOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  icon?: React.ReactNode;
  /** Trigger classes (size, border, colours). */
  className?: string;
  disabled?: boolean;
  /** Trigger content instead of the selected label (lay it out with its own truncation). */
  display?: React.ReactNode;
  /** Small trigger without the chevron (e.g. a header chip); className sets its size and padding. */
  compact?: boolean;
}

/**
 * Select-only combobox. The list opens in a floating 8px-radius card (the
 * native picker's corners and colours can't be styled), with search for long
 * lists, keyboard support and the selected option scrolled into view.
 */
export const SelectMenu = memo(({ id, label, value, options, onChange, placeholder = '', icon, className = '', disabled, display, compact }: SelectMenuProps) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();
  const selected = options.find(o => o.value === value);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return options.filter(o => !q || o.label.toLowerCase().includes(q) || o.group?.toLowerCase().includes(q));
  }, [options, query]);

  const close = (focus = true) => { setOpen(false); setQuery(''); if (focus) trigger.current?.focus(); };
  useOverlayBack(open, () => close(false), true);
  const choose = (o?: MenuOption) => { if (!o || o.disabled) return; onChange(o.value); close(); };

  useEffect(() => {
    if (!open) return;
    const i = Math.max(0, shown.findIndex(o => o.value === value));
    setActive(i);
    requestAnimationFrame(() => {
      list.current?.focus({ preventScroll: true });
      list.current?.querySelector(`[data-i="${i}"]`)?.scrollIntoView?.({ block: 'center' });
    });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const onKey = (e: React.KeyboardEvent) => {
    const step = (d: number) => { e.preventDefault(); setActive(a => { const n = Math.min(shown.length - 1, Math.max(0, a + d)); list.current?.querySelector(`[data-i="${n}"]`)?.scrollIntoView?.({ block: 'nearest' }); return n; }); };
    if (e.key === 'ArrowDown') step(1);
    else if (e.key === 'ArrowUp') step(-1);
    else if (e.key === 'Home' && !(e.target instanceof HTMLInputElement)) step(-shown.length);
    else if (e.key === 'End' && !(e.target instanceof HTMLInputElement)) step(shown.length);
    else if (e.key === 'Enter') { e.preventDefault(); choose(shown[active]); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  };

  let lastGroup: string | undefined;
  const optId = (i: number) => `${listId}-o${i}`;

  return (
    <>
      <button
        ref={trigger}
        id={id}
        type="button"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        data-value={value}
        disabled={disabled}
        onClick={() => setOpen(true)}
        onKeyDown={e => { if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); setOpen(true); } }}
        className={`relative flex min-w-0 items-center text-left outline-none disabled:opacity-40 ${compact ? 'gap-1' : 'gap-2 pr-10'} ${className}`}
      >
        {icon}
        {display ?? <span className={`min-w-0 flex-1 truncate ${selected ? '' : 'text-[#75716A]'}`}>{selected?.label ?? placeholder}</span>}
        {!compact && <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#75716A]" aria-hidden="true" />}
      </button>
      {open && createPortal(
        <div className="fixed inset-0 z-[70] flex items-center justify-center px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]" onKeyDown={onKey}>
          <button type="button" aria-label="Close" tabIndex={-1} className="absolute inset-0 bg-[#1F1E1D]/35" onClick={() => close()} />
          <div className="menu-in relative flex max-h-[70vh] w-full max-w-md flex-col overflow-hidden rounded-lg border border-[#E5E2DC] bg-white shadow-xl">
            <div className="flex items-center gap-2 border-b border-[#E5E2DC] py-2 pl-4 pr-2">
              <p className="min-w-0 flex-1 truncate text-[14px] font-bold text-[#1F1E1D]">{label}</p>
              <button type="button" onClick={() => close()} aria-label={`Close ${label}`} className="flex h-9 w-9 items-center justify-center rounded-lg text-[#5C5A55] active:bg-[#F3F1EC]"><X className="h-5 w-5" /></button>
            </div>
            {options.length > 12 && (
              <label className="relative mx-3 mt-3 block">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#75716A]" aria-hidden="true" />
                <input value={query} onChange={e => { setQuery(e.target.value); setActive(0); }} placeholder="Search" aria-label={`Search ${label}`}
                  className="h-10 w-full rounded-lg border border-[#E5E2DC] bg-[#FAF9F6] pl-9 pr-3 text-[14px] outline-none focus:border-indigo-500" />
              </label>
            )}
            <ul ref={list} id={listId} role="listbox" aria-label={label} tabIndex={0} aria-activedescendant={shown[active] ? optId(active) : undefined}
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5 outline-none">
              {shown.map((o, i) => {
                const header = o.group && o.group !== lastGroup ? o.group : null;
                lastGroup = o.group;
                const isSel = o.value === value;
                return (
                  <React.Fragment key={o.value}>
                    {header && <li role="presentation" className="px-3 pb-1 pt-3 text-[13px] font-bold uppercase tracking-wide text-[#75716A]">{header}</li>}
                    <li id={optId(i)} data-i={i} role="option" aria-selected={isSel} aria-disabled={o.disabled || undefined}
                      onClick={() => choose(o)} onMouseMove={() => setActive(i)}
                      className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-[14px] ${isSel ? 'font-bold text-indigo-700' : 'text-[#1F1E1D]'} ${i === active ? 'bg-[#F3F1EC]' : ''} ${o.disabled ? 'opacity-40' : ''}`}>
                      <span className="min-w-0 flex-1 break-words">{o.label}</span>
                      {isSel && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
                    </li>
                  </React.Fragment>
                );
              })}
              {!shown.length && <li role="presentation" className="px-3 py-6 text-center text-[14px] text-[#75716A]">No match</li>}
            </ul>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
});
SelectMenu.displayName = 'SelectMenu';
