import React, { memo, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, Bell, BookOpen, ChevronRight, Cloud, CloudOff, History, KeyRound, Monitor, Moon, Music, Palette,
  Pause, Play, Sun, Trophy, Upload, UserRound, HardDrive,
} from 'lucide-react';
import { clearTemporaryCache, temporaryCacheBytes } from '../../services/storage/tempCache';
import { saveSettings } from '../../services/study/store';
import {
  ALARM_TONES, RING_SECONDS, alarmStatus, clampRing, hasNativeAlarms, loadCustomTone, openExactAlarmSettings,
  pickCustomTone, playTone, requestNotificationPermission, stopTone, type CustomTone,
} from '../../services/study/alarms';
import type { SyncEngine, SyncStatus } from '../../services/sync/syncEngine';
import type { SyncedPrefs } from '../../services/sync/types';
import { useStudy } from '../study/useStudy';
import { levelOf } from '../../services/study/gamification';
import { AccountPanel } from '../study/AccountPanel';
import { ProgressCards } from '../study/ProgressCards';
import { BadgesGrid, StreakCard } from '../study/StreakCard';
import { SelectMenu } from '../ui/SelectMenu';
import { APP_VERSION } from '../../lib/version';

export type SettingsPage = 'hub' | 'profile' | 'account' | 'study' | 'badges' | 'reminders' | 'appearance';

interface Props {
  page: SettingsPage;
  onPage: (p: SettingsPage) => void;
  engine: SyncEngine | null;
  syncStatus: SyncStatus | null;
  prefs: SyncedPrefs | null;
  onChangeExam: () => void;
  onOpenAICore: () => void;
  onOpenHistory: () => void;
  onOpenTimetable: () => void;
  historyCount?: number;
}

export const AVATARS = ['🦉', '🦊', '🐯', '🐼', '🦁', '🐬', '🚀', '📚', '🎯', '🧠', '⭐', '🌱'];

const Card = ({ title, Icon, children }: { title?: string; Icon?: React.ComponentType<{ className?: string }>; children: React.ReactNode }) => (
  <section className="rounded-2xl border border-[#E5E2DC] bg-white p-4 shadow-sm">
    {title && <h2 className="mb-3 flex items-center gap-2 text-[16px] font-bold text-[#1F1E1D]">{Icon && <Icon className="h-4 w-4 text-[#C96442]" />}{title}</h2>}
    {children}
  </section>
);

const Row = ({ label, hint, children }: { label: string; hint?: string; children?: React.ReactNode }) => (
  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#F4F3EE] py-3 first:border-t-0 first:pt-0">
    <div className="min-w-0">
      <div className="text-[14px] font-semibold text-[#1F1E1D]">{label}</div>
      {hint && <div className="text-[13px] text-[#75716A]">{hint}</div>}
    </div>
    {children}
  </div>
);

const btn = 'rounded-lg border border-[#E5E2DC] px-3 py-2 text-[13px] font-bold text-[#45433F] hover:bg-[#F4F3EE]';
const selectCls = 'rounded-lg border border-[#E5E2DC] bg-white px-3 py-2 text-[14px]';

const THEMES = [
  { id: 'light', label: 'Light', Icon: Sun },
  { id: 'dark', label: 'Dark', Icon: Moon },
  { id: 'system', label: 'System', Icon: Monitor },
] as const;

const TITLES: Record<Exclude<SettingsPage, 'hub'>, string> = {
  profile: 'Profile',
  account: 'Account & backup',
  study: 'Study plan & timetable',
  badges: 'Achievements & badges',
  reminders: 'Reminders & alarms',
  appearance: 'AI keys & appearance',
};

/** The student's avatar: an emoji, or the first letter of their name. */
export const Avatar = ({ avatar, name, size = 40 }: { avatar?: string; name?: string; size?: number }) => (
  <span className="flex shrink-0 items-center justify-center rounded-full bg-[#C96442] font-black text-white"
    style={{ width: size, height: size, fontSize: avatar ? size * 0.55 : size * 0.42 }} aria-hidden="true">
    {avatar || (name || '').trim().charAt(0).toUpperCase() || <UserRound style={{ width: size * 0.45, height: size * 0.45 }} />}
  </span>
);

