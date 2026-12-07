import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDirty, loadTasks, resetStudyStoreForTests, saveSlot } from './store';
import { addCustomTask, completeScheduledTask, deleteTask, planForDay, setTaskStatus, weekSummary } from './tasks';
import type { StudySlot } from './timetable';

const NOW = new Date(2026, 11, 7, 18, 30).getTime(); // Mon 7 Dec 2026
const TODAY = '2026-12-07';

const slot = (id: string, time: string, repeat: StudySlot['repeat'] = { kind: 'daily' }): StudySlot => ({
  id, topic: `Topic ${id}`, mode: 'practice', time, repeat, durationMinutes: 30, enabled: true, createdAt: 1, updatedAt: 1,
});

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); resetStudyStoreForTests(); });
afterEach(() => vi.useRealTimers());

describe("today's plan", () => {
  it('lists the slots that run today in time order, then own tasks', () => {
    saveSlot(slot('b', '19:00'));
    saveSlot(slot('a', '07:00'));
    saveSlot(slot('w', '08:00', { kind: 'weekdays', days: [6, 7] })); // weekends only
    addCustomTask(TODAY, '  Revise   formulas ');
    const plan = planForDay(TODAY);
    expect(plan.map(p => p.title)).toEqual(['Topic a', 'Topic b', 'Revise formulas']);
    expect(plan.every(p => p.status === 'open')).toBe(true);
  });

  it('ticks, skips and re-opens tasks, and marks the state for sync', () => {
    saveSlot(slot('a', '07:00'));
    const [item] = planForDay(TODAY);
    setTaskStatus(item, 'skipped');
    expect(planForDay(TODAY)[0].status).toBe('skipped');
    setTaskStatus(planForDay(TODAY)[0], 'done');
    const done = planForDay(TODAY)[0];
    expect(done.status).toBe('done');
    expect(done.auto).toBe(false);
    expect(getDirty()).toContain('state');
  });

  it('a finished scheduled session ticks its task automatically, once', () => {
    const s = slot('a', '18:00');
    saveSlot(s);
    expect(completeScheduledTask(s, NOW)?.auto).toBe(true);
    expect(completeScheduledTask(s, NOW)).toBeNull();
    expect(completeScheduledTask(undefined, NOW)).toBeNull();
    expect(planForDay(TODAY)[0].status).toBe('done');
  });

  it('deleted own tasks disappear but keep a tombstone for sync', () => {
    const t = addCustomTask(TODAY, 'Flashcards')!;
    expect(addCustomTask(TODAY, '   ')).toBeNull();
    deleteTask(t);
    expect(planForDay(TODAY)).toHaveLength(0);
    expect(loadTasks()[t.id].deleted).toBe(true);
  });

  it('summarises the last 7 days', () => {
    saveSlot(slot('a', '07:00'));
    setTaskStatus(planForDay(TODAY)[0], 'done');
    setTaskStatus(planForDay('2026-12-06')[0], 'done');
    const week = weekSummary(NOW);
    expect(week.days).toHaveLength(7);
    expect(week.days[6]).toMatchObject({ day: TODAY, planned: 1, done: 1 });
    expect(week.planned).toBe(7);
    expect(week.done).toBe(2);
    expect(week.rate).toBe(29);
  });
});
