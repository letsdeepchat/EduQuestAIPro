
import { RpmPacer, backoffDelay, sleep } from '../lib/async';
import { Type, ThinkingLevel, newGoogleGenAI, newAnthropic, newOpenAI, newMistral, type GoogleGenAI } from "./sdk";
import { requestKey, shareInFlight } from './inflight';
import { allowsBackground, countFreeRequest, freeAllowance, markFreeAllowanceSpent, setFreeAllowance } from './aiBudget';
import { healthyFirst, markHealthy, markSlow, SLOW_AFTER_MS } from './modelHealth';
import { readKeysRaw } from './storage/keyVault';
import { JsonObjectStream } from './jsonStream';
import { normalizeSyllabus } from './syllabus';
import { Question, QuestionKind, Topic, UserPreferences, SyllabusData, AIConfig, AIKeyEntry, AIProvider } from "../types";

// --- API Key Management Logic ---

export interface LastAIUsage {
  provider: AIProvider;
  model: string;
  keyMasked: string;
  timestamp: number;
}

let lastAIUsage: LastAIUsage | null = null;

export const getLastAIUsage = () => lastAIUsage;

interface KeyState {
  usageCount: number;
  isInvalid: boolean;
  /** Epoch ms until which the key is out of quota, per model ('*' = every model). */
  exhaustedUntil: Record<string, number>;
}

const ANY_MODEL = '*';
const keyStates = new Map<string, KeyState>();

export const resetKeyStates = () => {
  keyStates.clear();
};

/** Lift every quota pause (used by Retry). Keys the provider rejected stay rejected. */
export const clearCooldowns = () => {
  keyStates.forEach(state => { state.exhaustedUntil = {}; });
};

/** Pauses longer than this are daily limits or empty balances: only the student's Retry lifts them. */
const SHORT_PAUSE_MS = 15 * 60 * 1000;
/** Lift the per-minute pauses only, so a request doesn't walk through a chain that is out for the day. */
const clearShortCooldowns = () => {
  const limit = Date.now() + SHORT_PAUSE_MS;
  keyStates.forEach(state => {
    state.exhaustedUntil = Object.fromEntries(Object.entries(state.exhaustedUntil).filter(([, until]) => until > limit));
  });
};

const getKeyState = (key: string): KeyState => {
  if (!keyStates.has(key)) {
    keyStates.set(key, { usageCount: 0, isInvalid: false, exhaustedUntil: {} });
  }
  return keyStates.get(key)!;
};

const isKeyExhausted = (key: string, model?: string): boolean => {
  const until = getKeyState(key).exhaustedUntil;
  const now = Date.now();
  return (until[ANY_MODEL] || 0) > now || (!!model && (until[model] || 0) > now);
};

const markKeyExhausted = (key: string, scope: string, cooldownMs: number) => {
  const state = getKeyState(key);
  state.exhaustedUntil[scope] = Date.now() + cooldownMs;
  console.warn(`[AI] key out of quota for ${scope === ANY_MODEL ? 'all models' : scope}, switching`);
};

const markKeyInvalid = (key: string) => {
  const state = getKeyState(key);
  state.isInvalid = true;
  console.warn('[AI] a key was rejected by its provider, switching');
};

/**
 * How long a quota error should take a key (or one model on it) out of
 * rotation. Free-tier 429s are mostly per-minute limits, so a short cool-down
 * lets the student's free Gemini quota be used again instead of burning paid
 * backup credit for the rest of the session.
 */
