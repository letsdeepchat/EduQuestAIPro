
/**
 * Mock percentile calculation based on score and exam difficulty.
 * In a real app, this would compare against other users' scores.
 * 
 * @param pct The accuracy percentage (0-100)
 * @returns The estimated percentile (0-99.9)
 */
export const calculatePercentile = (pct: number): number => {
  if (pct === 100) return 99.9;
  if (pct >= 90) return 95 + (pct - 90) * 0.4;
  if (pct >= 80) return 85 + (pct - 80) * 1.0;
  if (pct >= 70) return 70 + (pct - 70) * 1.5;
  if (pct >= 50) return 40 + (pct - 50) * 1.5;
  return Math.max(5, pct * 0.8);
};
