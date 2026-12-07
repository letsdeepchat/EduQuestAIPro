import React, { memo, useEffect, useState } from 'react';
import { ArrowLeft, Bell, BookOpen, History, KeyRound, Monitor, Moon, Palette, Sun, UserRound } from 'lucide-react';
import { saveSettings } from '../../services/study/store';
import { levelOf, liveStreak } from '../../services/study/gamification';
import { alarmStatus, openExactAlarmSettings, requestNotificationPermission } from '../../services/study/alarms';
import type { SyncEngine, SyncStatus } from '../../services/sync/syncEngine';
import type { SyncedPrefs } from '../../services/sync/types';
import { useStudy } from '../study/useStudy';
import { AccountPanel } from '../study/AccountPanel';
import { SelectMenu } from '../ui/SelectMenu';
import { APP_VERSION } from '../../lib/version';

interface Props {
  engine: SyncEngine | null;
  syncStatus: SyncStatus | null;
  prefs: SyncedPrefs | null;
  onBack: () => void;
  onChangeExam: () => void;
  onOpenAICore: () => void;
  onOpenStudy: () => void;
  onOpenHistory?: () => void;
  onOpenPlan?: () => void;
  historyCount?: number;
}

const Card = ({ title, Icon, children }: { title: string; Icon: React.ComponentType<{ className?: string }>; children: React.ReactNode }) => (
  <section className="rounded-2xl border border-[#E5E2DC] bg-white p-4 shadow-sm">
    <h2 className="mb-3 flex items-center gap-2 text-[16px] font-bold text-[#1F1E1D]"><Icon className="h-4 w-4 text-[#C96442]" />{title}</h2>
    {children}
  </section>
);

