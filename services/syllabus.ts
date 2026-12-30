import { SyllabusData, Topic, UserPreferences } from '../types';
import { loadCustomContext, saveCustomContext } from './customContext';
import { hashId, markDirty } from './study/store';
import type { SyllabusBackup } from './sync/types';

/**
 * Syllabus data helpers: the AI's JSON is cleaned into a fixed shape before it
 * reaches the pre-built syllabus view, and finished research is cached on the
 * device so reopening the same exam is instant.
 */

const text = (v: unknown): string => {
  if (v == null) return '';
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return v.map(text).filter(Boolean).join('; ');
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (typeof o.summary === 'string') return o.summary.trim();
    if (typeof o.text === 'string') return o.text.trim();
    return Object.values(o).map(text).filter(Boolean).join('; ');
  }
  return '';
};

const isEmoji = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.trim().length <= 8 && !/[a-z0-9:/.]/i.test(v);

const count = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : parseInt(String(v ?? '').match(/\d+/)?.[0] || '', 10);
  return Number.isFinite(n) && n > 0 ? Math.min(500, Math.round(n)) : undefined;
};

const marks = (v: unknown): number | undefined => {
  const s = String(v ?? '').trim();
  const frac = s.match(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/);
  const n = frac ? Number(frac[1]) / Number(frac[2]) : parseFloat(s.replace(/[^\d.]/g, ''));
  return Number.isFinite(n) ? Math.round(Math.abs(n) * 100) / 100 : undefined;
};

const marking = (raw: any): SyllabusData['marking'] => {
  const correct = marks(raw?.marksPerCorrect);
  if (!correct || correct > 20) return undefined;
  const wrong = marks(raw?.marksPerWrong) ?? 0;
  return { correct, wrong: wrong <= correct ? wrong : 0 };
};

