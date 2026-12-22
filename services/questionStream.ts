import { Question } from '../types';
import { AIAbortedError } from './aiService';
import { BatchJob, BATCH_CONCURRENCY, STARTER_CONCURRENCY, FIRST_BATCH_TIMEOUT_MS, BACKGROUND_BATCH_TIMEOUT_MS } from './examPlan';
import { foregroundBusy, whenForegroundIdle } from './foreground';

/**
 * Writes an exam in small batches and hands each batch to the screen the
 * moment it is ready.
 *
 * - Starter batches (a few questions for every section) run first and in
 *   parallel (STARTER_CONCURRENCY), so every section can be opened at once.
 *   The rest run BATCH_CONCURRENCY at a time, favouring the section the
 *   student is in (prioritize).
 * - Questions carry their section; the screen places them by section, so a
 *   batch can arrive in any order without moving anything already shown.
 * - One request can cover several sections (job.split); each question then
 *   names its own. Where the model can stream, questions reach the screen one
 *   by one while the batch is still being written.
 * - A batch that comes back short (invalid or repeated questions) is topped up
 *   once with a small extra request.
 * - Before anything is on screen a failed batch is not retried in place (the
 *   provider/model failover inside it already tried everything); it goes back
 *   to the front of the queue. If nothing can be written at all, onFatal fires.
 * - Background batches are retried with growing pauses, then reported as failed
 *   so the screen can offer Retry (retryFailed) instead of looping forever.
 * - Foreground work comes first: while a translation the student asked for
 *   runs (services/foreground), no new background batch starts; the queue
 *   resumes as soon as it finishes. Starter batches are never held.
 * - cancel() stops everything, e.g. when the student leaves the exam.
 */

export interface StreamContext {
  signal: AbortSignal;
  /** Questions already written, so the model doesn't repeat them. */
  avoid: string[];
  timeoutMs: number;
  /** Hand over a question while the rest of the batch is still being written. */
  onQuestion: (q: Question) => void;
}

export interface SectionProgress { pending: number; failed: number }

export interface StreamProgress {
  /** Questions still queued or being written. */
  pending: number;
  /** Questions that could not be written (offer Retry). */
  failed: number;
  bySection: Record<string, SectionProgress>;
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
  starterConcurrency?: number;
  firstTimeoutMs?: number;
  backgroundTimeoutMs?: number;
  /** Pauses before background retries; its length sets the retry count. */
  backoffMs?: number[];
  /** Makes question ids unique across runs. */
  idPrefix?: string;
  /** Questions already on screen (a saved paper being completed): never repeated. */
  seed?: Question[];
}

export interface QuestionStream {
  retryFailed: () => void;
  /** Write this section's remaining questions next. */
  prioritize: (section: string) => void;
  cancel: () => void;
}

const sameName = (a?: string, b?: string) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase();

/** Longest first attempt that is repeated on its own when nothing is on screen yet. */
const REQUEUE_WITHIN_MS = 20000;

