
import { GoogleGenAI, Type, ThinkingLevel } from "@google/genai";
import OpenAI from "openai";
import Anthropic from "@anthropic-ai/sdk";
import { Mistral } from "@mistralai/mistralai";
import { Question, Topic, UserPreferences, SyllabusData, AIConfig, AIKeyEntry, AIProvider } from "../types";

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
  console.warn(`API key ${key.slice(0, 6)}... out of quota for ${scope === ANY_MODEL ? 'all models' : scope} (${Number.isFinite(cooldownMs) ? Math.round(cooldownMs / 1000) + 's' : 'this session'})`);
};

const markKeyInvalid = (key: string) => {
  const state = getKeyState(key);
  state.isInvalid = true;
  console.error(`API Key invalid: ${key.slice(0, 6)}...`);
};

/**
 * How long a quota error should take a key (or one model on it) out of
 * rotation. Free-tier 429s are mostly per-minute limits, so a short cool-down
 * lets the student's free Gemini quota be used again instead of burning paid
 * backup credit for the rest of the session.
 */
export const quotaCooldown = (provider: AIProvider, model: string | undefined, err: any): { scope: string; ms: number } => {
  const text = String(err?.message || err || '');
  // Paid providers: an empty balance blocks every model until the student tops up.
  if (provider !== 'google' && (getErrorStatus(err) === 402 || /credit balance|insufficient_quota|billing|exceeded your current quota/i.test(text))) {
    return { scope: ANY_MODEL, ms: Infinity };
  }
  const scope = model || ANY_MODEL;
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
      const baseURL = provider === 'deepseek' ? 'https://api.deepseek.com' : 'https://api.groq.com/openai/v1';
      const client = new OpenAI({ apiKey: key, baseURL, dangerouslyAllowBrowser: true });
      await client.models.list();
      return { valid: true };
    }
    if (provider === 'mistral') {
      const mistral = new Mistral({ apiKey: key });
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

/** True when a key is stored for any provider, whatever its quota state. */
export const hasAnyStoredKey = (apiKeys: AIKeyEntry[] = [], ignoreSystemKeys = false): boolean => {
  if (apiKeys.some(k => k.key && k.key.trim())) return true;
  if (ignoreSystemKeys) return false;
  return !!(getEnvValue('GEMINI_API_KEY') || getEnvValue('API_KEY') || getEnvValue('OPENAI_API_KEY') || getEnvValue('ANTHROPIC_API_KEY'));
};

/**
 * True when at least one provider has a usable key (user-supplied, or a
 * build-time env key unless the user opted out). The Android build ships with
 * no env keys, so this is false on first launch.
 */
export const hasAnyUsableKey = (apiKeys: AIKeyEntry[] = [], ignoreSystemKeys = false): boolean => {
  const providers: AIProvider[] = ['google', 'openai', 'anthropic', 'meta', 'mistral', 'deepseek'];
  const prefs = { apiKeys, ignoreSystemKeys } as UserPreferences;
  return providers.some(p => !!getBestKey(p, prefs));
};

/**
 * Wrapper for AI calls that handles key rotation on quota/auth errors.
 */
async function callAI<T>(
  provider: AIProvider,
  prefs: UserPreferences,
  operation: (apiKey: string) => Promise<T>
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

export const FAILOVER_ORDER: AIProvider[] = ['google', 'anthropic', 'openai'];

/** Gemini models with a free tier, tried in this order after the chosen one. */
export const GEMINI_FREE_MODELS = ['gemini-3-flash-preview', 'gemini-2.5-flash', 'gemini-3.1-flash-lite-preview'];

export const PROVIDER_LABELS: Record<AIProvider, string> = {
  google: 'Google Gemini',
  anthropic: 'Anthropic Claude',
  openai: 'OpenAI',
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
    const keys = JSON.parse(localStorage.getItem('edu_quest_all_keys') || '{}');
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
  return geminiVersion(model) >= 3 ? { ...rest, thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH } } : rest;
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
  cfg: { tools?: any[]; responseMimeType?: string; responseSchema?: unknown }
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
  if (geminiVersion(model) >= 3) return { ...cfg, thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH } };
  const { responseMimeType: _m, responseSchema: _s, ...rest } = cfg;
  return rest;
};