/** Turns whatever the model returned into a SyllabusData the view can render as is. */
export const normalizeSyllabus = (raw: any): SyllabusData => {
  const usedIds = new Set<string>();
  const sections = (Array.isArray(raw?.sections) ? raw.sections : [])
    .filter((s: any) => s && text(s.name))
    .map((s: any, si: number) => {
      const name = text(s.name);
      const topics: Topic[] = (Array.isArray(s.topics) ? s.topics : [])
        .filter((t: any) => t && text(t.name))
        .map((t: any, ti: number) => {
          let id = text(t.id) || `s${si + 1}-t${ti + 1}`;
          if (usedIds.has(id)) id = `${id}-${si + 1}-${ti + 1}`;
          usedIds.add(id);
          return { id, name: text(t.name), description: text(t.description), section: name };
        });
      return { name, icon: isEmoji(s.icon) ? s.icon.trim() : '📘', description: text(s.description), questionCount: count(s.questionCount), topics };
    });
  if (!sections.length) throw new Error('The AI reply had no syllabus sections.');
  const sources = (Array.isArray(raw?.sources) ? raw.sources : [])
    .filter((x: any) => x && typeof x.uri === 'string' && /^https?:\/\//.test(x.uri))
    .map((x: any) => ({ title: text(x.title) || new URL(x.uri).hostname, uri: x.uri as string }));
  return {
    title: text(raw?.title) || 'Exam syllabus',
    examInfo: text(raw?.examInfo),
    studyPlan: text(raw?.studyPlan) || undefined,
    totalMarks: text(raw?.totalMarks) || undefined,
    totalQuestions: text(raw?.totalQuestions) || undefined,
    duration: text(raw?.duration) || undefined,
    negativeMarking: text(raw?.negativeMarking) || undefined,
    marking: marking(raw),
    cutoff: text(raw?.cutoff) || undefined,
    examPattern: text(raw?.examPattern) || undefined,
    rankAnalysis: text(raw?.rankAnalysis) || undefined,
    hasInterview: !!raw?.hasInterview,
    sections,
    sources: sources.filter((x: { uri: string }, i: number, all: { uri: string }[]) => all.findIndex(y => y.uri === x.uri) === i).slice(0, 12),
    ...(raw?.detailed ? { detailed: true } : {}),
  };
};

/**
 * Adds the detailed research to the quick syllabus the student is already
 * using. Sections and topic ids stay as they are, so progress and open tests
 * are not disturbed; official figures replace the quick estimates.
 */
export const mergeSyllabusDetails = (quick: SyllabusData, full: SyllabusData): SyllabusData => {
  const byName = new Map(full.sections.map(s => [s.name.trim().toLowerCase(), s]));
  const pick = <K extends keyof SyllabusData>(k: K) => (full[k] || quick[k]) as SyllabusData[K];
  return {
    ...quick,
    title: pick('title'),
    examInfo: pick('examInfo') || '',
    studyPlan: pick('studyPlan'),
    totalMarks: pick('totalMarks'),
    totalQuestions: pick('totalQuestions'),
    duration: pick('duration'),
    negativeMarking: pick('negativeMarking'),
    marking: full.marking || quick.marking,
    cutoff: pick('cutoff'),
    examPattern: pick('examPattern'),
    rankAnalysis: pick('rankAnalysis'),
    hasInterview: !!(quick.hasInterview || full.hasInterview),
    sources: full.sources?.length ? full.sources : quick.sources,
    sections: quick.sections.map(s => {
      const f = byName.get(s.name.trim().toLowerCase());
      return f ? { ...s, questionCount: f.questionCount ?? s.questionCount, description: f.description || s.description } : s;
    }),
    detailed: true,
  };
};

// --- Cache ----------------------------------------------------------------------

const CACHE_KEY = 'edu_quest_syllabus_cache';
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** One per course (services/study/store MAX_COURSES). */
const CACHE_MAX = 30;

interface CacheEntry { at: number; data: SyllabusData }

const shortHash = (text: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
};

/** Marks a syllabus built from the student's own files. */
const FROM_FILES = '|ctx:';

/** Same exam, class, state, subject and language (and the same attached material, if any). */
export const syllabusCacheKey = (p: Pick<UserPreferences, 'examType' | 'className' | 'state' | 'subject' | 'language' | 'customContext'>) =>
  [p.examType, p.className, p.state, p.subject, p.language].map(v => String(v || '').trim().toLowerCase()).join('|')
  + (p.customContext ? `${FROM_FILES}${shortHash(p.customContext)}` : '');

const readCache = (): Record<string, CacheEntry> => {
  try {
    const parsed = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

/**
 * A syllabus researched for the same exam in the last 7 days, if any. With
 * allowStale an older one is returned too (stale: true): it opens at once
 * while a new one is researched in the background.
 */
export const getCachedSyllabus = (prefs: UserPreferences, opts: { allowStale?: boolean } = {}): { data: SyllabusData; at: number; stale: boolean } | null => {
  const entry = readCache()[syllabusCacheKey(prefs)];
  if (!entry || !entry.data) return null;
  const stale = Date.now() - entry.at > CACHE_TTL_MS;
  if (stale && !opts.allowStale) return null;
  try {
    return { data: normalizeSyllabus(entry.data), at: entry.at, stale };
  } catch {
    return null;
  }
};

/** Forgets the syllabuses built from attached files (a different account signed in). */
export const dropSyllabusesFromFiles = () => {
  try {
    const all = readCache();
    const keep = Object.entries(all).filter(([k]) => !k.includes(FROM_FILES));
    if (keep.length < Object.keys(all).length) localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(keep)));
  } catch { /* storage unavailable */ }
};

export const cacheSyllabus = (prefs: UserPreferences, data: SyllabusData) => {
  try {
    const all = readCache();
    const cacheKey = syllabusCacheKey(prefs);
    all[cacheKey] = { at: Date.now(), data };
    const keep = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, CACHE_MAX);
    localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(keep)));
    markDirty(`y:${hashId(cacheKey)}`); // backed up with the next sync
  } catch { /* storage full or unavailable: research again next time */ }
};

// --- Backup ---------------------------------------------------------------------

/** Every syllabus on this device, as the backup keeps it. */
export const syllabusBackups = (): SyllabusBackup[] => Object.entries(readCache())
  .filter(([, e]) => e && e.data)
  .map(([key, e]) => {
    const [, hash] = key.split(FROM_FILES);
    const text = hash ? loadCustomContext(key.split('|')[0]) : '';
    return { id: hashId(key), key, at: e.at || 0, data: e.data, ...(text && shortHash(text) === hash ? { context: text } : {}) };
  });

/** Puts a syllabus from the backup on this device, unless a newer one is here. False when it can't be used. */
export const restoreSyllabus = (raw: unknown): boolean => {
  const s = raw as Partial<SyllabusBackup> | null;
  if (!s || typeof s.key !== 'string' || !s.data) return false;
  try {
    const data = normalizeSyllabus(s.data); // throws on a shape it can't read
    const at = Number(s.at) || 0;
    const all = readCache();
    if (all[s.key] && all[s.key].at >= at) return false;
    all[s.key] = { at, data };
    const keep = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, CACHE_MAX);
    localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(keep)));
    // Built from the student's files: it is found again only with their text.
    const exam = s.key.split('|')[0];
    if (typeof s.context === 'string' && s.context && !loadCustomContext(exam)) saveCustomContext(exam, s.context);
    return true;
  } catch {
    return false;
  }
};
