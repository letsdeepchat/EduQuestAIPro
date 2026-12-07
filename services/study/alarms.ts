/**
 * Study reminders. On Android the timetable is handed to the native
 * StudyAlarms plugin (android-lite), which keeps it in SharedPreferences and
 * schedules each slot's next occurrence with AlarmManager
 * (setExactAndAllowWhileIdle when exact alarms are allowed). The alarm fires
 * with the app closed, survives reboots and time-zone changes, and shows a
 * notification with "Start practice" and "Snooze" actions. Start opens the app
 * straight into the session (see onAlarmAction).
 *
 * Elsewhere: the Capacitor build without the plugin falls back to
 * @capacitor/local-notifications; the web version can only remind while the
 * tab is open.
 */
import { registerPlugin } from '@capacitor/core';
import { isNativeApp } from '../../lib/native';
import { StudySlot, alarmIdOf, describeRepeat, formatTime, nextOccurrence } from './timetable';

export interface AlarmAction {
  /** 'start' = notification's Start button or body, 'open' = app opened from the reminder. */
  action: 'start' | 'open';
  slotId: string;
  topic?: string;
  mode?: string;
}

interface StudyAlarmsPlugin {
  sync(o: { slots: NativeSlot[]; snoozeMinutes: number }): Promise<{ scheduled: number; exact: boolean }>;
  status(): Promise<{ exact: boolean; notifications: string; nextAt?: number }>;
  openExactAlarmSettings(): Promise<void>;
  getLaunchAction(): Promise<{ action?: AlarmAction | null }>;
  test(o: { slot: NativeSlot; delaySeconds: number }): Promise<void>;
  addListener(event: 'alarmAction', fn: (a: AlarmAction) => void): Promise<{ remove: () => Promise<void> }>;
}

interface NativeSlot {
  id: string;
  alarmId: number;
  title: string;
  body: string;
  time: string;
  repeat: string;
  days: number[];
  everyDays: number;
  startDate: string;
  enabled: boolean;
  topic: string;
  mode: string;
}

const StudyAlarms = registerPlugin<StudyAlarmsPlugin>('StudyAlarms');

/** True inside the lite Android shell, which implements the StudyAlarms plugin. */
export const hasNativeAlarms = (): boolean => {
  if (!isNativeApp()) return false;
  try {
    const headers = (window as any).Capacitor?.PluginHeaders as { name: string }[] | undefined;
    return !!headers?.some(h => h.name === 'StudyAlarms');
  } catch {
    return false;
  }
};

const modeLabel = (mode: string) => mode === 'revision' ? 'revision set' : mode === 'mock' ? 'mock test' : 'practice';

export const toNative = (s: StudySlot): NativeSlot => ({
  id: s.id,
  alarmId: alarmIdOf(s.id),
  title: `Time for ${s.topic}`,
  body: `${s.durationMinutes}-minute ${modeLabel(s.mode)} · ${describeRepeat(s.repeat)} at ${formatTime(s.time)}`,
  time: s.time,
  repeat: s.repeat.kind,
  days: s.repeat.kind === 'weekdays' ? s.repeat.days : [],
  everyDays: s.repeat.kind === 'interval' ? s.repeat.everyDays : 1,
  startDate: s.repeat.kind === 'interval' ? s.repeat.startDate : '',
  enabled: s.enabled && !s.deleted,
  topic: s.topic,
  mode: s.mode,
});

// ------------------------------------------------------------------ web fallback

let webTimer: ReturnType<typeof setInterval> | null = null;
let webSlots: StudySlot[] = [];
const FIRED_KEY = 'eq_web_alarm_fired';

function startWebTimer(onFire: (a: AlarmAction) => void) {
  if (webTimer || typeof window === 'undefined') return;
  let last = Date.now();
  webTimer = setInterval(() => {
    const now = Date.now();
    for (const slot of webSlots) {
      if (!slot.enabled || slot.deleted) continue;
      const at = nextOccurrence(slot, last - 1);
      if (at === null || at > now) continue;
      const key = `${slot.id}@${at}`;
      if (localStorage.getItem(FIRED_KEY) === key) continue;
      localStorage.setItem(FIRED_KEY, key);
      const n = toNative(slot);
      try {
        if ('Notification' in window && Notification.permission === 'granted') {
          const note = new Notification(n.title, { body: n.body, tag: `eq-slot-${slot.id}` });
          note.onclick = () => { window.focus(); onFire({ action: 'start', slotId: slot.id, topic: slot.topic, mode: slot.mode }); };
        }
      } catch { /* notifications unavailable */ }
    }
    last = now;
  }, 30000);
}

// ------------------------------------------------------------------ public API

let actionHandler: ((a: AlarmAction) => void) | null = null;

