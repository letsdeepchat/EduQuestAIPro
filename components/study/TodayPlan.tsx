import React, { memo, useMemo, useState } from 'react';
import { Check, CalendarDays, Plus, Play, RotateCcw, SkipForward, Trash2 } from 'lucide-react';
import { addCustomTask, deleteTask, describeTaskTime, MAX_TASK_TITLE, planForDay, setTaskStatus, weekSummary, type PlanItem } from '../../services/study/tasks';
import { dayKey } from '../../services/study/mistakes';
import type { StudySlot } from '../../services/study/timetable';

interface Props {
  /** Study store version, so the plan re-reads after any change. */
  version: number;
  slots: StudySlot[];
  onStartSlot: (slot: StudySlot) => void;
  onEditTimetable: () => void;
}

const DAY_LETTER = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/** Today's study plan as a checklist, plus how the last 7 days went. */
export const TodayPlan = memo(({ version, slots, onStartSlot, onEditTimetable }: Props) => {
  const today = dayKey(Date.now());
  const plan = useMemo(() => planForDay(today), [version, slots, today]);
  const week = useMemo(() => weekSummary(), [version, slots, today]);
  const [draft, setDraft] = useState('');
  const done = plan.filter(p => p.status === 'done').length;
  const left = plan.filter(p => p.status === 'open').length;

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (addCustomTask(today, draft)) setDraft('');
  };

  return (
    <section className="rounded-2xl border border-[#E5E2DC] bg-white p-4 shadow-sm" aria-labelledby="today-plan-title">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h2 id="today-plan-title" className="flex items-center gap-2 text-[16px] font-bold text-[#1F1E1D]">
          <CalendarDays className="h-4 w-4 text-[#C96442]" />Today's plan
        </h2>
        <button type="button" onClick={onEditTimetable} className="text-[13px] font-bold text-[#C96442]">Timetable</button>
      </div>
      <p className="mb-3 text-[13px] text-[#75716A]">
        {plan.length === 0
          ? 'Nothing planned yet. Add a study time in the timetable or a task below.'
          : left === 0 ? `All ${plan.length} done or skipped today. Nice work.` : `${done} of ${plan.length} done. Finishing a scheduled session ticks it for you.`}
      </p>

      {plan.length > 0 && (
        <div className="mb-3 h-2 overflow-hidden rounded-full bg-[#F4F3EE]" role="progressbar" aria-label="Today's plan progress"
          aria-valuemin={0} aria-valuemax={plan.length} aria-valuenow={done}>
          <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${(done / plan.length) * 100}%` }} />
        </div>
      )}

      <ul className="divide-y divide-[#F4F3EE]">
        {plan.map(item => <PlanRow key={item.id} item={item} onStartSlot={onStartSlot} />)}
      </ul>

      <form onSubmit={add} className="mt-3 flex gap-2">
        <label htmlFor="new-task" className="sr-only">Add a task for today</label>
        <input id="new-task" value={draft} maxLength={MAX_TASK_TITLE} onChange={e => setDraft(e.target.value)}
          placeholder="Add a task, e.g. Revise formulas"
          className="min-w-0 flex-1 rounded-lg border border-[#E5E2DC] bg-white px-3 py-2 text-[14px] text-[#1F1E1D] placeholder:text-[#9C978E] focus:border-[#C96442] focus:outline-none" />
        <button type="submit" disabled={!draft.trim()} aria-label="Add task"
          className="flex items-center gap-1 rounded-lg bg-[#C96442] px-3 py-2 text-[14px] font-bold text-white hover:bg-[#A84F32] disabled:bg-[#D4D0C8]">
          <Plus className="h-4 w-4" />Add
        </button>
      </form>

      <div className="mt-4 border-t border-[#F4F3EE] pt-3">
        <div className="mb-2 flex items-baseline justify-between">
          <h3 className="text-[13px] font-bold uppercase tracking-wide text-[#75716A]">Last 7 days</h3>
          <span className="text-[13px] font-semibold text-[#5C5A55]">
            {week.planned ? `${week.done} of ${week.planned} planned tasks done (${week.rate}%)` : 'No plan yet'}
          </span>
        </div>
        <ol className="grid grid-cols-7 gap-1.5">
          {week.days.map(d => {
            const date = new Date(`${d.day}T12:00:00`);
            const full = d.planned > 0 && d.done >= d.planned;
            const some = d.done > 0 && !full;
            const label = `${date.toLocaleDateString(undefined, { weekday: 'long' })}: ${d.planned ? `${d.done} of ${d.planned} done` : 'nothing planned'}`;
            return (
              <li key={d.day} className="flex flex-col items-center gap-1" aria-label={label} title={label}>
                <span className={`flex h-8 w-8 items-center justify-center rounded-full text-[12px] font-bold ${
                  full ? 'bg-emerald-500 text-white' : some ? 'bg-emerald-100 text-emerald-800' : d.planned ? 'border border-[#E5E2DC] text-[#9C978E]' : 'bg-[#F4F3EE] text-[#9C978E]'}`}>
                  {full ? <Check className="h-4 w-4" /> : d.planned ? `${d.done}/${d.planned}` : '·'}
                </span>
                <span className={`text-[11px] font-semibold ${d.day === today ? 'text-[#C96442]' : 'text-[#9C978E]'}`}>{DAY_LETTER[date.getDay()]}</span>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
});

const PlanRow = ({ item, onStartSlot }: { item: PlanItem; onStartSlot: (slot: StudySlot) => void }) => {
  const isDone = item.status === 'done';
  const isSkipped = item.status === 'skipped';
  return (
    <li className="flex items-center gap-3 py-2.5">
      <button type="button" onClick={() => setTaskStatus(item, isDone ? 'open' : 'done')}
        aria-label={isDone ? `Mark "${item.title}" not done` : `Mark "${item.title}" done`} aria-pressed={isDone}
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 ${isDone ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-[#D4D0C8] text-transparent hover:border-emerald-500'}`}>
        <Check className="h-4 w-4" />
      </button>
      <div className="min-w-0 flex-1">
        <div className={`truncate text-[15px] font-semibold ${isDone || isSkipped ? 'text-[#9C978E] line-through' : 'text-[#1F1E1D]'}`}>{item.title}</div>
        <div className="text-[12px] text-[#75716A]">
          {describeTaskTime(item)}{item.slot ? ` · ${item.slot.durationMinutes} min` : ''}
          {isDone && item.auto ? ' · done on schedule' : ''}{isSkipped ? ' · skipped' : ''}
        </div>
      </div>
      {item.slot && item.status === 'open' && (
        <button type="button" onClick={() => onStartSlot(item.slot!)}
          className="flex shrink-0 items-center gap-1 rounded-lg border border-[#E5E2DC] px-2.5 py-1.5 text-[13px] font-bold text-[#C96442] hover:bg-[#FCF3EE]">
          <Play className="h-3.5 w-3.5" />Start
        </button>
      )}
      {item.kind === 'slot' && item.status === 'open' && (
        <button type="button" onClick={() => setTaskStatus(item, 'skipped')} aria-label={`Skip "${item.title}" today`}
          className="shrink-0 rounded-lg p-1.5 text-[#9C978E] hover:bg-[#F4F3EE]"><SkipForward className="h-4 w-4" /></button>
      )}
      {isSkipped && (
        <button type="button" onClick={() => setTaskStatus(item, 'open')} aria-label={`Undo skip for "${item.title}"`}
          className="shrink-0 rounded-lg p-1.5 text-[#9C978E] hover:bg-[#F4F3EE]"><RotateCcw className="h-4 w-4" /></button>
      )}
      {item.kind === 'custom' && (
        <button type="button" onClick={() => deleteTask(item)} aria-label={`Delete "${item.title}"`}
          className="shrink-0 rounded-lg p-1.5 text-[#9C978E] hover:bg-[#F4F3EE] hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
      )}
    </li>
  );
};
