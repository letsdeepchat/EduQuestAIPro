/**
 * The day's study plan as a checklist. Each timetable slot that runs today is
 * a task; finishing the scheduled practice ticks it automatically, and the
 * student can tick, skip or re-open it by hand. Students can also add their
 * own tasks for a day ("Revise trigonometry formulas"). Ticks are kept 60 days
 * and synced with the rest of the small state document.
 *
 * Manual ticks never feed the streak or XP: those only follow real sessions.
 */
import { loadSlots, loadTasks, saveTask } from './store';
import { formatTime, occursOn, type StudySlot } from './timetable';
import { dayKey } from './mistakes';

export type TaskStatus = 'open' | 'done' | 'skipped';

export interface PlanTask {
  /** `<slotId>@<day>` for a timetable task, `task-...` for a custom one. */
  id: string;
  /** Local day, YYYY-MM-DD. */
  day: string;
  kind: 'slot' | 'custom';
  slotId?: string;
  title: string;
  status: TaskStatus;
  /** Ticked by finishing the scheduled session (not by hand). */
  auto?: boolean;
  doneAt?: number;
  createdAt: number;
  updatedAt: number;
  deleted?: boolean;
}

/** A task as shown: stored state merged with the timetable. */
export interface PlanItem extends PlanTask {
  time?: string;
  slot?: StudySlot;
}

export const MAX_TASK_TITLE = 80;
export const slotTaskId = (slotId: string, day: string) => `${slotId}@${day}`;

const dateOf = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
};

/** Today's (or any day's) plan: timetable slots in time order, then own tasks. */
export function planForDay(day: string, slots: StudySlot[] = Object.values(loadSlots()), stored: Record<string, PlanTask> = loadTasks()): PlanItem[] {
  const date = dateOf(day);
  const fromSlots: PlanItem[] = slots
    .filter(s => s.enabled && !s.deleted && occursOn(s, date))
    .sort((a, b) => a.time.localeCompare(b.time))
    .map(slot => {
      const id = slotTaskId(slot.id, day);
      const saved = stored[id];
      return {
        id, day, kind: 'slot', slotId: slot.id, title: slot.topic, time: slot.time, slot,
        status: saved && !saved.deleted ? saved.status : 'open',
        auto: saved?.auto, doneAt: saved?.doneAt,
        createdAt: saved?.createdAt ?? 0, updatedAt: saved?.updatedAt ?? 0,
      };
    });
  const custom = Object.values(stored)
    .filter(t => t.kind === 'custom' && t.day === day && !t.deleted)
    .sort((a, b) => a.createdAt - b.createdAt);
  return [...fromSlots, ...custom];
}

export function setTaskStatus(item: PlanItem | PlanTask, status: TaskStatus, opts: { auto?: boolean; now?: number } = {}): PlanTask {
  const now = opts.now ?? Date.now();
  const { slot: _slot, time: _time, ...base } = item as PlanItem;
  const task: PlanTask = {
    ...base,
    title: base.title,
    status,
    auto: status === 'done' ? !!opts.auto : undefined,
    doneAt: status === 'done' ? now : undefined,
    createdAt: base.createdAt || now,
    updatedAt: now,
    deleted: undefined,
  };
  saveTask(task);
  return task;
}

export function addCustomTask(day: string, title: string, now = Date.now()): PlanTask | null {
  const clean = title.replace(/\s+/g, ' ').trim().slice(0, MAX_TASK_TITLE);
  if (!clean) return null;
  const task: PlanTask = {
    id: `task-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    day, kind: 'custom', title: clean, status: 'open', createdAt: now, updatedAt: now,
  };
  saveTask(task);
  return task;
}

export function deleteTask(task: PlanTask, now = Date.now()): void {
  saveTask({ ...task, deleted: true, updatedAt: now });
}

/**
 * A finished session ticks the timetable task it belongs to: the slot that
 * runs today within the window around the start time, or the slot the
 * reminder opened. Returns the ticked task, if any.
 */
export function completeScheduledTask(slot: StudySlot | undefined, startedAt: number): PlanTask | null {
  if (!slot) return null;
  const day = dayKey(startedAt);
  const item = planForDay(day).find(i => i.slotId === slot.id);
  if (!item || item.status === 'done') return null;
  return setTaskStatus(item, 'done', { auto: true });
}

export interface DaySummary { day: string; planned: number; done: number; skipped: number }

/** The last `days` days ending today: planned vs done, for the week strip. */
export function weekSummary(now = Date.now(), days = 7): { days: DaySummary[]; planned: number; done: number; rate: number } {
  const slots = Object.values(loadSlots());
  const stored = loadTasks();
  const out: DaySummary[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const day = dayKey(d.getTime());
    const plan = planForDay(day, slots, stored);
    out.push({
      day,
      planned: plan.length,
      done: plan.filter(p => p.status === 'done').length,
      skipped: plan.filter(p => p.status === 'skipped').length,
    });
  }
  const planned = out.reduce((s, d) => s + d.planned, 0);
  const done = out.reduce((s, d) => s + d.done, 0);
  return { days: out, planned, done, rate: planned ? Math.round((done / planned) * 100) : 0 };
}

export const describeTaskTime = (item: PlanItem) => (item.time ? formatTime(item.time) : 'Your task');
