import { SyllabusData } from '../types';

/** Questions per background request: 10 keeps a 200-question paper to about 20 requests (OpenRouter's free tier allows 50 a day). */
export const BATCH_SIZE = 10;
/** Starter questions written for every section before anything else. */
export const STARTER_SIZE = 2;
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
/** Used only when the syllabus gives no question count at all. */
const MOCK_DEFAULT_QUESTIONS = 50;
const MOCK_DEFAULT_SECONDS = 60 * 60;
/** Largest paper written (NEET UG 180, banking mains up to 200). */
const MOCK_MAX = 200;

export interface BatchJob {
  /** Section the questions belong to ('' for a paper without sections). */
  section: string;
  count: number;
  /** One of the first, small batches that make every section usable at once. */
  starter?: boolean;
  /** Several sections written in one request (count is their total; section is the first one's name). */
  split?: { section: string; count: number }[];
}

/** Most sections sharing one starter request: more would keep the last section waiting. */
export const COMBINED_STARTER_SECTIONS = 4;

/**
 * Joins the per-section starters into as few requests as possible. Every
 * request counts against the free daily allowance (50 a day), and with
 * streaming the first question arrives as fast as from a small request.
 */
export const combineStarters = (jobs: BatchJob[]): BatchJob[] => {
  const starters = jobs.filter(j => j.starter && !j.split);
  if (starters.length < 2) return jobs;
  const joined: BatchJob[] = [];
  for (let i = 0; i < starters.length; i += COMBINED_STARTER_SECTIONS) {
    const group = starters.slice(i, i + COMBINED_STARTER_SECTIONS);
    joined.push(group.length === 1 ? group[0] : {
      section: group[0].section,
      count: group.reduce((n, j) => n + j.count, 0),
      starter: true,
      split: group.map(j => ({ section: j.section, count: j.count })),
    });
  }
  return [...joined, ...jobs.filter(j => !j.starter || j.split)];
};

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

const statedTotal = (syllabus?: SyllabusData | null) => {
  const n = parseInt(String(syllabus?.totalQuestions || '').replace(/,/g, '').match(/\d+/)?.[0] || '', 10);
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

/**
 * How many questions, how long, and which batches to ask for. Mock tests follow
 * the official pattern from the syllabus: each section's question count, the
 * stated total for sections without one, and the official duration (up to
 * MOCK_MAX questions, at the same pace). Practice is 10 questions in 15 minutes.
 */
export const planExam = (isMock: boolean, syllabus?: SyllabusData | null, practiceSection = ''): ExamPlan => {
  if (!isMock) return build([{ name: practiceSection, planned: PRACTICE_QUESTIONS }], PRACTICE_SECONDS);

  let durationSeconds = (parseDurationMinutes(syllabus?.duration) ?? MOCK_DEFAULT_SECONDS / 60) * 60;
  const sections = (syllabus?.sections || []).filter(s => s && s.name);

  if (sections.length) {
    const known = sections.reduce((a, s) => a + (Number(s.questionCount) || 0), 0);
    const missing = sections.filter(s => !Number(s.questionCount)).length;
    const total = statedTotal(syllabus) ?? MOCK_DEFAULT_QUESTIONS;
    const fill = missing ? Math.max(1, Math.floor(Math.max(total - known, missing * 5) / missing)) : 0;
    let dist = sections.map(s => ({ name: s.name, planned: Math.max(1, Number(s.questionCount) || fill) }));
    const raw = dist.reduce((a, s) => a + s.planned, 0);
    if (raw > MOCK_MAX) {
      const scale = MOCK_MAX / raw;
      dist = dist.map(s => ({ ...s, planned: Math.max(1, Math.floor(s.planned * scale)) }));
      // Fewer questions than the real paper: keep the same time per question.
      durationSeconds = Math.max(5 * 60, Math.round(durationSeconds * scale));
    }
    return build(dist, durationSeconds);
  }

  let total = statedTotal(syllabus) ?? MOCK_DEFAULT_QUESTIONS;
  if (total > MOCK_MAX) {
    durationSeconds = Math.max(5 * 60, Math.round(durationSeconds * (MOCK_MAX / total)));
    total = MOCK_MAX;
  }
  return build([{ name: '', planned: total }], durationSeconds);
};
