/**
 * Papers written ahead of time, on the student's own phone and for their own
 * syllabus, so a practice set opens at once instead of waiting for the AI:
 *
 * - the papers behind the timetable alarms due in the next two days;
 * - the first questions of the mock test (services/mockPrefetch);
 * - the next practice set on the chapter practised last.
 *
 * One request at a time, only while no test is running, never while the
 * student waits on something else, and never from the part of the free daily
 * allowance kept for requests the student is waiting for (services/aiBudget).
 * It runs while the app is open; nothing runs with the app closed.
 */
import type { SyllabusData, Topic, TopicProgress, UserPreferences } from '../types';
import { backgroundAllowed, generateQuestions, refreshFreeAllowance } from './aiService';
import { planExam } from './examPlan';
import { foregroundBusy } from './foreground';
import { mockStartersMissing, prefetchMockStarters } from './mockPrefetch';
import { latestPaper, paperKey, preparedPaper, savePaper } from './paperCache';
import { nextOccurrence, type StudySlot } from './study/timetable';
import { focusFor, type WeakConcept } from './weakAreas';

/** Alarms this far ahead get their paper now. */
export const PREPARE_AHEAD_MS = 48 * 60 * 60 * 1000;
/** Alarm papers written in one pass. */
const MAX_ALARM_PAPERS = 3;
/** Fewer usable questions than this isn't worth keeping. */
const MIN_QUESTIONS = 5;
const PREPARE_TIMEOUT_MS = 90000;

/** What a timetable slot practises: its syllabus topic, a whole section, or its own words. */
export function slotTopic(slot: StudySlot, syllabus: SyllabusData): Topic {
  const want = (slot.topicId || slot.topic || '').toLowerCase();
  const sections = syllabus.sections || [];
  const topic = sections.flatMap(s => s.topics || []).find(t => t.id === slot.topicId || t.name.toLowerCase() === want);
  if (topic) return topic;
  const sec = sections.find(s => s.name.toLowerCase() === (slot.section || slot.topic).toLowerCase())
    || sections.find(s => s.name.toLowerCase().includes(want) || want.includes(s.name.toLowerCase()));
  if (sec) return { id: `section-${sec.name}`, name: sec.name, description: `Mixed practice across ${sec.name}`, section: sec.name };
  return { id: `slot-${slot.id}`, name: slot.topic, description: `Scheduled practice: ${slot.topic}`, section: slot.section || slot.topic };
}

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

/** The chapter practised last (the likeliest next one), if it is in this syllabus. */
export function nextPracticeTopic(syllabus: SyllabusData, progress: TopicProgress[]): Topic | undefined {
  const topics = (syllabus.sections || []).flatMap(s => s.topics || []);
  for (const p of [...progress].sort((a, b) => b.lastPracticed - a.lastPracticed)) {
    const topic = topics.find(t => t.id === p.topicId);
    if (topic) return topic;
  }
  return undefined;
}

/** Writes and saves one practice set, unless one is ready or half-done already. True when it was written. */
export async function preparePractice(prefs: UserPreferences, syllabus: SyllabusData, topic: Topic, weak: WeakConcept[], signal?: AbortSignal): Promise<boolean> {
  const key = paperKey(prefs, 'practice', topic.id);
  if (await preparedPaper(key)) return false;
  const saved = await latestPaper(key);
  if (saved?.progress || (saved && !saved.attempts)) return false; // opened but not finished: the student resumes that one
  if (signal?.aborted || !backgroundAllowed(prefs)) return false;
  const plan = planExam(false, syllabus, topic.section || '');
  const written = await generateQuestions(topic, prefs, plan.total, syllabus, undefined, {
    timeoutMs: PREPARE_TIMEOUT_MS, signal, focus: focusFor(weak, topic.section),
    avoid: (saved?.questions || []).map(q => q.text),
  });
  if (signal?.aborted || written.length < MIN_QUESTIONS) return false;
  const now = Date.now();
  const id = `prep-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const section = plan.sections[0].name;
  await savePaper({
    id, key, title: topic.name, mode: 'practice', sections: plan.sections, durationSeconds: plan.durationSeconds,
    questions: written.slice(0, plan.total).map((q, i) => ({ ...q, id: `${id}-${i}`, section })),
    complete: written.length >= plan.total, createdAt: now, updatedAt: now, attempts: 0, prepared: true,
  });
  return true;
}

export interface PrepareInput {
  prefs: UserPreferences;
  syllabus: SyllabusData;
  slots: StudySlot[];
  progress: TopicProgress[];
  weak: WeakConcept[];
  signal: AbortSignal;
}

let running: Promise<void> | null = null;

/** One pass over everything worth preparing. A pass already running is let finish first. */
export async function preparePapers(input: PrepareInput): Promise<void> {
  while (running) await running;
  if (input.signal.aborted) return;
  running = doPrepare(input).catch(err => { console.warn('Papers were not prepared ahead:', err); }).finally(() => { running = null; });
  return running;
}

async function doPrepare({ prefs, syllabus, slots, progress, weak, signal }: PrepareInput): Promise<void> {
  await refreshFreeAllowance(prefs);
  const due = slotsToPrepare(slots, prefs.examType);
  const next = nextPracticeTopic(syllabus, progress);
  const jobs: (() => Promise<unknown>)[] = [
    ...due.map(slot => () => preparePractice(prefs, syllabus, slotTopic(slot, syllabus), weak, signal)),
    async () => { if (mockStartersMissing(prefs, syllabus)) await prefetchMockStarters(prefs, syllabus, signal); },
    ...(next ? [() => preparePractice(prefs, syllabus, next, weak, signal)] : []),
  ];
  for (const job of jobs) {
    // A failed job (offline, models busy) ends the pass: the next one tries again.
    if (signal.aborted || foregroundBusy() || !backgroundAllowed(prefs)) return;
    await job();
  }
}
