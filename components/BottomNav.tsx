import React, { memo } from 'react';
import { CalendarClock, History, House, ScanSearch, Target } from 'lucide-react';

export type NavTab = 'home' | 'plan' | 'timetable' | 'history' | 'lens';

const TABS: { id: NavTab; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'home', label: 'Home', Icon: House },
  { id: 'plan', label: 'Study Plan', Icon: Target },
  { id: 'timetable', label: 'Timetable', Icon: CalendarClock },
  { id: 'history', label: 'History', Icon: History },
  { id: 'lens', label: 'Lens', Icon: ScanSearch },
];

interface Props {
  active: NavTab | null;
  onSelect: (tab: NavTab) => void;
  /** Small counters on a tab (revisions due on Study Plan). */
  badges?: Partial<Record<NavTab, number | string>>;
}

/** Persistent bottom bar for the five main places in the app. Settings lives behind the gear in the header. */
export const BottomNav = memo(({ active, onSelect, badges = {} }: Props) => (
  <nav aria-label="Main" className="shrink-0 border-t border-[#E5E2DC] bg-[#FAF9F6]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
    <ul className="mx-auto grid max-w-2xl grid-cols-5">
      {TABS.map(({ id, label, Icon }) => {
        const on = active === id;
        const badge = badges[id];
        return (
          <li key={id}>
            <button type="button" onClick={() => onSelect(id)} aria-current={on ? 'page' : undefined}
              className={`relative flex w-full flex-col items-center gap-0.5 px-1 pb-2 pt-2 text-[11px] font-bold ${on ? 'text-[#C96442]' : 'text-[#75716A] hover:text-[#1F1E1D]'}`}>
              <span className={`flex h-7 w-12 items-center justify-center rounded-full transition-colors ${on ? 'bg-[#F8E4D9]' : ''}`}>
                <Icon className="h-5 w-5" />
              </span>
              <span className="truncate">{label}</span>
              {badge ? (
                <span className="absolute right-[calc(50%-22px)] top-1 min-w-[18px] rounded-full bg-[#C96442] px-1 text-center text-[10px] font-black leading-[18px] text-white">{badge}</span>
              ) : null}
            </button>
          </li>
        );
      })}
    </ul>
  </nav>
));
