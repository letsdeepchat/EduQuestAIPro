/**
 * How much of OpenRouter's free daily allowance this device has used, so
 * background work (papers prepared ahead, hedged requests) never eats the
 * requests a waiting student needs.
 *
 * The allowance is per account and resets at midnight UTC. Requests are
 * counted here as they are sent (failed ones count too, as OpenRouter counts
 * them), and corrected from OpenRouter's own figure whenever the key is
 * checked. Only a short fingerprint of the key is stored.
 */
const KEY = 'edu_quest_ai_budget';
/** OpenRouter's free allowance for an account that never bought credits. */
export const DEFAULT_DAILY_LIMIT = 50;
/** Share of the day's allowance kept for requests the student is waiting for. */
export const RESERVED_SHARE = 0.4;

interface Entry { day: string; used: number; limit: number }
type State = Record<string, Entry>;

const today = () => new Date().toISOString().slice(0, 10);
const idOf = (apiKey: string) => apiKey.trim().slice(-6);

let memory: State = {};
const read = (): State => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && typeof s === 'object') memory = s;
  } catch { /* storage blocked: this session's copy */ }
  return memory;
};
const write = (s: State) => {
  memory = s;
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage full or blocked */ }
};

const entryOf = (apiKey: string): Entry => {
  const e = read()[idOf(apiKey)];
  const limit = e && Number.isFinite(e.limit) && e.limit > 0 ? e.limit : DEFAULT_DAILY_LIMIT;
  return e && e.day === today() ? { day: e.day, used: Math.max(0, Number(e.used) || 0), limit } : { day: today(), used: 0, limit };
};
const save = (apiKey: string, e: Entry) => write({ ...read(), [idOf(apiKey)]: e });

/** One free request is about to be sent on this key. */
export const countFreeRequest = (apiKey: string): void => {
  const e = entryOf(apiKey);
  save(apiKey, { ...e, used: e.used + 1 });
};

/** OpenRouter's own figures for today. */
export const setFreeAllowance = (apiKey: string, used: number, limit: number): void => {
  if (!Number.isFinite(limit) || limit <= 0) return;
  save(apiKey, { day: today(), used: Math.max(0, Number(used) || 0), limit });
};

/** OpenRouter said today's allowance is used up. */
export const markFreeAllowanceSpent = (apiKey: string): void => {
  const e = entryOf(apiKey);
  save(apiKey, { ...e, used: Math.max(e.used, e.limit) });
};

export const freeAllowance = (apiKey: string): { used: number; limit: number; remaining: number } => {
  const { used, limit } = entryOf(apiKey);
  return { used, limit, remaining: Math.max(0, limit - used) };
};

/** May background work send `requests` more, leaving the reserved share untouched? */
export const allowsBackground = (apiKey: string, requests = 1): boolean => {
  const { remaining, limit } = freeAllowance(apiKey);
  return remaining - requests >= Math.ceil(limit * RESERVED_SHARE);
};

/** For tests. */
export const resetAiBudgetForTests = () => { memory = {}; try { localStorage.removeItem(KEY); } catch { /* */ } };
