import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  HELP_PREFIX, OPENING_PROMPT, averageScore, buildInterviewSystem, interviewHistory, parseInterviewTurn, speechLang, splitSentences, spokenText,
} from './interview';
import { InterviewVoice, pickVoice, voiceScore } from './voiceEngine';
import { findAudio, geminiSpeech, requestBody, resetSpeechRoutesForTests, SPEECH_ROUTES } from './geminiSpeech';

describe('interview data from the AI', () => {
  it('reads the JSON turn, also inside a code fence', () => {
    const json = { feedback: { score: 72, summary: 'Clear.', strengths: ['Structure'], improve: ['Add examples'] }, remark: 'Thank you.', question: 'Why the IAS?', topic: 'Motivation', guidance: '', closing: false };
    const turn = parseInterviewTurn('```json\n' + JSON.stringify(json) + '\n```');
    expect(turn).toMatchObject({ remark: 'Thank you.', question: 'Why the IAS?', topic: 'Motivation', closing: false });
    expect(turn.feedback).toEqual({ score: 72, summary: 'Clear.', strengths: ['Structure'], improve: ['Add examples'] });
    expect(spokenText(turn)).toBe('Thank you. Why the IAS?');
  });

  it('keeps a plain-text reply whole and picks up a written score', () => {
    const turn = parseInterviewTurn('**Response Accuracy Score: 65%**. Next: what is federalism?');
    expect(turn.question).toContain('what is federalism?');
    expect(turn.feedback?.score).toBe(65);
    expect(parseInterviewTurn('').question).toMatch(/Tell me about yourself/);
  });

  it('clamps scores and ignores a missing one', () => {
    expect(parseInterviewTurn(JSON.stringify({ question: 'Q?', feedback: { score: '140' } })).feedback?.score).toBe(100);
    expect(parseInterviewTurn(JSON.stringify({ question: 'Q?', feedback: { summary: 'x' } })).feedback).toBeNull();
  });

  it('asks for JSON only, in the chosen language, with the help rule', () => {
    const system = buildInterviewSystem({ examType: 'UPSC CSE (IAS/IPS)', language: 'Hindi' });
    expect(system).toMatch(/ONLY one JSON object/);
    expect(system).toContain(HELP_PREFIX);
    expect(system).toMatch(/Every string must be in Hindi/);
  });

  it('sends the transcript starting with a user turn and marks hint requests', () => {
    const turn = parseInterviewTurn(JSON.stringify({ question: 'Introduce yourself.' }));
    const history = interviewHistory([
      { role: 'board', raw: '{"question":"Introduce yourself."}', turn },
      { role: 'candidate', text: 'How do I start?', help: true },
    ], 'I am an engineer.');
    expect(history.map(h => h.role)).toEqual(['user', 'model', 'user', 'user']);
    expect(history[0].text).toBe(OPENING_PROMPT);
    expect(history[2].text).toBe(`${HELP_PREFIX} How do I start?`);
    expect(averageScore([{ role: 'board', raw: '', turn: { ...turn, feedback: { score: 60, summary: '', strengths: [], improve: [] } } }, { role: 'board', raw: '', turn: { ...turn, feedback: { score: 81, summary: '', strengths: [], improve: [] } } }])).toBe(71);
  });

  it('splits speech into sentences and breaks long ones at a comma', () => {
    expect(splitSentences('Good morning. Welcome!  Please sit, and relax?')).toEqual(['Good morning.', 'Welcome!', 'Please sit, and relax?']);
    expect(splitSentences('नमस्ते। आप कैसे हैं?')).toEqual(['नमस्ते।', 'आप कैसे हैं?']);
    const long = splitSentences(`${'word '.repeat(30)}, ${'more '.repeat(30)}end.`, 100);
    expect(long.length).toBeGreaterThan(1);
    expect(long.every(s => s.length <= 100)).toBe(true);
    expect(speechLang('English')).toBe('en-IN');
    expect(speechLang('Hindi')).toBe('hi-IN');
  });
});

