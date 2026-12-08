/**
 * Ready-made first questions for the mock test. When the syllabus is on
 * screen (from the cache or the quick research), the starter questions of
 * every section are written in the background, one small request at a time,
 * with the fastest model tier. "Start mock test" then opens a paper at once;
 * the rest of the paper is written while the student answers.
 *
 * Kept in localStorage for 12 hours per exam; each set is used once.
 */
import type { Question, SyllabusData, Topic, UserPreferences } from '../types';
import { generateQuestions } from './aiService';
import { planExam } from './examPlan';

const KEY = 'eq_mock_starters_v1';
const TTL_MS = 12 * 3600 * 1000;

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

let running: Promise<void> | null = null;

/** Writes any missing starter questions for this exam's mock test. Safe to call often. */
export function prefetchMockStarters(prefs: UserPreferences, syllabus: SyllabusData, signal?: AbortSignal): Promise<void> {
  if (running) return running;
  running = (async () => {
    const key = mockKey(prefs, syllabus);
    let entry = read();
    if (!entry || entry.key !== key) entry = { key, at: Date.now(), sections: {} };
    const starters = planExam(true, syllabus, '').jobs.filter(j => j.starter);
    const topic = mockTopic(prefs, syllabus);
    for (const job of starters) {
      if (signal?.aborted) return;
      if ((entry.sections[job.section]?.length || 0) >= job.count) continue;
      try {
        const qs = await generateQuestions(topic, prefs, job.count, syllabus, job.section || undefined, { fast: true, timeoutMs: 30000, signal });
        entry.sections[job.section] = qs.slice(0, job.count);
        write(entry);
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
