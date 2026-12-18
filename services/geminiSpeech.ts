/**
 * Natural (neural) interviewer voice from the Gemini text-to-speech models,
 * using the student's own Gemini key. Current models are served by the
 * Interactions API; older keys or regions may only have the generateContent
 * preview model, which is tried last. The first route that works is reused.
 */
import { fetchWithTimeout } from '../lib/async';

const BASE = 'https://generativelanguage.googleapis.com/v1beta';
/** One sentence of speech must arrive within this time, or the next route is tried. */
const SPEECH_TIMEOUT_MS = 30000;

export interface SpeechRoute { api: 'interactions' | 'generate'; model: string }

/** Lowest latency first. */
export const SPEECH_ROUTES: SpeechRoute[] = [
  { api: 'interactions', model: 'gemini-3.8-flash-lite-tts' },
  { api: 'interactions', model: 'gemini-3.8-flash-tts' },
  { api: 'interactions', model: 'gemini-3.1-flash-tts-preview' },
  { api: 'generate', model: 'gemini-2.5-flash-preview-tts' },
];

/** A mature, clear voice and a formal but warm delivery, for an interview board chairperson. */
export const INTERVIEWER_VOICE = 'Gacrux';
export const INTERVIEWER_STYLE = 'formal, calm and warm, like a senior interview board chairperson; measured pace with natural pauses';

const ROUTE_KEY = 'edu_quest_tts_route';

const loadRoute = (): SpeechRoute | null => {
  try {
    const r = JSON.parse(localStorage.getItem(ROUTE_KEY) || 'null');
    return r && SPEECH_ROUTES.some(x => x.api === r.api && x.model === r.model) ? r : null;
  } catch {
    return null;
  }
};
const saveRoute = (r: SpeechRoute | null) => {
  try {
    if (r) localStorage.setItem(ROUTE_KEY, JSON.stringify(r));
    else localStorage.removeItem(ROUTE_KEY);
  } catch { /* storage full or blocked */ }
};

export class SpeechHttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export const requestBody = (route: SpeechRoute, text: string, voice = INTERVIEWER_VOICE, style = INTERVIEWER_STYLE) =>
  route.api === 'interactions'
    ? {
        model: route.model,
        input: [{ type: 'user_input', content: [{ type: 'text', text, annotations: [{ type: 'speech_metadata', style }] }] }],
        response_format: { type: 'audio' },
        generation_config: { speech_config: [{ voice }] },
      }
    : {
        contents: [{ parts: [{ text: `Say in a ${style} tone: ${text}` }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
        },
      };

/** Finds the base64 audio in either response shape. */
export const findAudio = (json: any): { data: string; mime: string } | null => {
  let found: { data: string; mime: string } | null = null;
  const walk = (node: any, depth: number) => {
    if (found || !node || typeof node !== 'object' || depth > 8) return;
    const mime = node.mime_type || node.mimeType || '';
    if (typeof node.data === 'string' && node.data.length > 64 && (/audio/i.test(mime) || node.type === 'audio')) {
      found = { data: node.data, mime: mime || 'audio/wav' };
      return;
    }
    for (const v of Object.values(node)) walk(v, depth + 1);
  };
  walk(json, 0);
  return found;
};

const base64ToBytes = (b64: string) => {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
};

async function callRoute(route: SpeechRoute, text: string, key: string, signal?: AbortSignal) {
  const url = route.api === 'interactions' ? `${BASE}/interactions` : `${BASE}/models/${route.model}:generateContent`;
  const res = await fetchWithTimeout(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify(requestBody(route, text)),
    signal,
  }, SPEECH_TIMEOUT_MS);
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new SpeechHttpError(res.status, `Gemini speech ${route.model}: ${res.status} ${body.slice(0, 200)}`);
  }
  const audio = findAudio(await res.json());
  if (!audio) throw new SpeechHttpError(502, `Gemini speech ${route.model}: no audio in reply`);
  return { bytes: base64ToBytes(audio.data), mime: audio.mime };
}

/** Models that failed recently (no free quota, missing, not allowed), skipped until the time given. */
const blockedUntil = new Map<string, number>();
const BLOCK_MS = { quota: 10 * 60 * 1000, missing: 24 * 60 * 60 * 1000 };

export const resetSpeechRoutesForTests = () => blockedUntil.clear();

/**
 * Audio for one sentence. Tries the remembered route, then the others. Each
 * model has its own quota, so a model without free quota (429) or one that is
 * missing for this key (400/403/404) is skipped for a while and the next one
 * is tried; an invalid key (401) ends the attempt.
 */
export async function geminiSpeech(text: string, key: string, signal?: AbortSignal): Promise<{ bytes: Uint8Array; mime: string }> {
  const remembered = loadRoute();
  const ordered = remembered ? [remembered, ...SPEECH_ROUTES.filter(r => r.model !== remembered.model)] : SPEECH_ROUTES;
  const now = Date.now();
  const routes = ordered.filter(r => (blockedUntil.get(r.model) || 0) <= now);
  let last: unknown = new Error('Gemini speech is resting after recent failures');
  for (const route of routes) {
    try {
      const out = await callRoute(route, text, key, signal);
      if (!remembered || remembered.model !== route.model) saveRoute(route);
      return out;
    } catch (err) {
      last = err;
      if (signal?.aborted) throw err;
      const status = err instanceof SpeechHttpError ? err.status : Number((err as any)?.status) || 0; // 504: this route timed out
      if (remembered && route.model === remembered.model) saveRoute(null);
      if (status === 401 || status === 0) break; // bad key or offline: no model will work
      blockedUntil.set(route.model, Date.now() + (status === 429 || status >= 500 ? BLOCK_MS.quota : BLOCK_MS.missing));
    }
  }
  throw last instanceof Error ? last : new Error('Gemini speech unavailable');
}

/** WAV is decoded by the browser; raw L16 (24 kHz mono) is converted by hand. */
export async function toAudioBuffer(ctx: AudioContext, bytes: Uint8Array, mime: string): Promise<AudioBuffer> {
  const isWav = bytes.length > 12 && String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) === 'RIFF';
  if (isWav || /mpeg|mp3|ogg|opus|webm/i.test(mime)) {
    return ctx.decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  }
  const rate = Number((mime.match(/rate=(\d+)/) || [])[1]) || 24000;
  const samples = Math.floor(bytes.byteLength / 2);
  const view = new DataView(bytes.buffer, bytes.byteOffset, samples * 2);
  const buffer = ctx.createBuffer(1, samples, rate);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < samples; i++) channel[i] = view.getInt16(i * 2, true) / 32768;
  return buffer;
}
