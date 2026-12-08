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
import { loadSettings } from './store';

// ------------------------------------------------------------------ alarm sounds

export const ALARM_TONES = [
  { id: 'classic', name: 'Classic beeps' },
  { id: 'digital', name: 'Digital' },
  { id: 'chime', name: 'Chime' },
  { id: 'rising', name: 'Rising' },
  { id: 'marimba', name: 'Marimba' },
] as const;

export const RING_SECONDS = [10, 12, 15] as const;
const CUSTOM_KEY = 'eq_alarm_custom_v1';

/** The sound file picked on this device (not synced: a file path only works on the phone it came from). */
export interface CustomTone { name: string; uri?: string; dataUrl?: string }

export function loadCustomTone(): CustomTone | null {
  try { return JSON.parse(localStorage.getItem(CUSTOM_KEY) || 'null'); } catch { return null; }
}

const toneUrl = (id: string) => `${(import.meta as any).env?.BASE_URL ?? '/'}tones/${id}.wav`;
export const clampRing = (s: number) => (Number.isFinite(s) && s > 0 ? Math.max(10, Math.min(15, Math.round(s))) : 15);

let webAudio: HTMLAudioElement | null = null;
let webStop: ReturnType<typeof setTimeout> | null = null;

function webSource(tone: string): string {
  if (tone === 'custom') return loadCustomTone()?.dataUrl || toneUrl('classic');
  return toneUrl(ALARM_TONES.some(t => t.id === tone) ? tone : 'classic');
}

/** Plays a tone for a few seconds (preview) or the full ring. */
export async function playTone(tone: string, seconds: number): Promise<void> {
  await stopTone();
  if (hasNativeAlarms()) {
    await StudyAlarms.previewTone({ tone, uri: loadCustomTone()?.uri || '', seconds });
    return;
  }
  if (typeof Audio === 'undefined') return;
  webAudio = new Audio(webSource(tone));
  webAudio.loop = true;
  await webAudio.play().catch(() => {});
  webStop = setTimeout(() => { stopTone(); }, seconds * 1000);
}

export async function stopTone(): Promise<void> {
  if (webStop) clearTimeout(webStop);
  webStop = null;
  if (webAudio) { webAudio.pause(); webAudio = null; }
  if (hasNativeAlarms()) await StudyAlarms.stopTone().catch(() => {});
}

const MAX_WEB_TONE_BYTES = 1_500_000;

/**
 * Lets the student choose an audio file (.mp3, .wav, .ogg, .m4a ...) from the
 * phone. Android keeps read access to the file; the web version keeps a copy
 * in the browser (up to 1.5 MB).
 */
export async function pickCustomTone(file?: File): Promise<CustomTone> {
  let tone: CustomTone;
  if (hasNativeAlarms()) {
    const r = await StudyAlarms.pickTone();
    tone = { name: r.name, uri: r.uri };
  } else {
    if (!file) throw new Error('Choose an audio file.');
    if (!file.type.startsWith('audio/') && !/\.(mp3|wav|ogg|oga|m4a|aac|flac|opus)$/i.test(file.name)) throw new Error('That file is not an audio file.');
    if (file.size > MAX_WEB_TONE_BYTES) throw new Error('Pick a file under 1.5 MB in the browser (the Android app has no limit).');
    const dataUrl = await new Promise<string>((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result));
      r.onerror = () => rej(new Error('Could not read that file.'));
      r.readAsDataURL(file);
    });
    tone = { name: file.name, dataUrl };
  }
  try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(tone)); } catch { throw new Error('Not enough browser storage for that file.'); }
  return tone;
}

export interface AlarmAction {
  /** 'start' = notification's Start button or body, 'open' = app opened from the reminder. */
  action: 'start' | 'open';
  slotId: string;
  topic?: string;
  mode?: string;
}

