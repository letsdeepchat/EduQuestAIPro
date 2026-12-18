/**
 * Lens: solves questions from photos, screenshots, QR codes and whole
 * question papers.
 *
 * Pipeline for a paper (e.g. a 50-question PDF):
 *   1. read the files on the device (services/fileReader.ts); scanned pages
 *      and photos are transcribed by an image-reading model, one page a request;
 *   2. split the text into questions locally (numbering "1.", "Q2", "Question 3"),
 *      or by the AI when the numbering can't be found;
 *   3. solve the whole paper in ONE request (up to 50 questions, temperature 0),
 *      strictly one request at a time. Only what the reply missed (a reply cut
 *      off at the output limit, or a solution that just restated the question)
 *      goes in a follow-up request, after a short gap. Solutions are kept on
 *      the device, so moving between questions never calls the AI again.
 *
 * A single photo of one question goes to the model in one request.
 */
import { backoffDelay, sleep } from '../lib/async';
import type { UserPreferences } from '../types';
import { AIAbortedError, extractJSON, formatError, visionComplete, type ImagePart } from './aiService';
import { extractAttachment, type Attachment } from './fileReader';

export interface LensSolution {
  /** The question as read, cleaned up (options included). */
  question: string;
  topic: string;
  steps: string[];
  /** The final answer (option and value). */
  answer: string;
  /** Fast exam shortcut. */
  trick: string;
  /** One-line takeaway to save. */
  memoryNote: string;
}

export type LensItemStatus = 'pending' | 'solving' | 'done' | 'failed';

export interface LensItem {
  /** 1-based question number in the paper. */
  n: number;
  /** Raw question text sent to the solver (empty for photo-only items). */
  source: string;
  status: LensItemStatus;
  solution?: LensSolution;
  error?: string;
}

const SOLVER_SYSTEM = `You are a top exam coach. You SOLVE exam questions: you do the actual working, reach the correct final answer, and teach the fastest way to it.
Rules for every question:
- Do the real working. Each step is a concrete line of working: a formula with the numbers put in, a calculation, a deduction, an elimination with its reason, or the fact that decides the answer.
- Never restate or paraphrase the question as a step, never describe the question's format ("this is a multiple choice question", "the question asks", "we need to find", "read the options carefully"), and never write placeholders such as "N/A", "...", "see above" or "solve the problem".
- finalAnswer is the actual answer: the option letter and its value or text, e.g. "(c) 24 m/s". Check it against the options before writing it.
- shortTrick is a real shortcut for THIS question (elimination, approximation, a pattern, a formula shortcut, a unit or dimension check), not general advice.
- memoryNote is one crisp line that captures the concept or trick to remember, not a restatement of the question.
- If a question is incomplete or unreadable, still give your best worked solution from what is there and say what was missing in the first step.
Write maths in plain text with Unicode (x², √, π, ×, ÷, ≤, ∫, Σ, a/b, subscripts like v₀); never LaTeX, never markdown.
Reply with JSON only.`;

const SOLUTION_SHAPE = `{"solutions": [{
 "n": the question number,
 "question": the full question as read, with its options (a) (b) (c) (d) if any,
 "topic": subject and chapter, 2-5 words, e.g. "Physics: Kinematics",
 "steps": 2-8 steps of actual working in order, each one line (e.g. "v = u + at = 0 + 4 × 6 = 24 m/s"),
 "finalAnswer": the final answer, e.g. "(c) 24 m/s",
 "shortTrick": an exam shortcut that gets this answer in seconds, 1-2 sentences,
 "memoryNote": ONE crisp line to remember the core idea or trick, under 18 words, e.g. "Starting from rest: v = at, so speed grows linearly with time"
}]}`;

const languageLine = (prefs: UserPreferences) =>
  prefs.language && prefs.language !== 'English' ? `\nWrite the steps, trick and memoryNote in ${prefs.language}; keep maths symbols as they are.` : '';

const examLine = (prefs: UserPreferences) =>
  prefs.examType ? `\nThe student is preparing for ${prefs.examType}${prefs.className ? ` (${prefs.className})` : ''}: tailor the trick to that exam's style.` : '';

const clean = (v: any) => (typeof v === 'string' ? v : v == null ? '' : String(v)).trim();

/**
 * The complete objects of a JSON array that was cut off (a long reply that
 * hit the model's output limit): everything before the cut is kept.
 */
