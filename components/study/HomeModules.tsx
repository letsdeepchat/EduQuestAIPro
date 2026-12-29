import React, { memo, useMemo } from 'react';
import { CalendarDays, ChevronRight, Repeat2, Sparkles, TrendingDown, TrendingUp, Minus } from 'lucide-react';
import { useStudy } from './useStudy';
import { buildRevisionSet, dayKey } from '../../services/study/mistakes';
import { planForDay } from '../../services/study/tasks';
import { formatTime } from '../../services/study/timetable';
import { ProgressCards } from './ProgressCards';

interface Props {
  /** The active course: Home counts the same mistakes the revision set opens. */
  examType?: string;
  onStartRevision: () => void;
  onOpenMistakes: () => void;
  onOpenPlan: () => void;
  onOpenProgress: () => void;
}

const Module = ({ title, Icon, onClick, children, accent }: {
  title: string; Icon: React.ComponentType<{ className?: string }>; onClick: () => void; children: React.ReactNode; accent?: boolean;
}) => (
  <button type="button" onClick={onClick}
    className={`flex min-h-[112px] flex-col rounded-2xl border p-3.5 text-left shadow-sm transition-colors ${accent ? 'border-[#E6A588] bg-[#FCF3EE] hover:bg-[#F8E4D9]' : 'border-[#E5E2DC] bg-white hover:bg-[#FAF9F6]'}`}>
    <span className="mb-1.5 flex items-center justify-between gap-2">
      <span className="flex items-center gap-1.5 text-[13px] font-bold uppercase tracking-wide text-[#75716A]"><Icon className="h-4 w-4 text-[#C96442]" />{title}</span>
      <ChevronRight className="h-4 w-4 text-[#9C978E]" aria-hidden="true" />
    </span>
    {children}
  </button>
);

/** Home control centre: progress, today's revision, weak spots and today's plan as cards. */
export const HomeModules = memo(({ examType, onStartRevision, onOpenMistakes, onOpenPlan, onOpenProgress }: Props) => {
  const study = useStudy(examType);
  const daily = useMemo(() => buildRevisionSet('daily', { items: study.mistakes, size: study.settings.revisionSetSize }), [study.mistakes, study.settings.revisionSetSize]);
  const plan = useMemo(() => planForDay(dayKey(Date.now())), [study.version]);
  const done = plan.filter(p => p.status === 'done').length;
  const next = plan.find(p => p.status === 'open');
  const weak = study.patterns.filter(p => p.active > 0).slice(0, 2);
  const TrendIcon = (t: string) => (t === 'rising' ? TrendingUp : t === 'improving' ? TrendingDown : Minus);
  return (
    <div className="mb-4 space-y-3">
      <ProgressCards game={study.game} onOpenLevel={onOpenProgress} onOpenStreak={onOpenProgress} onOpenBadges={onOpenProgress} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Module title="Today's revision" Icon={Repeat2} onClick={daily.items.length ? onStartRevision : onOpenMistakes} accent={daily.items.length > 0}>
          {daily.items.length ? (
            <>
              <span className="font-display text-[22px] font-extrabold leading-tight text-[#1F1E1D]">{daily.items.length} question{daily.items.length === 1 ? '' : 's'}</span>
              <span className="text-[13px] text-[#75716A]">Spaced repetition of past mistakes{daily.dueCount > daily.items.length ? ` · ${daily.dueCount} due` : ''}</span>
              <span className="mt-auto pt-2 text-[14px] font-bold text-[#C96442]">Start revision →</span>
            </>
          ) : (
            <>
              <span className="text-[15px] font-bold text-[#1F1E1D]">{study.mistakes.length ? 'All caught up' : 'Nothing to revise yet'}</span>
              <span className="text-[13px] text-[#75716A]">{study.mistakes.length ? `${study.learning.length} learning · ${study.mastered.length} mastered` : 'Wrong answers from your papers come back here.'}</span>
            </>
          )}
        </Module>
        <Module title="Weak spots" Icon={TrendingDown} onClick={onOpenMistakes}>
          {weak.length ? (
            <ul className="space-y-1">
              {weak.map(w => {
                const T = TrendIcon(w.trend);
                return (
                  <li key={`${w.section}|${w.concept}`} className="flex items-center gap-2 text-[14px]">
                    <T className={`h-4 w-4 shrink-0 ${w.trend === 'rising' ? 'text-red-600' : w.trend === 'improving' ? 'text-emerald-600' : 'text-[#9C978E]'}`} aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate font-semibold text-[#1F1E1D]">{w.concept}</span>
                    <span className="shrink-0 text-[12px] text-[#75716A]">{w.misses} miss{w.misses === 1 ? '' : 'es'}</span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <span className="text-[13px] text-[#75716A]">Concepts you keep missing show up here, tracked automatically.</span>
          )}
        </Module>
        <Module title="Today's plan" Icon={CalendarDays} onClick={onOpenPlan}>
          {plan.length ? (
            <>
              <span className="font-display text-[22px] font-extrabold leading-tight text-[#1F1E1D]">{done} of {plan.length} done</span>
              <span className="truncate text-[13px] text-[#75716A]">{next ? `Next: ${next.time ? formatTime(next.time) + ' ' : ''}${next.title}` : 'Everything ticked off today'}</span>
              <span className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#F4F3EE]"><span className="block h-full rounded-full bg-emerald-500" style={{ width: `${(done / plan.length) * 100}%` }} /></span>
            </>
          ) : (
            <span className="text-[13px] text-[#75716A]">Set study times and get an alarm that opens the right practice.</span>
          )}
        </Module>
      </div>
      <h2 className="flex items-center gap-1.5 px-1 pt-1 text-[13px] font-bold uppercase tracking-wide text-[#75716A]"><Sparkles className="h-4 w-4 text-[#C96442]" />Create an exam paper</h2>
    </div>
  );
});
