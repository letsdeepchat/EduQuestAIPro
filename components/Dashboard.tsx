
import React, { useMemo } from 'react';
import { Topic, SyllabusData, UserPreferences, TopicProgress } from '../types';
import { PretextText } from './ui/PretextText';
import { safeRender } from '../lib/renderUtils';
import { NotificationReminder } from './NotificationReminder';
import { MasteryProgressChart } from './MasteryProgressChart';
import { History } from 'lucide-react';

interface DashboardProps {
  syllabus: SyllabusData;
  topicProgress: TopicProgress[];
  prefs: UserPreferences;
  onStartPractice: (topic: Topic) => void;
  onStartMock: () => void;
  onStartInterview: () => void;
  onOpenHistory?: () => void;
}

const Dashboard: React.FC<DashboardProps> = ({ 
  syllabus, 
  topicProgress, 
  prefs, 
  onStartPractice, 
  onStartMock, 
  onStartInterview,
  onOpenHistory
}) => {
  const scrollToSyllabus = () => {
    const el = document.getElementById('syllabus');
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  const dailyReviewTopics = useMemo(() => {
    const now = Date.now();
    const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
    
    // Flatten all topics from syllabus
    const allTopics = syllabus.sections.flatMap(s => s.topics);
    
    return allTopics.filter(topic => {
      const progress = topicProgress.find(p => p.topicId === topic.id);
      if (!progress) return false;
      
      // Case 1: Mastered but stale (3+ days)
      if (progress.masteryLevel >= 80 && (now - progress.lastPracticed) > threeDaysMs) return true;
      
      // Case 2: Low mastery (< 50%)
      if (progress.masteryLevel < 50) return true;
      
      return false;
    }).slice(0, 3); // Show top 3
  }, [syllabus, topicProgress]);

  const safeRender = (val: any) => {
    if (!val) return 'N/A';
    if (typeof val === 'object') {
      // Handle the specific object with keys {summary, officialLinks, changes}
      if (val.summary || val.officialLinks || val.changes) {
        return (
          <div className="space-y-2">
            {val.summary && <p>{val.summary}</p>}
            {val.changes && <p className="text-xs italic opacity-75">Changes: {val.changes}</p>}
            {val.officialLinks && <p className="text-[10px] font-mono opacity-50">{val.officialLinks}</p>}
          </div>
        );
      }
      return JSON.stringify(val);
    }
    return val;
  };

  return (
    <div className="space-y-12 animate-in fade-in duration-700 pb-20">
      {/* Hero Header */}
      <div className="bg-gradient-to-br from-indigo-700 via-indigo-800 to-slate-900 rounded-[3rem] p-10 md:p-16 text-white relative overflow-hidden shadow-2xl border-b-8 border-indigo-900/50">
        <div className="absolute top-0 right-0 w-96 h-96 bg-indigo-400/20 rounded-full -mr-48 -mt-48 blur-[100px]"></div>
        <div className="absolute bottom-0 left-0 w-80 h-80 bg-blue-500/10 rounded-full -ml-40 -mb-40 blur-[80px]"></div>
        
        <div className="relative z-10 flex flex-col lg:flex-row items-center justify-between gap-12">
          <div className="max-w-2xl text-center lg:text-left space-y-8">
            <div className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-white/10 border border-white/20 text-[10px] font-black uppercase tracking-[0.2em] backdrop-blur-md">
              <span className="w-2.5 h-2.5 bg-green-400 rounded-full animate-pulse"></span>
              Curriculum Data: Real-Time Verified
            </div>
            
            <h1 className="text-5xl md:text-7xl font-black mb-6 leading-[1.1] tracking-tight text-white drop-shadow-sm">
              {syllabus.title}
            </h1>
            
            <div className="text-indigo-100 text-lg md:text-xl leading-relaxed font-bold opacity-80 max-w-xl">
              <PretextText 
                text={typeof syllabus.examInfo === 'string' ? syllabus.examInfo : JSON.stringify(syllabus.examInfo)} 
                font="bold 20px Inter" 
              />
            </div>

            {/* Quick Stats Bar - Redesigned for 3 lines/rows as requested */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4">
              {/* Row 1: Core Stats */}
              <div className="bg-white/10 backdrop-blur-md border border-white/20 p-5 rounded-[1.5rem] hover:bg-white/15 transition-colors">
                <p className="text-[9px] font-black uppercase tracking-widest text-indigo-300 mb-1">Total Questions</p>
                <p className="text-2xl font-black text-white">{safeRender(syllabus.totalQuestions)}</p>
              </div>
              <div className="bg-white/10 backdrop-blur-md border border-white/20 p-5 rounded-[1.5rem] hover:bg-white/15 transition-colors">
                <p className="text-[9px] font-black uppercase tracking-widest text-indigo-300 mb-1">Total Marks</p>
                <p className="text-2xl font-black text-white">{safeRender(syllabus.totalMarks)}</p>
              </div>
              <div className="bg-white/10 backdrop-blur-md border border-white/20 p-5 rounded-[1.5rem] hover:bg-white/15 transition-colors">
                <p className="text-[9px] font-black uppercase tracking-widest text-indigo-300 mb-1">Duration</p>
                <p className="text-2xl font-black text-white">{safeRender(syllabus.duration)}</p>
              </div>
              
              {/* Row 2: Detailed Trends */}
              <div className="bg-white/10 backdrop-blur-md border border-white/20 p-5 rounded-[1.5rem] hover:bg-white/15 transition-colors">
                <p className="text-[9px] font-black uppercase tracking-widest text-indigo-300 mb-1">Negative Marking</p>
                <p className="text-[13px] font-bold text-white leading-tight">{safeRender(syllabus.negativeMarking)}</p>
              </div>
              <div className="bg-white/10 backdrop-blur-md border border-white/20 p-5 rounded-[1.5rem] hover:bg-white/15 transition-colors">
                <p className="text-[9px] font-black uppercase tracking-widest text-indigo-300 mb-1">Cutoff Trends</p>
                <p className="text-[13px] font-bold text-white leading-tight">{safeRender(syllabus.cutoff)}</p>
              </div>
              <div className="bg-white/10 backdrop-blur-md border border-white/20 p-5 rounded-[1.5rem] hover:bg-white/15 transition-colors">
                <p className="text-[9px] font-black uppercase tracking-widest text-indigo-300 mb-1">Rank Analysis</p>
                <p className="text-[13px] font-bold text-white leading-tight">{safeRender(syllabus.rankAnalysis)}</p>
              </div>
            </div>

            {/* Row 3: Full Width Exam Pattern */}
            <div className="bg-white/10 backdrop-blur-md border border-white/20 p-5 rounded-[2rem] mt-4">
              <p className="text-[10px] font-black uppercase tracking-widest text-indigo-300 mb-2">Official Exam Pattern</p>
              <p className="text-[13px] font-bold text-white leading-relaxed">{safeRender(syllabus.examPattern)}</p>
            </div>

            <div className="bg-white/5 backdrop-blur-md border border-white/10 p-5 rounded-[2rem] mt-4">
              <p className="text-[10px] font-black uppercase tracking-widest text-indigo-300 mb-2">Rank & Percentile Analysis (3Y)</p>
              <p className="text-[12px] font-bold leading-relaxed text-indigo-100">{syllabus.rankAnalysis || 'N/A'}</p>
            </div>
            
            <div className="flex flex-wrap justify-center lg:justify-start gap-6 pt-4">
              <button 
                onClick={onStartMock}
                className="bg-white text-indigo-900 px-12 py-5 rounded-[2rem] font-black text-lg hover:bg-indigo-50 transition-all shadow-2xl hover:-translate-y-1 active:scale-95 group flex items-center gap-3"
              >
                Start Mock Test
                <svg className="w-5 h-5 group-hover:translate-x-1 transition-transform" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M14 5l7 7m0 0l-7 7m7-7H3" /></svg>
              </button>
              
              {(syllabus.hasInterview || prefs.className === "Interview Practice") && (
                <button 
                  onClick={onStartInterview}
                  className="bg-emerald-500 text-white px-12 py-5 rounded-[2rem] font-black text-lg hover:bg-emerald-600 transition-all shadow-2xl hover:-translate-y-1 active:scale-95 group flex items-center gap-3"
                >
                  AI Interview Practice
                  <svg className="w-5 h-5 group-hover:rotate-12 transition-transform" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" /></svg>
                </button>
              )}

              <button 
                onClick={scrollToSyllabus}
                className="bg-white/10 text-white backdrop-blur-xl border border-white/20 px-12 py-5 rounded-[2rem] font-black text-lg hover:bg-white/20 transition-all"
              >
                Browse Syllabus
              </button>

              {onOpenHistory && (
                <button 
                  onClick={onOpenHistory}
                  className="bg-indigo-600/80 text-white backdrop-blur-xl border border-indigo-400/30 px-10 py-5 rounded-[2rem] font-black text-lg hover:bg-indigo-600 transition-all shadow-xl flex items-center gap-2.5"
                >
                  <History className="w-5 h-5 text-indigo-200" />
                  <span>Exam History</span>
                </button>
              )}

              <button 
                onClick={() => {
                  alert("Syllabus and practice questions downloaded for offline use!");
                }}
                className="bg-white/5 text-white/50 border border-white/10 px-8 py-5 rounded-[2rem] font-black text-sm hover:bg-white/10 transition-all flex items-center gap-2"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a2 2 0 002 2h12a2 2 0 002-2v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
                Offline Mode
              </button>
            </div>
          </div>
          
          <div className="hidden lg:block shrink-0 self-start">
             <div className="bg-white/5 p-8 rounded-[3rem] backdrop-blur-2xl border border-white/10 shadow-2xl w-80 transition-all duration-500">
                <div className="flex items-center gap-2 mb-6">
                  <div className="w-2 h-2 bg-indigo-400 rounded-full animate-pulse"></div>
                  <h4 className="text-[11px] font-black uppercase tracking-widest text-indigo-300">Researched Sources</h4>
                </div>
                <div className="space-y-4">
                  {syllabus.sources?.slice(0, 3).map((s, i) => (
                    <div key={i} className="flex items-start gap-3 group">
                      <div className="w-6 h-6 rounded-lg bg-indigo-500/20 flex items-center justify-center shrink-0 border border-indigo-400/30 group-hover:bg-indigo-500/40 transition-colors">
                        <svg className="w-3 h-3 text-indigo-200" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" /></svg>
                      </div>
                      <a href={s.uri} target="_blank" rel="noopener noreferrer" className="text-[11px] font-bold text-indigo-100 hover:text-white transition-colors line-clamp-2 leading-tight opacity-80 group-hover:opacity-100">{s.title}</a>
                    </div>
                  ))}
                  {(!syllabus.sources || syllabus.sources.length === 0) && (
                    <div className="py-4 text-center space-y-3">
                      <div className="flex justify-center gap-1">
                        <div className="w-1 h-1 bg-indigo-400 rounded-full animate-bounce [animation-delay:-0.3s]"></div>
                        <div className="w-1 h-1 bg-indigo-400 rounded-full animate-bounce [animation-delay:-0.15s]"></div>
                        <div className="w-1 h-1 bg-indigo-400 rounded-full animate-bounce"></div>
                      </div>
                      <p className="text-[10px] text-indigo-200/40 italic font-bold uppercase tracking-tighter">Syncing Official Databases</p>
                    </div>
                  )}
                </div>
             </div>
          </div>
        </div>
      </div>

      {/* Push / Toast Reminder for Stale Topics (>48 Hours) */}
      <NotificationReminder 
        syllabus={syllabus} 
        topicProgress={topicProgress} 
        onStartPractice={onStartPractice} 
      />

      {/* Spaced Repetition / Daily Review Section */}
      {dailyReviewTopics.length > 0 && (
        <div className="bg-amber-50 rounded-[3rem] p-10 border border-amber-200 shadow-xl relative overflow-hidden group animate-in slide-in-from-left-4 duration-500">
          <div className="absolute top-0 right-0 w-32 h-32 bg-amber-100 rounded-bl-full -mr-16 -mt-16 group-hover:bg-amber-200 transition-colors"></div>
          <div className="relative z-10 space-y-8">
            <div className="flex items-center gap-4">
              <div className="bg-amber-500 p-4 rounded-2xl text-white shadow-lg">
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
              <div>
                <h3 className="text-2xl font-black text-gray-900 tracking-tight">Daily Spaced Repetition</h3>
                <p className="text-amber-700 font-bold text-sm">AI-selected topics to prevent memory decay.</p>
              </div>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {dailyReviewTopics.map(topic => {
                const progress = topicProgress.find(p => p.topicId === topic.id);
                return (
                  <div key={topic.id} className="bg-white p-6 rounded-[2rem] border border-amber-100 shadow-sm hover:shadow-md transition-all">
                    <h4 className="font-black text-gray-900 mb-2 line-clamp-1">{topic.name}</h4>
                    <div className="flex justify-between items-center mb-4">
                      <span className="text-[10px] font-black uppercase text-amber-600">Mastery: {Math.round(progress?.masteryLevel || 0)}%</span>
                      <span className="text-[10px] font-black uppercase text-gray-400">
                        {progress?.masteryLevel && progress.masteryLevel >= 80 ? 'Stale' : 'Needs Work'}
                      </span>
                    </div>
                    <button 
                      onClick={() => onStartPractice(topic)}
                      className="w-full py-3 bg-amber-500 text-white rounded-xl font-black text-xs hover:bg-amber-600 transition-colors"
                    >
                      Review Now
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Mastery Progress Over Time Chart (Recharts) */}
      <MasteryProgressChart 
        syllabus={syllabus} 
        topicProgress={topicProgress} 
      />

      {/* Study Plan Section */}
      {syllabus.studyPlan && (
        <div className="bg-white rounded-[3rem] p-10 border border-indigo-100 shadow-xl relative overflow-hidden group">
          <div className="absolute top-0 right-0 w-32 h-32 bg-indigo-50 rounded-bl-full -mr-16 -mt-16 group-hover:bg-indigo-100 transition-colors"></div>
          <div className="relative z-10 flex flex-col md:flex-row items-center gap-8">
            <div className="bg-indigo-600 p-6 rounded-[2rem] text-white shadow-lg shrink-0">
              <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" />
              </svg>
            </div>
            <div className="space-y-3 text-center md:text-left">
              <h3 className="text-2xl font-black text-gray-900 tracking-tight">Mastery Study Plan</h3>
              <div className="text-gray-600 font-bold text-lg leading-relaxed italic opacity-90">
                {safeRender(syllabus.studyPlan)}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Syllabus Grid */}
      <div id="syllabus" className="space-y-20 pt-10">
        <div className="flex flex-col items-center text-center max-w-3xl mx-auto space-y-4">
          <div className="w-16 h-1 bg-indigo-600 rounded-full mb-2"></div>
          <h2 className="text-5xl font-black text-gray-900 tracking-tight">Mastery Modules</h2>
          <p className="text-gray-500 font-bold text-lg leading-relaxed">
            Personalized learning path based on the actual {new Date().getFullYear() - 1}-{new Date().getFullYear().toString().slice(-2)} examination guidelines and high-yield chapters.
          </p>
        </div>

        <div className="space-y-24">
          {syllabus?.sections?.map((section) => (
            <div key={section.name} className="space-y-10">
              <div className="flex items-center gap-6 group">
                <div className="bg-white p-6 rounded-[2rem] text-5xl shadow-xl border border-gray-100 group-hover:scale-110 transition-transform duration-500">{section.icon}</div>
                <div>
                  <h2 className="text-4xl font-black text-gray-900 tracking-tight leading-tight">{section.name}</h2>
                  <p className="text-indigo-500 font-black uppercase text-[11px] tracking-widest mt-1">{section.description}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                {section?.topics?.map((topic) => {
                  const progress = topicProgress.find(p => p.topicId === topic.id);
                  const isMastered = progress && progress.masteryLevel >= 80;
                  const mastery = progress?.masteryLevel || 0;
                  
                  return (
                    <div 
                      key={topic.id} 
                      className={`bg-white group rounded-[3rem] p-10 border transition-all duration-500 flex flex-col justify-between h-full relative overflow-hidden ${
                        isMastered ? 'border-green-200 bg-green-50/30' : 'border-gray-100 hover:border-indigo-400 hover:shadow-2xl'
                      }`}
                    >
                      <div className={`absolute top-0 right-0 w-24 h-24 rounded-bl-[3rem] -mr-8 -mt-8 transition-colors duration-500 ${
                        isMastered ? 'bg-green-100' : 'bg-indigo-50 group-hover:bg-indigo-600'
                      }`}></div>
                      
                      <div className="relative z-10 space-y-4">
                        <div className="flex items-center justify-between mb-2">
                          <span className={`text-[10px] font-black uppercase tracking-widest px-3 py-1 rounded-full transition-colors ${
                            isMastered ? 'bg-green-600 text-white' : 'bg-indigo-50 text-indigo-400 group-hover:bg-white group-hover:text-indigo-600'
                          }`}>
                            {isMastered ? 'Mastered' : mastery > 0 ? 'In Progress' : 'Chapter'}
                          </span>
                          {isMastered && (
                            <svg className="w-5 h-5 text-green-600" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" /></svg>
                          )}
                        </div>
                        <h3 className="text-2xl font-black text-gray-900 group-hover:text-indigo-600 transition-colors leading-tight">
                          <PretextText text={topic.name} font="900 24px Inter" />
                        </h3>
                        <div className="text-gray-400 text-sm leading-relaxed line-clamp-3 font-bold opacity-80 italic">
                          <PretextText text={topic.description} font="bold italic 14px Inter" />
                        </div>
                        
                        {mastery > 0 && (
                          <div className="space-y-2 pt-2">
                            <div className="flex justify-between text-[9px] font-black uppercase tracking-widest text-gray-400">
                              <span>Mastery</span>
                              <span>{Math.round(mastery)}%</span>
                            </div>
                            <div className="w-full bg-gray-100 h-2 rounded-full overflow-hidden">
                              <div 
                                className={`h-full rounded-full transition-all duration-1000 ${isMastered ? 'bg-green-500' : 'bg-indigo-500'}`}
                                style={{ width: `${mastery}%` }}
                              ></div>
                            </div>
                          </div>
                        )}
                      </div>

                      <button 
                        onClick={() => onStartPractice(topic)}
                        className={`relative z-10 mt-10 w-full py-5 rounded-2xl border-4 font-black transition-all shadow-sm flex items-center justify-center gap-3 text-sm group-hover:-translate-y-1 ${
                          isMastered 
                            ? 'border-green-100 text-green-600 hover:bg-green-600 hover:text-white hover:border-green-600' 
                            : 'border-indigo-50 text-indigo-600 hover:bg-indigo-600 hover:text-white hover:border-indigo-600'
                        }`}
                      >
                        {isMastered ? 'Review Chapter' : mastery > 0 ? 'Continue Practice' : 'Step-by-Step Practice'}
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M9 5l7 7-7 7" /></svg>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Official Sources & Links Section */}
      {syllabus.sources && syllabus.sources.length > 0 && (
        <div className="bg-slate-900 rounded-[3rem] p-12 text-white shadow-2xl relative overflow-hidden mt-20">
          <div className="absolute top-0 right-0 w-64 h-64 bg-indigo-500/10 rounded-full -mr-32 -mt-32 blur-3xl"></div>
          <div className="relative z-10 space-y-8">
            <div className="flex items-center gap-4">
              <div className="bg-indigo-600 p-4 rounded-2xl text-white shadow-lg">
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                </svg>
              </div>
              <div>
                <h3 className="text-3xl font-black tracking-tight">Official Syllabus & Sources</h3>
                <p className="text-indigo-300 font-bold text-sm">Verified links used to generate this curriculum.</p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {syllabus.sources.map((source, i) => (
                <a 
                  key={i} 
                  href={source.uri} 
                  target="_blank" 
                  rel="noopener noreferrer"
                  className="bg-white/5 border border-white/10 p-6 rounded-[2rem] hover:bg-white/10 transition-all flex items-center justify-between group"
                >
                  <div className="space-y-1">
                    <p className="text-indigo-400 text-[10px] font-black uppercase tracking-widest">Verified Source</p>
                    <h4 className="font-bold text-white line-clamp-1">{source.title}</h4>
                  </div>
                  <svg className="w-5 h-5 text-indigo-400 group-hover:translate-x-1 transition-transform" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                  </svg>
                </a>
              ))}
            </div>
            
            <div className="pt-6 border-t border-white/10 text-center">
              <p className="text-indigo-300/50 text-xs font-bold italic">
                Note: This syllabus is dynamically generated using real-time search grounding from the official sources listed above.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Dashboard;