export function salvageObjects(reply: string): any[] {
  const at = reply.indexOf('[');
  if (at < 0) return [];
  const out: any[] = [];
  let depth = 0, start = -1, inStr = false, esc = false;
  for (let i = at + 1; i < reply.length; i++) {
    const ch = reply[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') { if (depth === 0) start = i; depth++; }
    else if (ch === '}') {
      depth--;
      if (depth === 0 && start >= 0) {
        try { out.push(JSON.parse(reply.slice(start, i + 1))); } catch { /* a broken object is skipped */ }
        start = -1;
      }
      if (depth < 0) break;
    } else if (ch === ']' && depth === 0) break;
  }
  return out;
}

/** Turns a model reply into solutions, keyed by question number when given. */
export function parseSolutions(reply: string): (LensSolution & { n?: number })[] {
  const raw = extractJSON(reply, {});
  let list: any[] = Array.isArray(raw) ? raw : Array.isArray(raw?.solutions) ? raw.solutions
    : raw && typeof raw === 'object' && (raw.answer || raw.finalAnswer) ? [raw] : [];
  if (!list.length) list = salvageObjects(reply);
  return list.map((s: any) => {
    const steps = Array.isArray(s?.steps) ? s.steps.map(clean).filter(Boolean)
      : clean(s?.steps || s?.solution).split(/\n+/).map(clean).filter(Boolean);
    return {
      n: Number.isFinite(Number(s?.n)) ? Number(s.n) : undefined,
      question: clean(s?.question),
      topic: clean(s?.topic) || 'General',
      steps: steps.slice(0, 12).map((t: string) => t.replace(/^(step\s*)?\d+[.):]\s*/i, '')),
      answer: clean(s?.finalAnswer || s?.answer || s?.final_answer),
      trick: clean(s?.shortTrick || s?.trick || s?.shortcut || s?.short_trick),
      memoryNote: clean(s?.memoryNote || s?.memory_note || s?.oneLiner).replace(/^["']|["']$/g, ''),
    };
  }).filter((s: LensSolution) => s.answer || s.steps.length);
}

// ------------------------------------------------------------------ validation

const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').trim();

/** Placeholder or "describe the question" text instead of working. */
const STUB = /^(n\/?a|na|none|nil|tbd|todo|\.\.\.|…|-|—|\?|unknown|not (given|available|applicable)|see (above|below|solution)|same as above|solve (the|this) (problem|question)|refer to .*)\.?$/i;
const META = /\b(this is an? (multiple[- ]choice|mcq|objective|single[- ]correct|numerical|assertion)|the question (asks|is asking|has|gives|wants|provides|contains|states)|we (need|have) to (find|determine|choose|select|identify)|read (the|each|all) (question|options?) (carefully)?|(analy[sz]e|consider|look at|check) (the|each|all) (given )?options|four options|options? (are|is) given|choose the correct (option|answer)|select the (correct|right) (option|answer)|identify the correct (option|answer))\b/i;

const isStub = (t: string) => !t.trim() || STUB.test(t.trim());

const shingles = (t: string) => {
  const w = norm(t).split(' ').filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i + 3 <= w.length; i++) out.push(w.slice(i, i + 3).join(' '));
  return out;
};

/**
 * A copy of the question: the line runs along the question's own wording
 * (90% of its three-word runs appear in it). A real step says something new,
 * even when it reuses the question's words ("The Battle of Plassey was fought in 1757").
 */
const restates = (line: string, question: string) => {
  const runs = shingles(line);
  if (runs.length < 2) return false;
  const q = new Set(shingles(question));
  return runs.filter(r => q.has(r)).length / runs.length >= 0.9;
};

/**
 * Keeps only real working: drops steps that restate the question or describe
 * its format. Returns null when what is left is not a worked solution (no
 * real steps, no final answer, or a stub trick or memory note), so the
 * question is asked again.
 */
export function validateSolution(s: LensSolution, source = ''): LensSolution | null {
  const question = `${source}\n${s.question}`;
  const steps = s.steps.filter(st => !isStub(st) && !META.test(st) && !restates(st, question));
  const working = steps.join(' ');
  if (!steps.length || working.length < 20) return null;
  if (isStub(s.answer) || META.test(s.answer)) return null;
  if (isStub(s.trick) || s.trick.length < 12 || restates(s.trick, question)) return null;
  if (isStub(s.memoryNote) || s.memoryNote.length < 10 || restates(s.memoryNote, question)) return null;
  return { ...s, steps };
}

// ------------------------------------------------------------------ splitting

const MARKER = /(?:^|\n)[ \t]*(?:\(?(?:Q(?:uestion)?|Ques|प्रश्न)\.?[ \t]*(?:no\.?[ \t]*)?(\d{1,3})\)?[ \t]*[.):\-–]?|(\d{1,3})[ \t]*[.)][ \t]+(?=\S))/gi;

