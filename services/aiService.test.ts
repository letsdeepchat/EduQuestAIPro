
import { describe, it, expect, vi } from 'vitest';
import { chatComplete, extractJSON, hasAnyUsableKey, hasAnyStoredKey, resetKeyStates, withProviderFailover, getProviderChain, formatError, quotaCooldown, AIFailoverError, NO_KEYS_MESSAGE } from './aiService';
import type { UserPreferences, AIKeyEntry } from '../types';

describe('aiService utilities', () => {
  describe('extractJSON', () => {
    it('should extract JSON from a markdown code block', () => {
      const input = 'Here is the data: ```json\n{"key": "value"}\n``` Hope this helps!';
      const result = extractJSON(input);
      expect(result).toEqual({ key: 'value' });
    });

    it('should extract JSON from a plain code block', () => {
      const input = '```\n{"key": "value"}\n```';
      const result = extractJSON(input);
      expect(result).toEqual({ key: 'value' });
    });

    it('should extract JSON from raw text with surrounding content', () => {
      const input = 'Some text before {"key": "value"} some text after';
      const result = extractJSON(input);
      expect(result).toEqual({ key: 'value' });
    });

    it('should return default value if no JSON found', () => {
      const input = 'No JSON here';
      const result = extractJSON(input, { default: true });
      expect(result).toEqual({ default: true });
    });

    it('should handle nested objects', () => {
      const input = '{"a": {"b": 1}}';
      const result = extractJSON(input);
      expect(result).toEqual({ a: { b: 1 } });
    });

    it('should handle arrays', () => {
      const input = '[1, 2, 3]';
      const result = extractJSON(input);
      expect(result).toEqual([1, 2, 3]);
    });
  });
});

describe('hasAnyUsableKey (first-launch key gate)', () => {
  it('is false with no user keys when system keys are ignored', () => {
    resetKeyStates();
    expect(hasAnyUsableKey([], true)).toBe(false);
  });

  it('is true once a student adds a free key', () => {
    resetKeyStates();
    expect(hasAnyUsableKey([{ provider: 'meta', key: 'gsk_test', status: 'active', usageCount: 0 }], true)).toBe(true);
  });
});