export const quotaCooldown = (provider: AIProvider, model: string | undefined, err: any): { scope: string; ms: number } => {
  const text = String(err?.message || err || '');
  const scope = model || ANY_MODEL;
  // OpenRouter: an empty balance only blocks paid models; :free models keep working.
  if (provider === 'openrouter' && getErrorStatus(err) === 402) return { scope, ms: Infinity };
  // OpenRouter's own free-model limits (per minute / per day) cover every free model on the key.
  if (provider === 'openrouter' && /free-models-per-(min|day)/i.test(text)) {
    const resetAt = Number(err?.headers?.['x-ratelimit-reset'] ?? (typeof err?.headers?.get === 'function' ? err.headers.get('x-ratelimit-reset') : NaN));
    const midnight = new Date();
    midnight.setUTCHours(24, 0, 0, 0);
    const fallback = /per-day/i.test(text) ? midnight.getTime() - Date.now() : 60 * 1000;
    return { scope: ANY_MODEL, ms: Number.isFinite(resetAt) && resetAt > Date.now() ? Math.min(resetAt - Date.now(), 24 * 60 * 60 * 1000) : fallback };
  }
  // Paid providers: an empty balance blocks every model until the student tops up.
  if (provider !== 'google' && provider !== 'openrouter' && (getErrorStatus(err) === 402 || /credit balance|insufficient_quota|billing|exceeded your current quota/i.test(text))) {
    return { scope: ANY_MODEL, ms: Infinity };
  }
  // OpenRouter sends X-RateLimit-Reset (epoch ms) with its own 429s.
  const reset = Number(err?.headers?.['x-ratelimit-reset'] ?? (typeof err?.headers?.get === 'function' ? err.headers.get('x-ratelimit-reset') : NaN));
  if (Number.isFinite(reset) && reset > Date.now()) return { scope, ms: Math.min(reset - Date.now(), 24 * 60 * 60 * 1000) };
  // Gemini "limit: 0": this model has no free tier at all (e.g. Pro previews).
  if (/limit:\s*0\b/.test(text)) return { scope, ms: Infinity };
  if (/per\s*day|perday|daily/i.test(text)) return { scope, ms: 60 * 60 * 1000 };
  const retry = text.match(/retry(?:Delay)?["'\s:]*(?:in\s*)?"?(\d+(?:\.\d+)?)\s*s/i);
  if (retry) return { scope, ms: Math.max(5, Math.min(600, Number(retry[1]))) * 1000 };
  return { scope, ms: 60 * 1000 };
};

const incrementUsage = (key: string) => {
  const state = getKeyState(key);
  state.usageCount++;
};

const getEnvValue = (key: string): string | undefined => {
  try {
    // This static access will be replaced by Vite if defined in vite.config.ts
    if (key === 'GEMINI_API_KEY') return process.env.GEMINI_API_KEY;
    if (key === 'GOOGLE_MAPS_PLATFORM_KEY') return process.env.GOOGLE_MAPS_PLATFORM_KEY;
    if (key === 'API_KEY') return process.env.API_KEY;
    if (key === 'OPENAI_API_KEY') return process.env.OPENAI_API_KEY;
    if (key === 'ANTHROPIC_API_KEY') return process.env.ANTHROPIC_API_KEY;
    if (key === 'OPENROUTER_API_KEY') return process.env.OPENROUTER_API_KEY;
    if (key === 'MISTRAL_API_KEY') return process.env.MISTRAL_API_KEY;
    if (key === 'DEEPSEEK_API_KEY') return process.env.DEEPSEEK_API_KEY;
    if (key === 'GROQ_API_KEY') return process.env.GROQ_API_KEY;
    if (key === 'META_API_KEY') return process.env.META_API_KEY;
  } catch (e) {}

  try {
    // Fallback to dynamic access if process is polyfilled or available globally
    const proc = (window as any).process;
    if (proc?.env && typeof proc.env === 'object') {
      return proc.env[key];
    }
  } catch (e) {}

  return undefined;
};

// ---------------------------------------------------------------------------
// Error classification (status code first, message text only as a fallback)
// ---------------------------------------------------------------------------

export type AIErrorKind = 'quota' | 'auth' | 'network' | 'unavailable' | 'other';

export interface GeminiModelInfo { id: string; displayName: string; description?: string }

export interface KeyCheckResult {
  valid: boolean;
  error?: string;
  kind?: AIErrorKind;
  /** Note shown on success, e.g. which model answered. */
  note?: string;
  /** Gemini only: models this key can call, newest first. */
  models?: GeminiModelInfo[];
  /** Gemini only: the model that was test-called. */
  probedModel?: string;
}

/** Best-effort HTTP status from SDK errors, fetch results or JSON error bodies. */
export const getErrorStatus = (err: any): number | undefined => {
  if (!err) return undefined;
  for (const v of [err.status, err.statusCode, err.code, err.error?.code, err.response?.status]) {
    if (typeof v === 'number' && v >= 100 && v < 600) return v;
  }
  const msg = typeof err === 'string' ? err : err.message;
  if (typeof msg === 'string') {
    try {
      const code = JSON.parse(msg)?.error?.code;
      if (typeof code === 'number') return code;
    } catch { /* not JSON */ }
    const m = msg.match(/^\s*(?:got status:?\s*)?(\d{3})\b/i);
    if (m) return Number(m[1]);
  }
  return undefined;
};

const errorText = (err: any): string => {
  if (!err) return '';
  if (typeof err === 'string') return err;
  return String(err.message || err.error?.message || '');
};

const INVALID_KEY_RE = /api[_ ]?key[_ ]?invalid|api key not valid|invalid[ _]api[ _]key|incorrect api key|invalid x-api-key|authentication_error|unauthorized/i;
const OUT_OF_CREDIT_HARD_RE = /credit balance|insufficient_quota|requires more credits|payment required/i;
const OUT_OF_CREDIT_RE = /credit balance|insufficient_quota|exceeded your current quota|billing|resource_exhausted|quota/i;
const NETWORK_RE = /failed to fetch|networkerror|network error|load failed|err_internet|err_name_not_resolved|timed out|timeout|aborted/i;

export const classifyError = (err: any): AIErrorKind => {
  const status = getErrorStatus(err);
  const text = errorText(err);
  if (status === 429 || status === 402) return 'quota';
  if (status === 401 || status === 403) return 'auth';
  if (status === 400) {
    if (INVALID_KEY_RE.test(text)) return 'auth';
    // Anthropic reports an empty prepaid balance as a 400.
    if (/credit balance/i.test(text)) return 'quota';
    return 'other';
  }
  if (status !== undefined && status >= 500) return 'unavailable';
  if (status !== undefined) return 'other';
  // No status: the request never got an HTTP response, or the SDK hid it.
  if (err instanceof TypeError || err?.name === 'AbortError' || NETWORK_RE.test(text)) return 'network';
  if (INVALID_KEY_RE.test(text)) return 'auth';
  if (OUT_OF_CREDIT_RE.test(text)) return 'quota';
  return 'other';
};

const providerMessageFrom = (body: any): string => {
  if (!body) return '';
  if (typeof body === 'string') return body.slice(0, 300);
  return String(body.error?.message || body.message || '').slice(0, 300);
};

/**
 * The provider's own error text from any SDK or fetch error: Gemini puts a
 * JSON body in `message`, Anthropic/OpenAI SDKs keep the body in `error`.
 */
/** The JSON error body behind an SDK error or fetch reply, if there is one. */
const errorBody = (err: any): any => {
  if (!err || typeof err !== 'object') return undefined;
  if (err.error && typeof err.error === 'object') return err.error.error ? err.error : { error: err.error };
  const msg = String(err.message || '');
  const jsonStart = msg.indexOf('{');
  if (jsonStart < 0) return undefined;
  try { return JSON.parse(msg.slice(jsonStart)); } catch { return undefined; }
};

/**
 * Which Google quota was hit, from the google.rpc.QuotaFailure detail that
 * Gemini attaches to a 429, e.g. "generate_content_search_request_paid,
 * limit 0". This is what tells a search-grounding limit from a model limit.
 */
export const geminiQuotaDetails = (bodyOrErr: any): string => {
  const body = bodyOrErr?.error?.details ? bodyOrErr : errorBody(bodyOrErr);
  const details: any[] = body?.error?.details || [];
  const parts: string[] = [];
  for (const d of details) {
    if (!String(d?.['@type'] || '').includes('QuotaFailure')) continue;
    for (const v of d.violations || []) {
      const metric = String(v.quotaMetric || v.quotaId || '').replace(/^generativelanguage\.googleapis\.com\//, '');
      if (!metric) continue;
      const model = v.quotaDimensions?.model ? ` for ${v.quotaDimensions.model}` : '';
      const limit = v.quotaValue !== undefined ? `, limit ${v.quotaValue}` : '';
      parts.push(`${metric}${model}${limit}`);
    }
  }
  return parts.length ? `quota: ${Array.from(new Set(parts)).join('; ')}` : '';
};

export const providerErrorMessage = (err: any): string => {
  if (!err) return '';
  if (typeof err === 'string') return err.slice(0, 300);
  const body = errorBody(err);
  const inner = body?.error?.message || body?.message || err.error?.message;
  const base = typeof inner === 'string' && inner
    ? inner
    : String(err.message || '').replace(/^\s*\d{3}\s+/, '');
  const quota = geminiQuotaDetails(body);
  return `${base.trim().slice(0, 300)}${quota ? ` [${quota}]` : ''}`;
};

/** Google says so explicitly when a key's project has no billing. */
export const isGeminiFreeTierMessage = (text: string) => /free[_ ]tier/i.test(text);

const GEMINI_FREE_TIER_HINT = 'Google reports this key as free tier (no billing on its Google Cloud project), so paid-only models are refused. Enable billing for that project, or pick a Flash model.';

/** Human message for a key check, keyed on the real HTTP status. */
export const describeKeyCheckFailure = (status: number | undefined, body?: any, cause?: any): string => {
  const quota = geminiQuotaDetails(body);
  const detail = `${providerMessageFrom(body)}${quota ? ` [${quota}]` : ''}`;
  if (status === undefined) {
    if (cause?.name === 'AbortError') return 'Network error: the provider did not answer in time. Check your connection and try again.';
    return 'Network error: could not reach the provider. Check your internet connection and try again.';
  }
  const kind = classifyError({ status, message: detail });
  const said = detail ? ` Provider says: "${detail}"` : '';
  if (kind === 'auth' || status === 400) {
    if (status === 403) return `Key not allowed (HTTP 403). The key may be restricted or the API not enabled for its project.${said}`;
    if (kind === 'auth') return `Invalid API key (HTTP ${status}). Check that you copied the whole key.${said}`;
    if (kind === 'quota') return `No credit left (HTTP ${status}).${said}`;
    return `Request rejected (HTTP 400).${said}`;
  }
  if (kind === 'quota') {
    return `Quota exceeded (HTTP ${status}).${said}${isGeminiFreeTierMessage(detail) ? ` ${GEMINI_FREE_TIER_HINT}` : ''}`;
  }
  if (kind === 'unavailable') return `Provider temporarily unavailable (HTTP ${status}). Try again shortly.${said}`;
  if (status === 404) return `Model not found for this key (HTTP 404).${said}`;
  return `Unexpected response (HTTP ${status}).${said}`;
};

const KEY_CHECK_TIMEOUT_MS = 15000;

/** Calls a provider's free "list models" endpoint; no tokens or credit are spent. */
const checkKeyViaModelsList = async (url: string, headers: Record<string, string>): Promise<KeyCheckResult> => {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
  const timer = controller ? setTimeout(() => controller.abort(), KEY_CHECK_TIMEOUT_MS) : undefined;
  try {
    const res = await fetch(url, { method: 'GET', headers, signal: controller?.signal });
    if (res.ok) return { valid: true };
    let body: any = undefined;
    try { body = await res.json(); } catch { /* non-JSON error body */ }
    return {
      valid: false,
      error: describeKeyCheckFailure(res.status, body),
      kind: classifyError({ status: res.status, message: providerMessageFrom(body) }),
    };
  } catch (err: any) {
    return { valid: false, error: describeKeyCheckFailure(undefined, undefined, err), kind: 'network' };
  } finally {
    if (timer) clearTimeout(timer);
  }
};

// --- Live Gemini model list ------------------------------------------------

const GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta';
const GEMINI_MODELS_CACHE = 'edu_quest_gemini_models';
// Embeddings, image/video/audio/speech and other non-chat models.
const GEMINI_NON_CHAT_RE = /embed|aqa|imagen|veo|tts|image|audio|live|robotics|computer-use|learnlm|gemma|lyria|native/i;

const geminiVersion = (id: string): number => {
  const m = id.match(/gemini-(\d+(?:\.\d+)?)/i);
  return m ? parseFloat(m[1]) : NaN;
};
const geminiTier = (id: string): number => (/lite/i.test(id) ? 1 : /flash/i.test(id) ? 2 : /pro|ultra/i.test(id) ? 3 : 0);

/**
 * Chat-capable models from a models.list response, newest first: higher
 * version, then Pro over Flash over Flash-Lite, explicit ids over "-latest"
 * aliases, stable over preview. Models whose id has no version (aliases,
 * code names) stay in the list so they can still be picked.
 */
export const rankGeminiModels = (models: any[]): GeminiModelInfo[] => {
  const chat: GeminiModelInfo[] = (models || [])
    .filter(m => typeof m?.name === 'string' && (m.supportedGenerationMethods || []).includes('generateContent'))
    .map(m => ({ id: m.name.replace(/^models\//, ''), displayName: m.displayName || m.name.replace(/^models\//, ''), description: m.description }))
    .filter(m => !GEMINI_NON_CHAT_RE.test(m.id));
  const versions = chat.map(m => geminiVersion(m.id)).filter(Number.isFinite);
  const maxVersion = versions.length ? Math.max(...versions) : 0;
  const score = (id: string) => {
    const v = geminiVersion(id);
    if (Number.isFinite(v)) return v;
    return /-latest$/i.test(id) ? maxVersion : -1;
  };
  const alias = (id: string) => (/-latest$/i.test(id) ? 1 : 0);
  const preview = (id: string) => (/preview|exp/i.test(id) ? 1 : 0);
  // Google's own description flags specialised models (e.g. built for
  // robotics); keep them selectable but below the general-purpose ones.
  const specialised = (m: GeminiModelInfo) => (/robot|embodied|spatial/i.test(`${m.displayName} ${m.description || ''}`) ? 1 : 0);
  return chat.sort((a, b) =>
    specialised(a) - specialised(b) ||
    score(b.id) - score(a.id) ||
    geminiTier(b.id) - geminiTier(a.id) ||
    alias(a.id) - alias(b.id) ||
    preview(a.id) - preview(b.id) ||
    a.id.localeCompare(b.id));
};

export const getCachedGeminiModels = (): GeminiModelInfo[] => {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(GEMINI_MODELS_CACHE) : null;
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed?.models) ? parsed.models : [];
  } catch {
    return [];
  }
};

const saveGeminiModelCache = (models: GeminiModelInfo[]) => {
  try {
    localStorage.setItem(GEMINI_MODELS_CACHE, JSON.stringify({ at: Date.now(), models }));
  } catch { /* storage unavailable */ }
};

/** Gemini models to try after the chosen one: newest Flash models this key can use. */
export const geminiFallbackModels = (): string[] => {
  const live = getCachedGeminiModels().filter(m => geminiTier(m.id) === 2 || geminiTier(m.id) === 1).map(m => m.id);
  return live.length ? live.slice(0, 3) : GEMINI_FREE_MODELS;
};

const fetchWithTimeout = async (url: string, init: RequestInit): Promise<Response> => {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
  const timer = controller ? setTimeout(() => controller.abort(), KEY_CHECK_TIMEOUT_MS) : undefined;
  try {
    return await fetch(url, { ...init, signal: controller?.signal });
  } finally {
    if (timer) clearTimeout(timer);
  }
};

const readJson = async (res: Response) => {
  try { return await res.json(); } catch { return undefined; }
};

/**
 * Checks a Gemini key the way the app will use it: list the models the key
 * can see (no tokens), then send one tiny prompt to the chosen model (or the
 * newest one), so a model the key can't use is caught here, with Google's
 * exact reason, instead of in the middle of a test.
 */
/** Lists the chat models a Gemini key can use (no tokens spent) and caches them. */
export const listGeminiModels = async (key: string): Promise<{ models?: GeminiModelInfo[]; result?: KeyCheckResult }> => {
  try {
    const res = await fetchWithTimeout(`${GEMINI_API}/models?pageSize=1000`, { method: 'GET', headers: { 'x-goog-api-key': key.trim() } });
    const body = await readJson(res);
    if (!res.ok) {
      console.warn('[key check] Gemini models.list', res.status, body);
      return { result: { valid: false, error: describeKeyCheckFailure(res.status, body), kind: classifyError({ status: res.status, message: providerMessageFrom(body) }) } };
    }
    const models = rankGeminiModels(body?.models || []);
    if (models.length) saveGeminiModelCache(models);
    return { models };
  } catch (err: any) {
    return { result: { valid: false, error: describeKeyCheckFailure(undefined, undefined, err), kind: 'network' } };
  }
};

const probeGeminiModel = async (key: string, model: string, withSearch = false): Promise<{ ok: boolean; status?: number; body?: any; err?: any }> => {
  try {
    const payload: any = withSearch
      ? { contents: [{ role: 'user', parts: [{ text: 'Use Google Search: what is today\'s date? Answer in five words.' }] }], tools: [{ google_search: {} }], generationConfig: { maxOutputTokens: 256 } }
      : { contents: [{ role: 'user', parts: [{ text: 'Reply with the word OK.' }] }], generationConfig: { maxOutputTokens: 64 } };
    const res = await fetchWithTimeout(`${GEMINI_API}/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.ok) return { ok: true, status: res.status };
    const body = await readJson(res);
    console.warn(`[key check] Gemini ${model} generateContent`, res.status, body);
    return { ok: false, status: res.status, body };
  } catch (err) {
    return { ok: false, err };
  }
};

/**
 * Checks a Gemini key the way the app will use it: list the models the key
 * can see (no tokens), then send one tiny prompt to the chosen model, so a
 * model the key can't use is caught here, with Google's exact reason, rather
 * than in the middle of a test. Without a chosen model the newest is tried,
 * and if the key can't use it, the newest Flash model.
 */
const checkGeminiKey = async (key: string, model?: string): Promise<KeyCheckResult> => {
  const listed = await listGeminiModels(key);
  if (listed.result) return listed.result;
  const models = listed.models || [];

  const candidates = model
    ? [model]
    : [models[0]?.id, models.find(m => m.id !== models[0]?.id && geminiTier(m.id) === 2)?.id].filter((m): m is string => !!m);
  if (candidates.length === 0) return { valid: true, models, note: 'Key works.' };

  let firstFailure: { model: string; status?: number; body?: any; err?: any } | undefined;
  for (const candidate of candidates) {
    const probe = await probeGeminiModel(key, candidate);
    if (probe.ok) {
      let note = firstFailure
        ? `Key works with ${candidate}. ${firstFailure.model} refused it: ${describeKeyCheckFailure(firstFailure.status, firstFailure.body, firstFailure.err)}`
        : `Key works with ${candidate}.`;
      // Syllabus research also uses Google Search, which has its own quota.
      const search = await probeGeminiModel(key, candidate, true);
      if (search.ok) {
        clearSearchGroundingOff(key);
        note += ' Web search grounding works.';
      } else if (search.status !== undefined) {
        const reason = describeKeyCheckFailure(search.status, search.body);
        markSearchGroundingOff(key, `Google refused web search for this key: ${reason}`);
        note += ` Web search grounding is not available for this key, so syllabi will come from the model's own knowledge. Google said: ${reason}`;
      }
      return { valid: true, models, probedModel: candidate, note };
    }
    firstFailure = firstFailure || { model: candidate, ...probe };
    const kind = classifyError({ status: probe.status, message: providerMessageFrom(probe.body) });
    if (probe.status === undefined || kind === 'auth') break; // another model won't help
  }
  const f = firstFailure!;
  const network = f.status === undefined;
  return {
    valid: false,
    models,
    probedModel: f.model,
    kind: network ? 'network' : classifyError({ status: f.status, message: providerMessageFrom(f.body) }),
    error: network
      ? describeKeyCheckFailure(undefined, undefined, f.err)
      : `Key accepted, but ${f.model} answered: ${describeKeyCheckFailure(f.status, f.body)}`,
  };
};

// --- OpenRouter ---------------------------------------------------------------

const OPENROUTER_API = 'https://openrouter.ai/api/v1';
const OPENROUTER_MODELS_CACHE = 'edu_quest_openrouter_models';

export interface OpenRouterModelInfo { id: string; name: string; free: boolean; context?: number; /** Reads images (Lens, photo OCR). */ vision?: boolean }

/**
 * OpenRouter free chat models in the order they are tried (checked Dec 2026).
 * NVIDIA Nemotron comes first; openrouter/free (OpenRouter's own router, which
 * picks any free model) follows the Nemotron models. Models missing from the
 * live catalogue are skipped.
 */
export const OPENROUTER_FREE_MODELS = [
  'nvidia/nemotron-3.5-super-vl:free',
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'nvidia/nemotron-3.5-lightning:free',
  'openrouter/free',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
  'baidu/ernie-5.5-flash-preview:free',
  'google/gemma-4-31b-it:free',
  'google/gemma-4-26b-a4b-it:free',
  'particle-ai/particle-1:free',
  'recursive/flint-v1.1:free',
];
/** The quick tier tried first for the first syllabus and first questions. */
export const OPENROUTER_FAST_MODEL = 'nvidia/nemotron-3.5-lightning:free';
/** How many OpenRouter free models one request may cycle through before Gemini. */
export const OPENROUTER_MAX_FALLBACKS = 10;

/**
 * EduQuestAI only uses OpenRouter's free models: the free router and ":free"
 * variants. Paid models are never listed, saved or called.
 */
export const OPENROUTER_FREE_ROUTER = 'openrouter/free';
export const isOpenRouterFreeModel = (id?: string | null): boolean =>
  !!id && (id === OPENROUTER_FREE_ROUTER || /:free$/.test(id));

/** Swaps a paid OpenRouter model for the free router; other providers are left alone. */
export const sanitizeAIConfig = <T extends { provider: AIProvider; model: string } | null | undefined>(config: T): T => {
  if (config && config.provider === 'openrouter' && !isOpenRouterFreeModel(config.model)) {
    return { ...config, model: OPENROUTER_FREE_ROUTER } as T;
  }
  return config;
};

// Embeddings, rerankers, classifiers and tool-call-only models can't write an exam.
const OPENROUTER_NON_CHAT_RE = /embed|rerank|decider|toolcall|guard|moderation|tts|whisper|image|audio/i;

/** Free chat models from GET /models in try order: the known list first (Nemotron leads), then other ":free" models, largest context first. Paid models are dropped. */
export const rankOpenRouterModels = (data: any[]): OpenRouterModelInfo[] => {
  const models = (data || [])
    .filter(m => typeof m?.id === 'string' && isOpenRouterFreeModel(m.id) && !OPENROUTER_NON_CHAT_RE.test(m.id))
    .filter(m => !m.architecture?.output_modalities || m.architecture.output_modalities.includes('text'))
    .map(m => {
      const prompt = Number(m.pricing?.prompt);
      const completion = Number(m.pricing?.completion);
      return {
        id: m.id as string,
        name: (m.name || m.id) as string,
        free: m.id === 'openrouter/free' || m.id.endsWith(':free') || (prompt === 0 && completion === 0),
        context: Number(m.context_length) || undefined,
        vision: Array.isArray(m.architecture?.input_modalities) ? m.architecture.input_modalities.includes('image') : undefined,
        router: prompt < 0,
      };
    });
  const known = (id: string) => { const i = OPENROUTER_FREE_MODELS.indexOf(id); return i < 0 ? OPENROUTER_FREE_MODELS.length : i; };
  const rank = (m: { id: string; free: boolean; router: boolean }) => (m.free ? 1 : m.router ? 3 : 2);
  return models
    .sort((a, b) => known(a.id) - known(b.id) || rank(a) - rank(b) || (b.context || 0) - (a.context || 0) || a.id.localeCompare(b.id))
    .map(({ router: _r, ...m }) => m);
};

export const getCachedOpenRouterModels = (): OpenRouterModelInfo[] => {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(OPENROUTER_MODELS_CACHE) : null;
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed?.models) ? parsed.models.filter((m: OpenRouterModelInfo) => isOpenRouterFreeModel(m?.id)) : [];
  } catch {
    return [];
  }
};

/** Loads OpenRouter's model catalogue (no key needed) and caches it. */
export const listOpenRouterModels = async (): Promise<OpenRouterModelInfo[]> => {
  try {
    // max_price=0 asks OpenRouter for free models only; the list is filtered again here.
    const res = await fetchWithTimeout(`${OPENROUTER_API}/models?max_price=0`, { method: 'GET' });
    if (!res.ok) return [];
    const body = await readJson(res);
    const models = rankOpenRouterModels(body?.data || []);
    if (models.length) {
      try { localStorage.setItem(OPENROUTER_MODELS_CACHE, JSON.stringify({ at: Date.now(), models })); } catch { /* ignore */ }
    }
    return models;
  } catch {
    return [];
  }
};

/** OpenRouter models to try after the chosen one: free ones only (Nemotron first), so a fallback never costs money. */
export const openRouterFallbackModels = (): string[] => {
  const live = getCachedOpenRouterModels().map(m => m.id);
  const list = live.length ? [...OPENROUTER_FREE_MODELS.filter(id => id === OPENROUTER_FREE_ROUTER || live.includes(id)), ...live] : OPENROUTER_FREE_MODELS;
  return Array.from(new Set(list)).filter(isOpenRouterFreeModel).slice(0, OPENROUTER_MAX_FALLBACKS);
};

/** GET /key: authenticates the key and reports today's free-model allowance. */
const checkOpenRouterKey = async (key: string): Promise<KeyCheckResult> => {
  try {
    const res = await fetchWithTimeout(`${OPENROUTER_API}/key`, { method: 'GET', headers: { Authorization: `Bearer ${key}` } });
    const body = await readJson(res);
    if (!res.ok) {
      return { valid: false, error: describeKeyCheckFailure(res.status, body), kind: classifyError({ status: res.status, message: providerMessageFrom(body) }) };
    }
    const d = body?.data || {};
    const free = d.free_model_daily_requests;
    const parts = ['Key works.'];
    if (free && Number.isFinite(Number(free.limit))) {
      setFreeAllowance(key, Number(free.used), Number(free.limit));
      parts.push(`Free-model requests today: ${free.used ?? 0} of ${free.limit} used.`);
      if (Number(free.remaining) === 0) parts.push("Today's free requests are used up, so requests go to your next provider.");
    }
    parts.push('Only free models are used.');
    listOpenRouterModels().catch(() => {});
    return { valid: true, note: parts.join(' ') };
  } catch (err: any) {
    return { valid: false, error: describeKeyCheckFailure(undefined, undefined, err), kind: 'network' };
  }
};

const ALLOWANCE_CHECK_EVERY_MS = 60 * 60 * 1000;
let allowanceCheckedAt = 0;

/** Reads today's free allowance from OpenRouter (at most hourly; costs no model request). Never throws. */
export const refreshFreeAllowance = async (prefs: UserPreferences): Promise<void> => {
  const key = getBestKey('openrouter', prefs);
  if (!key || Date.now() - allowanceCheckedAt < ALLOWANCE_CHECK_EVERY_MS) return;
  allowanceCheckedAt = Date.now();
  await checkOpenRouterKey(key);
};

/** May background work send another request now? Keeps part of the free daily allowance for the waiting student. */
export const backgroundAllowed = (prefs: UserPreferences, requests = 1): boolean => {
  const first = getProviderChain(prefs)[0];
  if (!first) return false;
  const key = getBestKey(first.provider, prefs, first.model);
  return !!key && (first.provider !== 'openrouter' || allowsBackground(key, requests));
};

/**
 * Validates an API key with a lightweight request that spends no tokens.
 * Gemini, Claude and OpenAI use their "list models" endpoints, so a valid key
 * passes even when a particular model has no free-tier quota. "Quota
 * exceeded" is only reported for a real HTTP 429.
 */
export const validateKey = async (provider: AIProvider, rawKey: string, model?: string): Promise<KeyCheckResult> => {
  const key = (rawKey || '').trim();
  if (!key) return { valid: false, error: 'Enter an API key first.', kind: 'other' };

  if (provider === 'google') {
    return checkGeminiKey(key, model);
  }
  if (provider === 'openrouter') {
    return checkOpenRouterKey(key);
  }
  if (provider === 'anthropic') {
    return checkKeyViaModelsList('https://api.anthropic.com/v1/models?limit=1', {
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    });
  }
  if (provider === 'openai') {
    return checkKeyViaModelsList('https://api.openai.com/v1/models', { Authorization: `Bearer ${key}` });
  }

  try {
    if (provider === 'deepseek' || provider === 'meta') {
      const baseURL = PROVIDER_BASE_URLS[provider];
      const client = await newOpenAI({ apiKey: key, baseURL, dangerouslyAllowBrowser: true });
      await client.models.list();
      return { valid: true };
    }
    if (provider === 'mistral') {
      const mistral = await newMistral({ apiKey: key });
      await mistral.models.list();
      return { valid: true };
    }
    return { valid: false, error: 'Unsupported provider' };
  } catch (err: any) {
    const status = getErrorStatus(err);
    return { valid: false, error: describeKeyCheckFailure(status, { message: errorText(err) }, err), kind: classifyError(err) };
  }
};

/**
 * Gets the best available API key for a provider.
 * Prioritizes user-provided keys that aren't exhausted/invalid.
 * Falls back to system environment variables.
 */
export const getBestKey = (provider: AIProvider, prefs: UserPreferences, model?: string): string | undefined => {
  const userKeys = prefs.apiKeys?.filter(k => k.provider === provider && k.key) || [];
  
  // 1. Try active user keys
  for (const entry of userKeys) {
    if (!getKeyState(entry.key).isInvalid && !isKeyExhausted(entry.key, model)) {
      return entry.key;
    }
  }

  // 2. Fallback to system environment variables (if not ignored)
  if (prefs.ignoreSystemKeys) {
    return undefined;
  }

  const envVars: Record<AIProvider, string | undefined> = {
    google: getEnvValue('GEMINI_API_KEY') || getEnvValue('GOOGLE_MAPS_PLATFORM_KEY') || getEnvValue('API_KEY'),
    openai: getEnvValue('OPENAI_API_KEY'),
    anthropic: getEnvValue('ANTHROPIC_API_KEY'),
    openrouter: getEnvValue('OPENROUTER_API_KEY'),
    mistral: getEnvValue('MISTRAL_API_KEY'),
    deepseek: getEnvValue('DEEPSEEK_API_KEY'),
    meta: getEnvValue('GROQ_API_KEY') || getEnvValue('META_API_KEY')
  };

  const envKey = envVars[provider];
  if (envKey && !getKeyState(envKey).isInvalid && !isKeyExhausted(envKey, model)) {
    return envKey;
  }

  return undefined;
};

/** True when the provider has a key the provider has not rejected, paused or not. */
export const hasConfiguredKey = (provider: AIProvider, prefs: Pick<UserPreferences, 'apiKeys' | 'ignoreSystemKeys'>): boolean => {
  if (prefs.apiKeys?.some(k => k.provider === provider && k.key && !getKeyState(k.key).isInvalid)) return true;
  if (prefs.ignoreSystemKeys) return false;
  const env = provider === 'google' ? getEnvValue('GEMINI_API_KEY') || getEnvValue('API_KEY')
    : provider === 'openrouter' ? getEnvValue('OPENROUTER_API_KEY')
    : provider === 'anthropic' ? getEnvValue('ANTHROPIC_API_KEY')
    : provider === 'openai' ? getEnvValue('OPENAI_API_KEY') : undefined;
  return !!env && !getKeyState(env).isInvalid;
};

/**
 * When a model ran out of tokens or hit a rate limit on this key, the time
 * (epoch ms) it can be used again; undefined when it is available.
 */
export const getModelPauseUntil = (key: string | undefined, model: string): number | undefined => {
  if (!key || !keyStates.has(key)) return undefined;
  const until = keyStates.get(key)!.exhaustedUntil;
  const t = Math.max(until[ANY_MODEL] || 0, until[model] || 0);
  return t > Date.now() ? t : undefined;
};

/** True when a key is stored for any provider, whatever its quota state. */
export const hasAnyStoredKey = (apiKeys: AIKeyEntry[] = [], ignoreSystemKeys = false): boolean => {
  if (apiKeys.some(k => k.key && k.key.trim())) return true;
  if (ignoreSystemKeys) return false;
  return !!(getEnvValue('GEMINI_API_KEY') || getEnvValue('API_KEY') || getEnvValue('OPENAI_API_KEY') || getEnvValue('ANTHROPIC_API_KEY') || getEnvValue('OPENROUTER_API_KEY'));
};

/**
 * True when at least one provider has a usable key (user-supplied, or a
 * build-time env key unless the user opted out). The Android build ships with
 * no env keys, so this is false on first launch.
 */
export const hasAnyUsableKey = (apiKeys: AIKeyEntry[] = [], ignoreSystemKeys = false): boolean => {
  const providers: AIProvider[] = ['google', 'openrouter', 'openai', 'anthropic', 'meta', 'mistral', 'deepseek'];
  const prefs = { apiKeys, ignoreSystemKeys } as UserPreferences;
  return providers.some(p => !!getBestKey(p, prefs));
};

/**
 * Wrapper for AI calls that handles key rotation on quota/auth errors.
 */
// --- Requests-per-minute pacing ---------------------------------------------
//
// OpenRouter's free models share one limit of 20 requests a minute per
// account. Other providers' limits depend on the key's plan, so they are not
// paced until a key gets a 429; from then on that key and model are held to a
// free-tier rate for a while. Batches are additionally bounded in size and
// concurrency by their callers (at most half the limit at once).
export const RPM_LIMITS = { enabled: (import.meta as any).env?.MODE !== 'test', openrouterFree: 20, afterRateLimit: 10, learnedForMs: 10 * 60 * 1000 };
export const aiPacer = new RpmPacer();
const learnedRpm = new Map<string, number>(); // scope -> until (epoch ms)
const pacerScope = (provider: AIProvider, model: string | undefined, apiKey: string) =>
  provider === 'openrouter' && isOpenRouterFreeModel(model) ? `openrouter:free:${apiKey.slice(-6)}` : `${provider}:${model || '-'}:${apiKey.slice(-6)}`;
export const rpmLimit = (provider: AIProvider, model: string | undefined, apiKey: string): number => {
  if (!RPM_LIMITS.enabled) return 0;
  const scope = pacerScope(provider, model, apiKey);
  if (scope.startsWith('openrouter:free:')) return RPM_LIMITS.openrouterFree;
  const until = learnedRpm.get(scope);
  if (until && until > Date.now()) return RPM_LIMITS.afterRateLimit;
  if (until) learnedRpm.delete(scope);
  return 0; // not paced
};
const noteRateLimited = (provider: AIProvider, model: string | undefined, apiKey: string) =>
  learnedRpm.set(pacerScope(provider, model, apiKey), Date.now() + RPM_LIMITS.learnedForMs);
export const resetPacingForTests = () => { aiPacer.reset(); learnedRpm.clear(); };

async function callAI<T>(
  provider: AIProvider,
  prefs: UserPreferences,
  operation: (apiKey: string) => Promise<T>,
  signal?: AbortSignal
): Promise<T> {
  let lastError: any = null;
  const maxRetries = (prefs.apiKeys?.filter(k => k.provider === provider).length || 0) + 1;
  const model = prefs.aiConfig?.provider === provider ? prefs.aiConfig.model : undefined;
  
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    const apiKey = getBestKey(provider, prefs, model);
    if (!apiKey) {
      throw lastError || new Error(`No available API keys for ${provider}`);
    }

    try {
      // Stay under the provider's requests-per-minute ceiling (waits only when it is reached).
      // That wait is ours, not the model's, so the request's time limit is held meanwhile.
      const resume = holdDeadline(signal);
      try {
        await aiPacer.acquire(pacerScope(provider, model, apiKey), rpmLimit(provider, model, apiKey), signal);
      } finally {
        resume();
      }
      if (signal?.aborted) throw new AIAbortedError();
      const free = provider === 'openrouter' && isOpenRouterFreeModel(model);
      if (free) countFreeRequest(apiKey);
      const result = await operation(apiKey);
      incrementUsage(apiKey);
      
      // Track last usage for debugging
      lastAIUsage = {
        provider,
        model: prefs.aiConfig?.model || 'unknown',
        keyMasked: apiKey.length > 8 ? `${apiKey.slice(0, 4)}...${apiKey.slice(-4)}` : '****',
        timestamp: Date.now()
      };
      
      return result;
    } catch (err: any) {
      lastError = err;
      const kind = classifyError(err);

      if (kind === 'quota') {
        const { scope, ms } = quotaCooldown(provider, model, err);
        markKeyExhausted(apiKey, scope, ms);
        if (provider === 'openrouter' && /free-models-per-day/i.test(String(err?.message || ''))) markFreeAllowanceSpent(apiKey);
        noteRateLimited(provider, model, apiKey);
        continue; // Try next key
      }
      if (kind === 'auth') {
        markKeyInvalid(apiKey);
        continue; // Try next key
      }

      // Other errors should probably be thrown immediately
      throw err;
    }
  }

  throw lastError || new Error(`All API keys for ${provider} are exhausted or invalid.`);
}

