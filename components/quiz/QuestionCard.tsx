
import React, { memo } from 'react';
import { Question } from '../../types';
import { PretextText } from '../ui/PretextText';

interface QuestionCardProps {
  question: Question;
  userAnswer: number | null;
  onAnswerSelect: (index: number) => void;
  showExplanation: boolean;
  isMock: boolean;
}

export const QuestionCard = memo(({ 
  question, 
  userAnswer, 
  onAnswerSelect, 
  showExplanation, 
  isMock 
}: QuestionCardProps) => {
  return (
    <div className="flex flex-col min-h-full">
      <div className="shrink-0 mb-4 space-y-4">
        <div className="flex items-center justify-between">
          <span className={`px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-widest ${
            question.difficulty?.toLowerCase() === 'hard' ? 'bg-red-50 text-red-600 border border-red-100' :
            question.difficulty?.toLowerCase() === 'medium' ? 'bg-amber-50 text-amber-600 border border-amber-100' :
            'bg-green-50 text-green-600 border border-green-100'
          }`}>
            {question.difficulty || 'Standard'} Level
          </span>
          <button 
            onClick={() => alert("Thank you for reporting. Our academic team will review this question.")}
            className="text-[9px] font-black uppercase text-gray-400 hover:text-red-500 transition-colors flex items-center gap-1"
          >
            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
            Report Error
          </button>
        </div>
        <h3 className="text-lg md:text-xl font-bold text-gray-900 leading-tight">
          <PretextText text={question.text || question.question || "Question text not available."} font="bold 20px Inter" />
        </h3>
        {question.imageUrl && (
          <div className="w-full max-w-2xl mx-auto rounded-2xl overflow-hidden border border-gray-100 shadow-sm">
            <img 
              src={question.imageUrl} 
              alt="Question illustration" 
              className="w-full h-auto object-contain bg-gray-50"
              referrerPolicy="no-referrer"
            />
          </div>
        )}
      </div>

      <div className="flex-grow py-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 w-full">
          {question.options.map((option, idx) => {
            const isSelected = userAnswer === idx;
            const isCorrect = idx === question.correctAnswer;
            const showResult = !isMock && userAnswer !== null;

            let style = "relative px-4 py-3 rounded-xl border-2 text-left transition-all flex items-center h-full min-h-[60px] ";
            if (isSelected) {
              if (showResult) style += isCorrect ? "bg-green-50 border-green-500 text-green-700" : "bg-red-50 border-red-500 text-red-700";
              else style += "bg-indigo-50 border-indigo-500 text-indigo-700";
            } else if (showResult && isCorrect) style += "bg-green-50 border-green-500 text-green-700";
            else style += "bg-white border-gray-100 hover:border-indigo-200 hover:bg-gray-50 text-gray-700";

            return (
              <button key={idx} onClick={() => onAnswerSelect(idx)} disabled={showResult} className={style}>
                <span className={`w-5 h-5 rounded flex items-center justify-center font-bold mr-3 shrink-0 text-[10px] ${isSelected ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-400'}`}>
                  {String.fromCharCode(65 + idx)}
                </span>
                <span className="text-xs font-semibold leading-snug">
                  <PretextText text={option} font="600 12px Inter" />
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className={`transition-all duration-300 overflow-hidden ${showExplanation ? 'max-h-40 mt-2 opacity-100' : 'max-h-0 opacity-0'}`}>
        <div className="bg-amber-50 border-l-4 border-amber-400 p-3 rounded-r-lg">
          <div className="text-amber-900 font-medium italic text-xs leading-relaxed">
            <PretextText text={question.explanation || ""} font="italic 12px Inter" />
          </div>
        </div>
      </div>
    </div>
  );
});

QuestionCard.displayName = 'QuestionCard';