describe('interviewer voice', () => {
  const voices = [
    { name: 'eSpeak English', lang: 'en-GB', localService: true, default: true },
    { name: 'Microsoft David Desktop - English (United States)', lang: 'en-US', localService: true, default: false },
    { name: 'Google UK English Female', lang: 'en-GB', localService: false, default: false },
    { name: 'Microsoft Neerja Online (Natural) - English (India)', lang: 'en-IN', localService: false, default: false },
    { name: 'Google हिन्दी', lang: 'hi-IN', localService: false, default: false },
  ];

  it('prefers a natural voice for the language and skips robotic ones', () => {
    expect(pickVoice(voices, 'en-IN')?.name).toMatch(/Neerja/);
    expect(pickVoice(voices.filter(v => !/Neerja/.test(v.name)), 'en-IN')?.name).toBe('Google UK English Female');
    expect(pickVoice(voices, 'hi-IN')?.name).toBe('Google हिन्दी');
    expect(voiceScore(voices[0], 'en-IN')).toBeLessThan(voiceScore(voices[2], 'en-IN'));
    expect(pickVoice(voices.slice(0, 1), 'ta-IN')).toBeNull();
  });

  const fakeSynth = () => {
    const spoken: { text: string; rate: number; voice?: string }[] = [];
    let current: any = null;
    let timer: any = null;
    const synth = {
      getVoices: () => voices,
      addEventListener: () => {},
      speak(u: any) { spoken.push({ text: u.text, rate: u.rate, voice: u.voice?.name }); current = u; timer = setTimeout(() => { current = null; u.onend?.(); }, 5); },
      cancel() { if (current) { clearTimeout(timer); const u = current; current = null; u.onend?.(); } },
    };
    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
    (window as any).SpeechSynthesisUtterance = function (this: any, t: string) { this.text = t; };
    return spoken;
  };

  it('speaks sentence by sentence with the device voice at 0.97x, and pause repeats the sentence', async () => {
    const spoken = fakeSynth();
    const states: string[] = [];
    const voice = new InterviewVoice({ lang: 'en-IN', geminiKey: () => undefined, preference: () => 'natural', onState: s => states.push(s) });
    const done = voice.speak('Good morning. Please be seated. Tell me about yourself.');
    await new Promise(r => setTimeout(r, 2));
    voice.pause();
    expect(voice.current.state).toBe('paused');
    voice.resume();
    await done;
    expect(spoken.map(s => s.text)).toEqual(['Good morning.', 'Good morning.', 'Please be seated.', 'Tell me about yourself.']);
    expect(spoken.every(s => s.rate === 0.97 && /Neerja/.test(s.voice || ''))).toBe(true);
    expect(states).toContain('paused');
    expect(states[states.length - 1]).toBe('idle');
  });

  it('stays silent when muted and stops at once', async () => {
    const spoken = fakeSynth();
    const voice = new InterviewVoice({ lang: 'en-IN', geminiKey: () => undefined, preference: () => 'device', onState: () => {} });
    voice.muted = true;
    await voice.speak('Hello there.');
    expect(spoken).toHaveLength(0);
    voice.muted = false;
    const p = voice.speak('One. Two. Three.');
    voice.stop();
    await p;
    expect(spoken.length).toBeLessThanOrEqual(1);
  });
});

describe('Gemini natural voice', () => {
  afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); resetSpeechRoutesForTests(); });

  it('builds both request shapes and finds the audio in either reply', () => {
    const inter = requestBody(SPEECH_ROUTES[0], 'Hello.') as any;
    expect(inter.model).toBe('gemini-3.8-flash-lite-tts');
    expect(inter.response_format).toEqual({ type: 'audio' });
    expect(inter.input[0].content[0].annotations[0].type).toBe('speech_metadata');
    const legacy = requestBody(SPEECH_ROUTES[3], 'Hello.') as any;
    expect(legacy.generationConfig.responseModalities).toEqual(['AUDIO']);
    const b64 = 'A'.repeat(100);
    expect(findAudio({ steps: [{ content: [{ type: 'audio', mime_type: 'audio/wav', data: b64 }] }] })).toEqual({ data: b64, mime: 'audio/wav' });
    expect(findAudio({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;rate=24000', data: b64 } }] } }] })?.mime).toBe('audio/L16;rate=24000');
  });

  it('skips a missing model, remembers the one that works, and rests models without quota', async () => {
    const calls: string[] = [];
    const audio = { steps: [{ content: [{ type: 'audio', mime_type: 'audio/wav', data: btoa('RIFF' + 'x'.repeat(80)) }] }] };
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => {
      const model = JSON.parse(init.body).model;
      calls.push(model);
      if (model === 'gemini-3.8-flash-lite-tts') return new Response('{}', { status: 404 });
      return new Response(JSON.stringify(audio), { status: 200 });
    }));
    const out = await geminiSpeech('Hello.', 'key');
    expect(String.fromCharCode(...out.bytes.slice(0, 4))).toBe('RIFF');
    expect(calls).toEqual(['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts']);
    await geminiSpeech('Again.', 'key');
    expect(calls[2]).toBe('gemini-3.8-flash-tts');

    // No free quota on any model: each is tried once, then all rest.
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 429 })));
    await expect(geminiSpeech('Hi.', 'key')).rejects.toThrow(/429/);
    expect((fetch as any).mock.calls).toHaveLength(3); // the 404 model is already resting
    await expect(geminiSpeech('Hi again.', 'key')).rejects.toThrow();
    expect((fetch as any).mock.calls).toHaveLength(3);
    // An invalid key stops at once.
    resetSpeechRoutesForTests();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })));
    await expect(geminiSpeech('Hi.', 'key')).rejects.toThrow(/401/);
    expect((fetch as any).mock.calls).toHaveLength(1);
  });
});
