
import React, { memo } from 'react';
import { Clock } from 'lucide-react';

interface TimerDisplayProps {
  seconds: number;
  totalSeconds: number;
  isBlinking: boolean;
  statusColor: string;
  formatTime: (s: number) => string;
}

export const TimerDisplay = memo(({ seconds, totalSeconds, isBlinking, statusColor, formatTime }: TimerDisplayProps) => {
  return (
    <div className="flex items-center gap-3">
      <div className={`px-2 py-0.5 rounded-lg border flex items-center gap-2 ${isBlinking ? 'bg-red-50 border-red-200 animate-pulse' : 'bg-gray-50 border-gray-100'}`}>
        <Clock className={`w-3 h-3 ${statusColor}`} />
        <span className={`text-[11px] font-mono font-bold ${isBlinking ? 'text-red-600' : 'text-gray-700'}`}>{formatTime(seconds)}</span>
      </div>
      <div className="px-2 py-0.5 rounded-lg border bg-indigo-50 border-indigo-100 flex items-center gap-2">
        <span className="text-[7px] font-black uppercase text-indigo-400">Total</span>
        <span className="text-[11px] font-mono font-bold text-indigo-700">{formatTime(totalSeconds)}</span>
      </div>
    </div>
  );
});

TimerDisplay.displayName = 'TimerDisplay';
