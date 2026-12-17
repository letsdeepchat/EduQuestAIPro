import { describe, it, expect, vi, beforeEach } from 'vitest';
import { acceptsTemperature } from './aiService';
import { parseSolutions, salvageObjects, validateSolution, type LensItem, type LensItemStatus } from './lens';

vi.mock('./aiService', async (orig) => {
  const real: any = await orig();
  return { ...real, visionComplete: vi.fn() };
});

const prefs = { language: 'English', className: '', examType: 'SSC' } as any;
const solved = (n: number) => ({
  n, question: `A car starts from rest with acceleration ${n} m/s². Speed after 6 s?`, topic: 'Physics: Kinematics',
  steps: ['u = 0, a = ' + n + ' m/s², t = 6 s', `v = u + at = 0 + ${n} × 6 = ${6 * n} m/s`],
  finalAnswer: `(c) ${6 * n} m/s`, shortTrick: 'From rest, v = a × t: multiply the two numbers.', memoryNote: 'From rest, speed grows linearly: v = at',
});
const paper = (count: number): LensItem[] =>
  Array.from({ length: count }, (_, i) => ({ n: i + 1, source: `${i + 1}. A car starts from rest with acceleration ${i + 1} m/s². Speed after 6 s? (a) 1 (b) 2 (c) 3 (d) 4`, status: 'pending' as LensItemStatus }));
const numbersIn = (text: string) => [...text.matchAll(/Question (\d+):/g)].map(m => +m[1]);

