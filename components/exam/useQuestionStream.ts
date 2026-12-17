import { startTransition, useCallback, useEffect, useRef, useState } from 'react';
import { Question } from '../../types';
import { BatchJob } from '../../services/examPlan';
import { QuestionStream, SectionProgress, StreamContext, startQuestionStream } from '../../services/questionStream';

export interface QuestionStreamState {
  phase: 'loading' | 'ready' | 'error';
  questions: Question[];
  pending: number;
  failed: number;
  bySection: Record<string, SectionProgress>;
  error?: unknown;
}

/**
 * React side of the question stream. The first batch updates the screen right
 * away; later batches go in as low-priority (transition) updates so answering
 * and switching questions never stutter while new questions arrive.
 * Change `runKey` to start over (Retry).
 */
export function useQuestionStream(
  jobs: BatchJob[],
  generate: (job: BatchJob, ctx: StreamContext) => Promise<Question[]>,
  runKey: number,
  /** Questions already written (a saved paper): shown at once, never asked for again. */
  initial: Question[] = [],
): QuestionStreamState & { retryFailed: () => void; prioritize: (section: string) => void } {
  const [state, setState] = useState<QuestionStreamState>({ phase: 'loading', questions: [], pending: 0, failed: 0, bySection: {} });
  const streamRef = useRef<QuestionStream | null>(null);
  const generateRef = useRef(generate);
  generateRef.current = generate;

  useEffect(() => {
    setState({ phase: initial.length ? 'ready' : 'loading', questions: initial, pending: jobs.reduce((a, j) => a + j.count, 0), failed: 0, bySection: {} });
    const stream = startQuestionStream(
      { jobs, generate: (job, ctx) => generateRef.current(job, ctx), idPrefix: `r${runKey}-${Date.now().toString(36)}`, seed: initial },
      {
        onQuestions: (batch, isFirst) => {
          const apply = () => setState(prev => ({ ...prev, phase: 'ready', questions: [...prev.questions, ...batch] }));
          if (isFirst) apply(); else startTransition(apply);
        },
        onProgress: ({ pending, failed, bySection }) => startTransition(() => setState(prev => ({ ...prev, pending, failed, bySection }))),
        onFatal: error => setState(prev => ({ ...prev, phase: 'error', error, pending: 0 })),
      },
    );
    streamRef.current = stream;
    return () => { stream.cancel(); streamRef.current = null; };
  }, [jobs, runKey, initial]); // eslint-disable-line react-hooks/exhaustive-deps

  const retryFailed = useCallback(() => streamRef.current?.retryFailed(), []);
  const prioritize = useCallback((section: string) => streamRef.current?.prioritize(section), []);
  return { ...state, retryFailed, prioritize };
}
