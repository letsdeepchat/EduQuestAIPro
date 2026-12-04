import { describe, it, expect, vi, afterEach } from 'vitest';
import { fetchQuickSyllabus, normalizeQuestion, resetKeyStates, verifiedAnswer } from './aiService';
import { mergeSyllabusDetails, normalizeSyllabus } from './syllabus';
import { safeCleaned, transcribeAnswer, OPENROUTER_AUDIO_MODEL } from './transcribe';
import { encodeWav } from './voiceRecorder';
import type { AIKeyEntry, UserPreferences } from '../types';

const key = (provider: AIKeyEntry['provider'], k: string): AIKeyEntry => ({ provider, key: k, status: 'active', usageCount: 0 });
const prefs = (keys: AIKeyEntry[]): UserPreferences => ({
  language: 'English', className: '12', examType: 'JEE',
  aiConfig: { provider: keys[0]?.provider || 'google', model: 'gemini-3-flash-preview' },
  apiKeys: keys, ignoreSystemKeys: true,
});
const gemini = (text: string) => new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text }] } }] }), { status: 200 });
const limited = () => new Response(JSON.stringify({ error: { code: 429, message: 'Rate limit exceeded' } }), { status: 429 });

afterEach(() => { vi.unstubAllGlobals(); resetKeyStates(); });

describe('MCQ answer verification', () => {
  const options = ['Mitochondria', 'Ribosome', 'Golgi body', 'Nucleus'];
  const raw = { text: 'Which organelle makes ATP?', options, correctAnswer: 1, answer: 'Mitochondria', explanation: 'ATP is made in the mitochondria.' };

  it('trusts the stated answer text over a slipped index', () => {
    expect(verifiedAnswer(options, 1, 'Mitochondria')).toBe(0);
    expect(verifiedAnswer(options, 1, '(c) Golgi body.')).toBe(2);
    expect(verifiedAnswer(options, 2, 'D')).toBe(3);
    expect(normalizeQuestion(raw, 0)?.correctAnswer).toBe(0);
  });

  it('drops a question whose stated answer matches no option', () => {
    expect(verifiedAnswer(options, 0, 'Chloroplast')).toBe(-1);
    expect(normalizeQuestion({ ...raw, answer: 'None of these' }, 0)).toBeNull();
  });

  it('drops a question with repeated options', () => {
    expect(normalizeQuestion({ ...raw, options: ['A. 4', 'B. 4', 'C. 5', 'D. 6'], answer: '5' }, 0)).toBeNull();
  });
});

describe('progressive syllabus', () => {
  const quickJson = { title: 'JEE 2026', examInfo: 'Engineering entrance.', sections: [
    { name: 'Physics', icon: '⚛️', questionCount: 25, topics: [{ id: 'p1', name: 'Mechanics' }] },
    { name: 'Chemistry', icon: '🧪', topics: [{ id: 'c1', name: 'Organic' }] },
  ] };

  it('fetches a small JSON syllabus in fast mode', async () => {
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body || '{}')));
      return gemini(JSON.stringify(quickJson));
    }));
    const s = await fetchQuickSyllabus(prefs([key('google', 'g')]));
    expect(s.sections.map(x => x.name)).toEqual(['Physics', 'Chemistry']);
    expect(s.detailed).toBeUndefined();
    expect(bodies[0].generationConfig.responseMimeType).toBe('application/json');
    expect(bodies[0].generationConfig.thinkingConfig.thinkingLevel).toBe('LOW');
    expect(bodies[0].tools).toBeUndefined();
  });

  it('adds the researched details without changing sections or topic ids', () => {
    const quick = normalizeSyllabus(quickJson);
    const full = normalizeSyllabus({
      title: 'JEE Main 2026 Official Syllabus', examInfo: 'Conducted by NTA.', cutoff: '93.2 percentile', hasInterview: false,
      sources: [{ title: 'NTA', uri: 'https://jeemain.nta.nic.in' }],
      sections: [{ name: 'physics', questionCount: 30, description: 'Official', topics: [{ id: 'x9', name: 'Kinematics' }] }],
    });
    const merged = mergeSyllabusDetails(quick, full);
    expect(merged.detailed).toBe(true);
    expect(merged.title).toBe('JEE Main 2026 Official Syllabus');
    expect(merged.cutoff).toBe('93.2 percentile');
    expect(merged.sources).toHaveLength(1);
    expect(merged.sections.map(s => s.name)).toEqual(['Physics', 'Chemistry']);
    expect(merged.sections[0]).toMatchObject({ questionCount: 30, description: 'Official' });
    expect(merged.sections[0].topics.map(t => t.id)).toEqual(['p1']);
  });
});

describe('voice answers', () => {
  it('writes a valid 16-bit mono WAV header', () => {
    const wav = encodeWav(new Float32Array([0, 1, -1, 0.5]), 16000);
    const view = new DataView(wav.buffer);
    const tag = (o: number) => String.fromCharCode(...wav.slice(o, o + 4));
    expect([tag(0), tag(8), tag(12), tag(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
    expect(view.getUint32(24, true)).toBe(16000);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(40, true)).toBe(8);
    expect(view.getInt16(46, true)).toBe(0x7fff);
    expect(wav.length).toBe(52);
  });

  it('keeps the raw words when the clean-up is empty or adds content', () => {
    expect(safeCleaned('um so I think it is osmosis', 'I think it is osmosis')).toBe('I think it is osmosis');
    expect(safeCleaned('osmosis', '')).toBe('osmosis');
    expect(safeCleaned('osmosis', 'Osmosis is the movement of water across a semi-permeable membrane from low to high solute concentration.')).toBe('osmosis');
  });

  it('asks for a key when no speech route has one', async () => {
    await expect(transcribeAnswer(prefs([key('anthropic', 'a')]), new Uint8Array(44))).rejects.toThrow(/need an OpenRouter, Gemini or OpenAI key/);
  });

  it('tries the free OpenRouter audio model first, then Gemini', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('openrouter.ai')) {
        calls.push(`openrouter:${JSON.parse(String(init?.body)).model}`);
        return limited();
      }
      calls.push('gemini');
      return gemini('{"transcript":"um the answer is uh osmosis","cleaned":"The answer is osmosis"}');
    }));
    const result = await transcribeAnswer(prefs([key('openrouter', 'o'), key('google', 'g')]), encodeWav(new Float32Array(160), 16000), 'What moves water into roots?');
    expect(calls).toEqual([`openrouter:${OPENROUTER_AUDIO_MODEL}`, 'gemini']);
    expect(result).toEqual({ transcript: 'um the answer is uh osmosis', cleaned: 'The answer is osmosis', via: 'Gemini' });
  });

  it('sends the recording to OpenRouter as WAV audio', async () => {
    let body: any;
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      body = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"transcript":"Osmosis.","cleaned":"Osmosis."}' } }] }), { status: 200 });
    }));
    const result = await transcribeAnswer(prefs([key('openrouter', 'o')]), encodeWav(new Float32Array(160), 16000));
    const audio = body.messages[0].content.find((p: any) => p.type === 'input_audio');
    expect(audio.input_audio.format).toBe('wav');
    expect(atob(audio.input_audio.data).slice(0, 4)).toBe('RIFF');
    expect(result.via).toBe('OpenRouter');
  });
});