export const DEFAULT_MODELS: Record<AIProvider, string> = {
  google: 'gemini-3-flash-preview',
  anthropic: 'claude-opus-5-5',
  openai: 'gpt-5-mini',
  meta: 'llama-3.3-70b-versatile',
  mistral: 'mistral-small-latest',
  deepseek: 'deepseek-chat',
};

export const NO_KEYS_MESSAGE = 'No AI key found. Add a Google Gemini, Claude or OpenAI key in AI Core settings.';

export const getProviderChain = (prefs: UserPreferences): AIConfig[] => {
  const primary = prefs.aiConfig;
  const chain: AIConfig[] = [];
  const add = (c: AIConfig) => {
    if (!chain.some(x => x.provider === c.provider && x.model === c.model)) chain.push(c);
  };
  const providers = Array.from(new Set<AIProvider>([...(primary ? [primary.provider] : []), ...FAILOVER_ORDER]));
  for (const provider of providers) {
    add(provider === primary?.provider ? primary : { provider, model: DEFAULT_MODELS[provider] });
    if (provider === 'google') geminiFallbackModels().forEach(model => add({ provider, model }));
  }
  return chain.filter(c => !!getBestKey(c.provider, prefs, c.model));
};

// Pause between back-to-back retries on the same provider after a quota
// reply, so fallbacks don't arrive at Google as one burst.
let fallbackSpacingMs = 1200;
export const setFallbackSpacingForTests = (ms: number) => { fallbackSpacingMs = ms; };
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

interface FailoverAttempt { provider: AIProvider; model: string; kind: AIErrorKind; status?: number; message: string }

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
  const where = a.provider === 'google' ? `${PROVIDER_LABELS[a.provider]} (${a.model})` : PROVIDER_LABELS[a.provider];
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

export async function withProviderFailover<T>(
  prefs: UserPreferences,
  operation: (providerPrefs: UserPreferences) => Promise<T>
): Promise<T> {
  const chain = getProviderChain(prefs);
  if (chain.length === 0) {
    if (!hasAnyStoredKey(prefs.apiKeys, prefs.ignoreSystemKeys)) throw new Error(NO_KEYS_MESSAGE);
    throw buildFailoverError(prefs, []);
  }
  const attempts: FailoverAttempt[] = [];
  const skipProvider = new Set<AIProvider>();
  for (const config of chain) {
    if (skipProvider.has(config.provider)) continue;
    // An earlier attempt may have used up this key (e.g. no credit left).
    if (!getBestKey(config.provider, prefs, config.model)) continue;
    const last = attempts[attempts.length - 1];
    if (last && last.provider === config.provider && last.kind === 'quota' && fallbackSpacingMs > 0) {
      await sleep(fallbackSpacingMs);
    }
    try {
      return await operation({ ...prefs, aiConfig: config });
    } catch (err: any) {
      const kind = classifyError(err);
      const status = getErrorStatus(err);
      attempts.push({ provider: config.provider, model: config.model, kind, status, message: providerErrorMessage(err) });
      console.warn(`[AI failover] ${PROVIDER_LABELS[config.provider]} ${config.model} failed`, status, err);
      const label = PROVIDER_LABELS[config.provider];
      if (kind === 'quota' || status === 404) {
        console.warn(`[AI failover] ${label} ${config.model} unavailable (${kind}${status ? ' ' + status : ''}), trying next option`);
        continue; // another model or provider may still have quota
      }
      if (kind === 'auth' || kind === 'network' || kind === 'unavailable') {
        console.warn(`[AI failover] skipping ${label} (${kind}${status ? ' ' + status : ''})`);
        skipProvider.add(config.provider);
        continue;
      }
      throw err; // a real problem with this request: report it, don't spend backup credit
    }
  }
  throw buildFailoverError(prefs, attempts);
}

