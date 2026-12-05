import React, { memo, useEffect, useState } from 'react';
import { Globe, Layers, Timer } from 'lucide-react';
import { LANGUAGES } from '../../constants';
import { SelectMenu } from '../ui/SelectMenu';
import type { PaperSection } from './paperLayout';

interface ExamToolbarProps {
  sections: PaperSection[];
  current: string;
  answeredBySection: Record<string, number>;
  loadingBySection: Record<string, boolean>;
  onSection: (name: string) => void;
  language: string;
  onLanguage: (lang: string) => void;
}

/** Section and language pickers under the exam header: no horizontal scrolling at any width. */
export const ExamToolbar = memo(({ sections, current, answeredBySection, loadingBySection, onSection, language, onLanguage }: ExamToolbarProps) => {
  const count = (s: PaperSection) => (loadingBySection[s.name] && !s.questions.length ? 'writing…' : `${answeredBySection[s.name] || 0}/${s.planned}`);
  const field = 'h-10 w-full rounded-lg border border-slate-200 bg-white pl-2.5 text-[13px] font-semibold text-slate-800 focus:border-indigo-500';
  return (
    <div className="shrink-0 border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-3xl min-w-0 gap-2 px-3 py-2">
        {sections.length > 1 && (
          <div className="min-w-0 flex-1">
            <SelectMenu label="Section" value={current} onChange={onSection} className={field}
              icon={<Layers className="h-4 w-4 shrink-0 text-indigo-600" />}
              options={sections.map(s => ({ value: s.name, label: `${s.name} · ${count(s)}` }))}
              display={current ? (
                <span className="flex min-w-0 flex-1 items-baseline gap-1">
                  <span className="min-w-0 truncate">{current}</span>
                  <span className="shrink-0 font-medium text-slate-500">· {count(sections.find(s => s.name === current) || sections[0])}</span>
                </span>
              ) : undefined} />
          </div>
        )}
        <div className={sections.length > 1 ? 'w-[38%] min-w-0 max-w-[11rem] shrink-0' : 'min-w-0 flex-1'}>
          <SelectMenu label="Question language" value={language} onChange={onLanguage} className={field}
            icon={<Globe className="h-4 w-4 shrink-0 text-indigo-600" />} options={LANGUAGES.map(l => ({ value: l, label: l }))} />
        </div>
      </div>
    </div>
  );
});
ExamToolbar.displayName = 'ExamToolbar';

const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

/** Neutral above half time, yellow at half or less, red under 10 seconds. */
export const timerTone = (left: number, limit: number) =>
  left < 10 ? 'bg-rose-100 text-rose-700' : left <= limit / 2 ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700';

/** Per-question countdown beside the difficulty pill; time already spent on a question is kept. */
export const QuestionTimer = memo(({ id, limit, spent }: { id: string; limit: number; spent: React.MutableRefObject<Record<string, number>> }) => {
  const [left, setLeft] = useState(() => Math.max(0, limit - (spent.current[id] || 0)));
  useEffect(() => {
    setLeft(Math.max(0, limit - (spent.current[id] || 0)));
    const t = window.setInterval(() => {
      spent.current[id] = (spent.current[id] || 0) + 1;
      setLeft(Math.max(0, limit - spent.current[id]));
    }, 1000);
    return () => window.clearInterval(t);
  }, [id, limit, spent]);
  return (
    <span role="timer" aria-label="Time for this question" className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[13px] font-semibold tabular-nums transition-colors ${timerTone(left, limit)}`}>
      <Timer className="h-3.5 w-3.5" aria-hidden="true" />{mmss(left)}
    </span>
  );
});
QuestionTimer.displayName = 'QuestionTimer';