// --- End API Key Management Logic ---

// --- Cross-provider failover ---------------------------------------------
//
// Students can add keys for Google Gemini, Anthropic Claude and OpenAI; only
// one is required. Requests always start on the student's primary provider.
// Gemini free-tier quotas are per model, so when the primary Gemini model is
// out of quota the other free Gemini models are tried before any paid backup.
// A request moves on to the next provider only when the current one is out of
// quota/credit, rejects its key, is unreachable or is down. Content problems
// (bad request, unparsable output) are reported as they are, so they never
// spend a backup's paid credit.

// Free first (OpenRouter :free models, then the Gemini free tier), then paid backups (OpenAI, then Claude).
export const FAILOVER_ORDER: AIProvider[] = ['openrouter', 'google', 'openai', 'anthropic'];

/** OpenAI-compatible endpoints. */
export const PROVIDER_BASE_URLS: Partial<Record<AIProvider, string>> = {
  openrouter: 'https://openrouter.ai/api/v1',
  meta: 'https://api.groq.com/openai/v1',
  deepseek: 'https://api.deepseek.com',
};

/** Gemini models with a free tier, tried in this order after the chosen one. */
export const GEMINI_FREE_MODELS = ['gemini-3-flash-preview', 'gemini-2.5-flash', 'gemini-3.1-flash-lite-preview'];

export const PROVIDER_LABELS: Record<AIProvider, string> = {
  google: 'Google Gemini',
  anthropic: 'Anthropic Claude',
  openai: 'OpenAI',
  openrouter: 'OpenRouter',
  meta: 'Meta Llama (Groq)',
  mistral: 'Mistral',
  deepseek: 'DeepSeek',
};

// --- Google Search grounding --------------------------------------------------
//
// Grounding with Google Search is metered separately from the model: on
// Gemini 3 and newer it is not available on the free tier, and paid projects
// get their own grounding quota (default 1,500 requests/day). A key that can
// call the model can therefore still get 429 "exceeded your current quota"
// as soon as the search tool is attached. When that happens the same request
// is retried without search, and search is switched off for that key for a
// while so later requests don't spend a round trip on it.

const GROUNDING_STATE = 'edu_quest_grounding_off';
const GROUNDING_OFF_MS = 12 * 60 * 60 * 1000;
const keyFingerprint = (key: string) => key.trim().slice(-8);

type GroundingOff = Record<string, { until: number; reason: string }>;
const memoryGrounding: GroundingOff = {};

const readGroundingState = (): GroundingOff => {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(GROUNDING_STATE) : null;
    return { ...memoryGrounding, ...(raw ? JSON.parse(raw) : {}) };
  } catch {
    return { ...memoryGrounding };
  }
};

const writeGroundingState = (state: GroundingOff) => {
  Object.assign(memoryGrounding, state);
  try { localStorage.setItem(GROUNDING_STATE, JSON.stringify(state)); } catch { /* storage unavailable */ }
};

/** Why web search grounding is off for this Gemini key, or null if it is on. */
export const searchGroundingOffReason = (apiKey?: string): string | null => {
  if (!apiKey) return null;
  const entry = readGroundingState()[keyFingerprint(apiKey)];
  return entry && entry.until > Date.now() ? entry.reason : null;
};

export const markSearchGroundingOff = (apiKey: string, reason: string) => {
  const state = readGroundingState();
  state[keyFingerprint(apiKey)] = { until: Date.now() + GROUNDING_OFF_MS, reason };
  writeGroundingState(state);
};

export const clearSearchGroundingOff = (apiKey: string) => {
  const state = readGroundingState();
  delete state[keyFingerprint(apiKey)];
  delete memoryGrounding[keyFingerprint(apiKey)];
  writeGroundingState(state);
};

/** The saved Gemini key's grounding state, for status text on the dashboard. */
export const savedKeySearchGroundingOffReason = (): string | null => {
  try {
    const keys = JSON.parse(readKeysRaw() || '{}');
    return typeof keys.google === 'string' ? searchGroundingOffReason(keys.google) : null;
  } catch {
    return null;
  }
};

/** Errors that a request without the search tool might not hit. */
const isGroundingRefusal = (err: any): boolean => {
  const status = getErrorStatus(err);
  if (status === 429) return true;
  if (status === 400 || status === 403) return /search|grounding|tool/i.test(providerErrorMessage(err));
  return false;
};

/** Structured-output config for a request without tools. */
const plainJsonConfig = <T extends { tools?: unknown }>(model: string, cfg: T) => {
  const { tools: _t, ...rest } = cfg;
  return geminiVersion(model) >= 3 ? { ...rest, thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : rest;
};

/**
 * generateContent with Google Search when this key can use it. If the
 * grounded request is refused (429, or a 400/403 about the search tool), the
 * same request runs once without search; if that works, search is switched
 * off for this key. If it fails too, that error is the real one and goes up.
 */
async function geminiGenerate(
  ai: GoogleGenAI,
  apiKey: string,
  model: string,
  contents: string,
  cfg: { tools?: any[]; responseMimeType?: string; responseSchema?: unknown; abortSignal?: AbortSignal }
): Promise<{ response: any; grounded: boolean }> {
  const wantsSearch = !!cfg.tools?.length;
  if (wantsSearch && !searchGroundingOffReason(apiKey)) {
    try {
      const response = await ai.models.generateContent({ model, contents, config: groundedConfig(model, cfg) as any });
      return { response, grounded: true };
    } catch (err: any) {
      if (!isGroundingRefusal(err)) throw err;
      console.warn(`[gemini] ${model} refused the request with Google Search (HTTP ${getErrorStatus(err)}); retrying without search`, err);
      const response = await ai.models.generateContent({ model, contents, config: plainJsonConfig(model, cfg) as any });
      markSearchGroundingOff(apiKey, `Google refused web search for this key (HTTP ${getErrorStatus(err)}): ${providerErrorMessage(err)}`);
      return { response, grounded: false };
    }
  }
  const response = await ai.models.generateContent({ model, contents, config: plainJsonConfig(model, cfg) as any });
  return { response, grounded: false };
}

/**
 * Config for a search-grounded JSON request. Gemini 3 supports thinkingLevel
 * and structured output together with Google Search; Gemini 2.5 rejects both
 * in that combination, so it gets search only and the JSON comes from the
 * prompt (parsed by extractJSON).
 */
const groundedConfig = <T extends { tools?: unknown; responseMimeType?: string; responseSchema?: unknown }>(model: string, cfg: T) => {
  if (geminiVersion(model) >= 3) return { ...cfg, thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } };
  const { responseMimeType: _m, responseSchema: _s, ...rest } = cfg;
  return rest;
};