/**
 * Splits a paper into questions by its numbering. Only markers that continue
 * the sequence 1, 2, 3... are used, so numbered lists inside a question (and
 * numbers in the text) don't split it. Returns [] when fewer than two
 * questions are found (the caller then asks the AI to split).
 */
export function splitQuestions(text: string): string[] {
  const marks: { n: number; at: number }[] = [];
  let expect = -1;
  for (const m of text.matchAll(MARKER)) {
    const n = Number(m[1] || m[2]);
    const at = (m.index ?? 0) + (m[0].startsWith('\n') ? 1 : 0);
    if (expect < 0) {
      if (n <= 3) { marks.push({ n, at }); expect = n + 1; }
    } else if (n === expect) {
      marks.push({ n, at });
      expect = n + 1;
    }
  }
  if (marks.length < 2) return [];
  return marks.map((m, i) => text.slice(m.at, i + 1 < marks.length ? marks[i + 1].at : undefined).trim()).filter(q => q.length > 3);
}

/** When numbering can't be found: the AI lists the questions (in chunks of about 6,000 characters). */
async function aiSplit(prefs: UserPreferences, text: string, signal?: AbortSignal): Promise<string[]> {
  const out: string[] = [];
  for (let i = 0; i < text.length; i += 6000) {
    const part = text.slice(Math.max(0, i - 200), i + 6000);
    const reply = await visionComplete(prefs,
      'You split exam papers into separate questions. Reply with JSON only.',
      `Split this text into its separate exam questions. Copy each question word for word with its options. Skip instructions, headers and answer keys. If a question was cut off at the start, skip it; if cut off at the end, include what is there.\nReturn {"questions": ["...", "..."]}.\n\nTEXT:\n${part}`,
      [], { json: true, timeoutMs: 60000, signal, effort: 'low' });
    const raw = extractJSON(reply, {});
    const list: string[] = (Array.isArray(raw) ? raw : raw?.questions || []).map(clean).filter((q: string) => q.length > 3);
    list.forEach(q => { if (!out.some(o => o.slice(0, 80) === q.slice(0, 80))) out.push(q); });
  }
  return out;
}

// ------------------------------------------------------------------ reading files

export interface ReadProgress { message: string; done?: number; total?: number }

/** Transcribes one photo or scanned page into plain text (questions with options). */
export async function readImageAsText(prefs: UserPreferences, image: ImagePart, signal?: AbortSignal): Promise<string> {
  const reply = await visionComplete(prefs,
    'You transcribe photos of exam papers, textbooks, syllabi and handwritten notes into clean plain text. Reply with the text only.',
    'Transcribe all the text in this image in reading order. Keep question numbers and options exactly. Write maths with Unicode symbols (x², √, π, ½), describe any diagram in one line in [brackets]. No commentary.',
    [image], { timeoutMs: 90000, signal, effort: 'low' });
  return reply.replace(/^```\w*\n?|```$/g, '').trim();
}

export interface ReadResult { text: string; warnings: string[] }

/**
 * All attachments as one text: documents read on the device, photos and
 * scanned pages transcribed by the AI one at a time (with progress).
 */
export async function readAttachments(prefs: UserPreferences, atts: Attachment[], opts: { onProgress?: (p: ReadProgress) => void; signal?: AbortSignal; maxChars?: number } = {}): Promise<ReadResult> {
  const parts: string[] = [];
  const warnings: string[] = [];
  const files = [];
  for (const a of atts) {
    if (opts.signal?.aborted) throw new AIAbortedError();
    opts.onProgress?.({ message: `Reading ${a.name}…` });
    try {
      files.push(await extractAttachment(a, { signal: opts.signal, onProgress: message => opts.onProgress?.({ message }) }));
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err;
      warnings.push(`${a.name}: ${err?.message || 'could not be read'}`);
    }
  }
  const imageCount = files.reduce((n, f) => n + f.images.length, 0);
  let imageDone = 0;
  for (const f of files) {
    if (f.warning) warnings.push(f.warning);
    const texts: string[] = [];
    if (f.text) texts.push(f.text);
    for (const img of f.images) {
      if (opts.signal?.aborted) throw new AIAbortedError();
      opts.onProgress?.({ message: `Reading ${img.label} (${imageDone + 1} of ${imageCount})…`, done: imageDone, total: imageCount });
      try {
        const t = await readImageAsText(prefs, img.image, opts.signal);
        if (t) texts.push(t);
      } catch (err: any) {
        if (err instanceof AIAbortedError || err?.name === 'AbortError') throw err;
        warnings.push(`${img.label}: ${formatError(err)}`);
      }
      imageDone++;
    }
    const body = texts.join('\n\n').trim();
    if (body) parts.push(atts.length > 1 ? `[${f.name}]\n${body}` : body);
    else if (!f.warning) warnings.push(`No text found in ${f.name}.`);
  }
  let text = parts.join('\n\n');
  if (opts.maxChars && text.length > opts.maxChars) {
    text = text.slice(0, opts.maxChars);
    warnings.push(`Only the first ${Math.round(opts.maxChars / 1000)}k characters of your files are used.`);
  }
  return { text, warnings };
}

