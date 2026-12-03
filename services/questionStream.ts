import { Question } from '../types';
import { AIAbortedError } from './aiService';
import { BatchJob, BATCH_CONCURRENCY, FIRST_BATCH_TIMEOUT_MS, BACKGROUND_BATCH_TIMEOUT_MS } from './examPlan';

/**
 * Writes an exam in small batches, a few at a time, and hands questions to the
 * screen in paper order as soon as they are ready. The first batch decides how
 * fast the student can start; the rest arrive in the background.
 *
 * - Batches run in parallel (BATCH_CONCURRENCY). The first one to finish is
 *   shown at once; after that they are released in paper order and only ever
 *   appended, so nothing moves under the student.
 * - Before anything is on screen a failed batch is not retried in place (the
 *   provider/model failover inside it already tried everything); it is moved to
 *   the end of the queue. If nothing could be written at all, onFatal fires.
 * - Background batches are retried with growing pauses, then reported as failed
 *   so the screen can offer Retry (retryFailed) instead of looping forever.
 * - cancel() stops everything, e.g. when the student leaves the exam.
 */

export interface StreamContext {
  signal: AbortSignal;
  /** Questions already written, so the model doesn't repeat them. */
  avoid: string[];
  timeoutMs: number;
}

export interface StreamProgress {
  /** Questions still queued or being written. */
  pending: number;
  /** Questions that could not be written (offer Retry). */
  failed: number;
}

export interface StreamCallbacks {
  onQuestions: (batch: Question[], isFirst: boolean) => void;
  onProgress?: (p: StreamProgress) => void;
  onFatal: (error: unknown) => void;
}

export interface StreamOptions {
  jobs: BatchJob[];
  generate: (job: BatchJob, ctx: StreamContext) => Promise<Question[]>;
  concurrency?: number;
  firstTimeoutMs?: number;
  backgroundTimeoutMs?: number;
  /** Pauses before background retries; its length sets the retry count. */
  backoffMs?: number[];
  /** Makes question ids unique across runs. */
  idPrefix?: string;
}

export interface QuestionStream {
  retryFailed: () => void;
  cancel: () => void;
}

type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'moved';

// Stem first: several questions can share one comprehension passage.
const stemKey = (q: Question) => `${q.text} ${q.assertion || ''} ${q.passage || ''}`.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 160);

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal.aborted) return reject(new AIAbortedError());
  const t = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve(); }, ms);
  const onAbort = () => { clearTimeout(t); reject(new AIAbortedError()); };
  signal.addEventListener('abort', onAbort, { once: true });
});

const isAbort = (err: unknown, signal: AbortSignal) => signal.aborted || err instanceof AIAbortedError || (err as any)?.name === 'AbortError';

export function startQuestionStream(opts: StreamOptions, cb: StreamCallbacks): QuestionStream {
  const controller = new AbortController();
  const { signal } = controller;
  const concurrency = Math.max(1, opts.concurrency ?? BATCH_CONCURRENCY);
  const backoff = opts.backoffMs ?? [15000, 40000];
  const prefix = opts.idPrefix ?? Date.now().toString(36);

  const jobs: BatchJob[] = opts.jobs.map(j => ({ ...j }));
  const status: JobStatus[] = jobs.map(() => 'queued');
  const results: Question[][] = [];
  const queue: number[] = jobs.map((_, i) => i);
  const seen = new Set<string>();
  const written: string[] = [];
  let released = 0;
  let running = 0;
  let anyReleased = false;
  let lastError: unknown;
  let finished = false;

  const progress = () => {
    let pending = 0;
    let failed = 0;
    jobs.forEach((j, i) => {
      if (status[i] === 'queued' || status[i] === 'running') pending += j.count;
      else if (status[i] === 'failed') failed += j.count;
    });
    cb.onProgress?.({ pending, failed });
  };

  const emitted = new Set<number>();
  const release = () => {
    const fresh: Question[] = [];
    const take = (i: number) => {
      emitted.add(i);
      for (const q of results[i] || []) {
        const key = stemKey(q);
        if (seen.has(key)) continue;
        seen.add(key);
        fresh.push(q);
      }
    };
    // First screen: show whichever batch finished first, don't wait for batch 1.
    if (!anyReleased) {
      const firstDone = status.findIndex(s => s === 'done');
      if (firstDone >= 0) take(firstDone);
    }
    while (released < jobs.length && (status[released] === 'done' || status[released] === 'failed' || status[released] === 'moved')) {
      if (!emitted.has(released)) take(released);
      released++;
    }
    if (fresh.length) {
      const first = !anyReleased;
      anyReleased = true;
      cb.onQuestions(fresh, first);
    }
  };

  const runJob = async (i: number) => {
    const job = jobs[i];
    const background = anyReleased;
    const attempts = background ? 1 + backoff.length : 1;
    const timeoutMs = background ? (opts.backgroundTimeoutMs ?? BACKGROUND_BATCH_TIMEOUT_MS) : (opts.firstTimeoutMs ?? FIRST_BATCH_TIMEOUT_MS);
    for (let attempt = 0; attempt < attempts; attempt++) {
      try {
        const batch = await opts.generate(job, { signal, avoid: written.slice(-40), timeoutMs });
        if (signal.aborted) return;
        results[i] = batch.slice(0, job.count).map((q, k) => ({
          ...q,
          id: `${prefix}-${i}-${k}`,
          section: job.section || q.section,
        }));
        results[i].forEach(q => written.push(q.text));
        status[i] = 'done';
        return;
      } catch (err) {
        if (isAbort(err, signal)) return;
        lastError = err;
        if (attempt < attempts - 1) {
          try { await sleep(backoff[attempt], signal); } catch { return; }
        }
      }
    }
    if (!anyReleased) {
      // Nothing on screen yet: try these questions again at the end instead.
      status[i] = 'moved';
      if (!(job as any).moved) {
        jobs.push({ ...job, moved: true } as BatchJob);
        status.push('queued');
        queue.push(jobs.length - 1);
      }
    } else {
      status[i] = 'failed';
    }
  };

  const pump = () => {
    if (finished || signal.aborted) return;
    // Until the first questions are out, don't start more work after a failure.
    const blocked = !anyReleased && status.some(s => s === 'moved');
    while (running < concurrency && queue.length && !blocked) {
      const i = queue.shift()!;
      status[i] = 'running';
      running++;
      runJob(i).finally(() => {
        running--;
        if (signal.aborted) return;
        release();
        if (!anyReleased && running === 0 && !status.some(s => s === 'done')) {
          finished = true;
          controller.abort();
          cb.onFatal(lastError ?? new Error('No questions could be written.'));
          return;
        }
        progress();
        pump();
      });
    }
  };

  progress();
  pump();

  return {
    retryFailed: () => {
      if (finished || signal.aborted) return;
      jobs.forEach((j, i) => {
        if (status[i] !== 'failed') return;
        status[i] = 'moved';
        jobs.push({ section: j.section, count: j.count });
        status.push('queued');
        queue.push(jobs.length - 1);
      });
      progress();
      pump();
    },
    cancel: () => { finished = true; controller.abort(); },
  };
}
