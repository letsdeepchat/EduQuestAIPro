/**
 * Papers written ahead of time, on the student's own phone and for their own
 * syllabus, so a practice set opens at once, offline too:
 *
 * - the papers behind the timetable alarms due in the next two days;
 * - a rolling buffer of five practice sets for the next topics in syllabus
 *   order that aren't completed (services/study/progression); a set that is
 *   opened is replaced by a new one;
 * - the first questions of the mock test (services/mockPrefetch);
 * - the next practice set on the chapter practised last.
 *
 * One request at a time, never while the student waits on something else, and
 * never from the part of the free daily allowance kept for requests the
 * student is waiting for (services/aiBudget). With no connection, no quota or
 * busy models it stops without a message and tries again later: at once when
 * the phone is back online, otherwise after a growing wait. It runs while the
 * app is open; nothing runs with the app closed.
 */
import type { SyllabusData, Topic, TopicProgress, UserPreferences } from '../types';
import { backoffDelay, sleep } from '../lib/async';
import { backgroundAllowed, generateQuestions, refreshFreeAllowance } from './aiService';
import { planExam } from './examPlan';
import { foregroundBusy, whenForegroundIdle } from './foreground';
import { mockStartersMissing, prefetchMockStarters } from './mockPrefetch';
import { paperKey, papersOfTopic, practicePapers, savePaper, type CachedPaper } from './paperCache';
import { nextOccurrence, type StudySlot } from './study/timetable';
import { COMPLETED_AT, practiceOrder, progressOf, slotQueue, syllabusTopics } from './study/progression';
import { focusFor, type WeakConcept } from './weakAreas';

/** Practice sets always kept ready. */
export const BUFFER_SETS = 5;
/** Alarms this far ahead get their paper now. */
export const PREPARE_AHEAD_MS = 48 * 60 * 60 * 1000;
/** Alarm papers written in one pass. */
const MAX_ALARM_PAPERS = 3;
/** Fewer usable questions than this isn't worth keeping. */
const MIN_QUESTIONS = 5;
const PREPARE_TIMEOUT_MS = 90000;

const sameExam = (a?: string, b?: string) => !a || !b || a.trim().toLowerCase() === b.trim().toLowerCase();

/** The practice slots due soon, nearest first. */
export function slotsToPrepare(slots: StudySlot[], examType: string, now = Date.now()): StudySlot[] {
  return slots
    .filter(s => s.enabled && !s.deleted && s.mode === 'practice' && sameExam(s.examType, examType))
    .map(slot => ({ slot, at: nextOccurrence(slot, now) }))
    .filter((x): x is { slot: StudySlot; at: number } => x.at !== null && x.at - now <= PREPARE_AHEAD_MS)
    .sort((a, b) => a.at - b.at)
    .slice(0, MAX_ALARM_PAPERS)
    .map(x => x.slot);
}

/** The chapter practised last, if it is in this syllabus and not completed. */
export function nextPracticeTopic(syllabus: SyllabusData, progress: TopicProgress[], examType?: string): Topic | undefined {
  let best: { topic: Topic; at: number } | undefined;
  for (const topic of syllabusTopics(syllabus)) {
    const p = progressOf(topic, progress, examType);
    if (p && p.masteryLevel < COMPLETED_AT && (!best || p.lastPracticed > best.at)) best = { topic, at: p.lastPracticed };
  }
  return best?.topic;
}

/** A set that opens without any request: every question it plans is there. */
const isWhole = (p: CachedPaper) => p.questions.length >= p.sections.reduce((n, s) => n + s.planned, 0);

/** A set the AI cut short becomes a shorter set, so it still opens offline. */
const wholeAsIs = (p: CachedPaper): CachedPaper => {
  const planned = p.sections.reduce((n, s) => n + s.planned, 0) || p.questions.length;
  return {
    ...p, complete: true, updatedAt: Date.now(),
    sections: [{ name: p.sections[0]?.name || '', planned: p.questions.length }],
    durationSeconds: Math.max(60, Math.round(p.durationSeconds * p.questions.length / planned)),
  };
};

const waiting = (p: CachedPaper | null) => !!p && (!!p.progress || !p.attempts);

/**
 * Writes and saves one practice set. Not when one is ready already (`more`
 * asks for another), nor when the student left one half-way. True when written.
 */