// ------------------------------------------------------------------ solving

/** Lens answers are deterministic: the same paper gives the same solutions. */
export const SOLVE_TEMPERATURE = 0;

/** One photo (one or a few questions): read and solved in a single request. */
export async function solveImage(prefs: UserPreferences, image: ImagePart, signal?: AbortSignal): Promise<LensSolution[]> {
  const ask = (extra = '') => visionComplete(prefs, SOLVER_SYSTEM,
    `Solve every exam question in this image (if the image is cropped to one question, solve just that one). Read text, formulas, diagrams and tables carefully.${examLine(prefs)}${languageLine(prefs)}${extra}
Return ${SOLUTION_SHAPE}`,
    [image], { json: true, timeoutMs: 120000, signal, effort: 'medium', temperature: SOLVE_TEMPERATURE });
  let list = parseSolutions(await ask());
  let valid = list.map(s => validateSolution(s)).filter(Boolean) as LensSolution[];
  if (list.length && valid.length < list.length) {
    // One more go when the reply described the question instead of solving it.
    const again = parseSolutions(await ask(RETRY_NOTE));
    const better = again.map(s => validateSolution(s)).filter(Boolean) as LensSolution[];
    if (better.length >= valid.length) { list = again; valid = better; }
  }
  if (!list.length) throw new Error('No question could be read from this image. Try a closer, sharper photo of one question.');
  const out = valid.length ? valid : list;
  return out.map(({ n: _n, ...s }: LensSolution & { n?: number }) => s);
}

const RETRY_NOTE = `\nIMPORTANT: an earlier reply restated the questions instead of solving them. Show the actual working for each one, the real final answer, a real shortcut and a real memory note.`;

/** Questions a request may carry: the most a model can answer in one reply (about 50). */
export const MAX_PER_REQUEST = 50;
/** Longest question text sent (a very long one is cut). */
const MAX_QUESTION_CHARS = 3000;
/** Gap between requests, so free plans (a few requests a minute) are never flooded. */
export const REQUEST_GAP_MS = 4000;
/** First wait after a rate-limit or server error; doubles each time in a row, with jitter (cap 60 s). */
const RATE_LIMIT_BASE_MS = 5000;
const RATE_LIMIT_CAP_MS = 60000;

/**
 * One request for a list of questions. Returns the valid solutions it got,
 * by question number (a reply cut off at the output limit still gives the
 * ones before the cut).
 */
async function solveBatch(prefs: UserPreferences, batch: LensItem[], signal?: AbortSignal, retry = false): Promise<{ solved: Map<number, LensSolution>; rejected: number }> {
  const body = batch.map(it => `Question ${it.n}:\n${it.source.slice(0, MAX_QUESTION_CHARS)}`).join('\n\n---\n\n');
  const reply = await visionComplete(prefs, SOLVER_SYSTEM,
    `Solve ALL ${batch.length} exam question${batch.length > 1 ? 's' : ''} below, in order, one entry per question in a single "solutions" array. Use the given question numbers for "n".${examLine(prefs)}${languageLine(prefs)}${retry ? RETRY_NOTE : ''}
Return ${SOLUTION_SHAPE}

${body}`,
    [], { json: true, timeoutMs: Math.min(600000, 90000 + 9000 * batch.length), signal, effort: 'medium', temperature: SOLVE_TEMPERATURE });
  const out = new Map<number, LensSolution>();
  let rejected = 0;
  parseSolutions(reply).forEach((s, i) => {
    const n = s.n && batch.some(c => c.n === s.n) ? s.n : s.n == null ? batch[i]?.n : undefined;
    const item = n != null ? batch.find(c => c.n === n) : undefined;
    if (!item || out.has(item.n)) return;
    const { n: _n, ...sol } = s;
    const ok = validateSolution({ ...sol, question: sol.question || item.source }, item.source);
    if (ok) out.set(item.n, ok);
    else rejected++;
  });
  return { solved: out, rejected };
}

