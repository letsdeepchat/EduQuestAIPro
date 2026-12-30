import React, { memo, useEffect, useMemo, useState } from 'react';
import { AlarmClock, BellRing, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { SyllabusData } from '../../types';
import { saveSettings, saveSlot } from '../../services/study/store';
import type { StudySettings } from '../../services/study/store';
import {
  Repeat, SlotMode, StudySlot, WEEKDAY_SHORT, describeRepeat, formatTime, newSlotId, upcoming,
} from '../../services/study/timetable';
import { alarmStatus, openExactAlarmSettings, requestNotificationPermission, testAlarm } from '../../services/study/alarms';
import { dayKey } from '../../services/study/mistakes';
import { SelectMenu, type MenuOption } from '../ui/SelectMenu';

interface Props {
  slots: StudySlot[];
  settings: StudySettings;
  syllabus?: SyllabusData | null;
  examType?: string;
  onStartSlot: (slot: StudySlot) => void;
}

const MODES: MenuOption[] = [
  { value: 'practice', label: 'Topic practice' },
  { value: 'revision', label: 'Revision set (past mistakes)' },
  { value: 'mock', label: 'Full mock test' },
];
const DURATIONS = [10, 15, 20, 30, 45, 60, 90].map(n => ({ value: String(n), label: `${n} min` }));
const SNOOZES = [5, 10, 15, 30, 60].map(n => ({ value: String(n), label: `${n} min` }));

/** The alarm follows the syllabus: the first topic that isn't completed. */
export const NEXT_TOPIC = 'Next topic in syllabus';

type Draft = Omit<StudySlot, 'createdAt' | 'updatedAt'>;

const blankDraft = (examType?: string): Draft => ({
  id: newSlotId(), topic: '', auto: true, mode: 'practice', time: '18:00', repeat: { kind: 'daily' },
  durationMinutes: 20, enabled: true, examType,
});

const relDay = (at: number) => {
  const k = dayKey(at);
  if (k === dayKey(Date.now())) return 'Today';
  if (k === dayKey(Date.now() + 86400000)) return 'Tomorrow';
  return new Date(at).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
};

export const TimetablePanel = memo(({ slots, settings, syllabus, examType, onStartSlot }: Props) => {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [status, setStatus] = useState<{ exact: boolean; notifications: string; platform: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const refreshStatus = () => { alarmStatus().then(setStatus).catch(() => {}); };
  useEffect(() => {
    refreshStatus();
    const onVisible = () => { if (document.visibilityState === 'visible') refreshStatus(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  const topicOptions: MenuOption[] = useMemo(() => {
    const sections = syllabus?.sections || [];
    return !sections.length ? [] : [{ value: 'auto', label: `${NEXT_TOPIC} (skips completed)` } as MenuOption, ...sections.flatMap(s => [
      { value: `section::${s.name}`, label: `All of ${s.name}`, group: s.name },
      ...(s.topics || []).map(t => ({ value: `topic::${t.id}`, label: t.name, group: s.name })),
    ])];
  }, [syllabus]);

  const next = useMemo(() => upcoming(slots, Date.now(), 4), [slots]);

  const save = () => {
    if (!draft) return;
    const topic = draft.mode === 'revision' && !draft.topic.trim() ? 'Revision of past mistakes'
      : draft.mode === 'mock' && !draft.topic.trim() ? 'Full mock test'
      : draft.mode === 'practice' && draft.auto ? NEXT_TOPIC : draft.topic.trim();
    if (!topic) { setNotice('Choose what to practise.'); return; }
    if (draft.repeat.kind === 'weekdays' && draft.repeat.days.length === 0) { setNotice('Pick at least one day.'); return; }
    const existing = slots.find(s => s.id === draft.id);
    const now = Date.now();
    // A session that was a "next topic" one before and is now something else drops the flag.
    const auto = draft.mode === 'practice' && draft.auto ? true : undefined;
    saveSlot({ ...draft, auto, topic, createdAt: existing?.createdAt || now, updatedAt: now });
    setDraft(null);
    setNotice(null);
    if (status && status.notifications !== 'granted') {
      requestNotificationPermission().then(() => refreshStatus());
    }
  };

  const remove = (slot: StudySlot) => {
    if (!window.confirm(`Delete the ${formatTime(slot.time)} ${slot.topic} reminder?`)) return;
    saveSlot({ ...slot, deleted: true, enabled: false, updatedAt: Date.now() });
  };

  const toggle = (slot: StudySlot) => saveSlot({ ...slot, enabled: !slot.enabled, updatedAt: Date.now() });

  const setRepeat = (repeat: Repeat) => draft && setDraft({ ...draft, repeat });

  return (
    <div className="space-y-4">
      {status && status.notifications !== 'granted' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[14px] text-amber-900">
          <span>Reminders need notification permission.</span>
          <button type="button" className="rounded-lg bg-amber-600 px-3 py-1.5 text-[13px] font-bold text-white" onClick={() => requestNotificationPermission().then(refreshStatus)}>Allow notifications</button>
        </div>
      )}
      {status?.platform === 'android' && status.notifications === 'granted' && !status.exact && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-[14px] text-sky-900">
          <span>Reminders may arrive a few minutes late while the phone sleeps. Allow exact alarms for on-time reminders.</span>
          <button type="button" className="rounded-lg bg-sky-700 px-3 py-1.5 text-[13px] font-bold text-white" onClick={() => openExactAlarmSettings()}>Allow exact alarms</button>
        </div>
      )}
      {status?.platform === 'web' && (
        <p className="rounded-xl border border-[#E5E2DC] bg-white px-4 py-3 text-[13px] text-[#75716A]">
          In the browser, reminders only appear while this tab is open. The Android app rings even when it is closed.
        </p>
      )}

      {next.length > 0 && (
        <section className="rounded-2xl border border-[#E5E2DC] bg-white p-4 shadow-sm">
          <h3 className="mb-2 text-[13px] font-bold uppercase tracking-wide text-[#75716A]">Coming up</h3>
          <ul className="divide-y divide-[#F4F3EE]">
            {next.map(({ slot, at }) => (
              <li key={`${slot.id}-${at}`} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <div className="truncate text-[15px] font-semibold text-[#1F1E1D]">{slot.topic}</div>
                  <div className="text-[13px] text-[#75716A]">{relDay(at)} · {formatTime(slot.time)} · {slot.durationMinutes} min</div>
                </div>
                <button type="button" onClick={() => onStartSlot(slot)} className="shrink-0 rounded-lg border border-[#E5E2DC] px-3 py-1.5 text-[13px] font-bold text-[#C96442] hover:bg-[#FCF3EE]">Start now</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="rounded-2xl border border-[#E5E2DC] bg-white p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-[16px] font-bold text-[#1F1E1D]">Your timetable</h3>
          {!draft && (
            <button type="button" onClick={() => setDraft(blankDraft(examType))} className="flex items-center gap-1.5 rounded-lg bg-[#C96442] px-3 py-2 text-[13px] font-bold text-white hover:bg-[#A84F32]">
              <Plus className="h-4 w-4" aria-hidden="true" />Add study slot
            </button>
          )}
        </div>

        {slots.length === 0 && !draft && (
          <p className="text-[14px] text-[#75716A]">No study slots yet. Add the times you can study and what to practise; a reminder rings at each one.</p>
        )}

        <ul className="space-y-2">
          {slots.map(slot => (
            <li key={slot.id} className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border px-3 py-2.5 ${slot.enabled ? 'border-[#E5E2DC]' : 'border-dashed border-[#E5E2DC] opacity-60'}`}>
              <AlarmClock className="h-5 w-5 shrink-0 text-[#C96442]" aria-hidden="true" />
              <div className="min-w-[11rem] flex-1">
                <div className="break-words text-[15px] font-semibold text-[#1F1E1D]">{formatTime(slot.time)} · {slot.topic}</div>
                <div className="text-[13px] text-[#75716A]">{describeRepeat(slot.repeat)} · {slot.durationMinutes} min · {MODES.find(m => m.value === slot.mode)?.label}</div>
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-3">
              <label className="flex shrink-0 cursor-pointer items-center">
                <span className="sr-only">Reminder on</span>
                <input type="checkbox" checked={slot.enabled} onChange={() => toggle(slot)} className="h-5 w-5 accent-[#C96442]" />
              </label>
              <button type="button" aria-label="Test reminder" title="Ring in 5 seconds" onClick={() => { testAlarm(slot).then(() => setNotice('Test reminder in 5 seconds. You can lock the phone.')).catch(() => setNotice('Could not show a test reminder.')); }} className="shrink-0 rounded-lg p-1.5 text-[#75716A] hover:bg-[#F4F3EE]"><BellRing className="h-4 w-4" /></button>
              <button type="button" aria-label="Edit" onClick={() => setDraft({ ...slot })} className="shrink-0 rounded-lg p-1.5 text-[#75716A] hover:bg-[#F4F3EE]"><Pencil className="h-4 w-4" /></button>
              <button type="button" aria-label="Delete" onClick={() => remove(slot)} className="shrink-0 rounded-lg p-1.5 text-[#75716A] hover:bg-[#F4F3EE]"><Trash2 className="h-4 w-4" /></button>
              </div>
            </li>
          ))}
        </ul>

        {draft && (
          <div className="mt-3 space-y-3 rounded-xl border border-[#F0C7B3] bg-[#FCF3EE] p-3">
            <div className="flex items-center justify-between">
              <h4 className="text-[14px] font-bold text-[#1F1E1D]">{slots.some(s => s.id === draft.id) ? 'Edit slot' : 'New study slot'}</h4>
              <button type="button" aria-label="Cancel" onClick={() => { setDraft(null); setNotice(null); }} className="rounded p-1 text-[#75716A]"><X className="h-4 w-4" /></button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <span className="mb-1 block text-[12px] font-bold uppercase tracking-wide text-[#75716A]">Session</span>
                <SelectMenu label="Session type" value={draft.mode} options={MODES} onChange={v => setDraft({ ...draft, mode: v as SlotMode })} className="w-full rounded-lg border border-[#E5E2DC] bg-white px-3 py-2 text-[14px]" />
              </div>
              {draft.mode === 'practice' && (
                <div>
                  <span className="mb-1 block text-[12px] font-bold uppercase tracking-wide text-[#75716A]">Topic</span>
                  {topicOptions.length > 0 ? (
                    <SelectMenu
                      label="Topic"
                      value={draft.auto ? 'auto' : draft.topicId ? `topic::${draft.topicId}` : draft.section ? `section::${draft.section}` : ''}
                      placeholder="Choose a topic"
                      options={topicOptions}
                      onChange={v => {
                        const [kind, key] = v.split('::');
                        if (kind === 'auto') setDraft({ ...draft, auto: true, topicId: undefined, section: undefined, topic: NEXT_TOPIC });
                        else if (kind === 'section') setDraft({ ...draft, auto: undefined, section: key, topicId: undefined, topic: key });
                        else {
                          const sec = syllabus?.sections.find(s => s.topics?.some(t => t.id === key));
                          const t = sec?.topics.find(x => x.id === key);
                          setDraft({ ...draft, auto: undefined, topicId: key, section: sec?.name, topic: t?.name || key });
                        }
                      }}
                      className="w-full rounded-lg border border-[#E5E2DC] bg-white px-3 py-2 text-[14px]"
                    />
                  ) : (
                    <input
                      value={draft.auto ? '' : draft.topic}
                      onChange={e => setDraft({ ...draft, auto: e.target.value.trim() ? undefined : true, topic: e.target.value, topicId: undefined, section: e.target.value })}
                      placeholder={`${NEXT_TOPIC}, or type one`}
                      className="w-full rounded-lg border border-[#E5E2DC] bg-white px-3 py-2 text-[14px]"
                    />
                  )}
                </div>
              )}
              <label className="block">
                <span className="mb-1 block text-[12px] font-bold uppercase tracking-wide text-[#75716A]">Time</span>
                <input type="time" value={draft.time} onChange={e => setDraft({ ...draft, time: e.target.value || '18:00' })} className="w-full rounded-lg border border-[#E5E2DC] bg-white px-3 py-2 text-[14px]" />
              </label>
              <div>
                <span className="mb-1 block text-[12px] font-bold uppercase tracking-wide text-[#75716A]">Length</span>
                <SelectMenu label="Session length" value={String(draft.durationMinutes)} options={DURATIONS} onChange={v => setDraft({ ...draft, durationMinutes: +v })} className="w-full rounded-lg border border-[#E5E2DC] bg-white px-3 py-2 text-[14px]" />
              </div>
            </div>

            <fieldset>
              <legend className="mb-1 text-[12px] font-bold uppercase tracking-wide text-[#75716A]">Repeat</legend>
              <div className="flex flex-wrap gap-1.5">
                {([['daily', 'Every day'], ['weekdays', 'Chosen days'], ['interval', 'Every few days']] as const).map(([kind, label]) => (
                  <button
                    key={kind}
                    type="button"
                    aria-pressed={draft.repeat.kind === kind}
                    onClick={() => setRepeat(kind === 'daily' ? { kind } : kind === 'weekdays' ? { kind, days: [1, 2, 3, 4, 5] } : { kind, everyDays: 2, startDate: dayKey(Date.now()) })}
                    className={`rounded-full border px-3 py-1.5 text-[13px] font-bold ${draft.repeat.kind === kind ? 'border-[#C96442] bg-[#C96442] text-white' : 'border-[#E5E2DC] bg-white text-[#5C5A55]'}`}
                  >{label}</button>
                ))}
              </div>
              {draft.repeat.kind === 'weekdays' && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {WEEKDAY_SHORT.map((d, i) => {
                    const r = draft.repeat as Extract<Repeat, { kind: 'weekdays' }>;
                    const on = r.days.includes(i + 1);
                    return (
                      <button key={d} type="button" aria-pressed={on}
                        onClick={() => setRepeat({ kind: 'weekdays', days: on ? r.days.filter(x => x !== i + 1) : [...r.days, i + 1].sort() })}
                        className={`h-9 w-11 rounded-lg border text-[13px] font-bold ${on ? 'border-[#C96442] bg-[#F8E4D9] text-[#A84F32]' : 'border-[#E5E2DC] bg-white text-[#75716A]'}`}
                      >{d}</button>
                    );
                  })}
                </div>
              )}
              {draft.repeat.kind === 'interval' && (
                <label className="mt-2 flex items-center gap-2 text-[14px] text-[#45433F]">
                  Every
                  <input type="number" min={2} max={30} value={(draft.repeat as any).everyDays}
                    onChange={e => setRepeat({ kind: 'interval', everyDays: Math.max(1, Math.min(30, +e.target.value || 2)), startDate: (draft.repeat as any).startDate })}
                    className="w-16 rounded-lg border border-[#E5E2DC] bg-white px-2 py-1.5 text-center" />
                  days, starting today
                </label>
              )}
            </fieldset>

            {notice && <p role="alert" className="text-[13px] font-semibold text-red-700">{notice}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => { setDraft(null); setNotice(null); }} className="rounded-lg px-3 py-2 text-[13px] font-bold text-[#5C5A55]">Cancel</button>
              <button type="button" onClick={save} className="rounded-lg bg-[#C96442] px-4 py-2 text-[13px] font-bold text-white hover:bg-[#A84F32]">Save slot</button>
            </div>
          </div>
        )}
        {!draft && notice && <p className="mt-2 text-[13px] text-[#5C5A55]">{notice}</p>}
      </section>

      <section className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E5E2DC] bg-white p-4 shadow-sm">
        <div>
          <div className="text-[14px] font-bold text-[#1F1E1D]">Snooze length</div>
          <div className="text-[13px] text-[#75716A]">The reminder's Snooze button rings again after this.</div>
        </div>
        <SelectMenu label="Snooze length" value={String(settings.snoozeMinutes)} options={SNOOZES} onChange={v => saveSettings({ snoozeMinutes: +v })} className="rounded-lg border border-[#E5E2DC] bg-white px-3 py-2 text-[14px]" />
      </section>
    </div>
  );
});
