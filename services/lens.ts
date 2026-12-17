/**
 * Lens: solves questions from photos, screenshots, QR codes and whole
 * question papers.
 *
 * Pipeline for a paper (e.g. a 50-question PDF):
 *   1. read the files on the device (services/fileReader.ts); scanned pages
 *      and photos are transcribed by an image-reading model, one page a request;
 *   2. split the text into questions locally (numbering "1.", "Q2", "Question 3"),
 *      or by the AI when the numbering can't be found;
 *   3. solve in small chunks (3 questions a request, 2 requests at a time), so
 *      each request is short (no timeouts or truncated answers) and results
 *      appear while the rest are still being solved. A failed chunk is retried
 *      one question at a time; a question that still fails can be retried.
 *
 * A single photo of one question goes to the model in one request.
 */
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

const SOLVER_SYSTEM = `You are a top exam coach who solves exam questions accurately and teaches the fastest way to the answer.
Work out every question fully and carefully before answering; check the final answer against the options.
Write maths in plain text with Unicode (x², √, π, ×, ÷, ≤, ∫, Σ, a/b, subscripts like v₀); never LaTeX, never markdown.
Reply with JSON only.`;

const SOLUTION_SHAPE = `{"solutions": [{
 "n": the question number,
 "question": the full question as read, with its options (a) (b) (c) (d) if any,
 "topic": subject and chapter, 2-5 words, e.g. "Physics: Kinematics",
 "steps": 2-8 short, numbered-in-order steps of the full solution, each one line of working,
 "answer": the final answer, e.g. "(c) 24 m/s",
 "trick": an exam shortcut that solves this kind of question in seconds (elimination, approximation, a pattern, a formula shortcut, unit check), 1-2 sentences,
 "memoryNote": ONE crisp line to remember the core idea or trick, under 18 words, e.g. "When X is constant, ratio flips inversely: check the denominator first"
}]}`;

const languageLine = (prefs: UserPreferences) =>
  prefs.language && prefs.language !== 'English' ? `\nWrite the steps, trick and memoryNote in ${prefs.language}; keep maths symbols as they are.` : '';

const examLine = (prefs: UserPreferences) =>
  prefs.examType ? `\nThe student is preparing for ${prefs.examType}${prefs.className ? ` (${prefs.className})` : ''}: tailor the trick to that exam's style.` : '';

const clean = (v: any) => (typeof v === 'string' ? v : v == null ? '' : String(v)).trim();

