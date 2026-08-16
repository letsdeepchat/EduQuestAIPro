import React from 'react';

interface LoadingSkeletonProps {
  type?: 'card' | 'topic' | 'metrics' | 'list';
  count?: number;
  className?: string;
}

export const LoadingSkeleton: React.FC<LoadingSkeletonProps> = ({ 
  type = 'card', 
  count = 1,
  className = '' 
}) => {
  return (
    <div className={`w-full space-y-4 animate-pulse ${className}`} role="status" aria-label="Loading content...">
      {Array.from({ length: count }).map((_, idx) => {
        if (type === 'metrics') {
          return (
            <div key={idx} className="grid grid-cols-2 md:grid-cols-4 gap-4 p-4 bg-slate-50 border border-slate-100 rounded-3xl">
              {[1, 2, 3, 4].map(i => (
                <div key={i} className="p-4 bg-white rounded-2xl space-y-2 border border-slate-100">
                  <div className="h-3 w-16 bg-slate-200 rounded"></div>
                  <div className="h-7 w-24 bg-slate-200 rounded-lg"></div>
                  <div className="h-2 w-20 bg-slate-100 rounded"></div>
                </div>
              ))}
            </div>
          );
        }

        if (type === 'topic') {
          return (
            <div key={idx} className="bg-white rounded-[3rem] p-10 border border-slate-100 space-y-6 shadow-sm">
              <div className="flex justify-between items-center">
                <div className="h-5 w-24 bg-slate-200 rounded-full"></div>
                <div className="h-6 w-6 bg-slate-100 rounded-full"></div>
              </div>
              <div className="h-8 w-3/4 bg-slate-200 rounded-xl"></div>
              <div className="space-y-2">
                <div className="h-3 w-full bg-slate-100 rounded"></div>
                <div className="h-3 w-5/6 bg-slate-100 rounded"></div>
              </div>
              <div className="pt-4 border-t border-slate-50 flex justify-between items-center">
                <div className="h-3 w-28 bg-slate-100 rounded"></div>
                <div className="h-10 w-36 bg-slate-200 rounded-xl"></div>
              </div>
            </div>
          );
        }

        if (type === 'list') {
          return (
            <div key={idx} className="bg-white rounded-2xl p-6 border border-slate-100 space-y-4">
              <div className="flex gap-4 items-center">
                <div className="w-8 h-8 rounded-lg bg-slate-200"></div>
                <div className="h-5 flex-1 bg-slate-200 rounded-md"></div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                <div className="h-10 bg-slate-100 rounded-xl"></div>
                <div className="h-10 bg-slate-100 rounded-xl"></div>
              </div>
            </div>
          );
        }

        // Default card
        return (
          <div key={idx} className="bg-white rounded-3xl p-8 border border-slate-100 space-y-6">
            <div className="flex justify-between items-center">
              <div className="h-6 w-32 bg-slate-200 rounded-lg"></div>
              <div className="h-6 w-20 bg-slate-200 rounded-full"></div>
            </div>
            <div className="h-4 w-full bg-slate-100 rounded"></div>
            <div className="h-4 w-2/3 bg-slate-100 rounded"></div>
          </div>
        );
      })}
    </div>
  );
};
