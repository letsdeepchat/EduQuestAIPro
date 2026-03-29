
import React, { useEffect, useState } from 'react';
import { getLastAIUsage, LastAIUsage } from '../services/aiService';
import { Cpu, CheckCircle2 } from 'lucide-react';

export const AIStatus: React.FC = () => {
  const [usage, setUsage] = useState<LastAIUsage | null>(null);

  useEffect(() => {
    const interval = setInterval(() => {
      setUsage(getLastAIUsage());
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  if (!usage) return null;

  return (
    <div className="flex items-center gap-3 px-4 py-2 bg-indigo-50 border border-indigo-100 rounded-2xl text-xs font-medium text-indigo-700 shadow-sm animate-in fade-in slide-in-from-bottom-2">
      <div className="flex items-center justify-center w-6 h-6 bg-indigo-600 rounded-lg text-white">
        <Cpu className="w-3.5 h-3.5" />
      </div>
      <div className="flex flex-col">
        <div className="flex items-center gap-1.5">
          <span className="font-bold uppercase tracking-wider opacity-60">AI Engine:</span>
          <span className="font-black">{usage.provider.toUpperCase()}</span>
          <CheckCircle2 className="w-3 h-3 text-green-500" />
        </div>
        <div className="flex items-center gap-1.5">
          <span className="font-bold uppercase tracking-wider opacity-60">Model:</span>
          <span className="font-mono">{usage.model}</span>
          <span className="mx-1 opacity-20">|</span>
          <span className="font-bold uppercase tracking-wider opacity-60">Key:</span>
          <span className="font-mono">{usage.keyMasked}</span>
        </div>
      </div>
    </div>
  );
};
