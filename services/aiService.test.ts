
import { describe, it, expect } from 'vitest';
import { extractJSON, hasAnyUsableKey, resetKeyStates, withProviderFailover, getProviderChain, formatError } from './aiService';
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

describe('withProviderFailover (Gemini -> Claude -> OpenAI auto-switch)', () => {
  const key = (provider: AIKeyEntry['provider'], k: string): AIKeyEntry => ({ provider, key: k, status: 'active', usageCount: 0 });
  const prefs = (keys: AIKeyEntry[], primary: AIKeyEntry['provider'] = 'google'): UserPreferences => ({
    language: 'English', className: '12', examType: 'JEE',
    aiConfig: { provider: primary, model: 'primary-model' },
    apiKeys: keys, ignoreSystemKeys: true,
  });

  it('orders the primary first, then the others that have a key', () => {
    resetKeyStates();
    const chain = getProviderChain(prefs([key('google', 'g'), key('openai', 'o'), key('anthropic', 'a')], 'openai'));
    expect(chain.map(c => c.provider)).toEqual(['openai', 'google', 'anthropic']);
    expect(chain[0].model).toBe('primary-model');
    expect(chain[2].model).toBe('claude-opus-5-5');
  });

  it('switches to the next provider when the primary runs out of tokens', async () => {
    resetKeyStates();
    const seen: string[] = [];
    const result = await withProviderFailover(prefs([key('google', 'g'), key('anthropic', 'a')]), async (p) => {
      seen.push(p.aiConfig!.provider);
      if (p.aiConfig!.provider === 'google') throw new Error('429 RESOURCE_EXHAUSTED: quota exceeded');
      return `ok from ${p.aiConfig!.model}`;
    });
    expect(seen).toEqual(['google', 'anthropic']);
    expect(result).toBe('ok from claude-opus-5-5');
  });

  it('skips providers without a key and reports every failure', async () => {
    resetKeyStates();
    const err = await withProviderFailover(prefs([key('openai', 'o')]), async () => {
      throw new Error('insufficient_quota');
    }).catch(e => e);
    expect(err.message).toMatch(/^All configured AI providers failed\. OpenAI: insufficient_quota/);
    expect(formatError(err)).toBe(err.message);
  });
});
