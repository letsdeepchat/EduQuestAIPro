
import { describe, it, expect } from 'vitest';
import { calculatePercentile } from './scoringUtils';

describe('calculatePercentile', () => {
  it('should return 99.9 for 100% accuracy', () => {
    expect(calculatePercentile(100)).toBe(99.9);
  });

  it('should return 95-99 range for 90-100% accuracy', () => {
    expect(calculatePercentile(95)).toBe(97);
    expect(calculatePercentile(90)).toBe(95);
  });

  it('should return 85-95 range for 80-90% accuracy', () => {
    expect(calculatePercentile(85)).toBe(90);
    expect(calculatePercentile(80)).toBe(85);
  });

  it('should return 70-85 range for 70-80% accuracy', () => {
    expect(calculatePercentile(75)).toBe(77.5);
    expect(calculatePercentile(70)).toBe(70);
  });

  it('should return 40-70 range for 50-70% accuracy', () => {
    expect(calculatePercentile(60)).toBe(55);
    expect(calculatePercentile(50)).toBe(40);
  });

  it('should return at least 5 for low accuracy', () => {
    expect(calculatePercentile(0)).toBe(5);
    expect(calculatePercentile(10)).toBe(8);
  });
});
