import React, { useState } from 'react';
import { UserProfile } from '../firebase';
import { AuthProfileModal } from './AuthProfileModal';
import { isNativeApp } from '../lib/native';
import { Key, User, LogIn, History } from 'lucide-react';

interface LayoutProps {
  children: React.ReactNode;
  onGoHome: () => void;
  onReviewPaper?: () => void;
  onOpenHistory?: () => void;
  hasReviewData: boolean;
  title?: string;
  disableScroll?: boolean;
  /** Full-screen exam: no app header, footer or page padding. */
  focusMode?: boolean;
  user: UserProfile | null;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

const Layout: React.FC<LayoutProps> = ({ 
  children, 
  onGoHome, 
  onReviewPaper, 
  onOpenHistory,
  hasReviewData, 
  title, 
  disableScroll,
  focusMode,
  user,
  onSignIn,
  onSignOut
}) => {
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);

  if (focusMode) {
    return <div className="h-screen h-dvh overflow-hidden bg-slate-50">{children}</div>;
  }

  return (
    <div className="h-screen flex flex-col overflow-hidden bg-[#fcfdfe]">
      <header className="bg-white border-b border-gray-200 shrink-0 z-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-14">
            {/* Logo */}
            <div 
              className="flex items-center cursor-pointer space-x-2.5" 
              onClick={onGoHome}
            >
              <div className="bg-indigo-600 p-1.5 rounded-xl shadow-md shadow-indigo-500/20">
                <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                </svg>
              </div>
              <div className="flex flex-col">
                <span className="text-lg font-black text-gray-900 tracking-tight leading-none">EduQuestAI</span>
                <span className="text-[9px] font-black uppercase text-indigo-600 tracking-wider">Exam AI Platform</span>
              </div>
            </div>

            {/* Navigation & User Auth Bar */}
            <div className="flex items-center space-x-3 sm:space-x-4">
              <nav className="hidden md:flex items-center space-x-4">
                <span className="text-gray-300">|</span>
                <span className="text-[10px] font-black uppercase text-gray-400 tracking-tighter truncate max-w-[140px]">
                  {title || "Intelligent Prep"}
                </span>
                <button onClick={onGoHome} className="text-gray-600 hover:text-indigo-600 text-xs font-bold transition-colors">
                  Dashboard
                </button>
                {onOpenHistory && (
                  <button 
                    onClick={onOpenHistory} 
                    className="text-gray-600 hover:text-indigo-600 text-xs font-bold transition-colors flex items-center gap-1.5"
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>Exam History</span>
                  </button>
                )}
                <button 
                  onClick={onReviewPaper} 
                  disabled={!hasReviewData}
                  className={`text-xs font-bold flex items-center transition-colors ${
                    hasReviewData ? 'text-gray-600 hover:text-indigo-600' : 'text-gray-300 cursor-not-allowed'
                  }`}
                >
                  Current Review
                </button>
              </nav>

              {/* User Account / API Key Status pill */}
              {user ? (
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setIsAuthModalOpen(true)}
                    className="bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/70 text-indigo-900 pl-2 pr-3 py-1.5 rounded-full flex items-center gap-2 text-xs font-bold transition-all shadow-sm group"
                  >
                    {user.photoURL ? (
                      <img 
                        src={user.photoURL} 
                        alt={user.displayName} 
                        className="w-5 h-5 rounded-full border border-indigo-400"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="w-5 h-5 rounded-full bg-indigo-600 text-white text-[10px] font-black flex items-center justify-center">
                        {user.displayName?.charAt(0) || 'U'}
                      </div>
                    )}
                    <span className="truncate max-w-[100px] text-gray-800">{user.displayName?.split(' ')[0]}</span>
                    <span className="bg-indigo-600 text-white font-mono text-[9px] font-bold px-1.5 py-0.5 rounded-md hidden sm:inline-block">
                      API KEY ACTIVE
                    </span>
                  </button>
                </div>
              ) : isNativeApp() ? null : (
                <button
                  onClick={() => setIsAuthModalOpen(true)}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white px-3.5 py-1.5 rounded-xl font-bold text-xs transition-all flex items-center gap-1.5 shadow-md shadow-indigo-500/20 active:scale-95"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Google Sign In</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className={`flex-1 ${disableScroll ? 'overflow-y-auto lg:overflow-hidden' : 'overflow-y-auto'} custom-scrollbar`}>
        <div className="min-h-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 sm:py-4 flex flex-col justify-start md:justify-center">
          {children}
        </div>
      </main>

      <footer className="bg-white border-t border-gray-100 py-2 shrink-0">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center text-gray-400 text-[8px] font-black uppercase tracking-widest flex items-center justify-between">
          <span>&copy; {new Date().getFullYear()} EduQuestAI Pro. Firebase Cloud Integration.</span>
          {user && (
            <span className="font-mono text-gray-400 lowercase">
              key: {user.apiKey}
            </span>
          )}
        </div>
      </footer>

      {/* Auth & API Key Modal */}
      <AuthProfileModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        user={user}
        onSignIn={onSignIn}
        onSignOut={onSignOut}
      />
    </div>
  );
};

export default Layout;