export interface SolveOptions {
  signal?: AbortSignal;
  /** Most questions in one request (default 50). */
  maxPerRequest?: number;
  /** Gap between requests (default 4 s). */
  gapMs?: number;
  /** Requests in a row that solve nothing before giving up (default 3). */
  maxStalls?: number;
  /** Called whenever an item changes (status or solution). */
  onUpdate?: (item: LensItem) => void;
  /** Called before each request with the questions it carries. */
  onRequest?: (questions: number[]) => void;
  /** For tests. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

/** Abortable wait that also removes its abort listener (lib/async sleep). */
const wait = sleep;

const isRateLimit = (err: any) => err?.status === 429 || /\b429\b|rate.?limit|quota|resource.?exhausted|too many requests/i.test(String(err?.message || ''));

/**
 * Solves a whole paper with as few requests as possible, strictly one at a
 * time: every unsolved question goes in one request (up to 50). Whatever the
 * reply missed (cut off at the model's output limit, or a solution that only
 * restated the question) goes in the next request, after a short gap. A
 * request that fails is retried quietly with a smaller batch; only when
 * several in a row solve nothing are the rest marked failed. Items already
 * done are skipped, so calling it again picks up only what is left.
 */
export async function solveItems(prefs: UserPreferences, items: LensItem[], opts: SolveOptions = {}): Promise<void> {
  const max = Math.max(1, opts.maxPerRequest ?? MAX_PER_REQUEST);
  const gap = opts.gapMs ?? REQUEST_GAP_MS;
  const maxStalls = Math.max(1, opts.maxStalls ?? 3);
  const sleep = opts.sleep || wait;
  const set = (it: LensItem, patch: Partial<LensItem>) => { Object.assign(it, patch); opts.onUpdate?.({ ...it }); };

  let size = max;
  let stalls = 0;
  let first = true;
  let lastError = '';
  let retry = false;
  let busy = 0; // rate-limit or server errors in a row (exponential backoff)
  while (!opts.signal?.aborted) {
    const todo = items.filter(i => i.status !== 'done');
    if (!todo.length) return;
    const batch = todo.slice(0, size);
    if (!first) await sleep(gap, opts.signal);
    first = false;
    if (opts.signal?.aborted) break;
    batch.forEach(it => set(it, { status: 'solving', error: undefined }));
    opts.onRequest?.(batch.map(b => b.n));
    let got = new Map<number, LensSolution>();
    let rejected = 0;
    try {
      ({ solved: got, rejected } = await solveBatch(prefs, batch, opts.signal, retry));
    } catch (err: any) {
      if (err instanceof AIAbortedError || opts.signal?.aborted) break;
      lastError = formatError(err);
      if (isRateLimit(err) || Number(err?.status) >= 500) await sleep(backoffDelay(busy++, RATE_LIMIT_BASE_MS, RATE_LIMIT_CAP_MS), opts.signal);
    }
    batch.forEach(it => {
      const s = got.get(it.n);
      set(it, s ? { status: 'done', solution: s, error: undefined } : { status: 'pending' });
    });
    if (got.size) {
      stalls = 0;
      busy = 0;
      // Solutions that only restated the question are asked for again, with a firmer note.
      retry = rejected > 0;
      // A reply cut short: the next request carries about as many as this one returned.
      if (got.size < batch.length && batch.length > 1) size = Math.min(max, Math.max(got.size + 2, Math.ceil(batch.length / 2)));
    } else {
      stalls++;
      retry = true;
      if (stalls >= maxStalls) break;
      size = Math.max(1, Math.ceil(batch.length / 2));
    }
  }
  if (opts.signal?.aborted) {
    items.forEach(it => { if (it.status === 'solving') set(it, { status: 'pending' }); });
    return;
  }
  items.forEach(it => {
    if (it.status !== 'done') set(it, { status: 'failed', error: lastError || 'No worked solution came back. Tap Retry.' });
  });
}

/** Text of a paper as numbered items, split locally or (if that fails) by the AI. */
export async function itemsFromText(prefs: UserPreferences, text: string, signal?: AbortSignal): Promise<LensItem[]> {
  let questions = splitQuestions(text);
  if (questions.length < 2) {
    questions = text.length > 600 ? await aiSplit(prefs, text, signal).catch(() => []) : [];
    if (questions.length < 2) questions = [text.trim()];
  }
  return questions.slice(0, 200).map((q, i) => ({ n: i + 1, source: q, status: 'pending' as const }));
}