describe('withProviderFailover (OpenRouter free -> Gemini free -> OpenAI -> Claude)', () => {
  const key = (provider: AIKeyEntry['provider'], k: string): AIKeyEntry => ({ provider, key: k, status: 'active', usageCount: 0 });
  const prefs = (keys: AIKeyEntry[], primary: AIKeyEntry['provider'] = 'google'): UserPreferences => ({
    language: 'English', className: '12', examType: 'JEE',
    aiConfig: { provider: primary, model: 'primary-model' },
    apiKeys: keys, ignoreSystemKeys: true,
  });

  const httpError = (status: number, message = `HTTP ${status}`) => Object.assign(new Error(message), { status });

  it('keeps the provider order strict: the primary only picks its own provider\'s model', () => {
    resetKeyStates();
    const chain = getProviderChain(prefs([key('google', 'g'), key('openai', 'o'), key('anthropic', 'a')], 'openai'));
    expect(chain.map(c => `${c.provider}:${c.model}`)).toEqual([
      'google:gemini-3-flash-preview',
      'google:gemini-2.5-flash',
      'google:gemini-3.1-flash-lite-preview',
      'openai:primary-model',
      'anthropic:claude-haiku-5-5',
    ]);
  });

  it('starts with OpenRouter\'s free Nemotron models, then Gemini, then the paid backups', () => {
    resetKeyStates();
    const chain = getProviderChain({ ...prefs([key('openrouter', 'r'), key('google', 'g'), key('openai', 'o'), key('anthropic', 'a')]), aiConfig: undefined });
    const ids = chain.map(c => `${c.provider}:${c.model}`);
    expect(ids.slice(0, 4)).toEqual([
      'openrouter:nvidia/nemotron-3.5-super-vl:free',
      'openrouter:nvidia/nemotron-3-ultra-550b-a55b:free',
      'openrouter:nvidia/nemotron-3.5-lightning:free',
      'openrouter:openrouter/free',
    ]);
    expect(ids.filter(i => i.startsWith('openrouter:')).length).toBe(10);
    expect(ids.filter(i => i.startsWith('openrouter:')).every(i => /:free$|openrouter\/free$/.test(i))).toBe(true);
    expect(ids.slice(-2)).toEqual(['openai:gpt-5-mini', 'anthropic:claude-haiku-5-5']);
    expect(ids.findIndex(i => i.startsWith('google:'))).toBe(10);
  });

  it('moves on at once after a rate limit, and retries everything rather than locking the student out', async () => {
    resetKeyStates();
    const p = prefs([key('google', 'g')], 'google');
    const calls: string[] = [];
    let limited = true;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      calls.push(String(url).match(/models\/([^:]+):/)?.[1] || '');
      return limited
        ? new Response(JSON.stringify({ error: { code: 429, message: 'RESOURCE_EXHAUSTED', status: 'RESOURCE_EXHAUSTED' } }), { status: 429 })
        : new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: 'ok' }] } }] }), { status: 200 });
    }));
    const started = Date.now();
    await expect(chatComplete(p, 'sys', [{ role: 'user', text: 'hi' }])).rejects.toBeInstanceOf(AIFailoverError);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(calls).toEqual(['primary-model', 'gemini-3-flash-preview', 'gemini-2.5-flash', 'gemini-3.1-flash-lite-preview']);
    // Every model is now resting; the next request tries them again instead of failing at once.
    expect(getProviderChain(p)).toHaveLength(0);
    limited = false;
    await expect(chatComplete(p, 'sys', [{ role: 'user', text: 'hi' }])).resolves.toBe('ok');
    vi.unstubAllGlobals();
  });

  it('works with only a Gemini key: empty backup slots are skipped', async () => {
    resetKeyStates();
    const chain = getProviderChain(prefs([key('google', 'g')]));
    expect(new Set(chain.map(c => c.provider))).toEqual(new Set(['google']));
    const result = await withProviderFailover(prefs([key('google', 'g')]), async (p) => `ok from ${p.aiConfig!.model}`);
    expect(result).toBe('ok from primary-model');
  });

  it('uses every free Gemini model before touching a paid backup', async () => {
    resetKeyStates();
    const seen: string[] = [];
    const result = await withProviderFailover(prefs([key('google', 'g'), key('anthropic', 'a')]), async (p) => {
      seen.push(`${p.aiConfig!.provider}:${p.aiConfig!.model}`);
      if (p.aiConfig!.provider === 'google') throw httpError(429, 'RESOURCE_EXHAUSTED: quota exceeded');
      return `ok from ${p.aiConfig!.model}`;
    });
    expect(seen).toEqual([
      'google:primary-model', 'google:gemini-3-flash-preview', 'google:gemini-2.5-flash',
      'google:gemini-3.1-flash-lite-preview', 'anthropic:claude-haiku-5-5',
    ]);
    expect(result).toBe('ok from claude-haiku-5-5');
  });

  it('skips a backup whose key is rejected or has no credit, and keeps going', async () => {
    resetKeyStates();
    const seen: string[] = [];
    const result = await withProviderFailover(prefs([key('google', 'g'), key('anthropic', 'a'), key('openai', 'o')]), async (p) => {
      const provider = p.aiConfig!.provider;
      seen.push(provider);
      if (provider === 'google') throw httpError(429);
      if (provider === 'openai') throw httpError(401, 'Incorrect API key provided');
      return 'ok from anthropic';
    });
    expect(result).toBe('ok from anthropic');
    expect(seen.filter(p => p === 'openai')).toHaveLength(1);
  });

  it('does not fail over on a content problem: the error is reported as is', async () => {
    resetKeyStates();
    const seen: string[] = [];
    const err = await withProviderFailover(prefs([key('google', 'g'), key('anthropic', 'a')]), async (p) => {
      seen.push(p.aiConfig!.provider);
      throw httpError(400, 'Invalid value at contents[0]');
    }).catch(e => e);
    expect(seen).toEqual(['google']);
    expect(err.message).toBe('Invalid value at contents[0]');
  });

  it('says the token limit was reached when every configured key is out of quota', async () => {
    resetKeyStates();
    const err = await withProviderFailover(prefs([key('google', 'g')]), async () => {
      throw httpError(429, 'RESOURCE_EXHAUSTED');
    }).catch(e => e);
    expect(err).toBeInstanceOf(AIFailoverError);
    expect(err.allQuota).toBe(true);
    expect(err.message).toMatch(/^Every AI key you added hit a quota, rate or credit limit\./);
    // The provider's own words, per model tried, instead of a guessed label.
    // Models that got the same reply share one line.
    expect(err.message).toMatch(/Google Gemini \(primary-model, gemini-3-flash-preview, [^)]*\): HTTP 429\. "RESOURCE_EXHAUSTED"/);
    expect(err.message.match(/Google Gemini/g)).toHaveLength(1);
    expect(err.message).toMatch(/Anthropic Claude: no key added/);
    expect(err.message).not.toMatch(/free quota/);
    expect(formatError(err)).toBe(err.message);
  });

  it('asks for a key only when none is stored', async () => {
    resetKeyStates();
    const err = await withProviderFailover(prefs([]), async () => 'never').catch(e => e);
    expect(err.message).toBe(NO_KEYS_MESSAGE);
    expect(hasAnyStoredKey([], true)).toBe(false);
    expect(hasAnyStoredKey([key('google', 'g')], true)).toBe(true);
  });
});

describe('quotaCooldown', () => {
  it('benches a Gemini model with no free tier for the session, other models stay usable', () => {
    const c = quotaCooldown('google', 'gemini-3.1-pro-preview', new Error('Quota exceeded for metric: generate_content_free_tier_requests, limit: 0, model: gemini-3.1-pro'));
    expect(c).toEqual({ scope: 'gemini-3.1-pro-preview', ms: Infinity });
  });

  it('uses the retry delay Gemini sends for per-minute limits', () => {
    expect(quotaCooldown('google', 'gemini-3-flash-preview', new Error('Please retry in 41.2s.')).ms).toBe(41200);
  });

  it('defaults to a one-minute cool-down', () => {
    expect(quotaCooldown('google', 'gemini-3-flash-preview', new Error('RESOURCE_EXHAUSTED')).ms).toBe(60000);
  });

  it('takes a paid key with no credit out of rotation for every model', () => {
    expect(quotaCooldown('anthropic', 'claude-opus-5-5', new Error('Your credit balance is too low'))).toEqual({ scope: '*', ms: Infinity });
  });
});
