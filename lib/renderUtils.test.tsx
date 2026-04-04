
import { describe, it, expect } from 'vitest';
import { safeRender } from './renderUtils';

describe('safeRender', () => {
  it('should return "N/A" for null or undefined', () => {
    expect(safeRender(null)).toBe('N/A');
    expect(safeRender(undefined)).toBe('N/A');
  });

  it('should return string representation of primitive values', () => {
    expect(safeRender('hello')).toBe('hello');
    expect(safeRender(123)).toBe('123');
    expect(safeRender(true)).toBe('true');
    expect(safeRender(false)).toBe('false');
  });

  it('should handle arrays by joining items', () => {
    expect(safeRender(['a', 'b', 'c'])).toBe('a, b, c');
    expect(safeRender([1, 2, 3])).toBe('1, 2, 3');
  });

  it('should handle objects with specific keys (summary, officialLinks, changes)', () => {
    expect(safeRender({ summary: 'This is a summary' })).toBe('This is a summary');
    expect(safeRender({ officialLinks: 'http://example.com' })).toBe('http://example.com');
    expect(safeRender({ changes: 'Major updates' })).toBe('Major updates');
  });

  it('should fallback to first value if object has string/number values', () => {
    expect(safeRender({ name: 'John', age: 30 })).toBe('John');
    expect(safeRender({ score: 100, user: 'Alice' })).toBe('100');
  });

  it('should JSON stringify objects if no specific keys or simple values found', () => {
    const complexObj = { nested: { a: 1 } };
    expect(safeRender(complexObj)).toBe(JSON.stringify(complexObj));
  });

  it('should handle nested arrays in safeRender', () => {
    expect(safeRender(['a', ['b', 'c']])).toBe('a, b, c');
  });
});
