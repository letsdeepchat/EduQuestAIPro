import { ThinkingLevel, newGoogleGenAI } from './sdk';
import type { UserPreferences } from '../types';
import { chatComplete, extractJSON, geminiFallbackModels, getBestKey, providerErrorMessage, withDeadline } from './aiService';
import { bytesToBase64 } from './voiceRecorder';

/**
 * Speech to text for recorded interview answers, then a light clean-up
 * (fillers, false starts, mis-hearings) that keeps the candidate's own words.
 * Free routes first, like the rest of the app: OpenRouter's free audio model,
 * then Gemini, then OpenAI's paid transcription.
 */

export const OPENROUTER_AUDIO_MODEL = 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free';
export const OPENAI_TRANSCRIBE_MODEL = 'gpt-4o-mini-transcribe';
const ROUTE_TIMEOUT_MS = 45000;

export interface Transcription { transcript: string; cleaned: string; via: string }

const CLEAN_RULES = `"cleaned": the same answer made easy to read: drop fillers (um, uh, like, you know), false starts and repeated words, and fix words that were clearly misheard. Keep the speaker's own words, meaning, order and language. Do not add facts, opinions or sentences, and do not answer the question for them.`;

export const transcribePrompt = (language: string, question?: string) =>
  `Transcribe this recording of a candidate answering an interview question${question ? `: "${question.slice(0, 300)}"` : ''}. They speak ${language}.
Return ONLY JSON: {"transcript": exactly what was said, ${CLEAN_RULES}}
If nothing was said, return empty strings.`;

/** The clean-up may only tidy: an empty or much longer result falls back to the raw words. */
export const safeCleaned = (transcript: string, cleaned: string): string => {
  const t = transcript.trim();
  const c = (cleaned || '').trim();
  if (!c || c.length > t.length * 1.5 + 40) return t;
  return c;
};

const toResult = (text: string, via: string): Transcription => {
  const data = extractJSON(text || '', null);
  const transcript = String(data?.transcript ?? (data ? '' : text) ?? '').trim();
  return { transcript, cleaned: safeCleaned(transcript, String(data?.cleaned ?? '')), via };
};

async function viaOpenRouter(key: string, b64: string, prompt: string, signal: AbortSignal): Promise<Transcription> {
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: OPENROUTER_AUDIO_MODEL,
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'input_audio', input_audio: { data: b64, format: 'wav' } }] }],
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(providerErrorMessage(body) || `OpenRouter HTTP ${res.status}`), { status: res.status });
  return toResult(body?.choices?.[0]?.message?.content || '', 'OpenRouter');
}

async function viaGemini(key: string, b64: string, prompt: string, signal: AbortSignal): Promise<Transcription> {
  const ai = await newGoogleGenAI({ apiKey: key });
  let last: unknown;
  for (const model of geminiFallbackModels().slice(0, 2)) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'audio/wav', data: b64 } }, { text: prompt }] }],
        config: { responseMimeType: 'application/json', abortSignal: signal, ...(/gemini-3/.test(model) ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}) },
      });
      return toResult(response.text || '', 'Gemini');
    } catch (err) {
      last = err;
      if (signal.aborted) break;
    }
  }
  throw last;
}

async function viaOpenAI(prefs: UserPreferences, key: string, wav: Uint8Array, question: string | undefined, signal: AbortSignal): Promise<Transcription> {
  const form = new FormData();
  form.append('file', new Blob([wav.slice().buffer], { type: 'audio/wav' }), 'answer.wav');
  form.append('model', OPENAI_TRANSCRIBE_MODEL);
  if (question) form.append('prompt', question.slice(0, 300));
  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', signal, headers: { Authorization: `Bearer ${key}` }, body: form });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(providerErrorMessage(body) || `OpenAI HTTP ${res.status}`), { status: res.status });
  const transcript = String(body?.text || '').trim();
  return { transcript, cleaned: transcript ? await cleanUpAnswer(prefs, transcript, question) : '', via: 'OpenAI' };
}

/** Text-only clean-up of a transcript (used when the transcriber could not tidy it itself). */
export async function cleanUpAnswer(prefs: UserPreferences, transcript: string, question?: string): Promise<string> {
  try {
    const reply = await chatComplete(prefs, 'You tidy transcripts of spoken interview answers. Reply with JSON only.', [{
      role: 'user',
      text: `${question ? `Question: "${question.slice(0, 300)}"\n` : ''}Transcript: "${transcript}"\nReturn ONLY JSON: {${CLEAN_RULES}}`,
    }], { json: true, fast: true, timeoutMs: 30000 });
    return safeCleaned(transcript, String(extractJSON(reply, {})?.cleaned || ''));
  } catch {
    return transcript; // the raw words are still a usable answer
  }
}

/** Transcribes a 16 kHz WAV answer, trying each route that has a key. */
export async function transcribeAnswer(prefs: UserPreferences, wav: Uint8Array, question?: string): Promise<Transcription> {
  const b64 = bytesToBase64(wav);
  const prompt = transcribePrompt(prefs.language || 'English', question);
  const routes: [string, (signal: AbortSignal) => Promise<Transcription>][] = [];
  const openrouter = getBestKey('openrouter', prefs);
  const google = getBestKey('google', prefs);
  const openai = getBestKey('openai', prefs);
  if (openrouter) routes.push(['OpenRouter', s => viaOpenRouter(openrouter, b64, prompt, s)]);
  if (google) routes.push(['Gemini', s => viaGemini(google, b64, prompt, s)]);
  if (openai) routes.push(['OpenAI', s => viaOpenAI(prefs, openai, wav, question, s)]);
  if (!routes.length) throw new Error('Voice answers need an OpenRouter, Gemini or OpenAI key. Add one in AI Core, or type your answer.');

  const failures: string[] = [];
  for (const [name, run] of routes) {
    try {
      // The route's own signal aborts on timeout, so the upload really stops.
      const result = await withDeadline(signal => run(signal), ROUTE_TIMEOUT_MS);
      if (result.transcript) return result;
      failures.push(`${name}: heard no speech`);
    } catch (err: any) {
      failures.push(`${name}: ${providerErrorMessage(err) || err?.message || 'failed'}`);
    }
  }
  throw new Error(`Could not turn the recording into text (${failures.join('; ')}). Try again, or type your answer.`);
}
