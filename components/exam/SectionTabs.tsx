import React, { memo, useEffect, useRef } from 'react';
import { PaperSection } from './paperLayout';

interface SectionTabsProps {
  sections: PaperSection[];
  current: string;
  answeredBySection: Record<string, number>;
  loadingBySection: Record<string, boolean>;
  onSelect: (section: string) => void;
}

/** Scrollable row of section tabs; every section can be opened from the start. */
export const SectionTabs = memo(({ sections, current, answeredBySection, loadingBySection, onSelect }: SectionTabsProps) => {
  const activeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { activeRef.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); }, [current]);
  return (
    <div className="shrink-0 border-b border-slate-200 bg-white">
      <div role="tablist" aria-label="Sections" className="mx-auto flex max-w-3xl gap-2 overflow-x-auto px-3 py-2 [scrollbar-width:none]">
        {sections.map(s => {
          const active = s.name === current;
          const loading = loadingBySection[s.name] && s.questions.length === 0;
          return (
            <button
              key={s.name}
              ref={active ? activeRef : undefined}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelect(s.name)}
              className={`flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold ${active ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700 active:bg-slate-200'}`}
            >
              <span className="max-w-[11rem] truncate">{s.name}</span>
              {loading ? (
                <span className={`h-1.5 w-1.5 animate-pulse rounded-full ${active ? 'bg-white' : 'bg-indigo-500'}`} aria-label="loading" />
              ) : (
                <span className={`tabular-nums text-[11px] font-medium ${active ? 'text-indigo-100' : 'text-slate-500'}`}>{answeredBySection[s.name] || 0}/{s.planned}</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
});
SectionTabs.displayName = 'SectionTabs';
