
import React, { useRef, useState } from 'react';
import { Question } from '../types';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import { AIStatus } from './AIStatus';
import { PretextText } from './ui/PretextText';

interface ReviewScreenProps {
  questions: Question[];
  userAnswers: (number | null)[];
  score: number;
  total: number;
  onBack: () => void;
}

const ReviewScreen: React.FC<ReviewScreenProps> = ({ questions, userAnswers, score, total, onBack }) => {
  const printRef = useRef<HTMLDivElement>(null);
  const [isGenerating, setIsGenerating] = useState(false);

  const handleDownloadPDF = async () => {
    if (!printRef.current) return;
    setIsGenerating(true);
    try {
      // Scroll to top to ensure all content is captured correctly
      window.scrollTo(0, 0);
      
      // Use html2canvas to capture the content as an image to support Hindi/UTF-8
      const canvas = await html2canvas(printRef.current, {
        scale: 3, // Higher scale for better quality
        useCORS: true,
        logging: false,
        backgroundColor: '#ffffff',
        windowWidth: printRef.current.scrollWidth,
        windowHeight: printRef.current.scrollHeight
      });

      const imgData = canvas.toDataURL('image/png'); // Use PNG for better text clarity
      const pdf = new jsPDF({
        orientation: 'p',
        unit: 'mm',
        format: 'a4'
      });

      const imgProps = pdf.getImageProperties(imgData);
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width;
      
      let heightLeft = pdfHeight;
      let position = 0;
      const pageHeight = pdf.internal.pageSize.getHeight();

      // Add first page
      pdf.addImage(imgData, 'PNG', 0, position, pdfWidth, pdfHeight, undefined, 'FAST');
      heightLeft -= pageHeight;

      // Add subsequent pages if content is longer than one page
      while (heightLeft > 0) {
        position = heightLeft - pdfHeight;
        pdf.addPage();
        pdf.addImage(imgData, 'PNG', 0, position, pdfWidth, pdfHeight, undefined, 'FAST');
        heightLeft -= pageHeight;
      }

      pdf.save(`EduQuestAI_Solutions_${Date.now()}.pdf`);
    } catch (error) {
      console.error('PDF generation failed:', error);
      alert('Failed to generate PDF. Please try again.');
    } finally {
      setIsGenerating(false);
    }
  };

  if (!questions || questions.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-6 text-center">
        <div className="w-20 h-20 rounded-3xl bg-amber-100 flex items-center justify-center">
          <svg className="w-10 h-10 text-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
        </div>
        <div className="space-y-2">
          <h2 className="text-2xl font-black text-gray-900">No Questions Found</h2>
          <p className="text-gray-500 font-medium">We couldn't find any questions to review for this session.</p>
        </div>
        <button 
          onClick={onBack}
          className="bg-indigo-600 text-white px-8 py-3 rounded-xl font-bold hover:bg-indigo-700 transition-all"
        >
          Go Back
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-8 pb-12">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold text-gray-900">Review Paper</h1>
        <div className="flex gap-4">
          <button 
            onClick={handleDownloadPDF}
            disabled={isGenerating}
            className={`flex items-center gap-2 px-6 py-2 rounded-xl font-bold transition-all ${
              isGenerating 
                ? 'bg-gray-200 text-gray-400 cursor-not-allowed' 
                : 'bg-indigo-600 text-white hover:bg-indigo-700 shadow-lg shadow-indigo-100'
            }`}
          >
            {isGenerating ? (
              <>
                <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                Generating...
              </>
            ) : (
              <>
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                Download PDF
              </>
            )}
          </button>
          <button 
            onClick={onBack}
            className="bg-gray-100 text-gray-700 px-6 py-2 rounded-xl font-bold hover:bg-gray-200 transition-all"
          >
            Back to Results
          </button>
        </div>
      </div>

      <div ref={printRef} className="space-y-6 p-4">
        <div className="flex justify-between items-end border-b-2 border-indigo-100 pb-4 mb-8">
          <div>
            <h1 className="text-4xl font-black text-indigo-600 tracking-tight">EduQuestAI Prep</h1>
            <p className="text-gray-500 font-bold">Solutions & Explanations Report</p>
          </div>
          <div className="text-right">
            <AIStatus />
            <p className="text-[10px] text-gray-400 mt-1 font-mono uppercase tracking-widest">Generated on {new Date().toLocaleDateString()}</p>
          </div>
        </div>
        {questions.map((q, idx) => {
          const userAnswer = userAnswers[idx];
          const isCorrect = userAnswer === q.correctAnswer;
          
          return (
            <div key={q.id} className="bg-white rounded-3xl p-8 shadow-sm border border-gray-100 space-y-6">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-4">
                  <span className="bg-indigo-50 text-indigo-600 w-8 h-8 rounded-lg flex items-center justify-center font-bold shrink-0">
                    {idx + 1}
                  </span>
                  <h3 className="text-xl font-bold text-gray-900 leading-tight">
                    <PretextText text={q.text || q.question || "Question text not available."} font="bold 20px Inter" />
                  </h3>
                </div>
                {userAnswer !== null ? (
                  isCorrect ? (
                    <span className="bg-green-100 text-green-700 px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap">Correct</span>
                  ) : (
                    <span className="bg-red-100 text-red-700 px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap">Incorrect</span>
                  )
                ) : (
                  <span className="bg-gray-100 text-gray-700 px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap">Unanswered</span>
                )}
              </div>

              {q.imageUrl && (
                <div className="w-full max-w-md rounded-2xl overflow-hidden border border-gray-100 shadow-sm">
                  <img 
                    src={q.imageUrl} 
                    alt="Question illustration" 
                    className="w-full h-auto object-contain bg-gray-50"
                    referrerPolicy="no-referrer"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {q.options.map((option, optIdx) => {
                  let style = "p-4 rounded-xl border-2 flex items-center gap-3 ";
                  if (optIdx === q.correctAnswer) {
                    style += "border-green-500 bg-green-50 text-green-800";
                  } else if (optIdx === userAnswer && !isCorrect) {
                    style += "border-red-500 bg-red-50 text-red-800";
                  } else {
                    style += "border-gray-50 bg-gray-50 text-gray-600";
                  }

                  return (
                    <div key={optIdx} className={style}>
                      <span className={`w-6 h-6 rounded flex items-center justify-center font-bold text-xs ${
                        optIdx === q.correctAnswer ? 'bg-green-600 text-white' : 
                        (optIdx === userAnswer ? 'bg-red-600 text-white' : 'bg-gray-200 text-gray-400')
                      }`}>
                        {String.fromCharCode(65 + optIdx)}
                      </span>
                      <span className="font-medium text-sm">
                        <PretextText text={option} font="500 14px Inter" />
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="bg-amber-50 rounded-2xl p-4 border-l-4 border-amber-400">
                <p className="text-amber-900 font-bold text-xs uppercase mb-1">Explanation:</p>
                <div className="text-amber-800 text-sm italic">
                  <PretextText text={q.explanation || ""} font="italic 14px Inter" />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex justify-center pt-4">
        <button 
          onClick={onBack}
          className="bg-indigo-600 text-white px-12 py-4 rounded-2xl font-bold hover:bg-indigo-700 shadow-xl transition-all"
        >
          Return to Results
        </button>
      </div>
    </div>
  );
};

export default ReviewScreen;
