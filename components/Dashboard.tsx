
import React, { useMemo } from 'react';
import { Topic, SyllabusData, UserPreferences, TopicProgress } from '../types';

interface DashboardProps {
  syllabus: SyllabusData;
  topicProgress: TopicProgress[];
  prefs: UserPreferences;
  onStartPractice: (topic: Topic) => void;
  onStartMock: () => void;
  onStartInterview: () => void;
}

const Dashboard: React.FC<DashboardProps> = ({ syllabus, topicProgress, prefs, onStartPractice, onStartMock, onStartInterview }) => {
  const dailyReviewTopics = useMemo(() => {
    const now = Date.now();
    const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
    
    const allTopics = syllabus.sections.flatMap(s => s.topics);
    
    return allTopics.filter(topic => {
      const progress = topicProgress.find(p => p.topicId === topic.id);
      if (!progress) return false;
      if (progress.masteryLevel >= 80 && (now - progress.lastPracticed) > threeDaysMs) return true;
      if (progress.masteryLevel < 50) return true;
      return false;
    }).slice(0, 3);
  }, [syllabus, topicProgress]);

  return (
    <div className="flex-1 flex flex-col gap-3 animate-in fade-in duration-700 overflow-hidden">
      {/* Ultra-Compact Hero Header */}
      <div className="bg-gradient-to-br from-indigo-700 to-slate-900 rounded-[1.5rem] p-4 text-white relative overflow-hidden shadow-lg border-b-2 border-indigo-900/50 shrink-0">
        <div className="relative z-10 flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex-1 space-y-2">
            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-white/10 border border-white/20 text-[7px] font-black uppercase tracking-widest backdrop-blur-md">
              <span className="w-1 h-1 bg-green-400 rounded-full animate-pulse"></span>
              Verified Curriculum
            </div>
            <h1 className="text-2xl md:text-3xl font-black leading-tight tracking-tight text-white">{syllabus.title}</h1>
            <p className="text-indigo-100 text-[10px] font-bold opacity-80 line-clamp-1">{syllabus.examInfo}</p>
            
            <div className="flex flex-wrap gap-2 pt-0.5">
              <button onClick={onStartMock} className="bg-white text-indigo-900 px-4 py-1.5 rounded-lg font-black text-xs hover:bg-indigo-50 transition-all shadow-md active:scale-95 flex items-center gap-1.5">
                Start Mock
                <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M14 5l7 7m0 0l-7 7m7-7H3" /></svg>
              </button>
              {(syllabus.hasInterview || prefs.className === "Interview Practice") && (
                <button onClick={onStartInterview} className="bg-emerald-500 text-white px-4 py-1.5 rounded-lg font-black text-xs hover:bg-emerald-600 transition-all shadow-md active:scale-95 flex items-center gap-1.5">
                  AI Interview
                </button>
              )}
              <button 
                onClick={() => alert("Downloaded for offline use!")}
                className="bg-white/10 text-white/70 border border-white/10 px-3 py-1.5 rounded-lg font-black text-[9px] hover:bg-white/20 transition-all flex items-center gap-1.5"
              >
                <svg className="w-2.5 h-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a2 2 0 002 2h12a2 2 0 002-2v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
                Offline
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5 shrink-0">
            <div className="bg-white/10 backdrop-blur-md border border-white/20 p-2 rounded-lg w-24">
              <p className="text-[6px] font-black uppercase tracking-widest text-indigo-300 mb-0.5">Questions</p>
              <p className="text-xs font-black text-white">{syllabus.totalQuestions || 'N/A'}</p>
            </div>
            <div className="bg-white/10 backdrop-blur-md border border-white/20 p-2 rounded-lg w-24">
              <p className="text-[6px] font-black uppercase tracking-widest text-indigo-300 mb-0.5">Marks</p>
              <p className="text-xs font-black text-white">{syllabus.totalMarks || 'N/A'}</p>
            </div>
            <div className="bg-white/10 backdrop-blur-md border border-white/20 p-2 rounded-lg w-24">
              <p className="text-[6px] font-black uppercase tracking-widest text-indigo-300 mb-0.5">Negative</p>
              <p className="text-xs font-black text-white">{syllabus.negativeMarking || 'N/A'}</p>
            </div>
            <div className="bg-white/10 backdrop-blur-md border border-white/20 p-2 rounded-lg w-24">
              <p className="text-[6px] font-black uppercase tracking-widest text-indigo-300 mb-0.5">Cutoff</p>
              <p className="text-xs font-black text-white">{syllabus.cutoff || 'N/A'}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="flex-1 flex flex-col md:flex-row gap-3 min-h-0">
        {/* Left Column: SRS & Study Plan */}
        <div className="w-full md:w-60 flex flex-col gap-3 shrink-0">
          {dailyReviewTopics.length > 0 && (
            <div className="bg-amber-50 rounded-[1.5rem] p-4 border border-amber-200 shadow-sm flex-1 flex flex-col min-h-0">
              <div className="flex items-center gap-2 mb-3 shrink-0">
                <div className="bg-amber-500 p-1.5 rounded-lg text-white">
                  <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                </div>
                <h3 className="text-xs font-black text-gray-900 tracking-tight">Daily Review</h3>
              </div>
              <div className="space-y-2 flex-1 overflow-y-auto pr-1 custom-scrollbar">
                {dailyReviewTopics.map(topic => {
                  const progress = topicProgress.find(p => p.topicId === topic.id);
                  return (
                    <div key={topic.id} className="bg-white p-2.5 rounded-xl border border-amber-100 shadow-sm">
                      <h4 className="font-black text-gray-900 text-[10px] mb-1 line-clamp-1">{topic.name}</h4>
                      <div className="flex justify-between items-center mb-1.5">
                        <span className="text-[7px] font-black uppercase text-amber-600">{Math.round(progress?.masteryLevel || 0)}% Mastery</span>
                      </div>
                      <button onClick={() => onStartPractice(topic)} className="w-full py-1 bg-amber-500 text-white rounded-lg font-black text-[8px] hover:bg-amber-600 transition-colors">Review</button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {syllabus.studyPlan && (
            <div className="bg-indigo-50 rounded-[1.5rem] p-4 border border-indigo-100 shadow-sm shrink-0">
              <h3 className="text-[8px] font-black text-indigo-600 uppercase tracking-widest mb-1.5">Study Plan</h3>
              <p className="text-gray-700 font-bold text-[10px] leading-relaxed italic line-clamp-3">"{syllabus.studyPlan}"</p>
            </div>
          )}
        </div>

        {/* Right Column: Syllabus Grid */}
        <div className="flex-1 bg-white rounded-[1.5rem] border border-gray-100 shadow-sm p-4 flex flex-col min-h-0">
          <div className="flex items-center justify-between mb-4 shrink-0">
            <h2 className="text-lg font-black text-gray-900 tracking-tight">Mastery Modules</h2>
            <div className="text-[8px] font-black text-gray-400 uppercase tracking-widest">{syllabus.sections.length} Sections</div>
          </div>
          
          <div className="flex-1 overflow-y-auto pr-1 space-y-6 custom-scrollbar">
            {syllabus.sections.map((section) => (
              <div key={section.name} className="space-y-3">
                <div className="flex items-center gap-2">
                  <span className="text-xl">{section.icon}</span>
                  <h3 className="text-[11px] font-black text-gray-900 uppercase tracking-wider">{section.name}</h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {section.topics.map((topic) => {
                    const progress = topicProgress.find(p => p.topicId === topic.id);
                    const isMastered = progress && progress.masteryLevel >= 80;
                    const mastery = progress?.masteryLevel || 0;
                    
                    return (
                      <div 
                        key={topic.id} 
                        className={`group rounded-xl p-3 border transition-all flex flex-col justify-between ${
                          isMastered ? 'border-green-200 bg-green-50/30' : 'border-gray-100 hover:border-indigo-400'
                        }`}
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className={`text-[6px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded-full ${
                              isMastered ? 'bg-green-600 text-white' : 'bg-indigo-50 text-indigo-400'
                            }`}>
                              {isMastered ? 'Mastered' : mastery > 0 ? 'In Progress' : 'Topic'}
                            </span>
                            {isMastered && <svg className="w-2.5 h-2.5 text-green-600" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" /></svg>}
                          </div>
                          <h4 className="text-[10px] font-black text-gray-900 line-clamp-1">{topic.name}</h4>
                          {mastery > 0 && (
                            <div className="w-full bg-gray-100 h-0.5 rounded-full overflow-hidden">
                              <div className={`h-full rounded-full ${isMastered ? 'bg-green-500' : 'bg-indigo-500'}`} style={{ width: `${mastery}%` }}></div>
                            </div>
                          )}
                        </div>
                        <button onClick={() => onStartPractice(topic)} className="mt-2 w-full py-1 rounded-lg border-2 border-transparent bg-indigo-50 text-indigo-600 font-black text-[8px] hover:bg-indigo-600 hover:text-white transition-all">
                          {isMastered ? 'Review' : 'Practice'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