describe('Lens single-request solving (1.0.19)', () => {
  beforeEach(async () => {
    const { visionComplete } = await import('./aiService');
    (visionComplete as any).mockReset();
  });

  it('sends all 50 questions in ONE request at temperature 0, never in parallel', async () => {
    const { visionComplete } = await import('./aiService');
    const { solveItems } = await import('./lens');
    let inFlight = 0, peak = 0;
    const calls: { nums: number[]; opts: any }[] = [];
    (visionComplete as any).mockImplementation(async (_p: any, _s: string, text: string, _i: any, opts: any) => {
      inFlight++; peak = Math.max(peak, inFlight);
      await new Promise(r => setTimeout(r, 5));
      inFlight--;
      const nums = numbersIn(text);
      calls.push({ nums, opts });
      return JSON.stringify({ solutions: nums.map(solved) });
    });
    const items = paper(50);
    await solveItems(prefs, items, { sleep: async () => {} });
    expect(calls).toHaveLength(1);
    expect(calls[0].nums).toHaveLength(50);
    expect(calls[0].opts.temperature).toBe(0);
    expect(peak).toBe(1);
    expect(items.every(i => i.status === 'done')).toBe(true);
    expect(items[11].solution).toMatchObject({ answer: '(c) 72 m/s', trick: expect.stringContaining('v = a × t') });
  });

  it('a reply cut off at the output limit keeps what came back; one paced follow-up gets the rest', async () => {
    const { visionComplete } = await import('./aiService');
    const { solveItems } = await import('./lens');
    const calls: number[][] = [];
    (visionComplete as any).mockImplementation(async (_p: any, _s: string, text: string) => {
      const nums = numbersIn(text);
      calls.push(nums);
      const full = JSON.stringify({ solutions: nums.map(solved) });
      // The first reply stops part-way through question 31.
      return calls.length === 1 ? full.slice(0, full.indexOf('{"n":31') + 40) : full;
    });
    const sleeps: number[] = [];
    const items = paper(50);
    await solveItems(prefs, items, { sleep: async ms => { sleeps.push(ms); } });
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual(Array.from({ length: 20 }, (_, i) => 31 + i));
    expect(sleeps).toEqual([4000]);
    expect(items.every(i => i.status === 'done')).toBe(true);
  });

  it('re-asks only the questions whose "solution" just restated the question', async () => {
    const { visionComplete } = await import('./aiService');
    const { solveItems } = await import('./lens');
    const calls: { nums: number[]; text: string }[] = [];
    (visionComplete as any).mockImplementation(async (_p: any, _s: string, text: string) => {
      const nums = numbersIn(text);
      calls.push({ nums, text });
      return JSON.stringify({ solutions: nums.map(n => n === 7 && calls.length === 1
        ? { n, question: 'q', topic: 't', steps: ['This is a multiple choice question.', 'The question asks for the speed.'], finalAnswer: 'N/A', shortTrick: 'Read the options carefully.', memoryNote: '...' }
        : solved(n)) });
    });
    const items = paper(10);
    await solveItems(prefs, items, { sleep: async () => {} });
    expect(calls.map(c => c.nums)).toEqual([[1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [7]]);
    expect(calls[1].text).toMatch(/restated the questions instead of solving/);
    expect(items[6].solution?.steps[1]).toContain('= 42 m/s');
  });

  it('retries a failed request quietly with a smaller batch, then marks the rest failed (no flood)', async () => {
    const { visionComplete } = await import('./aiService');
    const { solveItems } = await import('./lens');
    const sizes: number[] = [];
    (visionComplete as any).mockImplementation(async (_p: any, _s: string, text: string) => {
      sizes.push(numbersIn(text).length);
      throw Object.assign(new Error('Server busy'), { status: 503 });
    });
    const items = paper(40);
    await solveItems(prefs, items, { sleep: async () => {} });
    expect(sizes).toEqual([40, 20, 10]);
    expect(items.every(i => i.status === 'failed')).toBe(true);
  });

  it('solves nothing twice: a second run only sends what is left', async () => {
    const { visionComplete } = await import('./aiService');
    const { solveItems } = await import('./lens');
    const calls: number[][] = [];
    (visionComplete as any).mockImplementation(async (_p: any, _s: string, text: string) => {
      const nums = numbersIn(text);
      calls.push(nums);
      return JSON.stringify({ solutions: nums.map(solved) });
    });
    const items = paper(5);
    items[0].status = 'done'; items[3].status = 'done';
    await solveItems(prefs, items, { sleep: async () => {} });
    expect(calls).toEqual([[2, 3, 5]]);
  });
});

describe('Lens solution checks (1.0.19)', () => {
  const base = { question: 'In which year was the Battle of Plassey fought? (a) 1757 (b) 1764 (c) 1857 (d) 1761', topic: 'History', answer: '(a) 1757', trick: 'Plassey 1757 comes before Buxar 1764: P before B.', memoryNote: 'Plassey 1757 began British rule in Bengal' };

  it('keeps a real worked solution, even when a step repeats words of the question with a new fact', () => {
    const s = validateSolution({ ...base, steps: ['The Battle of Plassey was fought in 1757', 'Robert Clive defeated Siraj-ud-Daulah, so option (a)'] }, base.question);
    expect(s?.steps).toHaveLength(2);
  });

  it('drops steps that restate or describe the question, and rejects a solution with no working left', () => {
    expect(validateSolution({ ...base, steps: ['In which year was the Battle of Plassey fought?', 'This is a multiple choice question with four options'] }, base.question)).toBeNull();
    const s = validateSolution({ ...base, steps: ['We need to find the year of the battle.', 'Clive won at Plassey on 23 June 1757, which is option (a)'] }, base.question);
    expect(s?.steps).toEqual(['Clive won at Plassey on 23 June 1757, which is option (a)']);
  });

  it('rejects stub answers, tricks and memory notes', () => {
    const steps = ['Clive won at Plassey on 23 June 1757, which is option (a)'];
    expect(validateSolution({ ...base, steps, answer: 'N/A' })).toBeNull();
    expect(validateSolution({ ...base, steps, trick: '...' })).toBeNull();
    expect(validateSolution({ ...base, steps, memoryNote: 'see above' })).toBeNull();
  });

  it('reads the new field names and salvages a reply cut off mid-array', () => {
    const cut = '{"solutions":[{"n":1,"steps":["a = 2","b = 3"],"finalAnswer":"(b) 5","shortTrick":"add","memoryNote":"m"},{"n":2,"steps":["x = {"';
    expect(salvageObjects(cut)).toHaveLength(1);
    expect(parseSolutions(cut)[0]).toMatchObject({ n: 1, answer: '(b) 5', trick: 'add' });
  });
});

describe('temperature 0 (1.0.19)', () => {
  it('is sent to Gemini, OpenRouter open models and older OpenAI models; left out where the API rejects it', () => {
    expect(acceptsTemperature({ provider: 'google', model: 'gemini-3-flash-preview' } as any)).toBe(true);
    expect(acceptsTemperature({ provider: 'openrouter', model: 'google/gemma-4-31b-it:free' } as any)).toBe(true);
    expect(acceptsTemperature({ provider: 'openai', model: 'gpt-4o-mini' } as any)).toBe(true);
    expect(acceptsTemperature({ provider: 'openai', model: 'gpt-5-mini' } as any)).toBe(false);
    expect(acceptsTemperature({ provider: 'anthropic', model: 'claude-opus-5-5' } as any)).toBe(false);
    expect(acceptsTemperature({ provider: 'openrouter', model: 'anthropic/claude-sonnet-5-5' } as any)).toBe(false);
  });
});

describe('Study Plan courses (1.0.19)', () => {
  beforeEach(async () => {
    const { resetStudyStoreForTests } = await import('./study/store');
    resetStudyStoreForTests();
  });

  const mistake = (id: string, examType: string, extra: any = {}) => ({
    id, examType, question: { id, text: `q ${id}`, options: ['a', 'b'], correctAnswer: 0 } as any, concept: 'c', section: 'S',
    firstMissedAt: 1, lastMissedAt: 1, wrongCount: 1, skipCount: 0, lastAnswer: 1, sessions: [], days: [],
    srs: { interval: 0, ease: 2.5, due: 0, reps: 0, lapses: 0 } as any, status: 'learning' as const, updatedAt: 1, ...extra,
  });

  it('adds, switches, edits and deletes courses; deleting archives its mistakes and turns its slots off', async () => {
    const { activateCourse, deleteCourse, editCourse, listCourses } = await import('./study/courses');
    const { saveMistakes, saveSlot, loadMistakes, loadSlots, getDirty } = await import('./study/store');
    const { buildRevisionSet } = await import('./study/mistakes');
    activateCourse({ examType: 'SSC CGL', className: 'Graduate', language: 'English' }, 1000);
    activateCourse({ examType: 'NEET', className: 'Class 12', language: 'Hindi' }, 2000);
    expect(listCourses().map(c => c.examType)).toEqual(['NEET', 'SSC CGL']);
    expect(getDirty()).toContain('state');

    saveMistakes([mistake('m1', 'SSC CGL'), mistake('m2', 'ssc cgl'), mistake('m3', 'NEET')]);
    saveSlot({ id: 's1', topic: 'Reasoning', examType: 'SSC CGL', mode: 'practice', time: '07:00', repeat: 'daily', durationMinutes: 30, enabled: true, createdAt: 1, updatedAt: 1 } as any);
    expect(buildRevisionSet('daily', { examType: 'SSC CGL', now: 5000 }).items.map(m => m.id).sort()).toEqual(['m1', 'm2']);
    expect(buildRevisionSet('daily', { examType: 'NEET', now: 5000 }).items.map(m => m.id)).toEqual(['m3']);

    // Rename: its mistakes follow it.
    const renamed = editCourse(listCourses().find(c => c.examType === 'SSC CGL')!.id, { examType: 'SSC CGL 2027', className: 'Graduate', language: 'English' }, 3000);
    expect(renamed.examType).toBe('SSC CGL 2027');
    expect(listCourses().map(c => c.examType).sort()).toEqual(['NEET', 'SSC CGL 2027']);
    expect(loadMistakes().m1.examType).toBe('SSC CGL 2027');
    expect(loadSlots().s1.examType).toBe('SSC CGL 2027');

    // Delete: out of revision and weak spots, slots off; history untouched.
    const res = deleteCourse(renamed.id, 4000);
    expect(res).toEqual({ archivedMistakes: 2, slotsOff: 1 });
    expect(listCourses().map(c => c.examType)).toEqual(['NEET']);
    expect(buildRevisionSet('daily', { examType: 'SSC CGL 2027', now: 5000 }).items).toHaveLength(0);
    expect(buildRevisionSet('weekly', { now: 5000 }).items.map(m => m.id)).toEqual(['m3']);
    expect(loadSlots().s1.enabled).toBe(false);

    // Adding it again brings its mistakes back.
    activateCourse({ examType: 'SSC CGL 2027' }, 6000);
    expect(buildRevisionSet('daily', { examType: 'SSC CGL 2027', now: 7000 }).items).toHaveLength(2);
  });

  it('syncs courses (deletes included) through the state document', async () => {
    const { activateCourse, deleteCourse } = await import('./study/courses');
    const { loadCourses, replaceCourses } = await import('./study/store');
    const t = Date.now();
    const c = activateCourse({ examType: 'JEE Main' }, t - 1000);
    deleteCourse(c.id, t);
    const snapshot = loadCourses();
    expect(snapshot[c.id]).toMatchObject({ deleted: true, updatedAt: t });
    replaceCourses({});
    replaceCourses(snapshot);
    expect(loadCourses()[c.id].deleted).toBe(true);
  });
});

describe('back button over overlays (1.0.19)', () => {
  it('closes only the newest overlay, then the next, then lets the screen handle back', async () => {
    const { handleOverlayBack, pushBackHandler, resetBackStackForTests } = await import('./backStack');
    resetBackStackForTests();
    const closed: string[] = [];
    const releaseSheet = pushBackHandler(() => closed.push('sheet'));
    const releaseCamera = pushBackHandler(() => { closed.push('camera'); releaseCamera(); });
    expect(handleOverlayBack()).toBe(true);
    expect(closed).toEqual(['camera']);
    releaseSheet();
    expect(handleOverlayBack()).toBe(false);
  });
});
