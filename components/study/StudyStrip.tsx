import React, { memo, useMemo } from 'react';
import { AlarmClock, ChevronRight, Flame, Repeat2 } from 'lucide-react';
import { useStudy } from './useStudy';
import { liveStreak } from '../../services/study/gamification';
import { formatTime, upcoming } from '../../services/study/timetable';
import { dayKey } from '../../services/study/mistakes';

/** One-line study status above the setup screen and dashboard; opens the Study plan. */
export const StudyStrip = memo(({ onOpen }: { onOpen: () => void }) => {
  const study = useStudy();
  const streak = liveStreak(study.game);
  const next = useMemo(() => upcoming(study.slots, Date.now(), 1)[0], [study.slots]);
  const doneToday = study.game.activeDays.includes(dayKey(Date.now()));
  const nextLabel = next
    ? `${dayKey(next.at) === dayKey(Date.now()) ? '' : new Date(next.at).toLocaleDateString(undefined, { weekday: 'short' }) + ' '}${formatTime(next.slot.time)} ${next.slot.topic}`
    : 'Set a study timetable';
  return (
    <button
      type="button"
      onClick={onOpen}
      className="mb-3 flex w-full items-center gap-3 rounded-2xl border border-[#E5E2DC] bg-white px-3 py-2.5 text-left shadow-sm hover:bg-[#FCF3EE] sm:px-4"
    >
      <span className={`flex items-center gap-1 text-[15px] font-extrabold ${doneToday ? 'text-orange-600' : 'text-[#5C5A55]'}`}>
        <Flame className={`h-5 w-5 ${doneToday ? 'fill-orange-400 text-orange-500' : 'text-[#9C978E]'}`} aria-hidden="true" />{streak}
      </span>
      <span className="h-5 w-px bg-[#E5E2DC]" aria-hidden="true" />
      <span className={`flex items-center gap-1 text-[14px] font-bold ${study.due.length ? 'text-[#C96442]' : 'text-[#75716A]'}`}>
        <Repeat2 className="h-4 w-4" aria-hidden="true" />{study.due.length} due
      </span>
      <span className="h-5 w-px bg-[#E5E2DC]" aria-hidden="true" />
      <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[14px] text-[#45433F]">
        <AlarmClock className="h-4 w-4 shrink-0 text-[#9C978E]" aria-hidden="true" />
        <span className="truncate">{nextLabel}</span>
      </span>
      <span className="hidden shrink-0 text-[13px] font-bold text-[#C96442] sm:inline">Study plan</span>
      <ChevronRight className="h-4 w-4 shrink-0 text-[#9C978E]" aria-hidden="true" />
    </button>
  );
});
