import React, { memo, useEffect, useState } from 'react';
import { Brain, ChevronDown, FlaskConical, Globe2, Lightbulb, Sigma } from 'lucide-react';
import { Question } from '../../types';
import { MathText } from './mathText';

type Flavour = 'math' | 'reasoning' | 'science' | 'general';

/** Picks how to present the solution from the question's category and kind. */
export const explanationFlavour = (q: Pick<Question, 'category' | 'kind' | 'section'>): Flavour => {
  const tag = `${q.category || ''} ${q.section || ''}`.toLowerCase();
  if (/math|quant|arith|algebra|geometr|numer|calcul|statist|trigon|mensur/.test(tag) || q.kind === 'numerical') return 'math';
  if (/reason|logic|aptitude|puzzle|verbal ability|analytical|mental ability/.test(tag)) return 'reasoning';
  if (/physic|chem|bio|science|botany|zoology/.test(tag)) return 'science';
  return 'general';
};

const FLAVOUR: Record<Flavour, { title: string; steps: string; icon: typeof Sigma }> = {
  math: { title: 'Solution', steps: 'Working', icon: Sigma },
  reasoning: { title: 'Reasoning', steps: 'Steps', icon: Brain },
  science: { title: 'Explanation', steps: 'Key steps', icon: FlaskConical },
  general: { title: 'Explanation', steps: 'Key points', icon: Globe2 },
};

interface ReasoningExplanationDrawerProps {
  question: Question;
  /** Open on first render (practice after answering, review). */
  defaultOpen?: boolean;
}

/** Collapsible solution, labelled for the subject: working for maths, steps for reasoning. */
export const ReasoningExplanationDrawer = memo(({ question, defaultOpen = true }: ReasoningExplanationDrawerProps) => {
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => { setOpen(defaultOpen); }, [question.id, defaultOpen]);

  const flavour = explanationFlavour(question);
  const { title, steps: stepsTitle, icon: Icon } = FLAVOUR[flavour];
  const letter = String.fromCharCode(65 + question.correctAnswer);
  const panelId = `explain-${question.id}`;

  return (
    <section className="rounded-2xl border border-amber-200 bg-amber-50/70">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(o => !o)}
        className="flex w-full items-center gap-2.5 px-4 py-3 text-left"
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-amber-100 text-amber-700">
          <Icon className="h-4 w-4" />
        </span>
        <span className="flex-1 text-sm font-bold text-amber-950">
          {title}
          <span className="ml-2 font-medium text-amber-800">· Answer {letter}</span>
        </span>
        <ChevronDown className={`h-4 w-4 text-amber-700 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div id={panelId} className="space-y-3 px-4 pb-4 text-[14px] leading-relaxed text-amber-950/90">
          {question.steps && question.steps.length > 0 && (
            <div>
              <p className="mb-1.5 text-[13px] font-bold uppercase tracking-wide text-amber-700">{stepsTitle}</p>
              <ol className="space-y-1.5">
                {question.steps.map((step, i) => (
                  <li key={i} className="flex gap-2.5">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-200/70 text-[13px] font-bold text-amber-900">{i + 1}</span>
                    <MathText text={step} className={`min-w-0 flex-1 ${flavour === 'math' ? 'tabular-nums' : ''}`} />
                  </li>
                ))}
              </ol>
            </div>
          )}
          <div className="flex gap-2.5">
            <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <MathText text={question.explanation} className="min-w-0 flex-1" />
          </div>
        </div>
      )}
    </section>
  );
});
ReasoningExplanationDrawer.displayName = 'ReasoningExplanationDrawer';
