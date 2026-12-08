import React, { memo, useState } from 'react';
import { ArrowLeft, Loader2, Mail, UserRound } from 'lucide-react';
import { BrandMark } from './BrandLogo';
import { AccountPanel, GoogleG } from './study/AccountPanel';
import type { SyncEngine, SyncStatus } from '../services/sync/syncEngine';
import { friendlyError } from '../services/sync/syncEngine';
import { googleSignInAvailable } from '../services/sync/googleSignIn';

export const ONBOARDED_KEY = 'eq_onboarded_v1';

export const isOnboarded = (): boolean => {
  try { return !!localStorage.getItem(ONBOARDED_KEY); } catch { return true; }
};
export const markOnboarded = (how: 'guest' | 'account') => {
  try { localStorage.setItem(ONBOARDED_KEY, how); } catch { /* private mode */ }
};

interface Props {
  engine: SyncEngine | null;
  status: SyncStatus | null;
  onGuest: () => void;
}

/** First screen on a new install: sign in with Google or email, or play as a guest. */
export const WelcomeScreen = memo(({ engine, status, onGuest }: Props) => {
  const [email, setEmail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cloud = !!engine && status?.phase !== 'disabled';

  const google = async () => {
    if (!engine) return;
    setBusy(true);
    setError(null);
    try {
      await engine.signInWithGoogle();
    } catch (err: any) {
      const text = friendlyError(err?.message === 'canceled' ? { code: 'canceled' } : err);
      if (text !== 'Sign-in canceled.') setError(text);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-screen h-dvh w-full flex-col overflow-y-auto bg-[#FAF9F6]">
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col px-5 py-8">
        {email ? (
          <>
            <button type="button" onClick={() => setEmail(false)} className="mb-4 flex items-center gap-1.5 self-start rounded-lg p-1.5 text-[14px] font-bold text-[#5C5A55] hover:bg-[#F4F3EE]">
              <ArrowLeft className="h-5 w-5" />Back
            </button>
            <h1 className="mb-1 font-display text-[26px] font-extrabold text-[#1F1E1D]">Continue with email</h1>
            <p className="mb-4 text-[15px] text-[#75716A]">Create a free account, or sign in to bring back your progress.</p>
            <AccountPanel engine={engine} status={status} emailOnly />
          </>
        ) : (
          <>
            <div className="flex flex-1 flex-col items-center justify-center text-center">
              <BrandMark size={88} title="EduQuestAI" />
              <h1 className="mt-5 font-display text-[32px] font-extrabold tracking-tight text-[#1F1E1D]">EduQuest<span className="text-[#C96442]">AI</span></h1>
              <p className="mt-2 max-w-xs text-[16px] leading-relaxed text-[#5C5A55]">
                AI exam papers for your syllabus, a study timetable with alarms, and revision that brings back your mistakes until you get them right.
              </p>
            </div>
            <div className="space-y-3 pb-4">
              {cloud && googleSignInAvailable() && (
                <button type="button" onClick={google} disabled={busy}
                  className="flex w-full items-center justify-center gap-3 rounded-xl border border-[#D4D0C8] bg-white px-4 py-3.5 text-[16px] font-bold text-[#1F1E1D] shadow-sm hover:bg-[#F4F3EE] disabled:opacity-60">
                  {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <GoogleG />}Continue with Google
                </button>
              )}
              {cloud && (
                <button type="button" onClick={() => setEmail(true)}
                  className="flex w-full items-center justify-center gap-3 rounded-xl bg-[#C96442] px-4 py-3.5 text-[16px] font-bold text-white shadow-sm hover:bg-[#A84F32]">
                  <Mail className="h-5 w-5" />Continue with Email
                </button>
              )}
              <button type="button" onClick={onGuest}
                className="flex w-full items-center justify-center gap-3 rounded-xl border border-[#E5E2DC] px-4 py-3.5 text-[16px] font-bold text-[#45433F] hover:bg-[#F4F3EE]">
                <UserRound className="h-5 w-5" />Play as Guest
              </button>
              {error && <p role="alert" className="text-center text-[14px] font-semibold text-red-700">{error}</p>}
              <p className="text-center text-[13px] leading-relaxed text-[#9C978E]">
                {cloud
                  ? 'As a guest everything stays on this phone. You can sign in later in Settings to back it up.'
                  : 'Cloud sign-in is unavailable right now. Everything is saved on this phone.'}
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
});
