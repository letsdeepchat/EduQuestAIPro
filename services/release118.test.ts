import { describe, it, expect, vi, beforeEach } from 'vitest';
import { strToU8 } from 'fflate';
import {
  acceptFiles, docxText, kindOf, legacyOfficeText, pptxText, rtfText, SUPPORTED_EXTENSIONS, xlsxText,
} from './fileReader';
import { parseSolutions, splitQuestions, type LensItemStatus } from './lens';
import { buildQuestionPrompt, DIFFICULTY_RUBRIC, visionChain, isVisionModel } from './aiService';
import { missingBySection, paperKey, savePaper, getPaper, latestPaper, resetPaperCacheForTests } from './paperCache';
import { startQuestionStream } from './questionStream';
import { onExamBack, requestExamExit } from './examExit';
import { deleteNote, loadNotes, resetStudyStoreForTests, saveNote, getDirty } from './study/store';
import { syllabusCacheKey } from './syllabus';

vi.mock('./aiService', async (orig) => {
  const real: any = await orig();
  return { ...real, visionComplete: vi.fn() };
});

/** An unzipped Office file: path -> bytes. */
const unzipOf = (files: Record<string, string>): Record<string, Uint8Array> =>
  Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]));

describe('file attachments (1.0.18)', () => {
  it('knows 16 formats by extension or MIME type', () => {
    expect(SUPPORTED_EXTENSIONS).toHaveLength(16);
    for (const e of SUPPORTED_EXTENSIONS) expect(kindOf(`x.${e}`)).not.toBeNull();
    expect(kindOf('scan', 'application/pdf')).toBe('pdf');
    expect(kindOf('photo', 'image/heic')).toBe('image');
    expect(kindOf('virus.exe')).toBeNull();
  });

  it('accepts a mixed selection and explains what it rejects', () => {
    const f = (name: string, size = 10, type = '') => new File([new Uint8Array(size)], name, { type });
    const { added, rejected } = acceptFiles([f('a.pdf'), f('b.jpg', 10, 'image/jpeg'), f('c.txt'), f('d.md'), f('e.exe'), f('empty.docx', 0)]);
    expect(added.map(a => a.kind)).toEqual(['pdf', 'image', 'text', 'text']);
    expect(rejected.map(r => r.name)).toEqual(['e.exe', 'empty.docx']);
  });

  it('reads Word, PowerPoint and Excel text', () => {
    const docx = unzipOf({ 'word/document.xml': '<w:document><w:body><w:p><w:r><w:t>Unit 1: Kinematics</w:t></w:r></w:p><w:p><w:r><w:t>Unit 2 &amp; 3</w:t></w:r></w:p></w:body></w:document>' });
    expect(docxText(docx)).toBe('Unit 1: Kinematics\nUnit 2 & 3');
    const pptx = unzipOf({
      'ppt/slides/slide2.xml': '<p:sld><a:p><a:r><a:t>Second</a:t></a:r></a:p></p:sld>',
      'ppt/slides/slide1.xml': '<p:sld><a:p><a:r><a:t>First</a:t></a:r></a:p></p:sld>',
    });
    expect(pptxText(pptx)).toBe('Slide 1:\nFirst\n\nSlide 2:\nSecond');
    const xlsx = unzipOf({
      'xl/sharedStrings.xml': '<sst><si><t>Week</t></si><si><t>Topic</t></si><si><t>Optics, waves</t></si></sst>',
      'xl/workbook.xml': '<workbook><sheets><sheet name="Plan" sheetId="1"/></sheets></workbook>',
      'xl/worksheets/sheet1.xml': '<sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2"><v>2</v></c><c r="B2" t="s"><v>2</v></c></row></sheetData>',
    });
    expect(xlsxText(xlsx)).toBe('Sheet Plan:\nWeek,Topic\n2,"Optics, waves"');
  });

  it('reads RTF and old binary Office text', () => {
    expect(rtfText('{\\rtf1\\ansi{\\fonttbl\\f0 Arial;}\\f0 Unit 6: Matter\\par Unit 7: Waves}')).toBe('Unit 6: Matter\nUnit 7: Waves');
    const utf16 = new Uint8Array([...'\u0000\u0001'].map(c => c.charCodeAt(0)).concat(...Array.from('Syllabus: Organic chemistry', c => [c.charCodeAt(0), 0])));
    expect(legacyOfficeText(utf16)).toContain('Syllabus: Organic chemistry');
  });

});