export const DEFAULT_MODELS: Record<AIProvider, string> = {
  google: 'gemini-3-flash-preview',
  anthropic: 'claude-haiku-5-5',
  openai: 'gpt-5-mini',
  openrouter: OPENROUTER_FREE_MODELS[0],
  meta: 'llama-3.3-70b-versatile',
  mistral: 'mistral-small-latest',
  deepseek: 'deepseek-chat',
};

export const NO_KEYS_MESSAGE = 'No AI key found. Add a Google Gemini, OpenRouter, Claude or OpenAI key in AI Core settings.';

const PROVIDER_MODELS_KEY = 'edu_quest_provider_models';

/** The model picked for each provider in AI Core (default model otherwise). */
export const loadProviderModels = (): Partial<Record<AIProvider, string>> => {
  try {
    const raw = JSON.parse(localStorage.getItem(PROVIDER_MODELS_KEY) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
};

export const saveProviderModels = (models: Partial<Record<AIProvider, string>>) => {
  try { localStorage.setItem(PROVIDER_MODELS_KEY, JSON.stringify(models)); } catch { /* storage unavailable */ }
};

/**
 * The automatic order, strictly by provider: OpenRouter free models (Nemotron
 * first), Gemini free models, then the paid backups OpenAI and Claude. Each
 * provider starts with its chosen model. Keys are not checked here.
 */
export const buildAutomaticChain = (primary?: AIConfig | null, chosen: Partial<Record<AIProvider, string>> = loadProviderModels()): AIConfig[] => {
  const chain: AIConfig[] = [];
  const add = (c: AIConfig) => {
    if (!chain.some(x => x.provider === c.provider && x.model === c.model)) chain.push(c);
  };
  const providers = Array.from(new Set<AIProvider>([...FAILOVER_ORDER, ...(primary ? [primary.provider] : [])]));
  for (const provider of providers) {
    const model = chosen[provider] || (provider === primary?.provider ? primary.model : DEFAULT_MODELS[provider]);
    add(sanitizeAIConfig({ ...(provider === primary?.provider ? primary : {}), provider, model }));
    if (provider === 'google') geminiFallbackModels().forEach(model => add({ provider, model }));
    if (provider === 'openrouter') openRouterFallbackModels().forEach(model => add({ provider, model }));
  }
  return chain;
};

const cleanChain = (list: AIConfig[]): AIConfig[] => {
  const chain: AIConfig[] = [];
  for (const c of list) {
    if (!c || !c.provider || !c.model) continue;
    const clean = sanitizeAIConfig({ provider: c.provider, model: c.model, ...(c.baseURL ? { baseURL: c.baseURL } : {}) });
    if (!chain.some(x => x.provider === clean.provider && x.model === clean.model)) chain.push(clean);
  }
  return chain;
};

/**
 * Models to try, in order. With a priority list from AI Core, exactly that
 * list is used, top to bottom (a model the student removed is never called).
 * If none of its providers has a key, or no list is set, the automatic order
 * is used. Models whose key is missing or paused are skipped; paid OpenRouter
 * models are swapped for the free router.
 */
export const getProviderChain = (prefs: UserPreferences): AIConfig[] => {
  const custom = cleanChain(prefs.aiPriority || []);
  const base = custom.some(c => hasConfiguredKey(c.provider, prefs)) ? custom : cleanChain(buildAutomaticChain(prefs.aiConfig));
  return base.filter(c => !!getBestKey(c.provider, prefs, c.model));
};

// --- Student's priority order (AI Core) -----------------------------------------

const AI_PRIORITY_KEY = 'edu_quest_ai_priority';

/** The saved priority list, or undefined when the automatic order is used. */
export const loadAIPriority = (): AIConfig[] | undefined => {
  try {
    const list = JSON.parse(localStorage.getItem(AI_PRIORITY_KEY) || 'null');
    if (!Array.isArray(list)) return undefined;
    const clean = list
      .filter((c: any) => c && typeof c.provider === 'string' && typeof c.model === 'string' && c.model)
      .map((c: any) => sanitizeAIConfig({ provider: c.provider as AIProvider, model: c.model as string }));
    return clean.length ? clean : undefined;
  } catch {
    return undefined;
  }
};

/** Model names of the quick-answer tiers (Nemotron Lightning, Flash-Lite, nano, mini, Haiku...). */
const LITE_RE = /(^|[-_/.])(lite|nano|mini|haiku|instant|small)([-_.:]|$)/i;
const FAST_MODEL_RE = /lightning|flash/i;
/** Lower is faster. Lightning first, then lite/nano/mini, then flash, then the rest. */
const speedTier = (model: string) =>
  /lightning/i.test(model) ? 0 : LITE_RE.test(model) ? 1 : /flash/i.test(model) ? 2 : 3;

/**
 * For the first syllabus and the first questions: the same models and keys,
 * but each provider's fastest tier goes first (for OpenRouter that is NVIDIA
 * Nemotron Lightning). Provider order is kept, so the student's choice of
 * provider still wins; a provider without a fast model is unchanged.
 */
export const fastFirst = (chain: AIConfig[]): AIConfig[] => {
  const providers: AIProvider[] = [];
  chain.forEach(c => { if (!providers.includes(c.provider)) providers.push(c.provider); });
  const withLightning = (p: AIProvider, list: AIConfig[]) =>
    p === 'openrouter' && !list.some(c => /lightning/i.test(c.model))
      ? [{ provider: p, model: OPENROUTER_FAST_MODEL } as AIConfig, ...list]
      : list;
  return providers.flatMap(p => {
    const list = withLightning(p, chain.filter(c => c.provider === p));
    return list.map((c, i) => ({ c, i })).sort((a, b) => speedTier(a.c.model) - speedTier(b.c.model) || a.i - b.i).map(x => x.c);
  });
};
export const isFastModel = (model: string) => FAST_MODEL_RE.test(model) || LITE_RE.test(model);

/** Saves the student's order; null goes back to the automatic order. */
export const saveAIPriority = (list: AIConfig[] | null) => {
  try {
    if (list && list.length) localStorage.setItem(AI_PRIORITY_KEY, JSON.stringify(list.map(c => sanitizeAIConfig({ provider: c.provider, model: c.model }))));
    else localStorage.removeItem(AI_PRIORITY_KEY);
  } catch { /* storage unavailable */ }
};

/** "This model isn't available here" replies (OpenRouter uses 400/404 for these). */
const isModelUnavailable = (err: any): boolean =>
  /not a valid model|no endpoints found|model .*(not found|does not exist|is not available)|unknown model/i.test(providerErrorMessage(err));

interface FailoverAttempt { provider: AIProvider; model: string; kind: AIErrorKind; status?: number; message: string; /** Rate limit or server error that may clear on its own. */ transient?: boolean }

/** Thrown when every configured key failed; its message is ready to show. */
export class AIFailoverError extends Error {
  attempts: FailoverAttempt[];
  allQuota: boolean;
  constructor(message: string, attempts: FailoverAttempt[], allQuota: boolean) {
    super(message);
    this.name = 'AIFailoverError';
    this.attempts = attempts;
    this.allQuota = allQuota;
  }
}

const describeAttempt = (a: FailoverAttempt): string => {
  const where = a.provider === 'google' || a.provider === 'openrouter' ? `${PROVIDER_LABELS[a.provider]} (${a.model})` : PROVIDER_LABELS[a.provider];
  if (a.kind === 'network') return `${where}: could not connect.`;
  const http = a.status ? `HTTP ${a.status}` : 'error';
  return `${where}: ${http}. ${a.message ? `"${a.message}"` : ''}`.trim();
};

const buildFailoverError = (prefs: UserPreferences, attempts: FailoverAttempt[]): AIFailoverError => {
  const primary = prefs.aiConfig?.provider;
  const providers = Array.from(new Set<AIProvider>([...(primary ? [primary] : []), ...FAILOVER_ORDER]));
  const lines: string[] = [];
  for (const provider of providers) {
    const label = PROVIDER_LABELS[provider];
    const tried = attempts.filter(a => a.provider === provider);
    const hasKey = (prefs.apiKeys || []).some(k => k.provider === provider && k.key) || !!getBestKey(provider, { ...prefs, apiKeys: [] });
    if (tried.length) {
      // One line per distinct reply; models that got the same reply share it.
      const groups = new Map<string, FailoverAttempt[]>();
      for (const a of tried) {
        const k = `${a.kind}|${a.status}|${a.message}`;
        groups.set(k, [...(groups.get(k) || []), a]);
      }
      for (const group of groups.values()) {
        lines.push(describeAttempt({ ...group[0], model: group.map(a => a.model).join(', ') }));
      }
    } else if (!hasKey) {
      lines.push(`${label}: no key added.`);
    } else {
      const keys = (prefs.apiKeys || []).filter(k => k.provider === provider && k.key).map(k => k.key);
      const invalid = keys.length > 0 && keys.every(k => getKeyState(k).isInvalid);
      lines.push(`${label}: ${invalid ? 'key was rejected earlier in this session' : 'paused after a quota or rate-limit reply a moment ago'}.`);
    }
  }
  if (attempts.some(a => a.provider === 'google' && isGeminiFreeTierMessage(a.message))) {
    lines.push(GEMINI_FREE_TIER_HINT);
  }
  const kinds = attempts.map(a => a.kind);
  const allQuota = kinds.length === 0 || (kinds.includes('quota') && kinds.every(k => k === 'quota' || k === 'auth' || k === 'other'));
  const allNetwork = kinds.length > 0 && kinds.every(k => k === 'network');
  const headline = allNetwork
    ? 'No connection: could not reach any AI service. Check your internet and try again.'
    : allQuota
      ? 'Every AI key you added hit a quota, rate or credit limit.'
      : 'None of your AI keys could complete this request.';
  const action = allNetwork
    ? ''
    : 'Above is each provider\'s own reply. Check that key\'s plan or billing with the provider, wait a minute if it is a rate limit, or add another key in AI Core settings.';
  return new AIFailoverError([headline, ...lines, action].filter(Boolean).join('\n'), attempts, allQuota && !allNetwork);
};

/**
 * Runs a request on the first model in the chain and moves on at once (no
 * waiting) when a model is rate-limited, out of quota, missing or too slow.
 * Rate-limited models are skipped for a short while; if every model is
 * skipped, the per-minute pauses are lifted and the chain is tried again, so a
 * student is never locked out by an old limit. Models that hung recently are
 * tried last (services/modelHealth.ts). Requests a student is waiting on can
 * start another model early (hedgeMs) and have one overall limit (totalMs).
 */
/** Backoff between full passes over the chain when every model was rate-limited or down (tests may change it). */
// Off in the unit-test runner (tests that cover it switch it on), on everywhere else.
const IN_UNIT_TESTS = (import.meta as any).env?.MODE === 'test';
export const FAILOVER_BACKOFF = { rounds: IN_UNIT_TESTS ? 0 : 2, baseMs: 1000, capMs: 8000 };

/** What the failover hands each attempt. */
export interface AttemptContext {
  /** Aborts when the student leaves, another model wins, or the overall time is up. */
  signal: AbortSignal;
  /**
   * Call when this attempt starts delivering its answer (streaming). The first
   * attempt to claim keeps the request and the others are cancelled. Returns
   * false when another attempt already has it.
   */
  claim: () => boolean;
}

/** Another model starts when the ones running have been silent this long. */
export const HEDGE_AFTER_MS = 8000;
/** Models asked at the same time for one request, at most. */
const MAX_PARALLEL_MODELS = 3;
/** Free requests left below which no other model is started early. */
const HEDGE_MIN_REMAINING = 5;

interface FailoverOptions {
  fast?: boolean;
  /** Reorders or filters the models tried (e.g. image-reading models only). */
  chain?: (c: AIConfig[]) => AIConfig[];
  /** Stops the request and any backoff wait when the student leaves. */
  signal?: AbortSignal;
  /** Start the next model alongside after this long without a word (at most MAX_PARALLEL_MODELS at once). For requests a student is waiting on. */
  hedgeMs?: number;
  /** Time limit for the whole request, over every model. */
  totalMs?: number;
}

interface Attempt<T> {
  config: AIConfig;
  ctl: AbortController;
  startedAt: number;
  settled: Promise<{ attempt: Attempt<T>; ok: true; value: T } | { attempt: Attempt<T>; ok: false; err: any }>;
}

export async function withProviderFailover<T>(
  prefs: UserPreferences,
  operation: (providerPrefs: UserPreferences, ctx: AttemptContext) => Promise<T>,
  opts: FailoverOptions = {}
): Promise<T> {
  const order = (c: AIConfig[]) => {
    const ordered = opts.fast ? fastFirst(c) : c;
    // Models that hung in the last few minutes go last.
    return healthyFirst(opts.chain ? opts.chain(ordered) : ordered);
  };
  const freshChain = () => {
    let c = order(getProviderChain(prefs));
    if (c.length === 0 && hasAnyStoredKey(prefs.apiKeys, prefs.ignoreSystemKeys)) {
      clearShortCooldowns();
      c = order(getProviderChain(prefs));
    }
    return c;
  };
  let chain = freshChain();
  if (chain.length === 0) {
    if (!hasAnyStoredKey(prefs.apiKeys, prefs.ignoreSystemKeys)) throw new Error(NO_KEYS_MESSAGE);
    throw buildFailoverError(prefs, []);
  }
  const attempts: FailoverAttempt[] = [];
  const active = new Set<Attempt<T>>();
  let owner: Attempt<T> | null = null;
  const endsAt = opts.totalMs ? Date.now() + opts.totalMs : Infinity;

  /** Cancels an attempt that is no longer needed; one that was silent for long is remembered as slow. */
  const drop = (a: Attempt<T>, judge = true) => {
    active.delete(a);
    if (judge && Date.now() - a.startedAt >= SLOW_AFTER_MS) markSlow(a.config);
    a.ctl.abort();
  };

  const start = (config: AIConfig) => {
    const ctl = new AbortController();
    const attempt = { config, ctl, startedAt: Date.now() } as Attempt<T>;
    const claim = () => {
      if (ctl.signal.aborted || (owner && owner !== attempt)) return false;
      if (!owner) {
        owner = attempt;
        [...active].filter(a => a !== attempt).forEach(a => drop(a));
      }
      return true;
    };
    let run: Promise<T>;
    try { run = operation({ ...prefs, aiConfig: config }, { signal: ctl.signal, claim }); } catch (e) { run = Promise.reject(e); }
    attempt.settled = run.then(
      value => ({ attempt, ok: true as const, value }),
      err => ({ attempt, ok: false as const, err }));
    active.add(attempt);
  };

  /** The next thing that happens: an attempt settles, it is time for another model, time is up, or the student left. */
  const nextEvent = (hedgeAt: number) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;
    const waits: Promise<Awaited<Attempt<T>['settled']> | 'tick' | 'left'>[] = [...active].map(a => a.settled);
    const wakeAt = Math.min(hedgeAt, endsAt);
    if (Number.isFinite(wakeAt)) waits.push(new Promise(r => { timer = setTimeout(() => r('tick'), Math.max(0, wakeAt - Date.now())); }));
    if (opts.signal) waits.push(new Promise(r => { onAbort = () => r('left'); opts.signal!.addEventListener('abort', onAbort, { once: true }); }));
    return Promise.race(waits).finally(() => {
      if (timer) clearTimeout(timer);
      if (onAbort) opts.signal!.removeEventListener('abort', onAbort);
    });
  };

  try {
    for (let round = 0; ; round++) {
      const roundStart = attempts.length;
      const skipProvider = new Set<AIProvider>();
      const queue = [...chain];
      let fatal: any = null;
      const takeNext = (): AIConfig | undefined => {
        while (!fatal && queue.length) {
          const config = queue.shift()!;
          // An earlier attempt may have used up this key (e.g. no credit left).
          if (!skipProvider.has(config.provider) && getBestKey(config.provider, prefs, config.model)) return config;
        }
        return undefined;
      };
      const mayHedge = (config: AIConfig): boolean => {
        const key = getBestKey(config.provider, prefs, config.model);
        return !!key && (config.provider !== 'openrouter' || freeAllowance(key).remaining > HEDGE_MIN_REMAINING);
      };

      for (;;) {
        if (opts.signal?.aborted) throw new AIAbortedError();
        if (Date.now() >= endsAt) {
          for (const a of [...active]) {
            attempts.push({ provider: a.config.provider, model: a.config.model, kind: 'unavailable', status: 504, message: new AIRequestTimeoutError(Date.now() - a.startedAt).message });
            drop(a);
          }
          throw buildFailoverError(prefs, attempts);
        }
        if (active.size === 0) {
          const config = takeNext();
          if (!config) break;
          start(config);
        }
        const canHedge = !!opts.hedgeMs && !owner && active.size < MAX_PARALLEL_MODELS && queue.length > 0;
        const hedgeAt = canHedge ? Math.max(...[...active].map(a => a.startedAt)) + opts.hedgeMs! : Infinity;
        const event = await nextEvent(hedgeAt);
        if (event === 'left') throw new AIAbortedError();
        if (event === 'tick') {
          if (Date.now() >= endsAt) continue;
          if (!owner) {
            const config = takeNext();
            // No second request when the day's free allowance is nearly gone.
            if (config && mayHedge(config)) start(config);
            else {
              if (config) queue.unshift(config);
              opts = { ...opts, hedgeMs: undefined };
            }
          }
          continue;
        }
        const { attempt } = event;
        if (!active.delete(attempt)) continue; // already cancelled
        const { config } = attempt;
        if (event.ok) {
          markHealthy(config);
          [...active].forEach(a => drop(a)); // the slower model lost the race
          return event.value;
        }
        const err = (event as { err: any }).err;
        if (owner === attempt) owner = null;
        if (err instanceof AIAbortedError || opts.signal?.aborted) throw err instanceof AIAbortedError ? err : new AIAbortedError(); // the student left: stop, don't fail over
        const kind = classifyError(err);
        const status = getErrorStatus(err);
        const message = providerErrorMessage(err);
        if (err instanceof AIRequestTimeoutError) markSlow(config);
        // 429 and 5xx are worth waiting for; out of credit (402), bad keys, timeouts and bad replies are not.
        const transient = !(err instanceof AIRequestTimeoutError) && !err?.tryNextModel
          && ((status === 429 && !OUT_OF_CREDIT_HARD_RE.test(message)) || (kind === 'unavailable' && status !== 504));
        attempts.push({ provider: config.provider, model: config.model, kind, status, message, transient });
        const label = PROVIDER_LABELS[config.provider];
        if (kind === 'quota' || status === 404 || err instanceof AIRequestTimeoutError || err?.tryNextModel || isModelUnavailable(err)) {
          console.warn(`[AI failover] ${label} ${config.model} unavailable (${kind}${status ? ' ' + status : ''}), trying next option`);
          continue; // another model or provider may still have quota
        }
        if (kind === 'auth' || kind === 'network' || kind === 'unavailable') {
          console.warn(`[AI failover] skipping ${label} (${kind}${status ? ' ' + status : ''})`);
          skipProvider.add(config.provider);
          continue;
        }
        // A real problem with this request: report it, don't spend backup credit
        // (unless a second model is already answering).
        fatal = err;
        if (active.size === 0) throw err;
      }
      if (fatal) throw fatal;
      // Every option failed. If that was only rate limits (429) or server errors
      // (5xx), wait with exponential backoff and jitter, then
      // try the chain again; anything else (bad key, offline) is final.
      const tried = attempts.slice(roundStart);
      const retryable = tried.length > 0 && tried.every(a => a.transient);
      if (!retryable || round >= FAILOVER_BACKOFF.rounds || opts.signal?.aborted) break;
      const delay = backoffDelay(round, FAILOVER_BACKOFF.baseMs, FAILOVER_BACKOFF.capMs);
      if (Date.now() + delay >= endsAt) break;
      console.warn(`[AI failover] every model was busy; trying again in ${delay} ms`);
      await sleep(delay, opts.signal);
      if (opts.signal?.aborted) throw new AIAbortedError();
      chain = freshChain();
      if (chain.length === 0) break;
    }
    throw buildFailoverError(prefs, attempts);
  } finally {
    // Nothing keeps running (or spending) after the request is settled.
    [...active].forEach(a => drop(a, false));
  }
}

// --- Claude (Anthropic) -------------------------------------------------------

// Server-side refusal fallback is available on these models; Haiku has none.
const CLAUDE_SERVER_FALLBACK_MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5']);

type ClaudeMessage = { role: 'user' | 'assistant'; content: string | any[] };

/**
 * One Claude request, returning the concatenated text blocks. Current Claude
 * models always think, so content[0] can be a thinking block: never read
 * content[0].text directly. A refusal is thrown so failover moves on.
 */
async function claudeText(
  apiKey: string,
  model: string,
  messages: ClaudeMessage[],
  options: { system?: string; effort?: 'low' | 'medium' | 'high'; signal?: AbortSignal } = {}
): Promise<string> {
  const client = await newAnthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 1 });
  const params: any = {
    model,
    max_tokens: 16000,
    messages,
  };
  // Effort is set on Opus and Sonnet; Haiku (the default backup) uses its own default.
  if (/opus|sonnet/.test(model)) params.output_config = { effort: options.effort || 'medium' };
  if (options.system) params.system = options.system;

  const response: any = CLAUDE_SERVER_FALLBACK_MODELS.has(model)
    ? await client.beta.messages.create({
        ...params,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      }, { signal: options.signal })
    : await client.messages.create(params, { signal: options.signal });

  if (response.stop_reason === 'refusal') {
    throw new Error(`Claude declined this request (${response.stop_details?.category || 'policy'})`);
  }
  return (response.content || [])
    .filter((b: any) => b.type === 'text')
    .map((b: any) => b.text)
    .join('');
}

