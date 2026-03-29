
import React, { memo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Grid, CheckCircle2 } from 'lucide-react';
import { Question } from '../../types';

interface QuestionPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  questions: Question[];
  currentIndex: number;
  userAnswers: (number | null)[];
  touchedIndices: number[];
  onJump: (index: number) => void;
}

export const QuestionPalette = memo(({ 
  isOpen, 
  onClose, 
  questions, 
  currentIndex, 
  userAnswers, 
  touchedIndices, 
  onJump 
}: QuestionPaletteProps) => {
  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0, x: 300 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 300 }}
          className="absolute top-0 right-0 h-full w-80 bg-white border-l border-gray-100 shadow-2xl z-[60] p-6 flex flex-col"
        >
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-sm font-black uppercase tracking-tight text-gray-900">Question Palette</h3>
            <button onClick={onClose} className="p-1 hover:bg-gray-100 rounded-full">
              <svg className="w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
            </button>
          </div>

          <div className="grid grid-cols-5 gap-2 overflow-y-auto pr-2 custom-scrollbar flex-grow">
            {questions.map((_, idx) => {
              const isCurrent = currentIndex === idx;
              const isAttempted = userAnswers[idx] !== null;
              const isTouched = touchedIndices.includes(idx);
              
              let bgColor = "bg-gray-50 text-gray-400 border-gray-100";
              if (isAttempted) bgColor = "bg-green-500 text-white border-green-600";
              else if (isTouched) bgColor = "bg-yellow-400 text-white border-yellow-500";
              if (isCurrent) bgColor = "ring-2 ring-indigo-500 ring-offset-2 " + bgColor;

              return (
                <button
                  key={idx}
                  onClick={() => onJump(idx)}
                  className={`h-10 w-10 rounded-lg border flex items-center justify-center text-xs font-bold transition-all hover:scale-105 ${bgColor}`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>

          <div className="mt-6 pt-6 border-t border-gray-100 grid grid-cols-2 gap-4">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded bg-green-500" />
              <span className="text-[10px] font-bold text-gray-500 uppercase">Attempted</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded bg-yellow-400" />
              <span className="text-[10px] font-bold text-gray-500 uppercase">Touched</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded bg-gray-100" />
              <span className="text-[10px] font-bold text-gray-500 uppercase">Not Touched</span>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
});

QuestionPalette.displayName = 'QuestionPalette';