interface StudyAlarmsPlugin {
  sync(o: { slots: NativeSlot[]; snoozeMinutes: number; tone: string; toneUri: string; ringSeconds: number }): Promise<{ scheduled: number; exact: boolean }>;
  status(): Promise<{ exact: boolean; notifications: string; nextAt?: number }>;
  openExactAlarmSettings(): Promise<void>;
  getLaunchAction(): Promise<{ action?: AlarmAction | null }>;
  test(o: { slot: NativeSlot; delaySeconds: number }): Promise<void>;
  pickTone(): Promise<{ uri: string; name: string }>;
  previewTone(o: { tone: string; uri: string; seconds: number }): Promise<void>;
  stopTone(): Promise<void>;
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

let webTimer: ReturnType<typeof setTimeout> | null = null;
let webOnFire: ((a: AlarmAction) => void) | null = null;
let webSlots: StudySlot[] = [];
const FIRED_KEY = 'eq_web_alarm_fired';
/** Browsers slow timers in background tabs; re-check at least this often. */
const WEB_MAX_WAIT_MS = 15000;

function fireWeb(slot: StudySlot, at: number) {
  const key = `${slot.id}@${at}`;
  if (localStorage.getItem(FIRED_KEY) === key) return;
  localStorage.setItem(FIRED_KEY, key);
  const n = toNative(slot);
  const st = loadSettings();
  playTone(st.alarmTone, clampRing(st.ringSeconds)).catch(() => {});
  try {
    if ('Notification' in window && Notification.permission === 'granted') {
      const note = new Notification(n.title, { body: n.body, tag: `eq-slot-${slot.id}` });
      note.onclick = () => { window.focus(); webOnFire?.({ action: 'start', slotId: slot.id, topic: slot.topic, mode: slot.mode }); };
    }
  } catch { /* notifications unavailable */ }
}

/**
 * Web: a timer set for the next alarm itself (not a 30-second poll), so it
 * rings on the second while the tab is open. Alarms missed by under two
 * minutes (a sleeping tab) still ring once.
 */
function armWebTimer() {
  if (typeof window === 'undefined' || !webOnFire) return;
  if (webTimer) clearTimeout(webTimer);
  const now = Date.now();
  for (const slot of webSlots) {
    const due = nextOccurrence(slot, now - 120000);
    if (due !== null && due <= now) fireWeb(slot, due);
  }
  const next = webSlots
    .map(s => nextOccurrence(s, now))
    .filter((t): t is number => t !== null)
    .sort((a, b) => a - b)[0];
  const wait = next ? Math.max(0, Math.min(next - now, WEB_MAX_WAIT_MS)) : WEB_MAX_WAIT_MS;
  webTimer = setTimeout(armWebTimer, wait + 50);
}

function startWebTimer(onFire: (a: AlarmAction) => void) {
  webOnFire = onFire;
  armWebTimer();
}

// ------------------------------------------------------------------ public API

let actionHandler: ((a: AlarmAction) => void) | null = null;

/** Hands the whole timetable to the platform scheduler. Safe to call often. */
export async function syncAlarms(slots: StudySlot[], snoozeMinutes: number): Promise<{ scheduled: number; exact: boolean; platform: 'android' | 'capacitor' | 'web' }> {
  const active = slots.filter(s => s.enabled && !s.deleted);
  if (hasNativeAlarms()) {
    const settings = loadSettings();
    const r = await StudyAlarms.sync({
      slots: slots.map(toNative), snoozeMinutes,
      tone: settings.alarmTone, toneUri: loadCustomTone()?.uri || '', ringSeconds: clampRing(settings.ringSeconds),
    });
    return { ...r, platform: 'android' };
  }
  if (isNativeApp()) {
    return { ...(await syncLocalNotifications(active)), platform: 'capacitor' };
  }
  webSlots = active;
  if (actionHandler) startWebTimer(actionHandler);
  else armWebTimer();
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
    const st = loadSettings();
    playTone(st.alarmTone, clampRing(st.ringSeconds)).catch(() => {});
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