describe('Lens (1.0.18)', () => {
  it('splits a paper by its numbering, ignoring lists inside a question', () => {
    const text = 'Instructions: answer all.\n1. Speed of a train?\n(a) 1 (b) 2\n2. Which are true?\n1. first statement\n2. second statement\n3. Find x.\nQ4) Last one';
    const qs = splitQuestions(text);
    expect(qs).toHaveLength(4);
    expect(qs[1]).toContain('first statement');
    expect(qs[3]).toMatch(/^Q4\)/);
    expect(splitQuestions('Just one question with no numbering')).toEqual([]);
  });

  it('splits a 50-question paper into 50 items', () => {
    const text = Array.from({ length: 50 }, (_, i) => `${i + 1}. Question ${i + 1} text\n(a) 1 (b) 2 (c) 3 (d) 4`).join('\n');
    expect(splitQuestions(text)).toHaveLength(50);
  });

  it('parses solutions with all three sections', () => {
    const s = parseSolutions('```json\n{"solutions":[{"n":3,"question":"Q","topic":"Algebra","steps":["1. a","Step 2: b"],"answer":"(c)","trick":"t","memoryNote":"\\"m\\""}]}\n```');
    expect(s[0]).toMatchObject({ n: 3, steps: ['a', 'b'], answer: '(c)', trick: 't', memoryNote: 'm' });
  });

  it('solves in chunks and retries missing questions one at a time', async () => {
    const { visionComplete } = await import('./aiService');
    const { solveItems } = await import('./lens');
    const calls: number[][] = [];
    (visionComplete as any).mockImplementation(async (_p: any, _s: string, text: string) => {
      const nums = [...text.matchAll(/Question (\d+):/g)].map(m => +m[1]);
      calls.push(nums);
      // The first chunk "forgets" question 2.
      const answer = nums.filter(n => !(n === 2 && nums.length > 1));
      return JSON.stringify({ solutions: answer.map(n => ({ n, question: `q${n}`, topic: 't', steps: ['s'], answer: 'a', trick: 'k', memoryNote: 'm' })) });
    });
    const items = Array.from({ length: 7 }, (_, i) => ({ n: i + 1, source: `question ${i + 1}`, status: 'pending' as LensItemStatus }));
    const updates: string[] = [];
    await solveItems({ language: 'English', className: '', examType: 'SSC' } as any, items, { chunkSize: 3, concurrency: 2, onUpdate: it => updates.push(`${it.n}:${it.status}`) });
    expect(items.every(i => i.status === 'done')).toBe(true);
    expect(calls).toContainEqual([2]);
    expect(calls.filter(c => c.length > 1)).toHaveLength(2);
  });
});

describe('harder questions (1.0.18)', () => {
  it('every paper prompt carries the shifted difficulty scale and strong distractors', () => {
    const prompt = buildQuestionPrompt({ id: 't', name: 'Percentages', description: '', section: 'Quant' }, { language: 'English', className: 'Graduation', examType: 'SSC CGL' }, 5);
    expect(prompt).toContain(DIFFICULTY_RUBRIC);
    expect(prompt).toMatch(/No one-line recall/);
    expect(prompt).toMatch(/common student mistake/);
    expect(prompt).not.toMatch(/clearly wrong/);
  });

  it('custom exam material reaches the question prompt and the syllabus cache key', () => {
    const p = { language: 'English', className: 'General', examType: 'My exam', customContext: 'Unit 1: Optics' };
    expect(buildQuestionPrompt({ id: 't', name: 'Optics', description: '', section: 'S' }, p, 3)).toContain('Unit 1: Optics');
    expect(syllabusCacheKey(p)).not.toBe(syllabusCacheKey({ ...p, customContext: 'Unit 1: Waves' }));
  });
});

