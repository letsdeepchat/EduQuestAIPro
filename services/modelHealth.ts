/**
 * Remembers models that hung, so the next request does not lose the same
 * 25 to 30 seconds on them again. A slow model is not removed: it goes to the
 * end of the line for a while and is still tried when nothing else answers.
 * Kept across restarts (free models tend to stay overloaded for minutes).
 */
import type { AIConfig } from '../types';

const KEY = 'edu_quest_model_health';
export const SLOW_FOR_MS = 10 * 60 * 1000;
/** A model that lost a race after this long without an answer counts as slow. */
export const SLOW_AFTER_MS = 10000;

const idOf = (c: Pick<AIConfig, 'provider' | 'model'>) => `${c.provider}:${c.model}`;
let slowUntil: Record<string, number> | null = null;

const load = (): Record<string, number> => {
  if (slowUntil) return slowUntil;
  slowUntil = {};
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    const now = Date.now();
    // A clock set back can't keep a model out for longer than the usual pause.
    for (const [k, v] of Object.entries(saved)) if (typeof v === 'number' && v > now && v <= now + SLOW_FOR_MS) slowUntil[k] = v;
  } catch { /* starts empty */ }
  return slowUntil;
};
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(slowUntil)); } catch { /* this session only */ } };

export const markSlow = (c: Pick<AIConfig, 'provider' | 'model'>): void => { load()[idOf(c)] = Date.now() + SLOW_FOR_MS; save(); };
export const markHealthy = (c: Pick<AIConfig, 'provider' | 'model'>): void => {
  const s = load();
  if (idOf(c) in s) { delete s[idOf(c)]; save(); }
};
export const isSlow = (c: Pick<AIConfig, 'provider' | 'model'>): boolean => (load()[idOf(c)] || 0) > Date.now();

/** The same models, those that hung recently last. */
export const healthyFirst = (chain: AIConfig[]): AIConfig[] => {
  const slow = chain.filter(isSlow);
  return slow.length ? [...chain.filter(c => !isSlow(c)), ...slow] : chain;
};

/** For tests. */
export const resetModelHealthForTests = () => { slowUntil = null; try { localStorage.removeItem(KEY); } catch { /* */ } };