/** Turns a model reply into solutions, keyed by question number when given. */
export function parseSolutions(reply: string): (LensSolution & { n?: number })[] {
  const raw = extractJSON(reply, {});
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.solutions) ? raw.solutions : raw && typeof raw === 'object' && raw.answer ? [raw] : [];
  return list.map((s: any) => {
    const steps = Array.isArray(s?.steps) ? s.steps.map(clean).filter(Boolean)
      : clean(s?.steps || s?.solution).split(/\n+/).map(clean).filter(Boolean);
    return {
      n: Number.isFinite(Number(s?.n)) ? Number(s.n) : undefined,
      question: clean(s?.question),
      topic: clean(s?.topic) || 'General',
      steps: steps.slice(0, 12).map((t: string) => t.replace(/^(step\s*)?\d+[.):]\s*/i, '')),
      answer: clean(s?.answer || s?.finalAnswer),
      trick: clean(s?.trick || s?.shortcut),
      memoryNote: clean(s?.memoryNote || s?.memory_note || s?.oneLiner).replace(/^["']|["']$/g, ''),
    };
  }).filter((s: LensSolution) => s.answer || s.steps.length);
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

/** One photo (one or a few questions): read and solved in a single request. */
export async function solveImage(prefs: UserPreferences, image: ImagePart, signal?: AbortSignal): Promise<LensSolution[]> {
  const reply = await visionComplete(prefs, SOLVER_SYSTEM,
    `Solve every exam question in this image (if the image is cropped to one question, solve just that one). Read text, formulas, diagrams and tables carefully.${examLine(prefs)}${languageLine(prefs)}
Return ${SOLUTION_SHAPE}`,
    [image], { json: true, timeoutMs: 120000, signal, effort: 'medium' });
  const list = parseSolutions(reply);
  if (!list.length) throw new Error('No question could be read from this image. Try a closer, sharper photo of one question.');
  return list.map(({ n: _n, ...s }) => s);
}

async function solveChunk(prefs: UserPreferences, chunk: LensItem[], signal?: AbortSignal): Promise<Map<number, LensSolution>> {
  const body = chunk.map(it => `Question ${it.n}:\n${it.source.slice(0, 3000)}`).join('\n\n---\n\n');
  const reply = await visionComplete(prefs, SOLVER_SYSTEM,
    `Solve each of these ${chunk.length} exam question${chunk.length > 1 ? 's' : ''}. Use the given question numbers for "n".${examLine(prefs)}${languageLine(prefs)}
Return ${SOLUTION_SHAPE}

${body}`,
    [], { json: true, timeoutMs: 90000 + 30000 * chunk.length, signal, effort: 'medium' });
  const list = parseSolutions(reply);
  const out = new Map<number, LensSolution>();
  list.forEach((s, i) => {
    const n = s.n && chunk.some(c => c.n === s.n) ? s.n : chunk[i]?.n;
    if (n != null && !out.has(n)) out.set(n, { ...s, question: s.question || chunk.find(c => c.n === n)!.source });
  });
  return out;
}

export interface SolveOptions {
  signal?: AbortSignal;
  chunkSize?: number;
  concurrency?: number;
  /** Called whenever an item changes (status or solution). */
  onUpdate?: (item: LensItem) => void;
}

/**
 * Solves items in small chunks, a few at a time. Items already done are
 * skipped, so calling it again retries only the failed ones.
 */
export async function solveItems(prefs: UserPreferences, items: LensItem[], opts: SolveOptions = {}): Promise<void> {
  const size = Math.max(1, opts.chunkSize ?? 3);
  const todo = items.filter(i => i.status !== 'done');
  const chunks: LensItem[][] = [];
  for (let i = 0; i < todo.length; i += size) chunks.push(todo.slice(i, i + size));
  const set = (it: LensItem, patch: Partial<LensItem>) => { Object.assign(it, patch); opts.onUpdate?.({ ...it }); };

  const run = async (chunk: LensItem[]) => {
    if (opts.signal?.aborted) return;
    chunk.forEach(it => set(it, { status: 'solving', error: undefined }));
    let got = new Map<number, LensSolution>();
    try {
      got = await solveChunk(prefs, chunk, opts.signal);
    } catch (err: any) {
      if (err instanceof AIAbortedError || opts.signal?.aborted) { chunk.forEach(it => set(it, { status: 'pending' })); return; }
      if (chunk.length === 1) { set(chunk[0], { status: 'failed', error: formatError(err) }); return; }
    }
    // Anything the chunk missed is tried on its own once.
    for (const it of chunk) {
      const s = got.get(it.n);
      if (s) { set(it, { status: 'done', solution: s }); continue; }
      if (chunk.length === 1) { set(it, { status: 'failed', error: 'No solution came back. Tap Retry.' }); continue; }
      try {
        const single = await solveChunk(prefs, [it], opts.signal);
        const one = single.get(it.n) || single.values().next().value;
        if (one) set(it, { status: 'done', solution: one });
        else set(it, { status: 'failed', error: 'No solution came back. Tap Retry.' });
      } catch (err: any) {
        if (err instanceof AIAbortedError || opts.signal?.aborted) { set(it, { status: 'pending' }); return; }
        set(it, { status: 'failed', error: formatError(err) });
      }
    }
  };

  // A small pool: two requests in flight keeps free-tier rate limits happy.
  let next = 0;
  const workers = Array.from({ length: Math.min(opts.concurrency ?? 2, chunks.length) }, async () => {
    while (next < chunks.length && !opts.signal?.aborted) await run(chunks[next++]);
  });
  await Promise.all(workers);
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
