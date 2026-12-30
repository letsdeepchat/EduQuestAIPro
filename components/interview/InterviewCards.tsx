import React, { forwardRef, memo } from 'react';
import {
  AlertTriangle, ArrowUp, AudioLines, ChevronDown, ChevronLeft, Flag, Headphones, Landmark, Lightbulb, Mic, RotateCcw, Square,
  Volume2, VolumeX,
} from 'lucide-react';
import { CleanedNote, RecorderPanel, type RecorderState } from './RecorderPanel';
import type { InterviewFeedback, InterviewTurn } from '../../services/interview';
import type { VoiceEngineKind, VoicePreference, VoiceState } from '../../services/voiceEngine';

/*
 * Pre-built pieces of the AI Interview screen. The interviewer model sends
 * only data (services/interview.ts); these components decide every layout.
 * Each row wraps or shrinks inside a 320 px phone: no fixed widths, every
 * flex text item can shrink (min-w-0) and long words break.
 */

const ICON = 'h-[22px] w-[22px] shrink-0';

/** Circular "play again" arrow with a play mark: replays the interviewer's audio. */
const ReplayAudioIcon = ({ className = '' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
    <path d="M3 3v5h5" />
    <path d="M10 8.8v6.4l5.2-3.2z" fill="currentColor" strokeWidth={1.4} />
  </svg>
);
const ROUND_BTN = 'flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl transition-colors disabled:opacity-40';

/** Animated bars: moving while the interviewer speaks or the mic listens. */
export const WaveBars = memo(({ active, className = '' }: { active: boolean; className?: string }) => (
  <span className={`flex h-5 items-center gap-[3px] ${className}`} aria-hidden="true">
    {[0.55, 0.9, 0.65, 1, 0.5].map((h, i) => (
      <span
        key={i}
        className={`w-[3px] rounded-full bg-current ${active ? 'wave-bar' : ''}`}
        style={{ height: `${Math.round(h * 100)}%`, animationDelay: `${i * 0.12}s`, opacity: active ? 1 : 0.6 }}
      />
    ))}
  </span>
));

interface InterviewHeaderProps {
  examType?: string;
  language?: string;
  voiceState: VoiceState;
  listening: boolean;
  muted: boolean;
  canReplay: boolean;
  onBack: () => void;
  onWave: () => void;
  onToggleMute: () => void;
}

export const waveLabel = (voiceState: VoiceState, listening: boolean, canReplay: boolean) => {
  if (listening) return 'Stop recording';
  if (voiceState === 'speaking' || voiceState === 'loading') return 'Pause the interviewer';
  if (voiceState === 'paused') return 'Resume the interviewer';
  return canReplay ? 'Replay the question' : 'Interviewer voice';
};

export const InterviewHeader = memo(({ examType, language, voiceState, listening, muted, canReplay, onBack, onWave, onToggleMute }: InterviewHeaderProps) => {
  const active = listening || voiceState === 'speaking' || voiceState === 'loading';
  return (
    <header className="flex min-w-0 shrink-0 items-center gap-2 bg-indigo-600 px-3 py-3 text-white sm:px-5">
      <button type="button" onClick={onBack} aria-label="Leave the interview" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full active:bg-white/15">
        <ChevronLeft className="h-6 w-6" />
      </button>
      <div className="min-w-0 flex-1">
        <h2 className="font-display text-[18px] font-extrabold leading-tight tracking-tight">AI Interview Practice</h2>
        <p className="break-words text-[13px] font-semibold uppercase tracking-wider text-white/75">{examType}{language ? ` · ${language}` : ''}</p>
      </div>
      <button
        type="button"
        onClick={onWave}
        aria-label={waveLabel(voiceState, listening, canReplay)}
        aria-pressed={voiceState === 'paused'}
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${active ? 'bg-white text-indigo-700' : 'bg-white/15 text-white active:bg-white/25'}`}
      >
        {active || voiceState === 'paused' ? <WaveBars active={active} /> : <AudioLines className="h-5 w-5" />}
      </button>
      <button
        type="button"
        onClick={onToggleMute}
        aria-label={muted ? 'Unmute the interviewer' : 'Mute the interviewer'}
        aria-pressed={muted}
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${muted ? 'bg-rose-500/90 text-white' : 'bg-white/15 text-white active:bg-white/25'}`}
      >
        {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
      </button>
    </header>
  );
});

interface InterviewStatusProps {
  voiceState: VoiceState;
  engine: VoiceEngineKind;
  listening: boolean;
  thinking: boolean;
  muted: boolean;
  handsFree: boolean;
  deviceVoice: string;
}

/** One line under the header: who has the turn and which voice is in use. */
export const InterviewStatus = memo(({ voiceState, engine, listening, thinking, muted, handsFree, deviceVoice }: InterviewStatusProps) => {
  const voice = engine === 'natural' ? 'Natural voice' : deviceVoice ? `Device voice · ${deviceVoice}` : 'Device voice';
  const text = listening ? 'Recording… speak freely, then tap Stop'
    : thinking ? 'The board is considering your answer…'
    : voiceState === 'loading' ? 'Preparing the natural voice…'
    : voiceState === 'speaking' ? `Chairperson speaking · ${voice}`
    : voiceState === 'paused' ? 'Paused · tap the waveform to resume'
    : muted ? 'Voice muted · read the question below'
    : handsFree ? 'Hands-free · recording starts after each question'
    : 'Your turn · type or tap the mic to record';
  return (
    <div role="status" aria-live="polite" className="flex min-w-0 shrink-0 items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2 text-[13px] font-medium text-slate-600">
      <span className={`h-2 w-2 shrink-0 rounded-full ${listening ? 'animate-pulse bg-rose-500' : voiceState === 'speaking' ? 'bg-emerald-500' : thinking || voiceState === 'loading' ? 'animate-pulse bg-amber-500' : 'bg-slate-300'}`} />
      <span className="min-w-0 break-words">{text}</span>
    </div>
  );
});

interface InterviewIntroProps {
  examType?: string;
  starting: boolean;
  voicePref: VoicePreference;
  onVoicePref: (p: VoicePreference) => void;
  naturalPossible: boolean;
  onBegin: () => void;
}

/** Slim title bar of the start screen: the exam's name takes one line, however long it is. */
export const InterviewLobbyHeader = memo(({ examType, language, onBack }: { examType?: string; language?: string; onBack: () => void }) => (
  <header className="flex min-w-0 shrink-0 items-center gap-1 bg-indigo-600 py-1 pl-1 pr-4 text-white">
    <button type="button" onClick={onBack} aria-label="Leave the interview" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full active:bg-white/15">
      <ChevronLeft className="h-6 w-6" />
    </button>
    <div className="min-w-0 flex-1">
      <h2 className="truncate font-display text-[17px] font-extrabold leading-tight tracking-tight">AI Interview Practice</h2>
      <p className="truncate text-[13px] font-medium text-white/80">{[examType, language].filter(Boolean).join(' · ')}</p>
    </div>
  </header>
));

/**
 * Start screen. The details scroll in the space that is left; the voice
 * choice and Begin keep their full size at the bottom, always in view.
 */
export const InterviewIntro = memo(({ examType, starting, voicePref, onVoicePref, naturalPossible, onBegin }: InterviewIntroProps) => (
  <div className="flex min-h-0 flex-1 flex-col bg-[#FAF9F6]">
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4">
      <div className="mx-auto w-full max-w-md space-y-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-indigo-600"><Landmark className="h-6 w-6" /></span>
          <div className="min-w-0">
            <h3 className="font-display text-[18px] font-extrabold leading-tight text-slate-900">Ready for your interview?</h3>
            <p className="text-[14px] leading-snug text-slate-600">One question at a time. Type or speak your answer.</p>
          </div>
        </div>
        <details className="rounded-2xl border border-slate-200 bg-white">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 text-[14px] font-semibold text-slate-700 [&::-webkit-details-marker]:hidden">
            Interview details <ChevronDown className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
          </summary>
          <div className="max-h-40 space-y-2 overflow-y-auto border-t border-slate-100 px-4 py-3 text-[14px] leading-[1.5] text-slate-600">
            {examType && <p className="break-words"><span className="font-semibold text-slate-900">Board: </span>{examType}</p>}
            <p>Each answer is scored for accuracy, structure and relevance. Turn your volume up to hear the questions.</p>
          </div>
        </details>
      </div>
    </div>
    <div className="shrink-0 border-t border-slate-200 bg-white px-4 py-3" data-testid="interview-actions">
      {/* On a phone held sideways the button sits beside the choices, so both stay in view. */}
      <div className="mx-auto grid w-full max-w-md gap-3 [@media(max-height:500px)]:max-w-none [@media(max-height:500px)]:grid-cols-2 [@media(max-height:500px)]:items-end">
        <div className="min-w-0">
          <p className="mb-1.5 text-[13px] font-bold text-slate-700">Interviewer voice</p>
          <div role="radiogroup" aria-label="Interviewer voice" className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-3">
            {([
              ['natural', 'Natural', naturalPossible ? 'Gemini voice' : 'Needs Gemini key'],
              ['device', 'Device', "Phone's voice"],
            ] as [VoicePreference, string, string][]).map(([value, label, note]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={voicePref === value}
                onClick={() => onVoicePref(value)}
                className={`flex min-h-14 min-w-0 flex-col justify-center rounded-2xl border-2 px-3 py-1.5 text-left ${voicePref === value ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200 bg-white'}`}
              >
                <span className="block text-[15px] font-bold leading-tight text-slate-900">{label}</span>
                <span className="block text-[13px] leading-tight text-slate-500">{note}</span>
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          onClick={onBegin}
          disabled={starting}
          className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-6 text-[17px] font-bold text-white shadow-lg active:bg-indigo-700 disabled:opacity-70"
        >
          <Mic className="h-5 w-5 shrink-0" aria-hidden="true" />{starting ? 'Starting…' : 'Begin interview'}
        </button>
      </div>
    </div>
  </div>
));

const scoreTone = (score: number) =>
  score >= 75 ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : score >= 50 ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-rose-50 text-rose-700 border-rose-200';

/** The board's assessment of the candidate's last answer. */
export const FeedbackCard = memo(({ feedback }: { feedback: InterviewFeedback }) => (
  <section aria-label="Board's assessment" className="min-w-0 space-y-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
      <span className="text-[13px] font-bold uppercase tracking-wider text-slate-500">Board's assessment</span>
      <span className={`whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[13px] font-bold ${scoreTone(feedback.score)}`}>{feedback.score}/100</span>
    </div>
    {feedback.summary && <p className="text-[14px] leading-[1.55] text-slate-700">{feedback.summary}</p>}
    {feedback.strengths.length > 0 && (
      <div className="min-w-0">
        <p className="text-[13px] font-bold text-emerald-700">Strengths</p>
        <ul className="mt-1 space-y-1">{feedback.strengths.map((s, i) => <li key={i} className="flex gap-2 text-[13.5px] leading-[1.5] text-slate-700"><span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" /><span className="min-w-0">{s}</span></li>)}</ul>
      </div>
    )}
    {feedback.improve.length > 0 && (
      <div className="min-w-0">
        <p className="text-[13px] font-bold text-amber-800">Improve</p>
        <ul className="mt-1 space-y-1">{feedback.improve.map((s, i) => <li key={i} className="flex gap-2 text-[13.5px] leading-[1.5] text-slate-700"><span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" /><span className="min-w-0">{s}</span></li>)}</ul>
      </div>
    )}
  </section>
));

interface BoardMessageProps {
  turn: InterviewTurn;
  speaking: boolean;
  onReplay?: () => void;
}

/** One Chairperson turn: optional assessment, remark, mentor tip and the question. */
export const BoardMessage = memo(({ turn, speaking, onReplay }: BoardMessageProps) => (
  <div className="min-w-0 space-y-2.5">
    {turn.feedback && <FeedbackCard feedback={turn.feedback} />}
    <article className="min-w-0 max-w-full rounded-2xl rounded-tl-md border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white"><Landmark className="h-4 w-4" /></span>
        <span className="text-[13px] font-bold text-slate-900">Chairperson</span>
        {turn.topic && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[13px] font-semibold text-slate-600">{turn.topic}</span>}
        {speaking && <WaveBars active className="ml-auto text-indigo-600" />}
      </div>
      {turn.remark && <p className="whitespace-pre-wrap text-[15px] leading-[1.55] text-slate-700">{turn.remark}</p>}
      {turn.guidance && (
        <div className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3">
          <p className="flex items-center gap-1.5 text-[13px] font-bold uppercase tracking-wide text-amber-800"><Lightbulb className="h-4 w-4" /> Mentor tip</p>
          <p className="mt-1 whitespace-pre-wrap text-[14px] leading-[1.55] text-amber-950">{turn.guidance}</p>
        </div>
      )}
      {turn.question && <p className={`whitespace-pre-wrap text-[15.5px] font-semibold leading-[1.55] text-slate-900 ${turn.remark || turn.guidance ? 'mt-2.5' : ''}`}>{turn.question}</p>}
      {onReplay && (
        <button type="button" onClick={onReplay} className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 text-[13px] font-semibold text-slate-700 active:bg-slate-200">
          <RotateCcw className="h-3.5 w-3.5" /> Listen again
        </button>
      )}
    </article>
  </div>
));

export const CandidateMessage = memo(({ text, help }: { text: string; help?: boolean }) => (
  <div className="flex min-w-0 justify-end">
    <div className="min-w-0 max-w-[88%] rounded-2xl rounded-tr-md bg-indigo-600 px-4 py-3 text-white shadow-sm">
      <p className="mb-1 text-[13px] font-bold uppercase tracking-wider text-white/75">{help ? 'You · asked for a hint' : 'You'}</p>
      <p className="whitespace-pre-wrap break-words text-[15px] leading-[1.55]">{text}</p>
    </div>
  </div>
));

export const ThinkingBubble = memo(() => (
  <div className="flex items-center gap-1.5 self-start rounded-2xl rounded-tl-md border border-slate-200 bg-white px-4 py-3" aria-label="The board is thinking">
    {[0, 1, 2].map(i => <span key={i} className="h-2 w-2 animate-bounce rounded-full bg-indigo-400" style={{ animationDelay: `${i * 0.15}s` }} />)}
  </div>
));

export const InterviewError = memo(({ text, onRetry }: { text: string; onRetry?: () => void }) => (
  <div role="alert" className="min-w-0 rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-[13.5px] leading-[1.5] text-rose-800">
    <p className="flex items-center gap-1.5 font-bold"><AlertTriangle className="h-4 w-4 shrink-0" /> The board could not reply</p>
    <p className="mt-1 break-words">{text}</p>
    {onRetry && <button type="button" onClick={onRetry} className="mt-2 rounded-full bg-white px-3 py-1.5 text-[13px] font-bold text-rose-700 shadow-sm">Try again</button>}
  </div>
));

/** Shown instead of the answer box once the board has closed the interview. */
export const InterviewOver = memo(({ average, answered, onAgain, onLeave }: { average: number | null; answered: number; onAgain: () => void; onLeave: () => void }) => (
  <div role="status" className="min-w-0 shrink-0 space-y-3 border-t border-slate-200 bg-white px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:px-5">
    <p className="text-center text-[14px] font-semibold text-slate-700">Interview finished{average !== null ? ` · average ${average}/100 over ${answered} answer${answered === 1 ? '' : 's'}` : ''}</p>
    <div className="grid grid-cols-2 gap-2">
      <button type="button" onClick={onAgain} className="h-12 rounded-2xl border border-slate-200 text-[15px] font-semibold text-slate-700 active:bg-slate-50">New interview</button>
      <button type="button" onClick={onLeave} className="h-12 rounded-2xl bg-indigo-600 text-[15px] font-semibold text-white active:bg-indigo-700">Done</button>
    </div>
  </div>
));

interface InterviewComposerProps {
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  onMic: () => void;
  onReplay: () => void;
  onHint: () => void;
  onFinish: () => void;
  onHandsFree: () => void;
  recorder: RecorderState;
  getLevel: () => number;
  recordingStartedAt: number;
  onDiscard: () => void;
  /** Set after a voice answer was tidied: which service did it, and whether the exact words are shown. */
  cleaned?: { via: string; original: boolean; onToggle: () => void } | null;
  busy: boolean;
  started: boolean;
  canReplay: boolean;
  handsFree: boolean;
  micAvailable: boolean;
  answered: number;
  average: number | null;
}

export const InterviewComposer = memo(forwardRef<HTMLTextAreaElement, InterviewComposerProps>(({
  value, onChange, onSend, onMic, onReplay, onHint, onFinish, onHandsFree, recorder, getLevel, recordingStartedAt, onDiscard, cleaned, busy, started, canReplay, handsFree, micAvailable, answered, average,
}, ref) => {
  const listening = recorder === 'recording';
  const canSend = started && !busy && recorder === 'idle' && value.trim().length > 0;
  const chip = 'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-semibold disabled:opacity-40';
  return (
    <div className="min-w-0 shrink-0 space-y-2.5 border-t border-slate-200 bg-white px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2.5 sm:px-5">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <button type="button" onClick={onHandsFree} disabled={!started || !micAvailable} aria-pressed={handsFree} className={`${chip} ${handsFree ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-slate-200 bg-white text-slate-600'}`}>
          <Headphones className="h-4 w-4" /> Hands-free
        </button>
        <button type="button" onClick={onHint} disabled={!started || busy} className={`${chip} border-amber-200 bg-amber-50 text-amber-800`}>
          <Lightbulb className="h-4 w-4" /> Get a hint
        </button>
        <button type="button" onClick={onFinish} disabled={!started || busy || answered === 0} className={`${chip} border-slate-200 bg-white text-slate-600`}>
          <Flag className="h-4 w-4" /> Finish
        </button>
        {average !== null && <span className="ml-auto whitespace-nowrap text-[13px] font-semibold text-slate-500">Avg {average}/100 · {answered} answered</span>}
      </div>
      <RecorderPanel state={recorder} getLevel={getLevel} startedAt={recordingStartedAt} onDiscard={onDiscard} />
      {cleaned && recorder === 'idle' && value && <CleanedNote via={cleaned.via} original={cleaned.original} onToggle={cleaned.onToggle} />}
      <div className="flex min-w-0 items-end gap-2">
        <button
          type="button"
          onClick={onMic}
          disabled={!started || !micAvailable || recorder === 'transcribing'}
          aria-label={listening ? 'Stop recording' : 'Record your answer'}
          aria-pressed={listening}
          title={micAvailable ? undefined : 'Recording is not available on this device'}
          className={`relative ${ROUND_BTN} ${listening ? 'bg-rose-500 text-white' : 'bg-slate-100 text-indigo-700 active:bg-slate-200'}`}
        >
          {listening && <span className="absolute inset-0 animate-ping rounded-2xl bg-rose-400/50" aria-hidden="true" />}
          {listening ? <Square className="relative h-[20px] w-[20px] fill-current" /> : <Mic className={ICON} strokeWidth={2.2} />}
        </button>
        <button
          type="button"
          onClick={onReplay}
          disabled={!canReplay}
          aria-label="Replay the question"
          className={`${ROUND_BTN} bg-slate-100 text-slate-800 active:bg-slate-200`}
        >
          <ReplayAudioIcon className={ICON} />
        </button>
        <label className="min-w-0 flex-1">
          <span className="sr-only">Your answer</span>
          <textarea
            ref={ref}
            rows={1}
            value={value}
            disabled={!started || recorder === 'transcribing'}
            onChange={e => onChange(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) {
                e.preventDefault();
                if (canSend) onSend();
              }
            }}
            placeholder={!started ? 'Begin the interview first' : listening ? 'Recording…' : 'Type or record your response…'}
            className="block h-11 max-h-36 min-h-11 w-full min-w-0 resize-none placeholder:overflow-hidden placeholder:text-ellipsis placeholder:whitespace-nowrap rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-[11px] text-[15px] leading-[1.4] text-slate-900 outline-none placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white"
          />
        </label>
        <button
          type="button"
          onClick={onSend}
          disabled={!canSend}
          aria-label="Send response"
          className={`${ROUND_BTN} bg-indigo-600 text-white shadow-sm active:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:opacity-100`}
        >
          <ArrowUp className={ICON} strokeWidth={2.4} />
        </button>
      </div>
    </div>
  );
}));
