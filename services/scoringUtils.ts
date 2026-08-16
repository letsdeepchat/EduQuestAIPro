/**
 * Helper to format duration seconds to human readable string (e.g. 4m 20s or 1h 12m)
 */
export const formatTime = (totalSeconds: number): string => {
  if (!totalSeconds || totalSeconds <= 0) return '0s';
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  if (mins === 0) return `${secs}s`;
  if (mins >= 60) {
    const hours = Math.floor(mins / 60);
    const remMins = mins % 60;
    return `${hours}h ${remMins}m`;
  }
  return `${mins}m ${secs}s`;
};

/**
 * Percentile calculation based on score and exam difficulty.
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