const Row = ({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) => (
  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#F4F3EE] py-3 first:border-t-0 first:pt-0">
    <div className="min-w-0">
      <div className="text-[14px] font-semibold text-[#1F1E1D]">{label}</div>
      {hint && <div className="text-[13px] text-[#75716A]">{hint}</div>}
    </div>
    {children}
  </div>
);

const THEMES = [
  { id: 'light', label: 'Light', Icon: Sun },
  { id: 'dark', label: 'Dark', Icon: Moon },
  { id: 'system', label: 'System', Icon: Monitor },
] as const;

/** One place for the student's profile, appearance, study preferences, reminders and account. */
export const ProfileSettings = memo(({ engine, syncStatus, prefs, onBack, onChangeExam, onOpenAICore, onOpenStudy, onOpenHistory, onOpenPlan, historyCount = 0 }: Props) => {
  const { settings, game } = useStudy();
  const user = syncStatus?.user || null;
  const [name, setName] = useState(settings.displayName || user?.displayName || '');
  const [saved, setSaved] = useState(false);
  const [notify, setNotify] = useState<{ notifications: string; exact: boolean; platform: string } | null>(null);
  useEffect(() => { alarmStatus().then(setNotify).catch(() => {}); }, []);
  useEffect(() => { if (!settings.displayName && user?.displayName) setName(user.displayName); }, [user?.displayName]);

  const shownName = settings.displayName || user?.displayName || 'Student';
  const { level } = levelOf(game.xp);

  const saveName = () => {
    const clean = name.trim().slice(0, 40);
    saveSettings({ displayName: clean });
    if (clean && user) engine?.updateDisplayName(clean);
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 py-2 sm:py-4">
      <div className="flex items-center gap-2">
        <button type="button" onClick={onBack} aria-label="Back" className="rounded-lg p-2 text-[#5C5A55] hover:bg-[#F4F3EE]"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="font-display text-[22px] font-extrabold text-[#1F1E1D]">Profile & settings</h1>
      </div>

      <section className="flex items-center gap-4 rounded-2xl border border-[#E5E2DC] bg-white p-4 shadow-sm">
        <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-[#C96442] text-[26px] font-black text-white">
          {shownName.charAt(0).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[18px] font-extrabold text-[#1F1E1D]">{shownName}</div>
          <div className="truncate text-[13px] text-[#75716A]">{user?.email || 'Not backed up yet'}</div>
          <button type="button" onClick={onOpenStudy} className="mt-1 text-[13px] font-bold text-[#C96442]">
            Level {level} · 🔥 {liveStreak(game)}-day streak · {Object.keys(game.badges).length} badges
          </button>
        </div>
      </section>

      <Card title="Profile" Icon={UserRound}>
        <Row label="Name" hint="Shown on your profile and score cards">
          <div className="flex w-full gap-2 sm:w-auto">
            <input value={name} onChange={e => setName(e.target.value)} maxLength={40} autoComplete="name" placeholder="Your name"
              className="min-w-0 flex-1 rounded-lg border border-[#E5E2DC] bg-white px-3 py-2 text-[14px] text-[#1F1E1D] sm:w-48" />
            <button type="button" onClick={saveName} className="rounded-lg bg-[#C96442] px-3 py-2 text-[13px] font-bold text-white">{saved ? 'Saved' : 'Save'}</button>
          </div>
        </Row>
        <Row label="Exam" hint={prefs ? [prefs.examType, prefs.className, prefs.language].filter(Boolean).join(' · ') : 'Not chosen yet'}>
          <button type="button" onClick={onChangeExam} className="rounded-lg border border-[#E5E2DC] px-3 py-2 text-[13px] font-bold text-[#45433F] hover:bg-[#F4F3EE]">Change</button>
        </Row>
      </Card>

      {(onOpenHistory || onOpenPlan) && (
        <Card title="Your activity" Icon={History}>
          {onOpenHistory && (
            <Row label="Test history" hint={historyCount ? `${historyCount} saved, with your answers and solutions` : 'Finished papers are saved here'}>
              <button type="button" onClick={onOpenHistory} className="rounded-lg border border-[#E5E2DC] px-3 py-2 text-[13px] font-bold text-[#45433F] hover:bg-[#F4F3EE]">Open</button>
            </Row>
          )}
          {onOpenPlan && (
            <Row label="Today's plan" hint="Tick off timetable sessions and your own tasks">
              <button type="button" onClick={onOpenPlan} className="rounded-lg border border-[#E5E2DC] px-3 py-2 text-[13px] font-bold text-[#45433F] hover:bg-[#F4F3EE]">Open</button>
            </Row>
          )}
        </Card>
      )}

      <Card title="Appearance" Icon={Palette}>
        <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-2">
          {THEMES.map(({ id, label, Icon }) => (
            <button key={id} type="button" role="radio" aria-checked={settings.theme === id} onClick={() => saveSettings({ theme: id })}
              className={`flex flex-col items-center gap-1.5 rounded-xl border px-2 py-3 text-[13px] font-bold ${settings.theme === id ? 'border-[#C96442] bg-[#FCF3EE] text-[#A84F32]' : 'border-[#E5E2DC] bg-white text-[#5C5A55] hover:bg-[#F4F3EE]'}`}>
              <Icon className="h-5 w-5" />{label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-[13px] text-[#75716A]">System follows your phone's dark mode.</p>
      </Card>

      <Card title="Study" Icon={BookOpen}>
        <Row label="Daily revision size" hint="Past mistakes in today's revision set">
          <SelectMenu label="Daily revision size" value={String(settings.revisionSetSize)}
            options={[10, 15, 20, 30].map(n => ({ value: String(n), label: `${n} questions` }))}
            onChange={v => saveSettings({ revisionSetSize: +v })}
            className="rounded-lg border border-[#E5E2DC] bg-white px-3 py-2 text-[14px]" />
        </Row>
        <Row label="Snooze length" hint="For timetable reminders">
          <SelectMenu label="Snooze length" value={String(settings.snoozeMinutes)}
            options={[5, 10, 15, 30, 60].map(n => ({ value: String(n), label: `${n} min` }))}
            onChange={v => saveSettings({ snoozeMinutes: +v })}
            className="rounded-lg border border-[#E5E2DC] bg-white px-3 py-2 text-[14px]" />
        </Row>
      </Card>

      <Card title="Reminders" Icon={Bell}>
        <Row label="Notifications" hint={notify?.notifications === 'granted' ? 'Allowed' : 'Needed for timetable reminders'}>
          {notify?.notifications !== 'granted' && (
            <button type="button" onClick={() => requestNotificationPermission().then(() => alarmStatus().then(setNotify))} className="rounded-lg bg-[#C96442] px-3 py-2 text-[13px] font-bold text-white">Allow</button>
          )}
        </Row>
        {notify?.platform === 'android' && (
          <Row label="Exact alarms" hint={notify.exact ? 'Reminders ring on time' : 'May ring a few minutes late while the phone sleeps'}>
            {!notify.exact && <button type="button" onClick={() => openExactAlarmSettings()} className="rounded-lg border border-[#E5E2DC] px-3 py-2 text-[13px] font-bold text-[#45433F]">Allow</button>}
          </Row>
        )}
      </Card>

      <div>
        <h2 className="mb-2 px-1 text-[13px] font-bold uppercase tracking-wide text-[#75716A]">Account & backup</h2>
        <AccountPanel engine={engine} status={syncStatus} />
      </div>

      <Card title="AI keys" Icon={KeyRound}>
        <Row label="AI Core" hint="Your provider keys and failover order. Kept only on this device.">
          <button type="button" onClick={onOpenAICore} className="rounded-lg border border-[#E5E2DC] px-3 py-2 text-[13px] font-bold text-[#45433F] hover:bg-[#F4F3EE]">Open</button>
        </Row>
      </Card>

      <p className="pb-4 text-center text-[12px] text-[#9C978E]">EduQuestAI · {APP_VERSION}</p>
    </div>
  );
});