type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'moved';
interface Job extends BatchJob { topUp?: boolean; requeued?: boolean }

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
  const starterConcurrency = Math.max(concurrency, opts.starterConcurrency ?? STARTER_CONCURRENCY);
  const backoff = opts.backoffMs ?? [15000, 40000];
  const prefix = opts.idPrefix ?? Date.now().toString(36);

  const jobs: Job[] = opts.jobs.map(j => ({ ...j }));
  const status: JobStatus[] = jobs.map(() => 'queued');
  const queue: number[] = jobs.map((_, i) => i);
  const seen = new Set<string>();
  const written: string[] = [];
  let running = 0;
  let emittedAny = (opts.seed?.length ?? 0) > 0;
  (opts.seed || []).forEach(q => { seen.add(stemKey(q)); written.push(q.text); });
  let lastError: unknown;
  let finished = false;
  let preferred: string | null = null;
  let resume: (() => void) | null = null;

  const add = (job: Job, front = false) => {
    jobs.push(job);
    status.push('queued');
    if (front) queue.unshift(jobs.length - 1); else queue.push(jobs.length - 1);
  };

  /** Questions of each running job already on screen, by section. */
  const placed: Record<number, Record<string, number>> = {};
  const partsOf = (j: BatchJob) => j.split || [{ section: j.section, count: j.count }];

  const progress = () => {
    const bySection: Record<string, SectionProgress> = {};
    let pending = 0;
    let failed = 0;
    jobs.forEach((j, i) => {
      const waiting = status[i] === 'queued' || status[i] === 'running';
      for (const part of partsOf(j)) {
        const s = (bySection[part.section] ??= { pending: 0, failed: 0 });
        const left = part.count - (placed[i]?.[part.section] || 0);
        if (left <= 0) continue;
        if (waiting) { pending += left; s.pending += left; }
        else if (status[i] === 'failed') { failed += left; s.failed += left; }
      }
    });
    cb.onProgress?.({ pending, failed, bySection });
  };

  /** Puts new questions on screen, each in its section, up to the number planned there. */
  const place = (i: number, batch: Question[]) => {
    const job = jobs[i];
    const parts = partsOf(job);
    const counts = (placed[i] ??= {});
    const roomIn = (p: { section: string; count: number }) => (counts[p.section] || 0) < p.count;
    const fresh: Question[] = [];
    batch.forEach(q => {
      const key = stemKey(q);
      if (seen.has(key)) return;
      // The section the model named; if it named none of ours, the first with room.
      const named = parts.length > 1 ? parts.find(p => sameName(p.section, q.section)) : parts[0];
      const part = named ? (roomIn(named) ? named : undefined) : parts.find(roomIn);
      if (!part) return;
      seen.add(key);
      written.push(q.text);
      const k = Object.values(counts).reduce((a, n) => a + n, 0);
      counts[part.section] = (counts[part.section] || 0) + 1;
      fresh.push({ ...q, id: `${prefix}-${i}-${k}`, section: part.section });
    });
    if (!fresh.length) return;
    const first = !emittedAny;
    emittedAny = true;
    cb.onQuestions(fresh, first);
    if (first) queueMicrotask(pump); // the rest of the paper can start now
  };

  const emit = (i: number, batch: Question[]) => {
    const job = jobs[i];
    place(i, batch);
    // Short batch: ask once more for the missing questions of each section.
    if (job.topUp) return;
    for (const part of partsOf(job)) {
      const left = part.count - (placed[i]?.[part.section] || 0);
      if (left > 0) add({ section: part.section, count: left, topUp: true, starter: job.starter });
    }
  };

  const runJob = async (i: number) => {
    const job = jobs[i];
    const background = emittedAny;
    const startedAt = Date.now();
    const attempts = background ? 1 + backoff.length : 1;
    const timeoutMs = job.starter || !background ? (opts.firstTimeoutMs ?? FIRST_BATCH_TIMEOUT_MS) : (opts.backgroundTimeoutMs ?? BACKGROUND_BATCH_TIMEOUT_MS);
    for (let attempt = 0; attempt < attempts; attempt++) {
      try {
        const batch = await opts.generate(job, { signal, avoid: written.slice(-40), timeoutMs, onQuestion: q => { if (!signal.aborted && status[i] === 'running') { place(i, [q]); progress(); } } });
        if (signal.aborted) return;
        status[i] = 'done';
        emit(i, batch);
        return;
      } catch (err) {
        if (isAbort(err, signal)) return;
        lastError = err;
        if (attempt < attempts - 1) {
          try { await sleep(backoff[attempt], signal); } catch { return; }
        }
      }
    }
    // A quick failure is worth one more try; after a long wait the student gets Retry instead of a second one.
    if (!emittedAny && !job.requeued && Date.now() - startedAt < REQUEUE_WITHIN_MS) {
      // Nothing on screen yet: try these questions once more, first in line.
      status[i] = 'moved';
      add({ ...job, requeued: true }, true);
    } else {
      status[i] = 'failed';
    }
  };

  const nextIndex = (): number | undefined => {
    if (!queue.length) return undefined;
    // Starters always go first; after that, the section the student is in.
    // Starters always go first (the section the student is in leads them); after that,
    // the rest of the section the student is in, then the others top-down.
    let pick = preferred !== null ? queue.findIndex(i => jobs[i].starter && partsOf(jobs[i]).some(p => p.section === preferred)) : -1;
    if (pick < 0) pick = queue.findIndex(i => jobs[i].starter);
    if (pick < 0 && preferred !== null) pick = queue.findIndex(i => jobs[i].section === preferred);
    if (pick < 0) pick = 0;
    return queue.splice(pick, 1)[0];
  };

  const pump = () => {
    if (finished || signal.aborted) return;
    // Until the first questions are out, don't start more work after a failure.
    if (!emittedAny && status.includes('moved') && running > 0) return;
    while (queue.length) {
      const peekStarter = queue.some(i => jobs[i].starter);
      if (running >= (peekStarter ? starterConcurrency : concurrency)) break;
      // Nothing on screen yet: the first questions get the model and the allowance to themselves.
      if (!emittedAny && !peekStarter && running > 0) break;
      // The student is waiting on a translation: hold background batches until it's done.
      if (emittedAny && !peekStarter && foregroundBusy()) {
        if (!resume) resume = whenForegroundIdle(() => { resume = null; pump(); });
        break;
      }
      const i = nextIndex()!;
      status[i] = 'running';
      running++;
      runJob(i).finally(() => {
        running--;
        if (signal.aborted) return;
        // Nothing written and the second try failed too (or nothing left to try): give up.
        if (!emittedAny && running === 0 && !status.includes('done') && (!queue.length || status.includes('failed'))) {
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
        for (const part of partsOf(j)) {
          const left = part.count - (placed[i]?.[part.section] || 0);
          if (left > 0) add({ section: part.section, count: left, topUp: j.topUp });
        }
      });
      progress();
      pump();
    },
    prioritize: (section: string) => { preferred = section; },
    cancel: () => { finished = true; controller.abort(); resume?.(); resume = null; },
  };
}