// --- Image input (Lens, photos of a syllabus) ---------------------------------

/** One image for a vision request: base64 data without the data: prefix. */
export interface ImagePart { mime: string; data: string }

/**
 * Free OpenRouter models that read images, tried in this order when the live
 * catalogue (which marks image input) is not cached yet.
 */
export const OPENROUTER_VISION_MODELS = [
  'nvidia/nemotron-3.5-super-vl:free',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
  'google/gemma-4-31b-it:free',
  'google/gemma-4-26b-a4b-it:free',
  'openrouter/free',
];

const TEXT_ONLY_RE = /(^|[-_/])(o1-mini|o3-mini|gpt-3\.5|deepseek|llama-3\.3|mistral-small|lightning)/i;

/** Can this model read an image? Gemini, Claude and current OpenAI models can; OpenRouter depends on the model. */
export const isVisionModel = (c: AIConfig): boolean => {
  if (c.provider === 'google') return !/gemma|tts|image|embed/i.test(c.model);
  if (c.provider === 'anthropic') return true;
  if (c.provider === 'openai') return !TEXT_ONLY_RE.test(c.model);
  if (c.provider === 'openrouter') {
    const live = getCachedOpenRouterModels().find(m => m.id === c.model);
    if (live && typeof live.vision === 'boolean') return live.vision;
    return OPENROUTER_VISION_MODELS.includes(c.model) || /(-vl|omni|vision|gemma-[34]|gemini|claude|gpt-4o|gpt-5|llama-4|qwen.*vl|pixtral)/i.test(c.model);
  }
  return false;
};

/**
 * The provider chain for an image request: same provider order, only models
 * that read images. OpenRouter gets its free vision models (from the live
 * catalogue when cached) in place of its text-only ones.
 */
export const visionChain = (chain: AIConfig[]): AIConfig[] => {
  const providers: AIProvider[] = [];
  chain.forEach(c => { if (!providers.includes(c.provider)) providers.push(c.provider); });
  return providers.flatMap(p => {
    const list = chain.filter(c => c.provider === p && isVisionModel(c));
    if (p === 'openrouter') {
      const live = getCachedOpenRouterModels().filter(m => m.vision).map(m => m.id);
      const ids = Array.from(new Set([...list.map(c => c.model), ...OPENROUTER_VISION_MODELS.filter(id => !live.length || live.includes(id) || id === OPENROUTER_FREE_ROUTER), ...live]))
        .filter(isOpenRouterFreeModel).slice(0, 6);
      return ids.map(model => ({ provider: p, model } as AIConfig));
    }
    return list;
  });
};

export interface VisionOptions {
  json?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Thinking effort; 'low' for transcription. */
  effort?: 'low' | 'medium';
  /** Sampling temperature (0 = deterministic), sent only to models that accept it. */
  temperature?: number;
}

/**
 * Does this model take a sampling temperature? Current Claude models reject
 * one (400), and OpenAI's reasoning models only allow their default, so it is
 * left out there; those models are steered by the prompt instead.
 */
export const acceptsTemperature = (c: AIConfig): boolean => {
  if (c.provider === 'anthropic') return false;
  if (c.provider === 'openai') return !/^(gpt-5|o\d)/.test(c.model);
  if (c.provider === 'openrouter') return !/^(anthropic\/|openai\/(gpt-5|o\d))/.test(c.model);
  return true;
};

/** One request with images on the model in prefs.aiConfig (no failover). */
async function visionOnce(prefs: UserPreferences, system: string, text: string, images: ImagePart[], opts: VisionOptions): Promise<string> {
  const config = prefs.aiConfig!;
  const heic = images.some(i => /heic|heif/i.test(i.mime));
  if (heic && config.provider !== 'google') {
    throw Object.assign(new Error('Only Gemini can read HEIC photos'), { status: 415, tryNextModel: true });
  }
  return callAI(config.provider, prefs, async (apiKey) => {
    let reply = '';
    if (config.provider === 'google') {
      const ai = await newGoogleGenAI({ apiKey });
      const response = await ai.models.generateContent({
        model: config.model,
        contents: [{ role: 'user', parts: [...images.map(i => ({ inlineData: { mimeType: i.mime, data: i.data } })), { text }] }],
        config: {
          systemInstruction: system,
          ...(opts.json ? { responseMimeType: 'application/json' } : {}),
          ...(opts.temperature != null ? { temperature: opts.temperature } : {}),
          ...(geminiVersion(config.model) >= 3 ? { thinkingConfig: { thinkingLevel: opts.effort === 'medium' ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW } } : {}),
          abortSignal: opts.signal,
        },
      });
      reply = response.text || '';
    } else if (config.provider === 'anthropic') {
      reply = await claudeText(apiKey, config.model, [{
        role: 'user',
        content: [
          ...images.map(i => ({ type: 'image', source: { type: 'base64', media_type: i.mime, data: i.data } })),
          { type: 'text', text },
        ],
      }], { system, effort: opts.effort || 'medium', signal: opts.signal });
    } else {
      const client = await newOpenAI({ apiKey, baseURL: config.baseURL || PROVIDER_BASE_URLS[config.provider], dangerouslyAllowBrowser: true, maxRetries: 0 });
      const params: any = {
        model: config.model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: [{ type: 'text', text }, ...images.map(i => ({ type: 'image_url', image_url: { url: `data:${i.mime};base64,${i.data}` } }))] },
        ],
      };
      if (opts.json && config.provider === 'openai') params.response_format = { type: 'json_object' };
      if (config.provider === 'openai' && /^(gpt-5|o\d)/.test(config.model)) params.reasoning_effort = opts.effort || 'low';
      if (config.provider === 'openrouter') params.reasoning = { effort: opts.effort || 'low' };
      if (opts.temperature != null && acceptsTemperature(config)) params.temperature = opts.temperature;
      const response = await client.chat.completions.create(params, { signal: opts.signal });
      reply = response.choices[0]?.message?.content || '';
    }
    if (!reply) throw Object.assign(new Error(`${PROVIDER_LABELS[config.provider]} (${config.model}) returned an empty reply`), { status: 502, tryNextModel: true });
    return reply;
  }, opts.signal);
}

/**
 * A request that may carry images, with failover across image-reading models.
 * Without images it is an ordinary chat request (every model qualifies).
 */
export async function visionComplete(prefs: UserPreferences, system: string, text: string, images: ImagePart[] = [], opts: VisionOptions = {}): Promise<string> {
  const key = requestKey('vision', prefs.aiConfig, prefs.language, system, text, opts.json, opts.effort, opts.temperature,
    images.map(i => [i.mime, i.data.length, i.data.slice(0, 64), i.data.slice(-64)]));
  return shareInFlight(key, () => visionCompleteOnce(prefs, system, text, images, opts), opts.signal);
}

async function visionCompleteOnce(prefs: UserPreferences, system: string, text: string, images: ImagePart[], opts: VisionOptions): Promise<string> {
  if (!images.length) {
    return chatComplete(prefs, system, [{ role: 'user', text }], { json: opts.json, timeoutMs: opts.timeoutMs, signal: opts.signal, fast: opts.effort === 'low', temperature: opts.temperature, effort: opts.effort });
  }
  return withProviderFailover(prefs, (p, ctx) => {
    if (opts.signal?.aborted) throw new AIAbortedError();
    return withDeadline(signal => visionOnce(p, system, text, images, { ...opts, signal }), opts.timeoutMs ?? DEFAULT_AI_TIMEOUT_MS, ctx.signal);
  }, { chain: visionChain, signal: opts.signal });
}

// --- Multi-turn chat (AI interview) ---------------------------------------------

export interface ChatTurn { role: 'user' | 'model'; text: string }

export interface ChatOptions {
  /** Per-model time limit before moving on to the next model. */
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Ask for a JSON reply where the provider supports it. */
  json?: boolean;
  /** Short thinking for quick replies. */
  fast?: boolean;
  /** Thinking effort for Claude (default low for chat). */
  effort?: 'low' | 'medium';
  /** Sampling temperature (0 = deterministic), sent only to models that accept it. */
  temperature?: number;
  /** Stream the reply (OpenAI-compatible providers) and call this when the first words arrive. */
  onAlive?: () => void;
}

const isStream = (r: any): r is AsyncIterable<any> => typeof r?.[Symbol.asyncIterator] === 'function';

/** A reply that has begun and then says nothing for this long is given up. */
export const STREAM_STALL_MS = 15000;

