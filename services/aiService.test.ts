
import { describe, it, expect } from 'vitest';
import { extractJSON, hasAnyUsableKey, resetKeyStates } from './aiService';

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
