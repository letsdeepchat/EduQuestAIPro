import React, { memo, useEffect, useState } from 'react';
import { AlertTriangle, ChevronDown, RotateCcw, Settings2, X } from 'lucide-react';
import { classifyError, formatError } from '../../services/aiService';

interface ExamLoadingViewProps {
  title: string;
  onCancel: () => void;
}

const LOADING_STEPS: [number, string][] = [
  [0, 'Writing your first questions…'],
  [12, 'Almost there. Checking answers and explanations…'],
  [30, 'This model is slow today. Trying a faster one if needed…'],
];

/** Shown only until the first few questions are ready, with a skeleton of the paper. */
export const ExamLoadingView = memo(({ title, onCancel }: ExamLoadingViewProps) => {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const id = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(id);
  }, []);
  const message = [...LOADING_STEPS].reverse().find(([at]) => seconds >= at)![1];

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-50" aria-busy="true">
      <header className="shrink-0 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center gap-2 px-3 py-2">
          <button type="button" onClick={onCancel} aria-label="Cancel" className="flex h-10 w-10 items-center justify-center rounded-full text-slate-500 active:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[15px] font-semibold text-slate-900">{title}</h1>
            <p className="text-[12px] text-slate-500" role="status">{message}</p>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-1.5 text-[13px] font-semibold tabular-nums text-slate-500">{seconds}s</span>
        </div>
        <div className="h-0.5 w-full overflow-hidden bg-slate-100">
          <div className="h-full w-1/3 animate-[examLoading_1.2s_ease-in-out_infinite] bg-indigo-500" />
        </div>
      </header>
      <div className="mx-auto w-full max-w-3xl flex-1 space-y-4 px-4 py-5">
        <div className="flex gap-1.5">
          <div className="h-6 w-20 animate-pulse rounded-full bg-slate-200" />
          <div className="h-6 w-14 animate-pulse rounded-full bg-slate-200" />
        </div>
        <div className="space-y-2">
          <div className="h-4 w-full animate-pulse rounded bg-slate-200" />
          <div className="h-4 w-11/12 animate-pulse rounded bg-slate-200" />
          <div className="h-4 w-2/3 animate-pulse rounded bg-slate-200" />
        </div>
        {[0, 1, 2, 3].map(i => (
          <div key={i} className="flex h-[52px] items-center gap-3 rounded-2xl border border-slate-200 bg-white px-3.5">
            <div className="h-7 w-7 animate-pulse rounded-full bg-slate-100" />
            <div className="h-3.5 flex-1 animate-pulse rounded bg-slate-100" style={{ maxWidth: `${70 - i * 10}%` }} />
          </div>
        ))}
      </div>
    </div>
  );
});
ExamLoadingView.displayName = 'ExamLoadingView';

const FRIENDLY: Record<string, { title: string; text: string }> = {
  quota: { title: 'AI limit reached for now', text: 'Every AI model your keys can use has hit its limit. Tap Retry in a minute, or add another key in AI settings.' },
  auth: { title: 'An AI key was not accepted', text: 'Check the key in AI settings, or add a different one.' },
  network: { title: "Couldn't reach the AI service", text: 'Check your internet connection and tap Retry.' },
  unavailable: { title: 'The AI service is busy', text: 'The provider is overloaded right now. Tap Retry in a moment.' },
  other: { title: "Couldn't write the questions", text: 'Tap Retry. If it keeps failing, pick a different model in AI settings.' },
};

interface ExamErrorViewProps {
  error: unknown;
  onRetry: () => void;
  onBack: () => void;
  onOpenSettings?: () => void;
}

/** Plain-language failure screen; the provider's own message is one tap away. */
export const ExamErrorView = memo(({ error, onRetry, onBack, onOpenSettings }: ExamErrorViewProps) => {
  const [showDetails, setShowDetails] = useState(false);
  const kind = classifyError(error);
  const { title, text } = FRIENDLY[kind] || FRIENDLY.other;
  const details = formatError(error);

  return (
    <div className="flex h-full min-h-0 flex-col items-center justify-center overflow-y-auto bg-slate-50 px-5 py-8">
      <div className="w-full max-w-sm text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-600">
          <AlertTriangle className="h-7 w-7" />
        </div>
        <h1 className="mt-4 text-xl font-semibold text-slate-900">{title}</h1>
        <p className="mt-2 text-[14px] leading-relaxed text-slate-600">{text}</p>

        <div className="mt-6 space-y-2.5">
          <button type="button" onClick={onRetry} className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 text-[15px] font-semibold text-white active:bg-indigo-700">
            <RotateCcw className="h-4 w-4" /> Retry
          </button>
          {onOpenSettings && (kind === 'quota' || kind === 'auth' || kind === 'other') && (
            <button type="button" onClick={onOpenSettings} className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white text-[15px] font-semibold text-slate-700 active:bg-slate-50">
              <Settings2 className="h-4 w-4" /> AI settings
            </button>
          )}
          <button type="button" onClick={onBack} className="h-11 w-full rounded-2xl text-[14px] font-semibold text-slate-500 active:bg-slate-100">
            Back to dashboard
          </button>
        </div>

        {details && (
          <div className="mt-6 text-left">
            <button type="button" aria-expanded={showDetails} onClick={() => setShowDetails(s => !s)} className="mx-auto flex items-center gap-1 text-[12px] font-medium text-slate-400">
              Technical details <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showDetails ? 'rotate-180' : ''}`} />
            </button>
            {showDetails && (
              <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-white p-3 text-[11.5px] leading-relaxed text-slate-500 ring-1 ring-slate-200">{details}</pre>
            )}
          </div>
        )}
      </div>
    </div>
  );
});
ExamErrorView.displayName = 'ExamErrorView';
