import { SyllabusData } from '../types';

/** Questions per background AI request. Small batches come back in seconds. */
export const BATCH_SIZE = 5;
/** Starter questions written for every section before anything else. */
export const STARTER_SIZE = 3;
/** Starter requests in flight at once, so every section is ready almost together. */
export const STARTER_CONCURRENCY = 4;
/** Background requests in flight at once: fast, but under free-tier per-minute limits. */
export const BATCH_CONCURRENCY = 2;
/** Time limit for each model while writing starter questions. */
export const FIRST_BATCH_TIMEOUT_MS = 30000;
/** Time limit for each model while writing the rest in the background. */
export const BACKGROUND_BATCH_TIMEOUT_MS = 90000;

const PRACTICE_QUESTIONS = 10;
const PRACTICE_SECONDS = 15 * 60;
const MOCK_DEFAULT_QUESTIONS = 35;
const MOCK_DEFAULT_SECONDS = 60 * 60;
const MOCK_MAX_WITH_SECTIONS = 150;
const MOCK_MAX = 100;

export interface BatchJob {
  /** Section the questions belong to ('' for a paper without sections). */
  section: string;
  count: number;
  /** One of the first, small batches that make every section usable at once. */
  starter?: boolean;
}

export interface PlanSection {
  name: string;
  /** Questions planned for this section; fixes the question numbers. */
  planned: number;
}

export interface ExamPlan {
  total: number;
  durationSeconds: number;
  sections: PlanSection[];
  jobs: BatchJob[];
}

/** "3 hours", "2 hrs 30 min", "180 minutes", "90" → minutes. */
export const parseDurationMinutes = (text?: string): number | undefined => {
  if (!text) return undefined;
  const t = text.toLowerCase();
  const h = t.match(/(\d+(?:\.\d+)?)\s*(?:h\b|hr|hour)/);
  const m = t.match(/(\d+)\s*(?:m\b|min)/);
  let minutes: number | undefined;
  if (h || m) minutes = (h ? parseFloat(h[1]) * 60 : 0) + (m ? parseInt(m[1], 10) : 0);
  else {
    const n = t.match(/\d+(?:\.\d+)?/);
    if (n) minutes = parseFloat(n[0]);
  }
  if (!minutes || !Number.isFinite(minutes)) return undefined;
  return Math.round(Math.min(300, Math.max(5, minutes)));
};

/**
 * Starter batch for every section first (so any section can be opened right
 * away), then the rest of each section in batches of BATCH_SIZE.
 */
export const planJobs = (sections: PlanSection[]): BatchJob[] => {
  const starters = sections.map(s => ({ section: s.name, count: Math.min(STARTER_SIZE, s.planned), starter: true }));
  const rest = sections.flatMap(s => {
    const jobs: BatchJob[] = [];
    for (let left = s.planned - Math.min(STARTER_SIZE, s.planned); left > 0; left -= BATCH_SIZE) {
      jobs.push({ section: s.name, count: Math.min(BATCH_SIZE, left) });
    }
    return jobs;
  });
  return [...starters.filter(j => j.count > 0), ...rest];
};

const build = (sections: PlanSection[], durationSeconds: number): ExamPlan => ({
  total: sections.reduce((a, s) => a + s.planned, 0),
  durationSeconds,
  sections,
  jobs: planJobs(sections),
});

/**
 * How many questions, how long, and which batches to ask for. Mock tests follow
 * the syllabus sections (capped so a paper stays practical); practice is 10
 * questions on one chapter in 15 minutes.
 */
export const planExam = (isMock: boolean, syllabus?: SyllabusData | null, practiceSection = ''): ExamPlan => {
  if (!isMock) return build([{ name: practiceSection, planned: PRACTICE_QUESTIONS }], PRACTICE_SECONDS);

  let durationSeconds = (parseDurationMinutes(syllabus?.duration) ?? MOCK_DEFAULT_SECONDS / 60) * 60;
  const sections = (syllabus?.sections || []).filter(s => s && s.name);

  if (sections.length) {
    let dist = sections.map(s => ({ name: s.name, planned: Math.max(1, Number(s.questionCount) || Math.floor(MOCK_DEFAULT_QUESTIONS / sections.length)) }));
    const raw = dist.reduce((a, s) => a + s.planned, 0);
    if (raw > MOCK_MAX_WITH_SECTIONS) {
      const scale = MOCK_MAX_WITH_SECTIONS / raw;
      dist = dist.map(s => ({ ...s, planned: Math.max(1, Math.floor(s.planned * scale)) }));
      // Fewer questions than the real paper: keep the same time per question.
      durationSeconds = Math.max(5 * 60, Math.round(durationSeconds * scale));
    }
    return build(dist, durationSeconds);
  }

  const stated = parseInt(String(syllabus?.totalQuestions || '').match(/\d+/)?.[0] || '', 10);
  let total = Number.isFinite(stated) && stated > 0 ? stated : MOCK_DEFAULT_QUESTIONS;
  if (total > MOCK_MAX) {
    durationSeconds = Math.max(5 * 60, Math.round(durationSeconds * (MOCK_MAX / total)));
    total = MOCK_MAX;
  }
  return build([{ name: '', planned: total }], durationSeconds);
};
