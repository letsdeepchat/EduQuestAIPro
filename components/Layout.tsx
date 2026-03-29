
import React from 'react';
import { User } from 'firebase/auth';

interface LayoutProps {
  children: React.ReactNode;
  onGoHome: () => void;
  onReviewPaper?: () => void;
  hasReviewData: boolean;
  title?: string;
  user: User | null;
  onSignIn: () => void;
  onSignOut: () => void;
}

const Layout: React.FC<LayoutProps> = ({ children, onGoHome, onReviewPaper, hasReviewData, title, user, onSignIn, onSignOut }) => {
  return (
    <div className="h-screen flex flex-col overflow-hidden bg-[#fcfdfe]">
      <header className="bg-white border-b border-gray-200 shrink-0 z-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-14">
            <div 
              className="flex items-center cursor-pointer space-x-2" 
              onClick={onGoHome}
            >
              <div className="bg-indigo-600 p-1.5 rounded-lg">
                <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                </svg>
              </div>
              <span className="text-lg font-black text-gray-900 tracking-tight">EduQuestAI</span>
            </div>
            <nav className="hidden md:flex items-center space-x-6">
              <span className="text-gray-300">|</span>
              <span className="text-[10px] font-black uppercase text-gray-400 tracking-tighter truncate max-w-[150px]">{title || "Intelligent Prep"}</span>
              <button onClick={onGoHome} className="text-gray-600 hover:text-indigo-600 text-sm font-bold transition-colors">Dashboard</button>
              <button 
                onClick={onReviewPaper} 
                disabled={!hasReviewData}
                className={`text-sm font-bold flex items-center transition-colors ${
                  hasReviewData ? 'text-gray-600 hover:text-indigo-600' : 'text-gray-300 cursor-not-allowed'
                }`}
              >
                Review Paper
              </button>
              {user ? (
                <div className="flex items-center space-x-3 pl-4 border-l border-gray-100 group relative">
                  <img src={user.photoURL || ''} alt="" className="w-7 h-7 rounded-full border border-gray-200" referrerPolicy="no-referrer" />
                  <span className="text-xs font-black text-gray-700">{user.displayName?.split(' ')[0]}</span>
                  <div className="absolute top-full right-0 mt-2 w-40 bg-white rounded-2xl shadow-2xl border border-gray-100 p-2 opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200">
                    <button 
                      onClick={onSignOut}
                      className="w-full text-left px-3 py-1.5 text-[11px] font-black text-red-600 hover:bg-red-50 rounded-xl transition-colors flex items-center gap-2"
                    >
                      <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" /></svg>
                      Sign Out
                    </button>
                  </div>
                </div>
              ) : (
                <button 
                  onClick={onSignIn}
                  className="bg-indigo-600 text-white px-3 py-1.5 rounded-xl text-xs font-black hover:bg-indigo-700 transition-all"
                >
                  Sign In
                </button>
              )}
            </nav>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto custom-scrollbar">
        <div className="min-h-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col">
          {children}
        </div>
      </main>

      <footer className="bg-white border-t border-gray-100 py-2 shrink-0">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center text-gray-400 text-[8px] font-black uppercase tracking-widest">
          <p>&copy; {new Date().getFullYear()} EduQuestAI Pro. Smart Search-Grounded AI Prep.</p>
        </div>
      </footer>
    </div>
  );
};

export default Layout;