describe('image-reading models (1.0.18)', () => {
  it('keeps provider order and swaps OpenRouter text models for vision ones', () => {
    const chain = visionChain([
      { provider: 'openrouter', model: 'nvidia/nemotron-3.5-lightning:free' },
      { provider: 'google', model: 'gemini-3-flash-preview' },
      { provider: 'mistral', model: 'mistral-small-latest' },
      { provider: 'anthropic', model: 'claude-haiku-5-5' },
    ]);
    expect(chain[0].provider).toBe('openrouter');
    expect(chain.filter(c => c.provider === 'openrouter').every(c => isVisionModel(c))).toBe(true);
    expect(chain.some(c => c.provider === 'mistral')).toBe(false);
    expect(chain.map(c => c.provider).filter((p, i, a) => a.indexOf(p) === i)).toEqual(['openrouter', 'google', 'anthropic']);
  });
});

describe('saved papers (1.0.18)', () => {
  beforeEach(() => resetPaperCacheForTests());
  it('keys papers by exam setup, mode and practice topic', () => {
    const p = { examType: 'NEET', className: 'Class 12', language: 'English' } as any;
    expect(paperKey(p, 'mock')).toBe(paperKey({ ...p }, 'mock', 'ignored'));
    expect(paperKey(p, 'practice', 'a')).not.toBe(paperKey(p, 'practice', 'b'));
  });
  it('finds the latest saved paper and what it still lacks', async () => {
    const q = (s: string, i: number) => ({ id: `${s}${i}`, text: `${s} ${i}`, options: ['a', 'b', 'c', 'd'], correctAnswer: 0, explanation: '', difficulty: 'Medium', section: s });
    const base = { key: 'k', title: 't', mode: 'mock' as const, durationSeconds: 600, complete: false, attempts: 0, sections: [{ name: 'A', planned: 3 }, { name: 'B', planned: 2 }] };
    await savePaper({ ...base, id: 'old', questions: [q('A', 1)], createdAt: 1, updatedAt: 1 });
    await savePaper({ ...base, id: 'new', questions: [q('A', 1), q('A', 2)], createdAt: 2, updatedAt: 2 });
    const latest = await latestPaper('k');
    expect(latest?.id).toBe('new');
    expect(missingBySection(latest!.sections, latest!.questions)).toEqual([{ section: 'A', count: 1 }, { section: 'B', count: 2 }]);
    expect((await getPaper('old'))?.questions).toHaveLength(1);
  });
});

describe('section priority (1.0.18)', () => {
  it('runs the open section\'s starter first, then its remaining questions before other sections', async () => {
    const order: string[] = [];
    let release: (() => void)[] = [];
    const jobs = [
      { section: 'A', count: 2, starter: true }, { section: 'B', count: 2, starter: true }, { section: 'C', count: 2, starter: true },
      { section: 'A', count: 3 }, { section: 'B', count: 3 }, { section: 'C', count: 3 },
    ];
    const stream = startQuestionStream({
      jobs, concurrency: 1, starterConcurrency: 1,
      generate: job => new Promise(res => {
        order.push(`${job.section}${job.starter ? '*' : ''}`);
        release.push(() => res(Array.from({ length: job.count }, (_, i) => ({ id: '', text: `${job.section}-${order.length}-${i}`, options: ['1', '2', '3', '4'], correctAnswer: 0, explanation: '', difficulty: 'Medium' }))));
      }),
    }, { onQuestions: () => {}, onFatal: () => {} });
    stream.prioritize('C');
    for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 0)); release.shift()?.(); }
    await new Promise(r => setTimeout(r, 0));
    expect(order).toEqual(['A*', 'C*', 'B*', 'C', 'A', 'B']);
    stream.cancel();
  });
});

describe('exam back button (1.0.18)', () => {
  it('goes to the exam screen\'s own Stay / Leave sheet when one is open', () => {
    expect(requestExamExit()).toBe(false);
    const fn = vi.fn();
    const off = onExamBack(fn);
    expect(requestExamExit()).toBe(true);
    expect(fn).toHaveBeenCalledOnce();
    off();
    expect(requestExamExit()).toBe(false);
  });
});

describe('memory notes (1.0.18)', () => {
  beforeEach(() => resetStudyStoreForTests());
  it('saves, deletes (as a tombstone) and marks the state document for sync', () => {
    saveNote({ id: 'n1', text: 'Ratio flips', topic: 'Ratio', createdAt: 1, updatedAt: 1 });
    expect(getDirty()).toContain('state');
    expect(loadNotes().n1.text).toBe('Ratio flips');
    deleteNote('n1');
    expect(loadNotes().n1.deleted).toBe(true);
  });
});