/** Reads a streamed reply to its end. onAlive runs once, at the first words of the answer. */
async function readStream(stream: AsyncIterable<any>, onAlive?: () => void, onPiece?: (piece: string) => void): Promise<string> {
  const reader = stream[Symbol.asyncIterator]();
  let text = '';
  for (;;) {
    // Before the first words the request's own time limit applies (the model may be thinking).
    const next = reader.next();
    const { done, value: chunk } = await (text ? withTimeout(next, STREAM_STALL_MS) : next);
    if (done) return text;
    // OpenRouter reports a failure after the reply has begun inside the stream.
    const choice = chunk?.choices?.[0];
    const failure = chunk?.error || (choice?.finish_reason === 'error' ? { message: 'The model stopped with an error' } : null);
    if (failure) throw Object.assign(new Error(failure.message || 'The model stopped with an error'), { status: Number(failure.code) || 502, tryNextModel: true });
    const piece = choice?.delta?.content;
    if (typeof piece !== 'string' || !piece) continue;
    if (!text) onAlive?.();
    text += piece;
    onPiece?.(piece);
  }
}

/** One chat request on the model in prefs.aiConfig (no failover). */
async function chatOnce(prefs: UserPreferences, system: string, history: ChatTurn[], opts: ChatOptions): Promise<string> {
  const config = prefs.aiConfig!;
  return callAI(config.provider, prefs, async (apiKey) => {
    if (config.provider === 'google') {
      const ai = await newGoogleGenAI({ apiKey });
      const response = await ai.models.generateContent({
        model: config.model,
        contents: history.map(t => ({ role: t.role, parts: [{ text: t.text }] })),
        config: {
          systemInstruction: system,
          ...(opts.json ? { responseMimeType: 'application/json' } : {}),
          ...(opts.temperature != null ? { temperature: opts.temperature } : {}),
          ...(opts.fast && geminiVersion(config.model) >= 3 ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
          abortSignal: opts.signal,
        },
      });
      if (!response.text) throw Object.assign(new Error('Gemini returned an empty reply'), { status: 502, tryNextModel: true });
      return response.text;
    }
    if (config.provider === 'anthropic') {
      const text = await claudeText(
        apiKey,
        config.model,
        history.map(t => ({ role: t.role === 'model' ? 'assistant' : 'user', content: t.text })),
        { system, effort: opts.effort || 'low', signal: opts.signal }
      );
      if (!text) throw Object.assign(new Error('Claude returned an empty reply'), { status: 502, tryNextModel: true });
      return text;
    }
    const messages = [
      { role: 'system' as const, content: system },
      ...history.map(t => ({ role: (t.role === 'model' ? 'assistant' : 'user') as 'assistant' | 'user', content: t.text })),
    ];
    if (config.provider === 'mistral') {
      const response = await (await newMistral({ apiKey })).chat.complete({ model: config.model, messages, ...(opts.temperature != null ? { temperature: opts.temperature } : {}) }, { signal: opts.signal });
      return (response.choices?.[0]?.message?.content as string) || '';
    }
    const client = await newOpenAI({ apiKey, baseURL: config.baseURL || PROVIDER_BASE_URLS[config.provider], dangerouslyAllowBrowser: true, maxRetries: 0 });
    const params: any = { model: config.model, messages };
    if (opts.json && config.provider === 'openai') params.response_format = { type: 'json_object' };
    if (opts.fast && config.provider === 'openai' && /^(gpt-5|o\d)/.test(config.model)) params.reasoning_effort = 'low';
    // OpenRouter's unified reasoning setting: short thinking for quick replies (ignored by models without it).
    if (opts.fast && config.provider === 'openrouter') params.reasoning = { effort: 'low' };
    if (opts.temperature != null && acceptsTemperature(config)) params.temperature = opts.temperature;
    if (opts.onAlive) params.stream = true;
    const response: any = await client.chat.completions.create(params, { signal: opts.signal });
    const text = isStream(response) ? await readStream(response, opts.onAlive) : response.choices[0]?.message?.content;
    // An empty reply (e.g. a free model that spent its tokens thinking) moves on to the next model.
    if (!text) throw Object.assign(new Error(`${PROVIDER_LABELS[config.provider]} returned an empty reply`), { status: 502, tryNextModel: true });
    return text;
  }, opts.signal);
}

/**
 * Stateless chat completion with failover. The full history is sent each
 * turn, which is what makes switching provider mid-interview work.
 */
export async function chatComplete(prefs: UserPreferences, system: string, history: ChatTurn[], opts: ChatOptions = {}): Promise<string> {
  const key = requestKey('chat', prefs.aiConfig, prefs.language, system, history, opts.json, opts.fast, opts.effort, opts.temperature);
  return shareInFlight(key, () => chatCompleteOnce(prefs, system, history, opts), opts.signal);
}

async function chatCompleteOnce(prefs: UserPreferences, system: string, history: ChatTurn[], opts: ChatOptions): Promise<string> {
  return withProviderFailover(prefs, (p, ctx) => {
    if (opts.signal?.aborted) throw new AIAbortedError();
    return withDeadline(signal => chatOnce(p, system, history, { ...opts, signal }), opts.timeoutMs ?? DEFAULT_AI_TIMEOUT_MS, ctx.signal);
  }, { signal: opts.signal });
}

export const extractJSON = (text: string, defaultValue?: any): any => {
  if (!text && defaultValue !== undefined) return defaultValue;
  try {
    // Try direct parse first
    return JSON.parse(text);
  } catch (e) {
    // Try to find JSON block
    let cleanedText = text.trim();
    
    // Remove markdown code blocks if present
    cleanedText = cleanedText.replace(/```json\n?|```\n?/g, "").replace(/\n?```/g, "");

    // Find the first { or [ and the last } or ]
    const firstBrace = cleanedText.indexOf('{');
    const firstBracket = cleanedText.indexOf('[');
    const lastBrace = cleanedText.lastIndexOf('}');
    const lastBracket = cleanedText.lastIndexOf(']');

    let start = -1;
    let end = -1;

    if (firstBrace !== -1 && (firstBracket === -1 || firstBrace < firstBracket)) {
      start = firstBrace;
      end = lastBrace;
    } else if (firstBracket !== -1) {
      start = firstBracket;
      end = lastBracket;
    }

    if (start !== -1 && end !== -1 && end > start) {
      const jsonStr = cleanedText.substring(start, end + 1);
      try {
        return JSON.parse(jsonStr);
      } catch (e2) {
        // One last attempt: try to fix trailing commas or common issues
        try {
          const fixed = jsonStr
            .replace(/,\s*([\]\}])/g, '$1') // remove trailing commas
            .replace(/(\w+):/g, '"$1":'); // quote unquoted keys
          return JSON.parse(fixed);
        } catch (e3) {
          if (defaultValue !== undefined) return defaultValue;
          console.error("Failed to parse extracted JSON:", e2);
          throw new Error("Invalid JSON structure in AI response");
        }
      }
    }
    if (defaultValue !== undefined) return defaultValue;
    throw new Error("No JSON found in AI response");
  }
};

export const formatError = (error: any): string => {
  if (!error) return "An unknown error occurred.";

  const raw = typeof error === 'string' ? error : (error.message || JSON.stringify(error));
  if (error instanceof AIFailoverError || error?.name === 'AIFailoverError' || raw === NO_KEYS_MESSAGE) return raw;

  // Always show the provider's own words rather than a guess.
  const said = providerErrorMessage(error) || raw;
  const status = getErrorStatus(error);
  const http = status ? ` (HTTP ${status})` : '';
  switch (classifyError(error)) {
    case 'quota':
      return `Quota Exceeded${http}. Provider says: "${said}"${isGeminiFreeTierMessage(said) ? ` ${GEMINI_FREE_TIER_HINT}` : ''}`;
    case 'auth':
      return `Authentication Error${http}: your API key is invalid, restricted or expired. Provider says: "${said}". Please check your AI Core settings.`;
    case 'network':
      return "Network Error: Could not connect to the AI service. Please check your internet connection.";
    case 'unavailable':
      return `The AI service is temporarily unavailable${http}. Provider says: "${said}". Please try again shortly.`;
  }

  if (/no json found|unexpected (token|end of json)|is not valid json|in json at position/i.test(said)) {
    return "The AI model sent a reply the app couldn't read. Tap Retry, or pick another model in AI Core settings.";
  }

  if (status === 404 || /entity was not found|not found/i.test(said)) {
    return `Resource Not Found: the selected AI model is not available for this key. Pick another model in AI Core settings. (Details: ${said})`;
  }
  return status ? `${said}${http}` : said;
};

async function fetchDynamicSyllabusOnce(prefs: UserPreferences, signal?: AbortSignal): Promise<SyllabusData> {
  const config = prefs.aiConfig;
  if (!config) throw new Error("AI Configuration missing");

  const subjectStr = prefs.subject ? `Subject: ${prefs.subject}` : "";
  const stateStr = prefs.state ? `State: ${prefs.state}` : "";
  const currentYear = new Date().getFullYear();
  const prevYear = currentYear - 1;

  const prompt = `SEARCH GROUNDING REQUIRED: You are a world-class academic researcher. 
  Perform an exhaustive web search for the OFFICIAL and CURRENT year (${prevYear}-${currentYear}) examination pattern, chapters, and marking scheme for:
  - Exam: ${prefs.examType}
  - Class: ${prefs.className}
  - ${stateStr}
  - ${subjectStr}
  - Language: ${prefs.language}
${prefs.customContext ? `\n  The student attached their own syllabus / notes for this exam. Units and topics MUST follow this material (search only to fill in the official pattern, marking and cutoffs):\n  """\n${prefs.customContext.slice(0, 8000)}\n  """\n` : ''}
  Based on search results, provide:
  1. A specific title reflecting the exam, class, and year (e.g., "Delhi Police Constable 2025-26 Official Syllabus").
  2. A summary of the latest marking scheme or exam changes found in OFFICIAL notifications.
  3. Total Questions (e.g., "100 Questions").
  4. Total Marks for the exam (e.g., "100 Marks").
  5. Duration of the exam (e.g., "90 Minutes").
  6. Negative Marking details (e.g., "0.25 per wrong answer").
  7. Cutoff Trends: Provide the latest expected or previous year's cutoff marks for different categories.
  8. Exam Pattern: Describe the EXACT structure (e.g., "CBT with 4 sections: Reasoning, GK, Math, Computer").
  9. Rank Analysis: Provide a concise summary of AIR (All India Rank) or State Rank trends.
  10. A breakdown of 5-7 core units/modules as they appear in the LATEST OFFICIAL SYLLABUS.
  11. 3-4 specific topics per unit. Each topic MUST have a unique 'id' (e.g., 'unit1-topic1').
  12. A concise, high-impact "Mastery Study Plan" (3-4 sentences) for this specific exam.
  13. Interview Eligibility: Determine if this exam has a personality test, interview, or document verification stage.
  14. Section-wise Question Distribution: For each unit/section, provide the approximate number of questions asked in the actual exam (e.g., "Reasoning: 25 questions").

  CRITICAL INSTRUCTIONS:
  - DO NOT use generic descriptions. Use data from OFFICIAL sources (SSC, UPSC, State Boards, etc.).
  - ICONS: For the 'icon' field in sections, use ONLY a single relevant EMOJI (e.g., "🧠", "📊", "💻"). DO NOT use image URLs or dummy links.
  - OFFICIAL LINKS: Ensure the search grounding identifies the official notification URL or official board website.
  - DYNAMIC EXAM: The 'questionCount' for each section MUST accurately reflect the official exam pattern, and the counts must add up to 'totalQuestions'.
  - MARKING: 'marksPerCorrect' is the official marks for a right answer and 'marksPerWrong' the marks lost for a wrong one, as numbers (0 if there is no negative marking).
  - If the exam has specific sections (like Delhi Police Constable has 4 sections), you MUST reflect that in the 'sections' array.
  - Translate everything accurately into ${prefs.language}.
  - Use ONLY valid JSON.`;

  if (config.provider === 'google') {
    return callAI('google', prefs, async (apiKey) => {
      const ai = await newGoogleGenAI({ apiKey });
      const { response, grounded } = await geminiGenerate(ai, apiKey, config.model, prompt, {
          abortSignal: signal,
          tools: [{ googleSearch: {} }],
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              examInfo: { type: Type.STRING },
              studyPlan: { type: Type.STRING },
              totalQuestions: { type: Type.STRING },
              duration: { type: Type.STRING },
              totalMarks: { type: Type.STRING },
              negativeMarking: { type: Type.STRING },
              marksPerCorrect: { type: Type.NUMBER },
              marksPerWrong: { type: Type.NUMBER },
              cutoff: { type: Type.STRING },
              examPattern: { type: Type.STRING },
              rankAnalysis: { type: Type.STRING },
              hasInterview: { type: Type.BOOLEAN },
              sections: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    icon: { type: Type.STRING },
                    description: { type: Type.STRING },
                    questionCount: { type: Type.INTEGER },
                    topics: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          id: { type: Type.STRING },
                          name: { type: Type.STRING },
                          description: { type: Type.STRING },
                          section: { type: Type.STRING }
                        }
                      }
                    }
                  }
                }
              }
            },
            required: ['title', 'examInfo', 'sections', 'totalMarks', 'negativeMarking', 'rankAnalysis', 'totalQuestions', 'duration', 'cutoff', 'examPattern']
          }
        });

      const data = extractJSON(response.text || '{}');
      
      // FALLBACK: If search failed to provide sections, try again without search grounding
      if (!data.sections || data.sections.length === 0) {
        console.warn("Search grounding failed to find syllabus sections, falling back to general knowledge.");
        const fallbackResponse = await ai.models.generateContent({
          model: config.model,
          contents: prompt + "\nNOTE: If you couldn't find specific web results, use your internal knowledge to generate a standard, realistic syllabus for this exam.",
          config: {
            abortSignal: signal,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                examInfo: { type: Type.STRING },
                studyPlan: { type: Type.STRING },
                totalQuestions: { type: Type.STRING },
                totalMarks: { type: Type.STRING },
                negativeMarking: { type: Type.STRING },
                marksPerCorrect: { type: Type.NUMBER },
                marksPerWrong: { type: Type.NUMBER },
                cutoff: { type: Type.STRING },
                examPattern: { type: Type.STRING },
                rankAnalysis: { type: Type.STRING },
                hasInterview: { type: Type.BOOLEAN },
                sections: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      name: { type: Type.STRING },
                      icon: { type: Type.STRING },
                      description: { type: Type.STRING },
                      questionCount: { type: Type.INTEGER },
                      topics: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            id: { type: Type.STRING },
                            name: { type: Type.STRING },
                            description: { type: Type.STRING },
                            section: { type: Type.STRING }
                          }
                        }
                      }
                    }
                  }
                }
              },
              required: ['title', 'examInfo', 'sections', 'totalMarks', 'negativeMarking', 'rankAnalysis', 'totalQuestions', 'duration', 'cutoff', 'examPattern']
            }
          }
        });
        const fallbackData = extractJSON(fallbackResponse.text || '{}');
        
        if (!fallbackData.sections || fallbackData.sections.length === 0) {
          throw new Error("Failed to generate syllabus sections even with fallback.");
        }
        
        return { ...fallbackData, sources: [] };
      }

      const sources = response.candidates?.[0]?.groundingMetadata?.groundingChunks
        ?.map(chunk => ({ title: chunk.web?.title || 'Source', uri: chunk.web?.uri || '' }))
        .filter(s => s.uri) || [];
      
      return { ...data, sources };
    }, signal);
  } else {
    return callAI(config.provider, prefs, async (apiKey) => {
      let client;
      const baseURL = config.baseURL || PROVIDER_BASE_URLS[config.provider];

      const jsonSchemaPrompt = `
      Return the data in the following JSON format:
      {
        "title": "string",
        "examInfo": "string",
        "studyPlan": "string",
        "totalQuestions": "string",
        "totalMarks": "string",
        "duration": "string",
        "negativeMarking": "string",
        "marksPerCorrect": number,
        "marksPerWrong": number,
        "cutoff": "string",
        "examPattern": "string",
        "rankAnalysis": "string",
        "hasInterview": boolean,
        "sections": [
          {
            "name": "string",
            "icon": "string",
            "description": "string",
            "questionCount": number,
            "topics": [
              {
                "id": "string",
                "name": "string",
                "description": "string",
                "section": "string"
              }
            ]
          }
        ]
      }
      `;

      const finalPrompt = prompt + "\n" + jsonSchemaPrompt + "\nReturn ONLY JSON.";
      // OpenRouter routes to many providers; JSON mode isn't supported by all of them.
      const jsonMode = config.provider === 'openrouter' ? {} : { response_format: { type: 'json_object' as const } };

      if (config.provider === 'openai' || config.provider === 'openrouter') {
        client = await newOpenAI({ apiKey, baseURL, dangerouslyAllowBrowser: true, maxRetries: 1 });
      } else if (config.provider === 'anthropic') {
        const text = await claudeText(apiKey, config.model, [{ role: 'user', content: finalPrompt }], { signal });
        const data = extractJSON(text || '{}');
        
        if (!data.sections || data.sections.length === 0) {
          const fallbackText = await claudeText(apiKey, config.model, [{ role: 'user', content: finalPrompt + "\nNOTE: Use your internal knowledge to generate a standard syllabus." }], { signal });
          return { ...extractJSON(fallbackText || '{}'), sources: [] };
        }
        return { ...data, sources: [] };
      } else if (config.provider === 'deepseek') {
        client = await newOpenAI({ apiKey, baseURL, dangerouslyAllowBrowser: true, maxRetries: 1 });
      } else if (config.provider === 'mistral') {
        const mistral = await newMistral({ apiKey });
        const response = await mistral.chat.complete({
          model: config.model,
          messages: [{ role: 'user', content: finalPrompt }],
          responseFormat: { type: 'json_object' }
        }, { signal });
        const data = extractJSON(response.choices?.[0]?.message?.content as string || '{}');
        
        if (!data.sections || data.sections.length === 0) {
          const fallbackResponse = await mistral.chat.complete({
            model: config.model,
            messages: [{ role: 'user', content: finalPrompt + "\nNOTE: Use your internal knowledge to generate a standard syllabus." }],
            responseFormat: { type: 'json_object' }
          }, { signal });
          return { ...extractJSON(fallbackResponse.choices?.[0]?.message?.content as string || '{}'), sources: [] };
        }
        return { ...data, sources: [] };
      } else if (config.provider === 'meta') {
        client = await newOpenAI({ apiKey, baseURL, dangerouslyAllowBrowser: true, maxRetries: 1 });
      }

      if (client) {
        const response = await client.chat.completions.create({
          model: config.model,
          messages: [{ role: 'user', content: finalPrompt }],
          ...jsonMode
        }, { signal });
        const data = extractJSON(response.choices[0].message.content || '{}');
        
        if (!data.sections || data.sections.length === 0) {
          const fallbackResponse = await client.chat.completions.create({
            model: config.model,
            messages: [{ role: 'user', content: finalPrompt + "\nNOTE: Use your internal knowledge to generate a standard syllabus." }],
            ...jsonMode
          }, { signal });
          return { ...extractJSON(fallbackResponse.choices[0].message.content || '{}'), sources: [] };
        }
        return { ...data, sources: [] };
      }
      throw new Error("Unsupported provider configuration");
    }, signal);
  }
}

/** Time limit per model for syllabus research before moving on to the next one. */
export const SYLLABUS_TIMEOUT_MS = 90000;

/**
 * Researches the syllabus and returns it in the fixed shape the syllabus view
 * renders. Each model gets SYLLABUS_TIMEOUT_MS; a slow or empty reply moves on
 * to the next model or provider.
 */
export async function fetchDynamicSyllabus(prefs: UserPreferences, opts: { waiting?: boolean } = {}): Promise<SyllabusData> {
  return shareInFlight(requestKey('syllabus', !!opts.waiting, prefs.aiConfig, prefs.examType, prefs.className, prefs.language, prefs.state, prefs.subject, prefs.customContext),
    () => fetchDynamicSyllabusFailover(prefs, !!opts.waiting));
}

/** Whole-request limit for the full research: short when a student is looking at the loading screen. */
const SYLLABUS_WAITING_TOTAL_MS = 60000;
const SYLLABUS_BACKGROUND_TOTAL_MS = 180000;

async function fetchDynamicSyllabusFailover(prefs: UserPreferences, waiting: boolean): Promise<SyllabusData> {
  return withProviderFailover(prefs, async (p, ctx) => {
    const raw = await withDeadline(signal => fetchDynamicSyllabusOnce(p, signal), SYLLABUS_TIMEOUT_MS, ctx.signal);
    try {
      return normalizeSyllabus(raw);
    } catch (err: any) {
      throw Object.assign(new Error(`${PROVIDER_LABELS[p.aiConfig!.provider]} (${p.aiConfig!.model}): ${err.message}`), { status: 502, tryNextModel: true });
    }
  }, waiting ? { hedgeMs: HEDGE_AFTER_MS * 2, totalMs: SYLLABUS_WAITING_TOTAL_MS } : { totalMs: SYLLABUS_BACKGROUND_TOTAL_MS });
}

/** Time limit per model for the quick syllabus that opens the dashboard. */
export const QUICK_SYLLABUS_TIMEOUT_MS = 25000;
/** And over all models together. */
export const QUICK_SYLLABUS_TOTAL_MS = 45000;

export const buildQuickSyllabusPrompt = (prefs: UserPreferences) => {
  const year = new Date().getFullYear();
  const exam = [prefs.examType, prefs.className, prefs.state && `State: ${prefs.state}`, prefs.subject && `Subject: ${prefs.subject}`].filter(Boolean).join(' · ');
  return `Exam: ${exam}. Give the current (${year - 1}-${year}) official paper structure from what you know.
Return ONLY JSON:
{"title": "<exam> ${year} Syllabus", "examInfo": one sentence, "examPattern": one sentence, "totalQuestions": "", "totalMarks": "", "duration": "", "negativeMarking": "",
 "marksPerCorrect": number, "marksPerWrong": marks lost per wrong answer as a number (0 if none),
 "hasInterview": true|false,
 "sections": [{"name": "", "icon": one emoji, "questionCount": number, "description": under 12 words,
   "topics": [{"id": "s1-t1", "name": "", "description": under 12 words}]}]}
${prefs.customContext ? `The student attached their own syllabus / notes. Build the sections and topics from THIS material (keep its unit names and order; fill the pattern from your knowledge of the exam if it is not stated):\n"""\n${prefs.customContext.slice(0, 6000)}\n"""\n` : ''}Use the official section names (4-7 sections, 3-4 topics each) and the official number of questions: the questionCount values add up to totalQuestions (for example 35 for SOF IMO Class 3, 100 for UPSC CSE Prelims GS Paper I, 180 for NEET UG). Write every value in ${prefs.language}; keep the JSON keys in English.`;
};

/**
 * The core syllabus (sections, topics and pattern) from the model's own
 * knowledge, small enough to come back in seconds so the dashboard opens at
 * once. fetchDynamicSyllabus then adds the researched details in the
 * background (see mergeSyllabusDetails).
 */
export async function fetchQuickSyllabus(prefs: UserPreferences, signal?: AbortSignal): Promise<SyllabusData> {
  return shareInFlight(requestKey('quick-syllabus', prefs.aiConfig, prefs.examType, prefs.className, prefs.language, prefs.state, prefs.subject, prefs.customContext),
    () => fetchQuickSyllabusFailover(prefs, signal), signal);
}

async function fetchQuickSyllabusFailover(prefs: UserPreferences, signal?: AbortSignal): Promise<SyllabusData> {
  return withProviderFailover(prefs, async (p, ctx) => {
    if (signal?.aborted) throw new AIAbortedError();
    const reply = await withDeadline(
      s => chatOnce(p, 'You are an exam syllabus expert. Reply with JSON only.', [{ role: 'user', text: buildQuickSyllabusPrompt(p) }], { json: true, fast: true, signal: s, onAlive: ctx.claim }),
      QUICK_SYLLABUS_TIMEOUT_MS, ctx.signal);
    try {
      return normalizeSyllabus(extractJSON(reply, {}));
    } catch (err: any) {
      throw Object.assign(new Error(`${PROVIDER_LABELS[p.aiConfig!.provider]} (${p.aiConfig!.model}): ${err.message}`), { status: 502, tryNextModel: true });
    }
  }, { fast: true, signal, hedgeMs: HEDGE_AFTER_MS, totalMs: QUICK_SYLLABUS_TOTAL_MS });
}

// --- Question generation -------------------------------------------------------
//
// The exam screen is built from fixed components (components/exam); the model
// only returns data. Batches are small and fast: no web search (the syllabus
// research already grounded the exam), low thinking effort, a hard timeout so
// a stuck model fails over instead of hanging, and figures drawn later, only
// for questions that need one.

export interface QuestionBatchOptions {
  /** Abort when the student leaves the exam. */
  signal?: AbortSignal;
  /** Stems already generated, so the model doesn't repeat them. */
  avoid?: string[];
  /** Per-request timeout (ms) before moving on to the next model/provider. */
  timeoutMs?: number;
  /** Concepts the student got wrong before: about a third of the batch revises them. */
  focus?: string[];
  /** The student is waiting for these (the first questions of a paper): fastest models first, short thinking, a second model early, one overall time limit. */
  fast?: boolean;
  /** Write for several sections in one request: each question names its section. */
  sections?: { name: string; count: number }[];
  /** Called with each question as soon as it is written, where the model can stream. All of them are in the result too. */
  onQuestion?: (q: Question) => void;
}

/** Limit over all models for questions a student is waiting for. */
export const STARTER_TOTAL_MS = 60000;

export class AIRequestTimeoutError extends Error {
  status = 504;
  constructor(ms: number) {
    super(`The AI model did not answer within ${Math.round(ms / 1000)} seconds.`);
    this.name = 'AIRequestTimeoutError';
  }
}

export class AIAbortedError extends Error {
  constructor() { super('Generation cancelled.'); this.name = 'AbortError'; }
}

/** Races a request against a timeout and an optional abort signal. */
export const withTimeout = <T>(promise: Promise<T>, ms: number, signal?: AbortSignal): Promise<T> => {
  if (signal?.aborted) return Promise.reject(new AIAbortedError());
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new AIRequestTimeoutError(ms)), ms);
    const onAbort = () => { clearTimeout(timer); reject(new AIAbortedError()); };
    signal?.addEventListener('abort', onAbort, { once: true });
    promise.then(
      v => { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); resolve(v); },
      e => { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); reject(e); },
    );
  });
};

/** Time limit for an AI request whose caller set none. */
export const DEFAULT_AI_TIMEOUT_MS = 120000;

/**
 * Runs one request with its own AbortSignal and a time limit. On timeout the
 * signal aborts (so the HTTP request is really cancelled, not just ignored)
 * and AIRequestTimeoutError is thrown; if the caller's signal aborts first,
 * AIAbortedError. Timer and listener are always cleaned up.
 */
/** Pause and resume the clock of the request a signal belongs to (see holdDeadline). */
const deadlineClocks = new WeakMap<AbortSignal, { hold: () => void; resume: () => void }>();
/** Stops the time limit of this signal's request until the returned function is called. */
const holdDeadline = (signal?: AbortSignal): (() => void) => {
  const clock = signal && deadlineClocks.get(signal);
  if (!clock) return () => {};
  clock.hold();
  return clock.resume;
};

export const withDeadline = <T>(run: (signal: AbortSignal) => Promise<T>, ms: number, parent?: AbortSignal): Promise<T> => {
  if (parent?.aborted) return Promise.reject(new AIAbortedError());
  const ctl = new AbortController();
  return new Promise<T>((resolve, reject) => {
    let done = false;
    const settle = () => {
      if (done) return false;
      done = true;
      clearTimeout(timer);
      deadlineClocks.delete(ctl.signal);
      parent?.removeEventListener('abort', onAbort);
      return true;
    };
    const expire = () => { if (settle()) { ctl.abort(); reject(new AIRequestTimeoutError(ms)); } };
    let left = ms;
    let runningSince: number | null = Date.now();
    let timer = setTimeout(expire, ms);
    deadlineClocks.set(ctl.signal, {
      hold: () => {
        if (done || runningSince === null) return;
        clearTimeout(timer);
        left -= Date.now() - runningSince;
        runningSince = null;
      },
      resume: () => {
        if (done || runningSince !== null) return;
        runningSince = Date.now();
        timer = setTimeout(expire, Math.max(0, left));
      },
    });
    const onAbort = () => { if (settle()) { ctl.abort(); reject(new AIAbortedError()); } };
    parent?.addEventListener('abort', onAbort, { once: true });
    let p: Promise<T>;
    try { p = run(ctl.signal); } catch (e) { p = Promise.reject(e); }
    p.then(v => { if (settle()) resolve(v); }, e => { if (settle()) reject(e); });
  });
};

const QUESTION_KINDS: QuestionKind[] = ['mcq', 'numerical', 'assertion_reason', 'passage', 'stepwise'];

const letterIndex = (v: any, options: string[]): number => {
  if (typeof v === 'number' && Number.isInteger(v)) return v === 4 ? 3 : v; // 4 can only be 1-based
  const str = String(v ?? '').trim();
  if (/^[A-Da-d]$/.test(str)) return str.toUpperCase().charCodeAt(0) - 65;
  if (/^\d+$/.test(str)) return Number(str);
  const byText = options.findIndex(o => o.trim().toLowerCase() === str.toLowerCase());
  return byText;
};

const cleanText = (v: any): string => (typeof v === 'string' ? v : v == null ? '' : String(v)).trim();

const optionKey = (o: string) => o.toLowerCase().replace(/^\(?[a-d][).:]\s+/, '').replace(/[\s.]+$/, '').replace(/\s+/g, ' ').trim();

/**
 * The verified answer: the model writes the correct option's text as well as
 * its index. When the two disagree the text wins (index slips are the common
 * mistake); when the text matches no option, the question has no correct
 * option and is dropped (-1).
 */
export const verifiedAnswer = (options: string[], index: number, answerText: string): number => {
  const want = optionKey(answerText);
  if (!want) return index;
  const exact = options.map((o, i) => (optionKey(o) === want ? i : -1)).filter(i => i >= 0);
  if (exact.length === 1) return exact[0];
  const letter = answerText.trim().match(/^\(?([A-Da-d])(?:[).:]|$)/);
  if (letter) return letter[1].toUpperCase().charCodeAt(0) - 65;
  const loose = options.map((o, i) => (optionKey(o).includes(want) || want.includes(optionKey(o)) ? i : -1)).filter(i => i >= 0);
  return loose.length === 1 ? loose[0] : -1;
};

/**
 * Turns whatever the model returned into a valid Question, or null if it
 * can't be used: missing stem, not four distinct options, answer out of
 * range, or a stated answer that matches none of the options.
 */
export const normalizeQuestion = (raw: any, idx: number, section?: string): Question | null => {
  if (!raw || typeof raw !== 'object') return null;
  const text = cleanText(raw.text ?? raw.question ?? raw.stem);
  let options: string[] = Array.isArray(raw.options)
    ? raw.options.map((o: any) => cleanText(typeof o === 'object' && o ? (o.text ?? o.value ?? o.label) : o).replace(/^\(?[A-Da-d][).:]\s+/, ''))
    : [];
  options = options.filter(Boolean);
  if (!text || options.length < 4) return null;
  options = options.slice(0, 4);
  if (new Set(options.map(optionKey)).size < 4) return null;
  const stated = typeof raw.answer === 'string' && !/^\d+$/.test(raw.answer.trim()) ? raw.answer : '';
  let answer = letterIndex(raw.correctAnswer ?? raw.correct_option ?? raw.answer, options);
  if (stated) answer = verifiedAnswer(options, answer, stated);
  if (!(answer >= 0 && answer < 4)) return null;
  const kind = QUESTION_KINDS.includes(raw.kind) ? raw.kind as QuestionKind
    : raw.passage ? 'passage' : (raw.assertion && raw.reason) ? 'assertion_reason' : 'mcq';
  const steps = Array.isArray(raw.steps) ? raw.steps.map(cleanText).filter(Boolean).slice(0, 8) : undefined;
  const diagramPrompt = cleanText(raw.diagramPrompt ?? raw.diagram_prompt) || undefined;
  return {
    id: cleanText(raw.id) || `q-${Date.now().toString(36)}-${idx}`,
    text,
    options,
    correctAnswer: answer,
    explanation: cleanText(raw.explanation) || 'No explanation was provided for this question.',
    difficulty: cleanText(raw.difficulty) || 'Medium',
    section: cleanText(raw.section) || section,
    kind,
    category: cleanText(raw.category) || undefined,
    passage: cleanText(raw.passage) || undefined,
    assertion: cleanText(raw.assertion) || undefined,
    reason: cleanText(raw.reason) || undefined,
    steps: steps && steps.length ? steps : undefined,
    diagramPrompt,
    concept: cleanText(raw.concept ?? raw.topic).slice(0, 80) || undefined,
    revision: raw.revision === true || raw.revision === 'true' || undefined,
  };
};

const stemKey = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim().slice(0, 160);

/** Drops invalid questions and repeats (within the batch and against `avoid`). */
export const normalizeQuestionBatch = (raw: any, section?: string, avoid: string[] = []): Question[] => {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.questions) ? raw.questions : [];
  const seen = new Set(avoid.map(stemKey));
  const out: Question[] = [];
  list.forEach((item: any, i: number) => {
    const q = normalizeQuestion(item, i, section);
    if (!q) return;
    const key = stemKey(`${q.text} ${q.assertion || ''} ${q.passage || ''}`);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(q);
  });
  return out;
};

const QUESTION_SCHEMA = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      kind: { type: Type.STRING, enum: QUESTION_KINDS },
      category: { type: Type.STRING },
      passage: { type: Type.STRING },
      assertion: { type: Type.STRING },
      reason: { type: Type.STRING },
      text: { type: Type.STRING },
      options: { type: Type.ARRAY, items: { type: Type.STRING }, minItems: 4, maxItems: 4 },
      correctAnswer: { type: Type.INTEGER },
      answer: { type: Type.STRING },
      explanation: { type: Type.STRING },
      steps: { type: Type.ARRAY, items: { type: Type.STRING } },
      difficulty: { type: Type.STRING },
      diagramPrompt: { type: Type.STRING },
      concept: { type: Type.STRING },
      revision: { type: Type.BOOLEAN },
    },
    required: ['kind', 'category', 'concept', 'text', 'options', 'correctAnswer', 'answer', 'explanation', 'difficulty'],
  },
};

/**
 * Difficulty scale for every generated paper (mock tests, practice, custom
 * exams). Each tier sits one full level above the usual meaning of the word:
 * students found the old "Easy" questions trivial.
 */
export const DIFFICULTY_RUBRIC = `Difficulty scale (strict, shifted up one level from the usual meaning):
- "Easy" = a normal paper's Medium. No one-line recall, no definition lookups, no plug-into-one-formula questions. Test real conceptual understanding: apply a standard formula or rule over 2-3 steps, or interpret a situation before computing.
- "Medium" = a normal paper's Hard, the competitive-exam standard. Needs analysis: multi-step calculation, statement-based or assertion-reason logic, or linking 2+ concepts.
- "Hard" = the toughest questions this exam has ever set. Subtle conceptual traps, edge cases, multi-concept synthesis, non-obvious setups where the first approach that comes to mind is wrong.
Distractors at every level: each wrong option is the exact result of a common student mistake (sign slip, skipped step, wrong unit or base, partial condition, misread "not"/"except", formula for the wrong case), so it looks right to someone who made that mistake. Never an obviously absurd option.`;

export const buildQuestionPrompt = (
  topic: Topic, prefs: UserPreferences, count: number,
  syllabus?: SyllabusData | null, sectionName?: string, avoid: string[] = [], focus: string[] = [],
  sections: { name: string; count: number }[] = [],
) => {
  const year = new Date().getFullYear();
  const syllabusContext = (syllabus
    ? `Exam pattern: ${syllabus.examPattern}\nMarking: ${syllabus.negativeMarking}\nAbout the exam: ${String(syllabus.examInfo || '').slice(0, 600)}`
    : '') + (prefs.customContext ? `\nThe student's own syllabus / notes (from files they attached), stay within it: ${prefs.customContext.slice(0, 1500)}` : '');
  const avoidList = avoid.length ? `\nDo NOT repeat or paraphrase these existing questions:\n${avoid.slice(-25).map(a => `- ${a.slice(0, 90)}`).join('\n')}` : '';
  const focusList = focus.length
    ? `\nRevision: this student got these concepts wrong or skipped them before: ${focus.slice(0, 5).map(f => `"${f.slice(0, 80)}"`).join(', ')}. Make about a third of the questions (at least one) new questions on these concepts and set "revision": true on them.`
    : '';
  const sectionList = sections.length
    ? `\nWrite exactly this many questions for each section, in this order, and set "section" to the section's name, word for word:\n${sections.map(s => `- "${s.name}": ${s.count}`).join('\n')}`
    : '';
  return `You write exam questions for ${prefs.examType}${prefs.state ? ` (${prefs.state})` : ''}, ${prefs.className}.
Topic: "${topic.name}"${prefs.subject ? `, subject ${prefs.subject}` : ''}${sectionName ? `, section "${sectionName}"` : ''}.
Match the level and style of ${year - 1}-${year} papers. ${syllabusContext}${sectionList}

Return ONLY a JSON array of ${count} questions. No prose, no markdown, no HTML. Each item:
{${sections.length ? '"section": the section\'s name from the list above,\n ' : ''}"kind": "mcq" | "numerical" | "assertion_reason" | "passage" | "stepwise",
 "category": short subject area, e.g. "Math", "Logical Reasoning", "Science", "GK", "English",
 "passage": comprehension text (only for kind "passage"),
 "assertion": "...", "reason": "..." (only for kind "assertion_reason"; options are the standard four A/R choices),
 "text": the question stem,
 "options": exactly 4 answer strings without "A)" prefixes (for "numerical" give 4 numeric values with units),
 "correctAnswer": index 0-3 of the right option,
 "answer": the right option's text, word for word,
 "explanation": 1-3 short sentences, like a teacher explaining to a student, ending on the right option,
 "steps": short worked steps (for math, numerical and reasoning questions),
 "difficulty": "Easy" | "Medium" | "Hard",
 "concept": the specific concept tested, 2-6 words, e.g. "Successive percentage change",
 "revision": true only for revision questions (see below), otherwise omit,
 "diagramPrompt": ONLY if the question cannot be answered without a figure, a one-line description of that figure; otherwise omit}

Check every question before you write it (keep this working to yourself):
1. Solve it step by step.
2. Exactly one option matches your answer; the other three are strong distractors (see below) that are still provably wrong. No "None of these" or "All of these".
3. "correctAnswer" points to that option, "answer" repeats its text, and the explanation and steps reach the same option.
If a check fails, fix the question or write a different one.

Style: write like an experienced paper-setter for this exam: plain, natural exam wording, short clear stems, no filler or AI-sounding phrases ("delve", "crucial", "it is important to note", "furthermore"), and vary how sentences start.

Rules: original questions; all text in ${prefs.language}; write maths in plain text with Unicode (x², √, π, ×, ÷, ≤, a/b), never LaTeX; mix kinds when the exam uses them; difficulty about one third each Easy, Medium and Hard on the scale below, never easier.

${DIFFICULTY_RUBRIC}${avoidList}${focusList}`;
};

/**
 * One batch of questions, with provider/model failover. The first batch of an
 * exam is small so the student can start in well under a minute.
 */
export async function generateQuestions(
  topic: Topic,
  prefs: UserPreferences,
  count: number = 5,
  syllabus?: SyllabusData | null,
  sectionName?: string,
  options: QuestionBatchOptions = {}
): Promise<Question[]> {
  const timeoutMs = options.timeoutMs ?? 60000;
  return withProviderFailover(prefs, async (p, ctx) => {
    if (options.signal?.aborted) throw new AIAbortedError();
    // Questions already handed to the screen while the reply was streaming.
    const shown: Question[] = [];
    const onItem = options.onQuestion && ((item: any) => {
      if (shown.length >= count) return;
      const [q] = normalizeQuestionBatch([item], sectionName, [...(options.avoid || []), ...shown.map(s => s.text)]);
      if (!q || !ctx.claim()) return;
      shown.push(q);
      options.onQuestion!(q);
    });
    let raw: any;
    try {
      raw = await withDeadline(signal => generateQuestionsOnce(topic, p, count, syllabus, sectionName, options, signal, options.fast || onItem ? ctx.claim : undefined, onItem || undefined), timeoutMs, ctx.signal);
    } catch (err) {
      // Cut off half-way: what is already on screen counts, the caller asks for the rest.
      if (shown.length && !ctx.signal.aborted) return shown;
      throw err;
    }
    const batch = normalizeQuestionBatch(raw, sectionName, options.avoid);
    const have = new Set(shown.map(q => stemKey(`${q.text} ${q.assertion || ''} ${q.passage || ''}`)));
    const all = [...shown, ...batch.filter(q => !have.has(stemKey(`${q.text} ${q.assertion || ''} ${q.passage || ''}`)))];
    if (all.length === 0) throw Object.assign(new Error(`${PROVIDER_LABELS[p.aiConfig!.provider]} (${p.aiConfig!.model}) returned no usable questions`), { status: 502, tryNextModel: true });
    return all;
  }, { fast: options.fast, signal: options.signal, ...(options.fast ? { hedgeMs: HEDGE_AFTER_MS, totalMs: STARTER_TOTAL_MS } : { totalMs: timeoutMs * 3 }) });
}

/** Collects the question objects of a streamed reply, handing each one over as it completes. */
async function readQuestionStream(stream: AsyncIterable<any>, onAlive?: () => void, onItem?: (item: any) => void): Promise<any> {
  const objects = new JsonObjectStream();
  const items: any[] = [];
  const text = await readStream(stream, onAlive, piece => {
    for (const item of objects.push(piece)) { items.push(item); onItem?.(item); }
  });
  return items.length ? items : extractJSON(text || '[]', []);
}

async function generateQuestionsOnce(
  topic: Topic,
  prefs: UserPreferences,
  count: number,
  syllabus?: SyllabusData | null,
  sectionName?: string,
  options: QuestionBatchOptions = {},
  signal?: AbortSignal,
  onAlive?: () => void,
  onItem?: (item: any) => void,
): Promise<any> {
  const config = prefs.aiConfig;
  if (!config) throw new Error("AI Configuration missing");
  const prompt = buildQuestionPrompt(topic, prefs, count, syllabus, sectionName, options.avoid, options.focus, options.sections);

  return callAI(config.provider, prefs, async (apiKey) => {
    if (config.provider === 'google') {
      const ai = await newGoogleGenAI({ apiKey });
      const v = geminiVersion(config.model);
      const response = await ai.models.generateContent({
        model: config.model,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: QUESTION_SCHEMA as any,
          // Fast answers: low thinking on Gemini 3+, thinking off on 2.5 Flash.
          ...(v >= 3 ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : /2\.5-flash/.test(config.model) ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
          abortSignal: signal,
        },
      });
      return extractJSON(response.text || '[]', []);
    }
    if (config.provider === 'anthropic') {
      const text = await claudeText(apiKey, config.model, [{ role: 'user', content: prompt }], { effort: 'low', signal });
      return extractJSON(text || '[]', []);
    }
    if (config.provider === 'mistral') {
      const mistral = await newMistral({ apiKey });
      const response = await mistral.chat.complete({ model: config.model, messages: [{ role: 'user', content: prompt }] }, { signal });
      return extractJSON(response.choices?.[0]?.message?.content as string || '[]', []);
    }
    const client = await newOpenAI({ apiKey, baseURL: config.baseURL || PROVIDER_BASE_URLS[config.provider], dangerouslyAllowBrowser: true, maxRetries: 0 });
    const params: any = { model: config.model, messages: [{ role: 'user', content: prompt }] };
    if (config.provider === 'openai' && /^(gpt-5|o\d)/.test(config.model)) params.reasoning_effort = 'low';
    // First questions: short thinking, or a free reasoning model can think for a minute before it writes.
    if (options.fast && config.provider === 'openrouter') params.reasoning = { effort: 'low' };
    if (onItem || onAlive) params.stream = true;
    const response: any = await client.chat.completions.create(params, { signal });
    if (isStream(response)) return readQuestionStream(response, onAlive, onItem);
    return extractJSON(response.choices?.[0]?.message?.content || '[]', []);
  }, signal);
}

// --- On-demand diagrams -------------------------------------------------------

let imageGenUnavailable = false;
const diagramCache = new Map<string, Promise<string | undefined>>();
/** Drawn figures are large (base64 images): keep the last few papers' worth. */
const MAX_DIAGRAMS = 30;

/**
 * Draws a figure for a question that needs one. Called by the exam screen
 * when that question is shown, never while questions are being generated.
 * Results are cached; failures (no image quota) switch drawing off for the
 * session and the screen shows the figure description instead.
 */
export function generateDiagram(diagramPrompt: string, prefs: UserPreferences): Promise<string | undefined> {
  const key = `${prefs.language}|${diagramPrompt}`;
  if (!diagramCache.has(key)) {
    if (diagramCache.size >= MAX_DIAGRAMS) diagramCache.delete(diagramCache.keys().next().value!);
    diagramCache.set(key, drawDiagram(diagramPrompt, prefs));
  }
  return diagramCache.get(key)!;
}

export const isDiagramDrawingAvailable = (prefs: UserPreferences) => !imageGenUnavailable && !!getBestKey('google', prefs);

async function drawDiagram(diagramPrompt: string, prefs: UserPreferences): Promise<string | undefined> {
  // Not via callAI(): an image-model 429 must not pause the text models.
  const apiKey = getBestKey('google', prefs);
  if (!apiKey || imageGenUnavailable) return undefined;
  try {
    const ai = await newGoogleGenAI({ apiKey });
    const response: any = await withDeadline(signal => ai.models.generateContent({
      model: 'gemini-2.5-flash-image',
      contents: {
        parts: [{
          text: `Draw a clean, simple educational diagram for a ${prefs.className} exam question: ${diagramPrompt}. ` +
            `White background, clear lines and labels where needed. Do NOT show or hint at the answer.`,
        }],
      },
      config: { imageConfig: { aspectRatio: '4:3' }, abortSignal: signal } as any,
    }), 45000);
    for (const part of response.candidates?.[0]?.content?.parts || []) {
      if (part.inlineData) return `data:${part.inlineData.mimeType || 'image/png'};base64,${part.inlineData.data}`;
    }
    return undefined;
  } catch (error: any) {
    const kind = classifyError(error);
    if (kind === 'quota' || kind === 'auth' || getErrorStatus(error) === 404) imageGenUnavailable = true;
    console.warn('Diagram skipped:', error);
    return undefined;
  }
}
