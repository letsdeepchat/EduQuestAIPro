import React, { memo, useMemo, useState } from 'react';
import { GenerationProgress, creep, useElapsed } from '../GenerationProgress';
import { AlertTriangle, ChevronDown, FileCheck2, RotateCcw, Settings2, X } from 'lucide-react';
import { classifyError, formatError } from '../../services/aiService';

interface ExamLoadingViewProps {
  title: string;
  onCancel: () => void;
  /** Exam name and number of sections, for the progress briefing. */
  examName?: string;
  sectionCount?: number;
  /** Concepts from past mistakes that this paper revises. */
  weakConcepts?: string[];
  mock?: boolean;
}

const LOADING_STEPS: [number, string][] = [
  [0, 'Writing your first questions…'],
  [12, 'Almost there. Checking answers and explanations…'],
  [20, 'The free AI is slow today. Trying other models too…'],
];

/** Shown only until the first few questions are ready: four stages and rotating tips. */
export const ExamLoadingView = memo(({ title, onCancel, examName, sectionCount = 1, weakConcepts = [], mock = true }: ExamLoadingViewProps) => {
  const seconds = useElapsed();
  const message = [...LOADING_STEPS].reverse().find(([at]) => seconds >= at)![1];
  const sections = Math.max(1, sectionCount);
  const exam = examName || 'exam';
  const stages = [
    'Researching official exam pattern',
    sections > 1 ? `Structuring ${sections} balanced sections` : 'Structuring a balanced practice set',
    'Calibrating Easy / Medium / Hard mix',
    'Preparing starter questions',
  ];
  const tips = useMemo(() => [
    sections > 1
      ? `Organizing your paper into ${sections} focused sections based on official ${exam} guidelines…`
      : `Following the official ${exam} pattern for this practice set…`,
    'Balancing question difficulty across Easy, Medium and Hard (about a third each)…',
    'Building 4-option MCQs with step-by-step reasoning and concept explanations…',
    weakConcepts.length
      ? `Adding revision questions on ${weakConcepts.slice(0, 3).join(', ')} from your past mistakes…`
      : 'Reviewing your local practice history to reinforce weak topics…',
    mock && sections > 1
      ? 'Every section gets its first questions right away, so you can switch sections from the start.'
      : 'In practice mode the solution appears as soon as you answer.',
  ], [sections, exam, weakConcepts, mock]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#FAF9F6]" aria-busy="true">
      <header className="shrink-0 border-b border-[#E5E2DC] bg-[#FAF9F6]">
        <div className="mx-auto flex max-w-3xl items-center gap-2 px-3 py-2">
          <button type="button" onClick={onCancel} aria-label="Cancel" className="flex h-10 w-10 items-center justify-center rounded-full text-slate-500 active:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[16px] font-semibold text-slate-900">{title}</h1>
            <p className="text-[13px] text-slate-600">{message}</p>
          </div>
        </div>
      </header>
      <div className="mx-auto w-full max-w-3xl flex-1 overflow-y-auto px-4 py-5">
        <GenerationProgress
          heading={mock ? 'Building your exam paper' : 'Building your practice set'}
          stages={stages}
          active={seconds < 1 ? 1 : seconds < 3 ? 2 : 3}
          tips={tips}
          seconds={seconds}
          progress={0.3 + 0.65 * creep(seconds, 8)}
        />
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
  /** A finished paper on this device that can be taken meanwhile. */
  savedTitle?: string;
  onOpenSaved?: () => void;
}

/** Plain-language failure screen; the provider's own message is one tap away. */
export const ExamErrorView = memo(({ error, onRetry, onBack, onOpenSettings, savedTitle, onOpenSaved }: ExamErrorViewProps) => {
  const [showDetails, setShowDetails] = useState(false);
  const kind = classifyError(error);
  const { title, text } = FRIENDLY[kind] || FRIENDLY.other;
  const details = formatError(error);

  return (
    <div className="flex h-full min-h-0 flex-col items-center justify-center overflow-y-auto bg-[#FAF9F6] px-5 py-8">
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
          {onOpenSaved && (
            <button type="button" onClick={onOpenSaved} data-testid="open-saved-instead" className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2 text-[15px] font-semibold text-slate-700 active:bg-slate-50">
              <FileCheck2 className="h-4 w-4 shrink-0" /> <span className="min-w-0 truncate">Practise a saved paper{savedTitle ? `: ${savedTitle}` : ''}</span>
            </button>
          )}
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
            <button type="button" aria-expanded={showDetails} onClick={() => setShowDetails(s => !s)} className="mx-auto flex items-center gap-1 text-[13px] font-medium text-slate-400">
              Technical details <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showDetails ? 'rotate-180' : ''}`} />
            </button>
            {showDetails && (
              <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-white p-3 text-[13px] leading-relaxed text-slate-500 ring-1 ring-slate-200">{details}</pre>
            )}
          </div>
        )}
      </div>
    </div>
  );
});
ExamErrorView.displayName = 'ExamErrorView';