/** Hands the whole timetable to the platform scheduler. Safe to call often. */
export async function syncAlarms(slots: StudySlot[], snoozeMinutes: number): Promise<{ scheduled: number; exact: boolean; platform: 'android' | 'capacitor' | 'web' }> {
  const active = slots.filter(s => s.enabled && !s.deleted);
  if (hasNativeAlarms()) {
    const r = await StudyAlarms.sync({ slots: slots.map(toNative), snoozeMinutes });
    return { ...r, platform: 'android' };
  }
  if (isNativeApp()) {
    return { ...(await syncLocalNotifications(active)), platform: 'capacitor' };
  }
  webSlots = active;
  if (actionHandler) startWebTimer(actionHandler);
  return { scheduled: active.length, exact: false, platform: 'web' };
}

export async function alarmStatus(): Promise<{ exact: boolean; notifications: string; nextAt?: number; platform: 'android' | 'capacitor' | 'web' }> {
  if (hasNativeAlarms()) {
    try { return { ...(await StudyAlarms.status()), platform: 'android' }; } catch { /* fall through */ }
  }
  const perm = typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';
  return { exact: false, notifications: perm, platform: isNativeApp() ? 'capacitor' : 'web' };
}

export async function openExactAlarmSettings(): Promise<void> {
  if (hasNativeAlarms()) await StudyAlarms.openExactAlarmSettings();
}

export async function requestNotificationPermission(): Promise<string> {
  try {
    if (typeof Notification === 'undefined') return 'unsupported';
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

/** Fires the slot's reminder in a few seconds, to check notifications work. */
export async function testAlarm(slot: StudySlot, delaySeconds = 5): Promise<void> {
  if (hasNativeAlarms()) {
    await StudyAlarms.test({ slot: toNative(slot), delaySeconds });
    return;
  }
  const n = toNative(slot);
  setTimeout(() => {
    try {
      const note = new Notification(n.title, { body: n.body });
      note.onclick = () => actionHandler?.({ action: 'start', slotId: slot.id, topic: slot.topic, mode: slot.mode });
    } catch { /* notifications unavailable */ }
  }, delaySeconds * 1000);
}

/**
 * Calls `fn` when the student opens a reminder (Start practice or the
 * notification itself), including the one that launched the app.
 */
export function onAlarmAction(fn: (a: AlarmAction) => void): () => void {
  actionHandler = fn;
  let removed = false;
  let remove: (() => Promise<void>) | null = null;
  if (hasNativeAlarms()) {
    StudyAlarms.addListener('alarmAction', a => { if (!removed) fn(a); })
      .then(h => { remove = h.remove; if (removed) h.remove().catch(() => {}); })
      .catch(() => {});
    StudyAlarms.getLaunchAction()
      .then(r => { if (r?.action && !removed) fn(r.action); })
      .catch(() => {});
  } else if (isNativeApp()) {
    listenLocalNotificationActions(fn);
  } else {
    startWebTimer(fn);
  }
  return () => {
    removed = true;
    if (actionHandler === fn) actionHandler = null;
    remove?.().catch(() => {});
  };
}

// ------------------------------------------------------------------ Capacitor fallback

async function syncLocalNotifications(slots: StudySlot[]): Promise<{ scheduled: number; exact: boolean }> {
  const { LocalNotifications } = await import('@capacitor/local-notifications');
  await LocalNotifications.registerActionTypes({
    types: [{ id: 'STUDY_SLOT', actions: [{ id: 'start', title: 'Start practice', foreground: true }, { id: 'snooze', title: 'Snooze' }] }],
  }).catch(() => {});
  const pending = await LocalNotifications.getPending().catch(() => ({ notifications: [] as { id: number }[] }));
  const ours = pending.notifications.filter(n => n.id >= 0x10000000 || (n as any).extra?.slotId);
  if (ours.length) await LocalNotifications.cancel({ notifications: ours.map(n => ({ id: n.id })) }).catch(() => {});
  // The next 6 occurrences of each slot (Capacitor has no weekday sets or N-day rules).
  const notifications: any[] = [];
  for (const slot of slots) {
    let t = Date.now();
    for (let i = 0; i < 6; i++) {
      const at = nextOccurrence(slot, t);
      if (at === null) break;
      const n = toNative(slot);
      notifications.push({
        id: (alarmIdOf(slot.id) + i) | 0x10000000, title: n.title, body: n.body,
        schedule: { at: new Date(at), allowWhileIdle: true }, actionTypeId: 'STUDY_SLOT',
        extra: { slotId: slot.id, topic: slot.topic, mode: slot.mode },
      });
      t = at;
    }
  }
  if (notifications.length) await LocalNotifications.schedule({ notifications });
  return { scheduled: notifications.length, exact: false };
}

async function listenLocalNotificationActions(fn: (a: AlarmAction) => void) {
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    LocalNotifications.addListener('localNotificationActionPerformed', e => {
      const extra = e.notification?.extra || {};
      if (!extra.slotId) return;
      if (e.actionId === 'snooze') {
        LocalNotifications.schedule({ notifications: [{ ...e.notification, id: e.notification.id ^ 0x08000000, schedule: { at: new Date(Date.now() + 10 * 60000), allowWhileIdle: true } } as any] }).catch(() => {});
        return;
      }
      fn({ action: 'start', slotId: extra.slotId, topic: extra.topic, mode: extra.mode });
    });
  } catch { /* plugin missing */ }
}