export async function preparePractice(prefs: UserPreferences, syllabus: SyllabusData, topic: Topic, weak: WeakConcept[], signal?: AbortSignal, more = false): Promise<boolean> {
  const { saved, ready } = papersOfTopic(await practicePapers(prefs), topic);
  if (!more && (ready.length || waiting(saved))) return false;
  if (signal?.aborted || !backgroundAllowed(prefs)) return false;
  const plan = planExam(false, syllabus, topic.section || '');
  const avoid = [...ready, ...(saved ? [saved] : [])].flatMap(p => p.questions).map(q => q.text);
  const opts = { timeoutMs: PREPARE_TIMEOUT_MS, signal, focus: focusFor(weak, topic.section) };
  let written = await generateQuestions(topic, prefs, plan.total, syllabus, undefined, { ...opts, avoid });
  if (written.length < plan.total && !signal?.aborted && backgroundAllowed(prefs)) {
    // Once more for what is missing; a shorter set is still a good one.
    const rest = await generateQuestions(topic, prefs, plan.total - written.length, syllabus, undefined, { ...opts, avoid: [...avoid, ...written.map(q => q.text)] }).catch(() => []);
    const have = new Set(written.map(q => q.text));
    written = [...written, ...rest.filter(q => !have.has(q.text))];
  }
  if (written.length < MIN_QUESTIONS) return false;
  const now = Date.now();
  const id = `prep-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const section = plan.sections[0].name;
  const questions = written.slice(0, plan.total).map((q, i) => ({ ...q, id: `${id}-${i}`, section }));
  const paper: CachedPaper = {
    id, key: paperKey(prefs, 'practice', topic.id), title: topic.name, mode: 'practice', sections: plan.sections, durationSeconds: plan.durationSeconds,
    questions, complete: true, createdAt: now, updatedAt: now, attempts: 0, prepared: true,
  };
  // Saved even if the pass was stopped meanwhile: the request is already paid for.
  await savePaper(isWhole(paper) ? paper : wholeAsIs(paper));
  return true;
}

/** How many of the next topics' sets are on the phone, ready to open offline. */
export async function readySets(prefs: UserPreferences, syllabus: SyllabusData, progress: TopicProgress[]): Promise<number> {
  const papers = await practicePapers(prefs);
  return practiceOrder(syllabus, progress, prefs.examType)
    .reduce((n, t) => n + papersOfTopic(papers, t).ready.filter(isWhole).length, 0);
}

/**
 * What a practice alarm (or "Start practice") opens: the first topic of the
 * queue, with its half-done or ready paper. If that topic has none on the
 * phone, the next topic that does; only with no paper at all is one written
 * on the spot.
 */
export async function pickSession(prefs: UserPreferences, queue: Topic[], progress: TopicProgress[]): Promise<{ topic: Topic; paper: CachedPaper | null }> {
  const papers = await practicePapers(prefs);
  const isOpen = (t: Topic) => (progressOf(t, progress, prefs.examType)?.masteryLevel || 0) < COMPLETED_AT;
  const usable = queue.some(isOpen) ? queue.filter(isOpen) : queue;
  for (const topic of usable) {
    const { saved, ready } = papersOfTopic(papers, topic);
    if (saved && waiting(saved) && (saved.progress || isWhole(saved))) return { topic, paper: saved };
    if (ready.length) return { topic, paper: ready.find(isWhole) || ready[0] };
  }
  return { topic: usable[0], paper: null };
}

export interface PrepareInput {
  prefs: UserPreferences;
  syllabus: SyllabusData;
  slots: StudySlot[];
  progress: TopicProgress[];
  weak: WeakConcept[];
  signal: AbortSignal;
  /** Pause between two requests, so a pass stays under the providers' per-minute limits. */
  gapMs?: number;
}

/** 'full': everything is ready. 'paused': offline, no quota, models busy, or the student is waiting on something. */
export type PrepareResult = 'full' | 'paused';

let running: Promise<PrepareResult> | null = null;

/** One pass over everything worth preparing. A pass already running is let finish first. */
export async function preparePapers(input: PrepareInput): Promise<PrepareResult> {
  while (running) await running;
  if (input.signal.aborted) return 'paused';
  running = doPrepare(input)
    .catch((err): PrepareResult => { console.warn('Papers were not prepared ahead:', err); return 'paused'; })
    .finally(() => { running = null; });
  return running;
}

async function doPrepare({ prefs, syllabus, slots, progress, weak, signal, gapMs = 4000 }: PrepareInput): Promise<PrepareResult> {
  const stopped = () => signal.aborted || foregroundBusy() || !backgroundAllowed(prefs);
  await refreshFreeAllowance(prefs);
  /** Writes a set for the topic, with a pause before the next request. False: this pass is over. */
  const write = async (topic: Topic, more = false): Promise<boolean> => {
    if (stopped()) return false;
    if (!await preparePractice(prefs, syllabus, topic, weak, signal, more)) return false;
    await sleep(gapMs, signal);
    return true;
  };

  // Sets an older version left short of questions become whole ones.
  for (const p of (await practicePapers(prefs)).filter(x => x.prepared && !isWhole(x) && x.questions.length >= MIN_QUESTIONS)) await savePaper(wholeAsIs(p));

  // The papers behind the next alarms.
  for (const slot of slotsToPrepare(slots, prefs.examType)) {
    const topic = slotQueue(slot, syllabus, progress, prefs.examType)[0];
    const own = papersOfTopic(await practicePapers(prefs), topic);
    if (!own.ready.length && !waiting(own.saved) && !await write(topic)) return 'paused';
  }

  // The rolling buffer: a set for each of the next topics in turn...
  const order = practiceOrder(syllabus, progress, prefs.examType);
  let ready = 0;
  for (const topic of order) {
    if (ready >= BUFFER_SETS) break;
    const own = papersOfTopic(await practicePapers(prefs), topic);
    if (!own.ready.length) {
      if (waiting(own.saved)) continue; // the student resumes that one
      if (!await write(topic)) return 'paused';
    }
    ready += Math.max(1, own.ready.length);
  }
  // ...and with fewer than five topics, further sets for them.
  for (let i = 0; ready < BUFFER_SETS && order.length; i++, ready++) {
    if (!await write(order[i % order.length], true)) return 'paused';
  }

  if (mockStartersMissing(prefs, syllabus)) {
    if (stopped()) return 'paused';
    await prefetchMockStarters(prefs, syllabus, signal);
    if (mockStartersMissing(prefs, syllabus)) return 'paused';
  }
  const last = nextPracticeTopic(syllabus, progress, prefs.examType);
  if (last) {
    const own = papersOfTopic(await practicePapers(prefs), last);
    if (!own.ready.length && !waiting(own.saved) && !await write(last)) return 'paused';
  }
  return 'full';
}

/** First wait after a pass that could not finish; doubles each time, with jitter. */
export const RETRY_BASE_MS = 60_000;
export const RETRY_CAP_MS = 30 * 60_000;

/**
 * Keeps the papers ready for as long as the app is open: a pass now, again
 * whenever `kick` says something changed (a set was opened, a topic
 * completed), when the phone comes back online, and after a growing wait if
 * the last pass could not finish. Never reports an error to the student.
 */
export function keepPapersReady(input: () => Omit<PrepareInput, 'signal'> | null, onPass?: (r: PrepareResult) => void): { kick: () => void; stop: () => void } {
  const ctrl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let offIdle = () => {};
  let busy = false;
  let again = false;
  let failures = 0;
  const later = (ms: number) => {
    if (timer) clearTimeout(timer);
    timer = ctrl.signal.aborted ? null : setTimeout(() => { timer = null; void pass(); }, ms);
  };
  const pass = async (): Promise<void> => {
    if (ctrl.signal.aborted) return;
    if (busy) { again = true; return; }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return; // 'online' starts the next pass
    const now = input();
    if (!now) return;
    busy = true;
    const result = await preparePapers({ ...now, signal: ctrl.signal });
    busy = false;
    if (ctrl.signal.aborted) return;
    onPass?.(result);
    if (again) { again = false; later(0); return; }
    if (result === 'full') { failures = 0; return; }
    if (foregroundBusy()) { offIdle(); offIdle = whenForegroundIdle(() => later(2000)); return; }
    later(backoffDelay(failures++, RETRY_BASE_MS, RETRY_CAP_MS));
  };
  const online = () => { failures = 0; later(2000); };
  if (typeof window !== 'undefined') window.addEventListener('online', online);
  return {
    kick: () => { if (busy) again = true; else later(1500); },
    stop: () => {
      ctrl.abort();
      if (timer) clearTimeout(timer);
      offIdle();
      if (typeof window !== 'undefined') window.removeEventListener('online', online);
    },
  };
}
