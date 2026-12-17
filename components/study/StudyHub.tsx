import React, { memo, useMemo, useState } from 'react';
import { ArrowLeft, ChevronRight, Cloud, History, Repeat2, Trophy, Target } from 'lucide-react';
import type { SyllabusData } from '../../types';
import { buildRevisionSet } from '../../services/study/mistakes';
import type { StudySlot } from '../../services/study/timetable';
import { TodayPlan } from './TodayPlan';
import type { SyncEngine, SyncStatus } from '../../services/sync/syncEngine';
import { useStudy } from './useStudy';
import { BadgesGrid, StreakCard } from './StreakCard';
import { MistakesPanel, PatternList } from './MistakesPanel';
import { dayKey } from '../../services/study/mistakes';
import { CoursePanel, type CourseActions } from './CoursePanel';
import { sameExam } from '../../services/study/courses';

export type StudyTab = 'today' | 'mistakes' | 'badges';

interface Props {
  initialTab?: StudyTab;
  examType?: string;
  syllabus?: SyllabusData | null;
  engine: SyncEngine | null;
  syncStatus: SyncStatus | null;
  onBack: () => void;
  onStartRevision: (kind: 'daily' | 'weekly') => void;
  onStartSlot: (slot: StudySlot) => void;
  onOpenTimetable: () => void;
  onOpenAccount: () => void;
  onOpenHistory?: () => void;
  historyCount?: number;
  /** Course list and actions (add, edit, delete, switch). */
  courses?: CourseActions;
}

const TABS: { id: StudyTab; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'today', label: 'Today', Icon: Target },
  { id: 'mistakes', label: 'Mistakes', Icon: Repeat2 },
  { id: 'badges', label: 'Badges', Icon: Trophy },
];

export const StudyHub = memo(({ initialTab = 'today', examType, syllabus, engine, syncStatus, onBack, onStartRevision, onStartSlot, onOpenHistory, onOpenTimetable, onOpenAccount, historyCount = 0, courses }: Props) => {
  const [tab, setTab] = useState<StudyTab>(initialTab);
  // Everything here follows the active course: its mistakes, weak spots and revision.
  const study = useStudy(examType);
  const daily = useMemo(() => buildRevisionSet('daily', { items: study.mistakes }), [study.mistakes]);
  const weekly = useMemo(() => buildRevisionSet('weekly', { items: study.mistakes }), [study.mistakes]);
  const doneToday = study.game.activeDays.includes(dayKey(Date.now()));
  // Timetable slots of other courses stay in the timetable but not in today's plan.
  const courseSlots = useMemo(() => study.slots.filter(sl => !sl.examType || !examType || sameExam(sl.examType, examType)), [study.slots, examType]);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 py-2 sm:py-4">
      <div className="flex items-center gap-2">
        <button type="button" onClick={onBack} aria-label="Back" className="rounded-lg p-2 text-[#5C5A55] hover:bg-[#F4F3EE]"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="font-display text-[22px] font-extrabold text-[#1F1E1D]">Study plan</h1>
        {syncStatus?.user && <span className="ml-auto flex items-center gap-1 text-[12px] font-semibold text-emerald-700"><Cloud className="h-3.5 w-3.5" />Backed up</span>}
      </div>

      {courses && <CoursePanel {...courses} />}

      <nav className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Study plan sections">
        {TABS.map(({ id, label, Icon }) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-2 text-[13px] font-bold ${tab === id ? 'border-[#C96442] bg-[#C96442] text-white' : 'border-[#E5E2DC] bg-white text-[#5C5A55] hover:bg-[#F4F3EE]'}`}>
            <Icon className="h-4 w-4" />{label}
            {id === 'mistakes' && study.due.length > 0 && <span className={`rounded-full px-1.5 text-[11px] ${tab === id ? 'bg-white/25' : 'bg-[#F8E4D9] text-[#A84F32]'}`}>{study.due.length}</span>}
          </button>
        ))}
      </nav>

      {tab === 'today' && (
        <div className="space-y-4">
          <StreakCard game={study.game} />
          {!doneToday && <p className="rounded-xl bg-orange-50 px-4 py-2.5 text-[14px] font-semibold text-orange-800">Finish one practice paper or revision set today to keep your streak.</p>}

          <TodayPlan version={study.version} slots={courseSlots} onStartSlot={onStartSlot} onEditTimetable={onOpenTimetable} />

          <section className="rounded-2xl border border-[#E5E2DC] bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-[16px] font-bold text-[#1F1E1D]">Today's revision</h2>
                <p className="text-[14px] text-[#75716A]">
                  {daily.items.length > 0
                    ? `${daily.items.length} past mistake${daily.items.length === 1 ? '' : 's'} picked by spaced repetition${daily.dueCount > daily.items.length ? ` (${daily.dueCount} due in total)` : ''}.`
                    : study.mistakes.length ? 'All caught up. Next items come back on their review day.' : 'Mistakes from your papers will be scheduled here for revision.'}
                </p>
              </div>
              <button type="button" disabled={daily.items.length === 0} onClick={() => onStartRevision('daily')}
                className="flex items-center gap-1.5 rounded-lg bg-[#C96442] px-4 py-2.5 text-[14px] font-bold text-white hover:bg-[#A84F32] disabled:bg-[#D4D0C8]">
                <Repeat2 className="h-4 w-4" />Start revision
              </button>
            </div>
            {weekly.items.length > daily.items.length && (
              <button type="button" onClick={() => onStartRevision('weekly')} className="mt-3 text-[13px] font-bold text-[#C96442]">
                Weekly review: {weekly.items.length} questions from this week and your weakest concepts →
              </button>
            )}
          </section>


          <section className="rounded-2xl border border-[#E5E2DC] bg-white p-4 shadow-sm">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-[16px] font-bold text-[#1F1E1D]">Weak spots</h2>
              <button type="button" onClick={() => setTab('mistakes')} className="text-[13px] font-bold text-[#C96442]">All mistakes</button>
            </div>
            <PatternList patterns={study.patterns} limit={3} />
          </section>

          {onOpenHistory && (
            <button type="button" onClick={onOpenHistory}
              className="flex w-full items-center gap-3 rounded-2xl border border-[#E5E2DC] bg-white p-4 text-left shadow-sm hover:bg-[#FAF9F6]">
              <History className="h-6 w-6 shrink-0 text-[#C96442]" />
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-bold text-[#1F1E1D]">Test history</span>
                <span className="block text-[13px] text-[#75716A]">{historyCount ? `${historyCount} paper${historyCount === 1 ? '' : 's'} and revision sets with your answers and solutions.` : 'Every paper you finish is saved here to review later.'}</span>
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-[#9C978E]" />
            </button>
          )}

          {!syncStatus?.user && syncStatus?.phase !== 'disabled' && (
            <button type="button" onClick={onOpenAccount} className="flex w-full items-center gap-3 rounded-2xl border border-dashed border-[#E6A588] bg-[#FCF3EE] p-4 text-left">
              <Cloud className="h-6 w-6 shrink-0 text-[#C96442]" />
              <span className="text-[14px] text-[#6A3424]"><b>Back up your streak and history.</b> Sign in so clearing storage or a new phone never loses them.</span>
            </button>
          )}
        </div>
      )}

      {tab === 'mistakes' && (
        <MistakesPanel mistakes={study.mistakes} patterns={study.patterns} onStartRevision={onStartRevision} />
      )}
      {tab === 'badges' && (
        <div className="space-y-4">
          <StreakCard game={study.game} />
          <BadgesGrid game={study.game} />
        </div>
      )}
    </div>
  );
});