/** Settings as a menu of separate pages. */
export const SettingsHub = memo((props: Props) => {
  const { page, onPage } = props;
  if (page === 'hub') return <Hub {...props} />;
  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 py-2 sm:py-4">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => onPage('hub')} aria-label="Back to settings" className="rounded-lg p-2 text-[#5C5A55] hover:bg-[#F4F3EE]"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="font-display text-[22px] font-extrabold text-[#1F1E1D]">{TITLES[page]}</h1>
      </div>
      {page === 'profile' && <ProfilePage {...props} />}
      {page === 'account' && <AccountPanel engine={props.engine} status={props.syncStatus} />}
      {page === 'study' && <StudyPage {...props} />}
      {page === 'badges' && <BadgesPage />}
      {page === 'reminders' && <RemindersPage />}
      {page === 'appearance' && <AppearancePage {...props} />}
    </div>
  );
});

// ------------------------------------------------------------------ hub

const Hub = ({ onPage, syncStatus, onOpenHistory, historyCount = 0, prefs }: Props) => {
  const { settings, game, due, patterns, slots } = useStudy();
  const user = syncStatus?.user || null;
  const name = settings.displayName || user?.displayName || 'Student';
  const backedUp = !!user;
  const weak = patterns.filter(p => p.active > 0).length;
  const items: { id: SettingsPage | 'history'; label: string; hint: string; Icon: React.ComponentType<{ className?: string }>; badge?: string }[] = [
    { id: 'account', label: 'Account & backup', hint: backedUp ? `Backed up as ${user!.email || user!.displayName}` : 'Not backed up yet. Sign in to keep your progress safe.', Icon: backedUp ? Cloud : CloudOff, badge: backedUp ? undefined : '!' },
    { id: 'history', label: 'Activity history & analytics', hint: historyCount ? `${historyCount} papers and revision sets, accuracy and trends` : 'Your papers, accuracy and past attempts', Icon: History },
    { id: 'study', label: 'Study plan & timetable', hint: `${slots.length} study time${slots.length === 1 ? '' : 's'} · ${settings.revisionSetSize}-question revision · ${due.length} due${weak ? ` · ${weak} weak spot${weak === 1 ? '' : 's'}` : ''}`, Icon: BookOpen },
    { id: 'badges', label: 'Achievements & badges', hint: `${Object.keys(game.badges).length} earned so far`, Icon: Trophy },
    { id: 'reminders', label: 'Reminders & alarms', hint: `${ALARM_TONES.find(t => t.id === settings.alarmTone)?.name || 'Custom sound'} · rings ${clampRing(settings.ringSeconds)} s · snooze ${settings.snoozeMinutes} min`, Icon: Bell },
    { id: 'appearance', label: 'AI keys & appearance', hint: `Theme: ${settings.theme === 'system' ? 'System' : settings.theme === 'dark' ? 'Dark' : 'Light'} · AI provider keys`, Icon: Palette },
  ];
  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 py-2 sm:py-4">
      <h1 className="px-1 font-display text-[22px] font-extrabold text-[#1F1E1D]">Settings</h1>
      <section aria-labelledby="settings-profile" className="rounded-2xl border border-[#F0D5C6] bg-gradient-to-br from-[#FCF3EE] to-white p-4 shadow-sm">
        <h2 id="settings-profile" className="mb-3 flex items-center gap-2 text-[13px] font-black uppercase tracking-wider text-[#C96442]"><UserRound className="h-4 w-4" /> Profile</h2>
        <button type="button" onClick={() => onPage('profile')} className="flex w-full items-center gap-3 text-left" data-testid="settings-profile-card">
          <Avatar avatar={settings.avatar} name={name} size={60} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[19px] font-extrabold text-[#1F1E1D]">{name}</span>
            <span className="block truncate text-[13px] text-[#75716A]">{user?.email || 'Playing as guest'}</span>
            <span className="mt-0.5 block truncate text-[13px] font-semibold text-[#45433F]">
              {prefs?.examType ? `Target: ${prefs.examType}${prefs.className ? ` · ${prefs.className}` : ''}` : 'No target exam yet'} · Level {levelOf(game.xp || 0).level}
            </span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-[#9C978E]" aria-hidden="true" />
        </button>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => onPage('profile')} className="h-10 rounded-xl bg-[#C96442] text-[13.5px] font-bold text-white">View & edit profile</button>
          <button type="button" onClick={() => onPage('account')} className="h-10 rounded-xl border border-[#E5E2DC] bg-white text-[13.5px] font-bold text-[#45433F]">{backedUp ? 'Account & backup' : 'Sign in to back up'}</button>
        </div>
      </section>

      <ProgressCards game={game} onOpenLevel={() => onPage('badges')} onOpenStreak={() => onPage('badges')} onOpenBadges={() => onPage('badges')} />

      <nav aria-label="Settings sections" className="overflow-hidden rounded-2xl border border-[#E5E2DC] bg-white shadow-sm">
        {items.map(({ id, label, hint, Icon, badge }) => (
          <button key={id} type="button" onClick={() => (id === 'history' ? onOpenHistory() : onPage(id))}
            className="flex w-full items-center gap-3 border-t border-[#F4F3EE] px-4 py-3.5 text-left first:border-t-0 hover:bg-[#FAF9F6]">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FCF3EE] text-[#C96442]"><Icon className="h-5 w-5" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-bold text-[#1F1E1D]">{label}</span>
              <span className="block truncate text-[13px] text-[#75716A]">{hint}</span>
            </span>
            {badge && <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#C96442] text-[12px] font-black text-white" aria-label="Needs attention">{badge}</span>}
            <ChevronRight className="h-5 w-5 shrink-0 text-[#9C978E]" aria-hidden="true" />
          </button>
        ))}
      </nav>
      <StorageCard />
      <p className="pb-2 text-center text-[12px] text-[#9C978E]">EduQuestAI · {APP_VERSION}</p>
    </div>
  );
};

// ------------------------------------------------------------------ pages

const kb = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** Clears caches only; saved tests, generated papers, notes, plans and keys stay. */
const StorageCard = () => {
  const [size, setSize] = useState(() => temporaryCacheBytes());
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const clear = async () => {
    setBusy(true);
    try {
      const r = await clearTemporaryCache();
      setDone(r.keys ? `Cleared ${kb(r.bytes)}. Saved tests and notes are untouched.` : 'Nothing to clear. Saved tests and notes are untouched.');
      setSize(temporaryCacheBytes());
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Storage on this device" Icon={HardDrive}>
      <Row label="Clear temporary cache" hint={`Keeps saved tests & notes. Removes only data the app can fetch again (${size ? kb(size) : 'empty'}).`}>
        <button type="button" onClick={clear} disabled={busy} className={btn} data-testid="clear-temp-cache">{busy ? 'Clearing…' : 'Clear'}</button>
      </Row>
      {done && <p role="status" className="mt-1 text-[13px] text-emerald-700">{done}</p>}
    </Card>
  );
};

const ProfilePage = ({ engine, syncStatus, prefs, onChangeExam }: Props) => {
  const { settings } = useStudy();
  const user = syncStatus?.user || null;
  const [name, setName] = useState(settings.displayName || user?.displayName || '');
  const [saved, setSaved] = useState(false);
  useEffect(() => { if (!settings.displayName && user?.displayName) setName(user.displayName); }, [user?.displayName]);
  const saveName = () => {
    const clean = name.trim().slice(0, 40);
    saveSettings({ displayName: clean });
    if (clean && user) engine?.updateDisplayName(clean);
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };
  return (
    <>
      <Card title="Avatar" Icon={UserRound}>
        <div role="radiogroup" aria-label="Avatar" className="grid grid-cols-7 gap-2">
          <button type="button" role="radio" aria-checked={!settings.avatar} aria-label="First letter of my name" onClick={() => saveSettings({ avatar: '' })}
            className={`flex aspect-square items-center justify-center rounded-full border-2 ${!settings.avatar ? 'border-[#C96442]' : 'border-transparent'}`}>
            <Avatar name={settings.displayName || user?.displayName || 'S'} size={36} />
          </button>
          {AVATARS.map(a => (
            <button key={a} type="button" role="radio" aria-checked={settings.avatar === a} aria-label={`Avatar ${a}`} onClick={() => saveSettings({ avatar: a })}
              className={`flex aspect-square items-center justify-center rounded-full border-2 text-[22px] ${settings.avatar === a ? 'border-[#C96442] bg-[#FCF3EE]' : 'border-transparent bg-[#F4F3EE]'}`}>
              {a}
            </button>
          ))}
        </div>
      </Card>
      <Card>
        <Row label="Name" hint="Shown on your profile and score cards">
          <div className="flex w-full gap-2 sm:w-auto">
            <input value={name} onChange={e => setName(e.target.value)} maxLength={40} autoComplete="name" placeholder="Your name"
              className="min-w-0 flex-1 rounded-lg border border-[#E5E2DC] bg-white px-3 py-2 text-[14px] text-[#1F1E1D] sm:w-48" />
            <button type="button" onClick={saveName} className="rounded-lg bg-[#C96442] px-3 py-2 text-[13px] font-bold text-white">{saved ? 'Saved' : 'Save'}</button>
          </div>
        </Row>
        <Row label="Target exam" hint={prefs ? [prefs.examType, prefs.className, prefs.language].filter(Boolean).join(' · ') : 'Not chosen yet'}>
          <button type="button" onClick={onChangeExam} className={btn}>Change</button>
        </Row>
      </Card>
    </>
  );
};

const StudyPage = ({ onOpenTimetable }: Props) => {
  const { settings, due, learning, mastered, patterns, slots } = useStudy();
  const weak = patterns.filter(p => p.active > 0);
  return (
    <>
      <Card title="Revision loop" Icon={BookOpen}>
        <p className="mb-3 text-[13px] text-[#75716A]">Every wrong answer joins your mistake list. Spaced repetition brings it back after 1, 3, 7, 21 days until you get it right 3 times in a row.</p>
        <div className="grid grid-cols-3 gap-2 text-center">
          <Stat value={due.length} label="Due now" tone="text-[#C96442]" />
          <Stat value={learning.length} label="Learning" tone="text-amber-600" />
          <Stat value={mastered.length} label="Mastered" tone="text-emerald-600" />
        </div>
        {weak.length > 0 && <p className="mt-3 text-[13px] text-[#45433F]">Weak spots tracked: {weak.slice(0, 3).map(w => w.concept).join(', ')}{weak.length > 3 ? ` and ${weak.length - 3} more` : ''}.</p>}
      </Card>
      <Card title="Preferences">
        <Row label="Daily revision size" hint="Past mistakes in today's revision set">
          <SelectMenu label="Daily revision size" value={String(settings.revisionSetSize)}
            options={[10, 15, 20, 30].map(n => ({ value: String(n), label: `${n} questions` }))}
            onChange={v => saveSettings({ revisionSetSize: +v })} className={selectCls} />
        </Row>
        <Row label="Snooze length" hint="For timetable alarms">
          <SelectMenu label="Snooze length" value={String(settings.snoozeMinutes)}
            options={[5, 10, 15, 30, 60].map(n => ({ value: String(n), label: `${n} min` }))}
            onChange={v => saveSettings({ snoozeMinutes: +v })} className={selectCls} />
        </Row>
        <Row label="Timetable" hint={slots.length ? `${slots.length} study time${slots.length === 1 ? '' : 's'} set` : 'No study times yet'}>
          <button type="button" onClick={onOpenTimetable} className={btn}>Manage</button>
        </Row>
      </Card>
    </>
  );
};

const Stat = ({ value, label, tone }: { value: number; label: string; tone: string }) => (
  <div className="rounded-xl bg-[#F4F3EE] px-2 py-3">
    <div className={`font-display text-[24px] font-extrabold leading-none ${tone}`}>{value}</div>
    <div className="mt-1 text-[12px] font-semibold text-[#75716A]">{label}</div>
  </div>
);

const BadgesPage = () => {
  const { game } = useStudy();
  return (
    <>
      <ProgressCards game={game} />
      <StreakCard game={game} />
      <BadgesGrid game={game} />
    </>
  );
};

const RemindersPage = () => {
  const { settings } = useStudy();
  const [notify, setNotify] = useState<{ notifications: string; exact: boolean; platform: string } | null>(null);
  const [custom, setCustom] = useState<CustomTone | null>(loadCustomTone);
  const [playing, setPlaying] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => { alarmStatus().then(setNotify).catch(() => {}); }, []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); stopTone(); }, []);

  const preview = async (tone: string) => {
    if (timer.current) clearTimeout(timer.current);
    if (playing === tone) { await stopTone(); setPlaying(null); return; }
    setPlaying(tone);
    await playTone(tone, 5).catch(() => setPlaying(null));
    timer.current = setTimeout(() => setPlaying(null), 5000);
  };
  const choose = (tone: string) => saveSettings({ alarmTone: tone });
  const pick = async (file?: File) => {
    setError(null);
    try {
      const t = await pickCustomTone(file);
      setCustom(t);
      choose('custom');
    } catch (e: any) {
      if (e?.message !== 'canceled') setError(e?.message || 'Could not use that file.');
    }
  };
  const ring = clampRing(settings.ringSeconds);
  const Option = ({ id, name, sub }: { id: string; name: string; sub?: string }) => (
    <div className={`flex items-center gap-2 rounded-xl border px-3 py-2 ${settings.alarmTone === id ? 'border-[#C96442] bg-[#FCF3EE]' : 'border-[#E5E2DC]'}`}>
      <button type="button" role="radio" aria-checked={settings.alarmTone === id} onClick={() => choose(id)} className="flex min-w-0 flex-1 items-center gap-3 py-1 text-left">
        <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${settings.alarmTone === id ? 'border-[#C96442]' : 'border-[#D4D0C8]'}`}>
          {settings.alarmTone === id && <span className="h-2.5 w-2.5 rounded-full bg-[#C96442]" />}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[14px] font-semibold text-[#1F1E1D]">{name}</span>
          {sub && <span className="block truncate text-[12px] text-[#75716A]">{sub}</span>}
        </span>
      </button>
      <button type="button" onClick={() => preview(id)} aria-label={playing === id ? `Stop ${name}` : `Play ${name}`}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#E5E2DC] text-[#C96442] hover:bg-[#F4F3EE]">
        {playing === id ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
      </button>
    </div>
  );
  return (
    <>
      <Card title="Alarm sound" Icon={Music}>
        <div role="radiogroup" aria-label="Alarm sound" className="space-y-2">
          {ALARM_TONES.map(t => <Option key={t.id} id={t.id} name={t.name} />)}
          {custom && <Option id="custom" name={custom.name} sub="From your phone" />}
        </div>
        <input ref={fileRef} type="file" accept="audio/*,.mp3,.wav,.ogg,.m4a,.aac,.flac,.opus" className="hidden"
          onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) pick(f); }} />
        <button type="button" onClick={() => (hasNativeAlarms() ? pick() : fileRef.current?.click())}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#D4D0C8] px-3 py-3 text-[14px] font-bold text-[#45433F] hover:bg-[#F4F3EE]">
          <Upload className="h-4 w-4" />{custom ? 'Choose another audio file' : 'Choose audio from my phone'}
        </button>
        <p className="mt-1.5 text-[12px] text-[#9C978E]">MP3, WAV, OGG, M4A and other audio files.</p>
        {error && <p role="alert" className="mt-2 text-[13px] font-semibold text-red-700">{error}</p>}
      </Card>

      <Card title="How it rings" Icon={Bell}>
        <Row label="Ring length" hint={`The alarm plays for ${ring} seconds, then the reminder stays in your notifications`}>
          <div role="radiogroup" aria-label="Ring length" className="flex gap-1.5">
            {RING_SECONDS.map(s => (
              <button key={s} type="button" role="radio" aria-checked={ring === s} onClick={() => saveSettings({ ringSeconds: s })}
                className={`rounded-lg border px-3 py-2 text-[13px] font-bold ${ring === s ? 'border-[#C96442] bg-[#C96442] text-white' : 'border-[#E5E2DC] text-[#45433F]'}`}>{s}s</button>
            ))}
          </div>
        </Row>
        <Row label="Snooze length">
          <SelectMenu label="Snooze length" value={String(settings.snoozeMinutes)}
            options={[5, 10, 15, 30, 60].map(n => ({ value: String(n), label: `${n} min` }))}
            onChange={v => saveSettings({ snoozeMinutes: +v })} className={selectCls} />
        </Row>
        <Row label="Notifications" hint={notify?.notifications === 'granted' ? 'Allowed' : 'Needed to show the alarm'}>
          {notify?.notifications !== 'granted' && (
            <button type="button" onClick={() => requestNotificationPermission().then(() => alarmStatus().then(setNotify))} className="rounded-lg bg-[#C96442] px-3 py-2 text-[13px] font-bold text-white">Allow</button>
          )}
        </Row>
        {notify?.platform === 'android' && (
          <Row label="Exact alarms" hint={notify.exact ? 'Alarms ring on time' : 'Allow this so alarms ring on time and play the full sound'}>
            {!notify.exact && <button type="button" onClick={() => openExactAlarmSettings()} className={btn}>Allow</button>}
          </Row>
        )}
        <p className="mt-1 text-[12px] text-[#9C978E]">Alarms use your phone's alarm volume, so they ring even when the phone is on silent.</p>
      </Card>
    </>
  );
};

const AppearancePage = ({ onOpenAICore }: Props) => {
  const { settings } = useStudy();
  return (
    <>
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
      <Card title="AI keys" Icon={KeyRound}>
        <Row label="AI Core" hint="Your provider keys and failover order. Kept only on this device.">
          <button type="button" onClick={onOpenAICore} className={btn}>Open</button>
        </Row>
      </Card>
    </>
  );
};