// --- Claude (Anthropic) -------------------------------------------------------

// Server-side refusal fallback is available on these models; Haiku has none.
const CLAUDE_SERVER_FALLBACK_MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5']);

type ClaudeMessage = { role: 'user' | 'assistant'; content: string };

/**
 * One Claude request, returning the concatenated text blocks. Current Claude
 * models always think, so content[0] can be a thinking block: never read
 * content[0].text directly. A refusal is thrown so failover moves on.
 */
async function claudeText(
  apiKey: string,
  model: string,
  messages: ClaudeMessage[],
  options: { system?: string; effort?: 'low' | 'medium' | 'high' } = {}
): Promise<string> {
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 1 });
  const params: any = {
    model,
    max_tokens: 16000,
    messages,
    output_config: { effort: options.effort || 'medium' },
  };
  if (options.system) params.system = options.system;

  const response: any = CLAUDE_SERVER_FALLBACK_MODELS.has(model)
    ? await client.beta.messages.create({
        ...params,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      })
    : await client.messages.create(params);

  if (response.stop_reason === 'refusal') {
    throw new Error(`Claude declined this request (${response.stop_details?.category || 'policy'})`);
  }
  return (response.content || [])
    .filter((b: any) => b.type === 'text')
    .map((b: any) => b.text)
    .join('');
}

// --- Multi-turn chat (AI interview) ---------------------------------------------

export interface ChatTurn { role: 'user' | 'model'; text: string }

/**
 * Stateless chat completion used by the interview screen. The full history is
 * sent each turn, which is what makes switching provider mid-interview work.
 */
export async function chatComplete(prefs: UserPreferences, system: string, history: ChatTurn[]): Promise<string> {
  return withProviderFailover(prefs, (p) => {
    const config = p.aiConfig!;
    return callAI(config.provider, p, async (apiKey) => {
      if (config.provider === 'google') {
        const ai = new GoogleGenAI({ apiKey });
        const response = await ai.models.generateContent({
          model: config.model,
          contents: history.map(t => ({ role: t.role, parts: [{ text: t.text }] })),
          config: { systemInstruction: system },
        });
        if (!response.text) throw new Error('Gemini returned an empty reply');
        return response.text;
      }
      if (config.provider === 'anthropic') {
        const text = await claudeText(
          apiKey,
          config.model,
          history.map(t => ({ role: t.role === 'model' ? 'assistant' : 'user', content: t.text })),
          { system, effort: 'low' }
        );
        if (!text) throw new Error('Claude returned an empty reply');
        return text;
      }
      const baseURL = config.baseURL || (
        config.provider === 'meta' ? 'https://api.groq.com/openai/v1' :
        config.provider === 'deepseek' ? 'https://api.deepseek.com' : undefined
      );
      if (config.provider === 'mistral') {
        const mistral = new Mistral({ apiKey });
        const response = await mistral.chat.complete({
          model: config.model,
          messages: [{ role: 'system', content: system }, ...history.map(t => ({ role: (t.role === 'model' ? 'assistant' : 'user') as 'assistant' | 'user', content: t.text }))],
        });
        return (response.choices?.[0]?.message?.content as string) || '';
      }
      const client = new OpenAI({ apiKey, baseURL, dangerouslyAllowBrowser: true, maxRetries: 1 });
      const response = await client.chat.completions.create({
        model: config.model,
        messages: [
          { role: 'system', content: system },
          ...history.map(t => ({ role: (t.role === 'model' ? 'assistant' : 'user') as 'assistant' | 'user', content: t.text })),
        ],
      });
      const text = response.choices[0]?.message?.content;
      if (!text) throw new Error('OpenAI returned an empty reply');
      return text;
    });
  });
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

  if (status === 404 || /entity was not found|not found/i.test(said)) {
    return `Resource Not Found: the selected AI model is not available for this key. Pick another model in AI Core settings. (Details: ${said})`;
  }
  return status ? `${said}${http}` : said;
};

