import React, { memo, useState } from 'react';
import { CheckCircle2, Cloud, CloudOff, Loader2, LogOut, RefreshCw } from 'lucide-react';
import type { SyncEngine, SyncStatus } from '../../services/sync/syncEngine';
import { friendlyError } from '../../services/sync/syncEngine';
import { googleSignInAvailable } from '../../services/sync/googleSignIn';

export const GoogleG = () => (
  <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);

const ago = (t: number) => {
  if (!t) return 'never';
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString();
};

interface AccountPanelProps {
  engine: SyncEngine | null;
  status: SyncStatus | null;
  /** Email form only (the welcome screen has its own Google button). */
  emailOnly?: boolean;
}

export const AccountPanel = memo(({ engine, status, emailOnly }: AccountPanelProps) => {
  const [mode, setMode] = useState<'signin' | 'signup'>(emailOnly ? 'signup' : 'signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'error' | 'ok'; text: string } | null>(null);

  if (!engine || !status || status.phase === 'disabled') {
    return (
      <section className="rounded-2xl border border-[#E5E2DC] bg-white p-4 shadow-sm">
        <div className="flex items-center gap-2 text-[15px] font-bold text-[#1F1E1D]"><CloudOff className="h-5 w-5 text-[#9C978E]" />Cloud backup is unavailable</div>
        <p className="mt-1 text-[14px] text-[#75716A]">Everything is saved on this device. Check your connection and reopen the app to sign in.</p>
      </section>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      if (mode === 'signup') await engine.signUp(email, password, name);
      else await engine.signIn(email, password);
      setPassword('');
    } catch (err) {
      setMessage({ tone: 'error', text: friendlyError(err) });
    } finally {
      setBusy(false);
    }
  };

  const google = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await engine.signInWithGoogle();
    } catch (err: any) {
      const text = friendlyError(err?.message === 'canceled' ? { code: 'canceled' } : err);
      if (text !== 'Sign-in canceled.') setMessage({ tone: 'error', text });
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    if (!email.trim()) { setMessage({ tone: 'error', text: 'Type your email first.' }); return; }
    try {
      await engine.resetPassword(email);
      setMessage({ tone: 'ok', text: `Password reset link sent to ${email.trim()}.` });
    } catch (err) {
      setMessage({ tone: 'error', text: friendlyError(err) });
    }
  };

  if (status.user) {
    const syncing = status.phase === 'syncing';
    return (
      <section className="space-y-3 rounded-2xl border border-[#E5E2DC] bg-white p-4 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#F8E4D9] text-[17px] font-black text-[#A84F32]">
            {(status.user.displayName || status.user.email || '?').charAt(0).toUpperCase()}
          </span>
          <div className="min-w-0">
            <div className="truncate text-[15px] font-bold text-[#1F1E1D]">{status.user.displayName || status.user.email}</div>
            <div className="truncate text-[13px] text-[#75716A]">{status.user.email}</div>
          </div>
        </div>

        <div className={`flex items-start gap-2 rounded-xl px-3 py-2.5 text-[14px] ${status.phase === 'error' || status.phase === 'over-budget' ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-900'}`}>
          {syncing ? <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" /> : status.phase === 'error' || status.phase === 'over-budget' ? <CloudOff className="mt-0.5 h-4 w-4 shrink-0" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />}
          <div>
            {syncing ? 'Syncing…'
              : status.phase === 'error' ? status.error
              : status.phase === 'over-budget' ? 'Daily sync limit for this device reached. Changes are kept here and sync tomorrow.'
              : status.pending > 0 ? `${status.pending} change${status.pending === 1 ? '' : 's'} waiting to sync · last sync ${ago(status.lastSyncAt)}`
              : `Backed up · last sync ${ago(status.lastSyncAt)}`}
            {status.libraryError && <div className="mt-1">Syllabuses and practice papers were not backed up: {status.libraryError}</div>}
            {status.restored && (
              <div className="mt-1 font-semibold">
                Restored {status.restored.papers} paper{status.restored.papers === 1 ? '' : 's'}, {Math.max(0, status.restored.mistakes)} mistakes, {Math.max(0, status.restored.slots)} study slots, {status.restored.syllabuses || 0} {status.restored.syllabuses === 1 ? 'syllabus' : 'syllabuses'} and {status.restored.sets || 0} practice and mock papers.
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={syncing} onClick={() => engine.pull().then(() => engine.push(true))} className="flex items-center gap-1.5 rounded-lg border border-[#E5E2DC] px-3 py-2 text-[13px] font-bold text-[#45433F] hover:bg-[#F4F3EE] disabled:opacity-50">
            <RefreshCw className="h-4 w-4" />Sync now
          </button>
          <button type="button" onClick={() => { if (window.confirm('Sign out? Your progress stays on this device and in your cloud backup.')) engine.signOut(); }} className="flex items-center gap-1.5 rounded-lg border border-[#E5E2DC] px-3 py-2 text-[13px] font-bold text-[#45433F] hover:bg-[#F4F3EE]">
            <LogOut className="h-4 w-4" />Sign out
          </button>
        </div>
        <p className="text-[12px] leading-relaxed text-[#9C978E]">
          Backed up: your syllabuses with topic progress (and the text of files you attached to them), mock and practice papers including the sets saved for offline use, exam history, mistakes and revision schedule, timetable, streaks, badges and exam setup. Your AI keys stay only on this device, and are cleared if a different account signs in here.
        </p>
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-[#E5E2DC] bg-white p-4 shadow-sm">
      {!emailOnly && (<>
      <div className="flex items-center gap-2 text-[16px] font-bold text-[#1F1E1D]"><Cloud className="h-5 w-5 text-[#C96442]" />Back up your progress</div>
      <p className="mt-1 text-[14px] text-[#75716A]">
        Free account. If you clear the app's storage or change phones, sign in and your syllabus, papers, history, mistakes, timetable and streak come back.
      </p>
      </>)}

      {!emailOnly && googleSignInAvailable() && (
        <>
          <button type="button" onClick={google} disabled={busy}
            className="mt-4 flex w-full items-center justify-center gap-3 rounded-lg border border-[#D4D0C8] bg-white px-4 py-3 text-[15px] font-bold text-[#1F1E1D] shadow-sm hover:bg-[#F4F3EE] disabled:opacity-60">
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <GoogleG />}Continue with Google
          </button>
          <div className="my-3 flex items-center gap-3 text-[12px] font-bold uppercase tracking-wide text-[#9C978E]">
            <span className="h-px flex-1 bg-[#E5E2DC]" />or use email<span className="h-px flex-1 bg-[#E5E2DC]" />
          </div>
        </>
      )}

      <div className="mt-3 flex gap-1.5" role="tablist">
        {(['signin', 'signup'] as const).map(m => (
          <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setMessage(null); }}
            className={`rounded-full border px-3 py-1.5 text-[13px] font-bold ${mode === m ? 'border-[#1F1E1D] bg-[#1F1E1D] text-white' : 'border-[#E5E2DC] bg-white text-[#5C5A55]'}`}>
            {m === 'signin' ? 'Sign in' : 'Create account'}
          </button>
        ))}
      </div>

      <form onSubmit={submit} className="mt-3 space-y-2.5" autoComplete="on">
        {mode === 'signup' && (
          <input value={name} onChange={e => setName(e.target.value)} name="name" autoComplete="name" placeholder="Your name (optional)" className="w-full rounded-lg border border-[#E5E2DC] bg-white px-3 py-2.5 text-[15px]" />
        )}
        <input type="email" required value={email} onChange={e => setEmail(e.target.value)} name="email" autoComplete="username email" inputMode="email" placeholder="Email" className="w-full rounded-lg border border-[#E5E2DC] bg-white px-3 py-2.5 text-[15px]" />
        <input type="password" required minLength={6} value={password} onChange={e => setPassword(e.target.value)} name="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} placeholder="Password (6+ characters)" className="w-full rounded-lg border border-[#E5E2DC] bg-white px-3 py-2.5 text-[15px]" />
        {message && <p role="alert" className={`text-[13px] font-semibold ${message.tone === 'error' ? 'text-red-700' : 'text-emerald-700'}`}>{message.text}</p>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="submit" disabled={busy} className="flex items-center gap-1.5 rounded-lg bg-[#C96442] px-4 py-2.5 text-[14px] font-bold text-white hover:bg-[#A84F32] disabled:opacity-60">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}{mode === 'signin' ? 'Sign in' : 'Create account'}
          </button>
          {mode === 'signin' && <button type="button" onClick={reset} className="text-[13px] font-bold text-[#C96442]">Forgot password?</button>}
        </div>
      </form>
      <p className="mt-3 text-[12px] text-[#9C978E]">Your AI keys are never uploaded.</p>
    </section>
  );
});
