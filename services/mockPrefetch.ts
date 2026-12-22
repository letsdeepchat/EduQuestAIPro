/**
 * Ready-made first questions for the mock test. When the syllabus is on
 * screen (from the cache or the quick research), the starter questions of
 * every section are written in the background, up to four sections a request,
 * with the fastest model tier. "Start mock test" then opens a paper at once;
 * the rest of the paper is written while the student answers.
 *
 * Kept in localStorage for 48 hours per exam; each set is used once.
 */
import type { Question, SyllabusData, Topic, UserPreferences } from '../types';
import { backgroundAllowed, generateQuestions } from './aiService';
import { combineStarters, planExam, type BatchJob } from './examPlan';

const KEY = 'eq_mock_starters_v1';
const TTL_MS = 48 * 3600 * 1000;

interface Entry { key: string; at: number; sections: Record<string, Question[]> }

export const mockKey = (prefs: Pick<UserPreferences, 'examType' | 'className' | 'language'>, syllabus: SyllabusData) =>
  [prefs.examType, prefs.className, prefs.language, syllabus.title, (syllabus.sections || []).map(s => s.name).join('/')].join('|').toLowerCase();

const read = (): Entry | null => {
  try {
    const e = JSON.parse(localStorage.getItem(KEY) || 'null');
    return e && typeof e.key === 'string' && Date.now() - e.at < TTL_MS ? e : null;
  } catch { return null; }
};
const write = (e: Entry | null) => {
  try { if (e) localStorage.setItem(KEY, JSON.stringify(e)); else localStorage.removeItem(KEY); } catch { /* quota */ }
};

export const mockTopic = (prefs: UserPreferences, syllabus: SyllabusData): Topic => ({
  id: 'full-mock', name: syllabus.title || `${prefs.examType} Mock Test`, description: 'Full exam simulation', section: 'Mock',
});

/** Starter jobs of this exam's mock whose questions aren't ready. */
const missingStarters = (syllabus: SyllabusData, entry: Entry | null): BatchJob[] =>
  planExam(true, syllabus, '').jobs.filter(j => j.starter && (entry?.sections[j.section]?.length || 0) < j.count);

export const mockStartersMissing = (prefs: UserPreferences, syllabus: SyllabusData): boolean => {
  const entry = read();
  return missingStarters(syllabus, entry && entry.key === mockKey(prefs, syllabus) ? entry : null).length > 0;
};

const sectionKey = (s?: string) => (s || '').trim().toLowerCase();

/**
 * One request for a starter job. Returns the questions by section; for a job
 * that covers several sections each question names its own.
 */
export async function writeStarters(topic: Topic, prefs: UserPreferences, syllabus: SyllabusData, job: BatchJob,
  opts: Parameters<typeof generateQuestions>[5] = {}): Promise<Question[]> {
  const parts = job.split;
  const qs = await generateQuestions(topic, prefs, job.count, syllabus, parts ? undefined : job.section || undefined,
    { ...opts, fast: true, ...(parts ? { sections: parts.map(p => ({ name: p.section, count: p.count })) } : {}) });
  return parts ? qs : qs.map(q => ({ ...q, section: job.section }));
}

let running: Promise<void> | null = null;

/** Writes any missing starter questions for this exam's mock test. Safe to call often. */
export function prefetchMockStarters(prefs: UserPreferences, syllabus: SyllabusData, signal?: AbortSignal): Promise<void> {
  if (running) return running;
  running = (async () => {
    const key = mockKey(prefs, syllabus);
    let entry = read();
    if (!entry || entry.key !== key) entry = { key, at: Date.now(), sections: {} };
    const topic = mockTopic(prefs, syllabus);
    for (const job of combineStarters(missingStarters(syllabus, entry))) {
      if (signal?.aborted || !backgroundAllowed(prefs)) return;
      try {
        const qs = await writeStarters(topic, prefs, syllabus, job, { timeoutMs: 45000, signal });
        // Read again: "Start mock test" may have taken some of them meanwhile.
        const now = read();
        const latest: Entry = now && now.key === key ? now : { key, at: Date.now(), sections: {} };
        for (const part of job.split || [{ section: job.section, count: job.count }]) {
          const own = qs.filter(q => sectionKey(q.section) === sectionKey(part.section)).slice(0, part.count);
          if (own.length) latest.sections[part.section] = own;
        }
        write(latest);
      } catch {
        return; // no quota or offline: the exam writes them when it starts
      }
    }
  })().finally(() => { running = null; });
  return running;
}

/** The ready questions for one section of this exam's mock, removed so they're used once. */
export function takeMockStarter(prefs: UserPreferences, syllabus: SyllabusData, section: string, count: number): Question[] | null {
  const entry = read();
  if (!entry || entry.key !== mockKey(prefs, syllabus)) return null;
  const qs = entry.sections[section];
  if (!qs || qs.length < Math.min(count, 1)) return null;
  delete entry.sections[section];
  write(Object.keys(entry.sections).length ? entry : null);
  return qs.slice(0, count);
}

/** How many sections have ready questions (for "Ready to start" hints and tests). */
export function readyMockSections(prefs: UserPreferences, syllabus: SyllabusData): number {
  const entry = read();
  return entry && entry.key === mockKey(prefs, syllabus) ? Object.keys(entry.sections).length : 0;
}