async function fetchDynamicSyllabusOnce(prefs: UserPreferences): Promise<SyllabusData> {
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
  - DYNAMIC EXAM: The 'questionCount' for each section MUST accurately reflect the official exam pattern.
  - If the exam has specific sections (like Delhi Police Constable has 4 sections), you MUST reflect that in the 'sections' array.
  - Translate everything accurately into ${prefs.language}.
  - Use ONLY valid JSON.`;

  if (config.provider === 'google') {
    return callAI('google', prefs, async (apiKey) => {
      const ai = new GoogleGenAI({ apiKey });
      const { response, grounded } = await geminiGenerate(ai, apiKey, config.model, prompt, {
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
    });
  } else {
    return callAI(config.provider, prefs, async (apiKey) => {
      let client;
      const baseURL = config.baseURL || (
        config.provider === 'meta' ? 'https://api.groq.com/openai/v1' :
        config.provider === 'deepseek' ? 'https://api.deepseek.com' :
        undefined
      );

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

      if (config.provider === 'openai') {
        client = new OpenAI({ apiKey, baseURL, dangerouslyAllowBrowser: true, maxRetries: 1 });
      } else if (config.provider === 'anthropic') {
        const text = await claudeText(apiKey, config.model, [{ role: 'user', content: finalPrompt }]);
        const data = extractJSON(text || '{}');
        
        if (!data.sections || data.sections.length === 0) {
          const fallbackText = await claudeText(apiKey, config.model, [{ role: 'user', content: finalPrompt + "\nNOTE: Use your internal knowledge to generate a standard syllabus." }]);
          return { ...extractJSON(fallbackText || '{}'), sources: [] };
        }
        return { ...data, sources: [] };
      } else if (config.provider === 'deepseek') {
        client = new OpenAI({ apiKey, baseURL, dangerouslyAllowBrowser: true, maxRetries: 1 });
      } else if (config.provider === 'mistral') {
        const mistral = new Mistral({ apiKey });
        const response = await mistral.chat.complete({
          model: config.model,
          messages: [{ role: 'user', content: finalPrompt }],
          responseFormat: { type: 'json_object' }
        });
        const data = extractJSON(response.choices?.[0]?.message?.content as string || '{}');
        
        if (!data.sections || data.sections.length === 0) {
          const fallbackResponse = await mistral.chat.complete({
            model: config.model,
            messages: [{ role: 'user', content: finalPrompt + "\nNOTE: Use your internal knowledge to generate a standard syllabus." }],
            responseFormat: { type: 'json_object' }
          });
          return { ...extractJSON(fallbackResponse.choices?.[0]?.message?.content as string || '{}'), sources: [] };
        }
        return { ...data, sources: [] };
      } else if (config.provider === 'meta') {
        client = new OpenAI({ apiKey, baseURL, dangerouslyAllowBrowser: true, maxRetries: 1 });
      }

      if (client) {
        const response = await client.chat.completions.create({
          model: config.model,
          messages: [{ role: 'user', content: finalPrompt }],
          response_format: { type: 'json_object' }
        });
        const data = extractJSON(response.choices[0].message.content || '{}');
        
        if (!data.sections || data.sections.length === 0) {
          const fallbackResponse = await client.chat.completions.create({
            model: config.model,
            messages: [{ role: 'user', content: finalPrompt + "\nNOTE: Use your internal knowledge to generate a standard syllabus." }],
            response_format: { type: 'json_object' }
          });
          return { ...extractJSON(fallbackResponse.choices[0].message.content || '{}'), sources: [] };
        }
        return { ...data, sources: [] };
      }
      throw new Error("Unsupported provider configuration");
    });
  }
}

export async function fetchDynamicSyllabus(prefs: UserPreferences): Promise<SyllabusData> {
  return withProviderFailover(prefs, fetchDynamicSyllabusOnce);
}

export async function generateQuestions(
  topic: Topic,
  prefs: UserPreferences,
  count: number = 5,
  syllabus?: SyllabusData | null,
  sectionName?: string
): Promise<Question[]> {
  const questions = await withProviderFailover(prefs, (p) =>
    generateQuestionsOnce(topic, p, count, syllabus, sectionName)
  );

  // Generate images for questions that need them (best-effort, Gemini only)
  return Promise.all(questions.map(async (q) => {
    if (q.needsImage) {
      const imageUrl = await generateImageForQuestion(q.text, prefs);
      return { ...q, imageUrl };
    }
    return q;
  }));
}

async function generateQuestionsOnce(
  topic: Topic, 
  prefs: UserPreferences, 
  count: number,
  syllabus?: SyllabusData | null,
  sectionName?: string
): Promise<(Question & { needsImage: boolean })[]> {
  const config = prefs.aiConfig;
  if (!config) throw new Error("AI Configuration missing");

  const currentYear = new Date().getFullYear();
  const prevYear = currentYear - 1;
  const subjectContext = prefs.subject ? `for ${prefs.subject}` : "";
  const stateContext = prefs.state ? `in ${prefs.state}` : "";
  
  const syllabusContext = syllabus ? `
  OFFICIAL SYLLABUS CONTEXT:
  - Exam Pattern: ${syllabus.examPattern}
  - Marking Scheme: ${syllabus.negativeMarking}
  - Exam Info: ${syllabus.examInfo}
  - Cutoff Trends: ${syllabus.cutoff}
  ` : "";

  const sectionContext = sectionName ? `
  TARGET SECTION: "${sectionName}"
  Focus ONLY on questions relevant to this section of the ${prefs.examType} exam.
  ` : "";

  const prompt = `SEARCH GROUNDING REQUIRED: You are an elite question designer for ${prefs.examType}.
  Research the ACTUAL level and type of questions asked in recent (${prevYear}-${currentYear}) papers for:
  - Exam: ${prefs.examType} ${stateContext}
  - Class: ${prefs.className}
  - Chapter/Topic: "${topic.name}" ${subjectContext}
  - Language: ${prefs.language}
  ${syllabusContext}
  ${sectionContext}

  Generate ${count} original, high-difficulty questions matching the target exam's standard.
  
  CRITICAL: 
  - Ensure the questions align with the OFFICIAL SYLLABUS and EXAM PATTERN provided above.
  - If the exam is for a specific level (e.g., Graduation level), the questions MUST reflect that difficulty.
  - For ${prefs.examType}, focus on the specific sub-topics and trends found in recent years.

  STRICT CONTENT RULES:
  1. CONCEPTUAL FOCUS: Prioritize logic, calculations, and multi-step reasoning.
  2. LANGUAGE: All text and explanations MUST be in ${prefs.language}.
  3. EXPLANATIONS: Provide a concise explanation for the correct answer (between 10 to 40 words).
  4. IMAGE NEED: For each question, indicate if an illustration would be helpful (needsImage: true/false).

  Format as JSON array of questions.`;

  let questions: (Question & { needsImage: boolean })[] = [];

  if (config.provider === 'google') {
    questions = await callAI('google', prefs, async (apiKey) => {
      const ai = new GoogleGenAI({ apiKey });
      const { response } = await geminiGenerate(ai, apiKey, config.model, prompt, {
          tools: [{ googleSearch: {} }],
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                text: { type: Type.STRING },
                options: { type: Type.ARRAY, items: { type: Type.STRING }, minItems: 4, maxItems: 4 },
                correctAnswer: { type: Type.INTEGER },
                explanation: { type: Type.STRING },
                difficulty: { type: Type.STRING },
                needsImage: { type: Type.BOOLEAN }
              },
              required: ['id', 'text', 'options', 'correctAnswer', 'explanation', 'difficulty', 'needsImage']
            }
          }
        });
      return extractJSON(response.text || '[]');
    });
  } else {
    questions = await callAI(config.provider, prefs, async (apiKey) => {
      let client;
      const baseURL = config.baseURL || (
        config.provider === 'meta' ? 'https://api.groq.com/openai/v1' :
        config.provider === 'deepseek' ? 'https://api.deepseek.com' :
        undefined
      );

      if (config.provider === 'openai') {
        client = new OpenAI({ apiKey, baseURL, dangerouslyAllowBrowser: true, maxRetries: 1 });
      } else if (config.provider === 'anthropic') {
        const text = await claudeText(apiKey, config.model, [{ role: 'user', content: prompt + "\nReturn ONLY JSON array." }]);
        const result = extractJSON(text || '{}');
        return Array.isArray(result) ? result : (result.questions || []);
      } else if (config.provider === 'deepseek') {
        client = new OpenAI({ apiKey, baseURL, dangerouslyAllowBrowser: true, maxRetries: 1 });
      } else if (config.provider === 'mistral') {
        const mistral = new Mistral({ apiKey });
        const response = await mistral.chat.complete({
          model: config.model,
          messages: [{ role: 'user', content: prompt + "\nReturn ONLY JSON array." }],
          responseFormat: { type: 'json_object' }
        });
        const result = extractJSON(response.choices?.[0]?.message?.content as string || '{}');
        return Array.isArray(result) ? result : (result.questions || []);
      } else if (config.provider === 'meta') {
        client = new OpenAI({ apiKey, baseURL, dangerouslyAllowBrowser: true, maxRetries: 1 });
      }

      if (client) {
        const response = await client.chat.completions.create({
          model: config.model,
          messages: [{ role: 'user', content: prompt + "\nReturn ONLY JSON array." }],
          response_format: { type: 'json_object' }
        });
        const result = extractJSON(response.choices[0].message.content || '{}');
        return Array.isArray(result) ? result : (result.questions || []);
      }
      return [];
    });
  }

  if (!Array.isArray(questions) || questions.length === 0) {
    throw new Error(`${PROVIDER_LABELS[config.provider]} returned no questions`);
  }
  return questions;
}

let imageGenUnavailable = false;

async function generateImageForQuestion(text: string, prefs: UserPreferences): Promise<string | undefined> {
  // Image generation is optional garnish and is usually NOT included in free
  // tiers. Call it directly instead of via callAI(): a 429 here must not mark
  // the student's (often only) Gemini key as exhausted for text generation.
  const apiKey = getBestKey('google', prefs);
  if (!apiKey || imageGenUnavailable) return undefined;
  try {
    return await (async () => {
      const ai = new GoogleGenAI({ apiKey });
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash-image',
        contents: {
          parts: [
            {
              text: `Generate a clear, educational illustration for the following question in ${prefs.language}: "${text}". 
              The illustration should be simple, clean, and helpful for a student in ${prefs.className}. 
              CRITICAL: DO NOT reveal the answer in the image. The image should provide context, a diagram, or a visual representation of the problem, NOT the solution or the final answer.
              Avoid text in the image. Focus on diagrams, shapes, or objects mentioned in the question.`,
            },
          ],
        },
        config: {
          imageConfig: {
            aspectRatio: "1:1",
            imageSize: "512px"
          }
        }
      });

      for (const part of response.candidates?.[0]?.content?.parts || []) {
        if (part.inlineData) {
          return `data:image/png;base64,${part.inlineData.data}`;
        }
      }
      return undefined;
    })();
  } catch (error: any) {
    const msg = String(error?.message || error).toLowerCase();
    if (msg.includes('429') || msg.includes('quota') || msg.includes('403') || msg.includes('permission')) {
      // Don't retry (and burn latency) for every remaining question this session.
      imageGenUnavailable = true;
    }
    console.warn("Image generation skipped:", error);
    return undefined;
  }
}
