import { chunk, createLimiter } from '../lib/async';
import type { Question, UserPreferences } from '../types';
import { chatComplete, extractJSON } from './aiService';
import { inForeground } from './foreground';

/**
 * Translates exam questions on demand, a batch per request, and keeps every
 * translation on the device: switching back and forth, or reopening the same
 * question, never asks the model again. Each request is foreground work: the
 * rest of the paper waits while the student waits for a translation.
 */

type Fields = Pick<Question, 'text' | 'options' | 'explanation' | 'passage' | 'assertion' | 'reason' | 'steps'>;

const STORE = 'edu_quest_translations';
const MAX_ENTRIES = 800;
export const TRANSLATE_BATCH = 8;
/** Translation requests running at once (well under half of a free plan's per-minute limit). */
export const TRANSLATE_CONCURRENCY = 2;
const translateGate = createLimiter(TRANSLATE_CONCURRENCY);

const hash = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
const keyOf = (q: Question, lang: string) => `${lang}:${hash(`${q.text}\u0001${q.options.join('\u0001')}\u0001${q.passage || ''}`)}`;

let memory: Record<string, { at: number; v: Fields }> | null = null;
const cache = () => {
  if (!memory) { try { memory = JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch { memory = {}; } }
  return memory!;
};
const persist = () => {
  const all = cache();
  const keys = Object.keys(all);
  if (keys.length > MAX_ENTRIES) keys.sort((a, b) => all[a].at - all[b].at).slice(0, keys.length - MAX_ENTRIES).forEach(k => delete all[k]);
  try { localStorage.setItem(STORE, JSON.stringify(all)); } catch { /* storage full: keep in memory */ }
};

/** The question in `lang`, or null if it hasn't been translated yet. */
export const translated = (q: Question, lang: string): Question | null => {
  const hit = cache()[keyOf(q, lang)];
  return hit ? { ...q, ...hit.v } : null;
};

const inflight = new Map<string, Promise<void>>();
export const isTranslating = (q: Question, lang: string) => inflight.has(keyOf(q, lang));

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

const prompt = (lang: string, qs: Question[]) => `Translate these exam questions into ${lang}, as an examiner writing the ${lang} paper would.
Keep numbers, formulas, symbols, units, names and the order of options exactly as they are. Do not solve or change them.
Return ONLY JSON: {"items": [{"i": index, "text": "", "options": ["", "", "", ""], "explanation": "", "passage": "", "assertion": "", "reason": "", "steps": [""]}]}
Leave out fields that are empty in the input.
${JSON.stringify(qs.map((q, i) => ({ i, text: q.text, options: q.options, explanation: q.explanation, passage: q.passage, assertion: q.assertion, reason: q.reason, steps: q.steps })))}`;

async function translateBatch(prefs: UserPreferences, qs: Question[], lang: string) {
  const reply = await chatComplete(prefs, 'You translate exam papers. Reply with JSON only.', [{ role: 'user', text: prompt(lang, qs) }], { json: true, fast: true, timeoutMs: 45000 });
  const items: any[] = extractJSON(reply, {})?.items || [];
  const all = cache();
  items.forEach(it => {
    const q = qs[Number(it?.i)];
    const options = Array.isArray(it?.options) ? it.options.map(str) : [];
    if (!q || !str(it.text) || options.length !== q.options.length || options.some((o: unknown) => !o)) return;
    all[keyOf(q, lang)] = {
      at: Date.now(),
      v: {
        text: it.text.trim(), options, explanation: str(it.explanation) || q.explanation,
        passage: q.passage && str(it.passage), assertion: q.assertion && str(it.assertion), reason: q.reason && str(it.reason),
        steps: q.steps && Array.isArray(it.steps) ? it.steps.map(str).filter(Boolean) : q.steps,
      },
    };
  });
  persist();
  if (!qs.some(q => all[keyOf(q, lang)])) throw new Error('The translation came back empty.');
}

/** Translates the questions that aren't cached or already being translated, a batch per request. */
export async function translateQuestions(prefs: UserPreferences, questions: Question[], lang: string): Promise<void> {
  const todo = questions.filter(q => !translated(q, lang) && !inflight.has(keyOf(q, lang)));
  // Bounded: at most TRANSLATE_CONCURRENCY requests at once, never one per batch all together.
  const jobs = chunk(todo, TRANSLATE_BATCH).map(batch => {
    const job = translateGate.run(() => inForeground(() => translateBatch(prefs, batch, lang)))
      .finally(() => batch.forEach(q => inflight.delete(keyOf(q, lang))));
    batch.forEach(q => inflight.set(keyOf(q, lang), job));
    return job;
  });
  const waits = questions.map(q => inflight.get(keyOf(q, lang))).filter(Boolean) as Promise<void>[];
  // allSettled: one failed batch never hides the others; the first failure is still reported.
  const results = await Promise.allSettled([...new Set([...jobs, ...waits])]);
  const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
  if (failed) throw failed.reason;
}

export const clearTranslationsForTests = () => { memory = {}; inflight.clear(); try { localStorage.removeItem(STORE); } catch { /* ignore */ } };
