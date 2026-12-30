/**
 * The student's study timetable: practice slots at a time of day, repeating
 * daily, on chosen weekdays, or every N days, each tagged with what to
 * practise. The alarm itself is scheduled natively (AlarmManager) so it fires
 * with the app closed; this module holds the model and the same recurrence
 * rule the Android side uses (android-lite StudyAlarms.java), for previews.
 */
export type Repeat =
  | { kind: 'daily' }
  /** ISO weekdays: 1 = Monday ... 7 = Sunday. */
  | { kind: 'weekdays'; days: number[] }
  /** Every N days counted from startDate (YYYY-MM-DD). */
  | { kind: 'interval'; everyDays: number; startDate: string };

export type SlotMode = 'practice' | 'revision' | 'mock';

export interface StudySlot {
  id: string;
  /** What to practise, e.g. "Logical Reasoning". Matched to a syllabus topic or section. */
  topic: string;
  /** Optional syllabus ids for an exact match. */
  topicId?: string;
  section?: string;
  examType?: string;
  /** Practice the next topic in syllabus order that isn't completed. */
  auto?: boolean;
  mode: SlotMode;
  /** 24-hour "HH:MM", local time. */
  time: string;
  repeat: Repeat;
  durationMinutes: number;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
  deleted?: boolean;
}

export const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const parseTime = (time: string): [number, number] => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!m) return [18, 0];
  return [Math.min(23, +m[1]), Math.min(59, +m[2])];
};

/** ISO weekday of a Date (1 = Monday). */
const isoDay = (d: Date) => ((d.getDay() + 6) % 7) + 1;

const parseDate = (s: string): Date => {
  const [y, mo, d] = s.split('-').map(Number);
  return new Date(y, (mo || 1) - 1, d || 1);
};

/** Whole local days between two dates (DST safe). */
const daysBetween = (a: Date, b: Date) =>
  Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000);

export function occursOn(slot: Pick<StudySlot, 'repeat'>, day: Date): boolean {
  const r = slot.repeat;
  if (r.kind === 'daily') return true;
  if (r.kind === 'weekdays') return r.days.includes(isoDay(day));
  const start = parseDate(r.startDate);
  const n = daysBetween(start, day);
  return n >= 0 && n % Math.max(1, r.everyDays) === 0;
}

/** The next time the slot fires strictly after `from` (ms), or null within a year. */
export function nextOccurrence(slot: Pick<StudySlot, 'repeat' | 'time'>, from: number): number | null {
  const [h, m] = parseTime(slot.time);
  const day = new Date(from);
  day.setHours(0, 0, 0, 0);
  for (let i = 0; i < 400; i++) {
    const at = new Date(day.getFullYear(), day.getMonth(), day.getDate() + i, h, m, 0, 0);
    if (at.getTime() > from && occursOn(slot, at)) return at.getTime();
  }
  return null;
}

export function upcoming(slots: StudySlot[], from: number, count = 5): { slot: StudySlot; at: number }[] {
  const out: { slot: StudySlot; at: number }[] = [];
  for (const slot of slots) {
    if (!slot.enabled || slot.deleted) continue;
    let t = from;
    for (let i = 0; i < count; i++) {
      const at = nextOccurrence(slot, t);
      if (at === null) break;
      out.push({ slot, at });
      t = at;
    }
  }
  return out.sort((a, b) => a.at - b.at).slice(0, count);
}

export function describeRepeat(r: Repeat): string {
  if (r.kind === 'daily') return 'Every day';
  if (r.kind === 'weekdays') {
    const days = [...r.days].sort();
    if (days.join() === '1,2,3,4,5') return 'Weekdays';
    if (days.join() === '6,7') return 'Weekends';
    return days.map(d => WEEKDAY_SHORT[d - 1]).join(', ');
  }
  return r.everyDays === 1 ? 'Every day' : `Every ${r.everyDays} days`;
}

export const formatTime = (time: string): string => {
  const [h, m] = parseTime(time);
  const suffix = h >= 12 ? 'PM' : 'AM';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${suffix}`;
};

/**
 * Was this session one of the scheduled ones? True when it started within an
 * hour either side of a slot's time on a day the slot runs.
 */
export function matchScheduledSlot(slots: StudySlot[], startedAt: number, windowMinutes = 60): StudySlot | undefined {
  const d = new Date(startedAt);
  return slots.find(slot => {
    if (!slot.enabled || slot.deleted) return false;
    const [h, m] = parseTime(slot.time);
    for (const offset of [-1, 0, 1]) {
      const day = new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset, h, m);
      if (occursOn(slot, day) && Math.abs(day.getTime() - startedAt) <= windowMinutes * 60000) return true;
    }
    return false;
  });
}

export const newSlotId = () => `slot-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

/** Android alarm id for a slot (stable, positive 31-bit). */
export function alarmIdOf(slotId: string): number {
  let h = 0;
  for (let i = 0; i < slotId.length; i++) h = (Math.imul(h, 31) + slotId.charCodeAt(i)) | 0;
  return (h & 0x0fffffff) || 1;
}
