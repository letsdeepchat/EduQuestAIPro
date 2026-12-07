import React, { useState } from 'react';
import { UserProfile } from '../firebase';
import { AuthProfileModal } from './AuthProfileModal';
import { isNativeApp } from '../lib/native';
import { Key, User, LogIn, History } from 'lucide-react';
import { BrandLogo } from './BrandLogo';

/** Google sign-in and cloud sync are switched off: practice data stays on the device. */
const CLOUD_SIGN_IN = false;

interface LayoutProps {
  children: React.ReactNode;
  onGoHome: () => void;
  /** False during first-run AI Core setup: nothing to navigate to until a key is added. */
  showNav?: boolean;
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
  /** Opens the Study plan (timetable, revision, streaks, backup). */
  onOpenStudy?: () => void;
  /** Shown in the header on every screen (the streak chip). */
  headerExtra?: React.ReactNode;
}

const Layout: React.FC<LayoutProps> = ({ 
  children, 
  onGoHome, 
  showNav = true,
  onReviewPaper, 
  onOpenHistory,
  hasReviewData, 
  title, 
  disableScroll,
  focusMode,
  user,
  onSignIn,
  onSignOut,
  onOpenStudy,
  headerExtra
}) => {
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);

  if (focusMode) {
    return <div className="h-screen h-dvh w-full overflow-hidden bg-[#FAF9F6]">{children}</div>;
  }

  return (
    <div className="h-screen h-dvh w-full flex flex-col overflow-hidden bg-[#FAF9F6]">
      <header className="bg-[#FAF9F6]/95 backdrop-blur border-b border-[#E5E2DC] shrink-0 z-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-[60px] gap-3">
            <BrandLogo onClick={onGoHome} />

            {/* Navigation & User Auth Bar */}
            <div className="flex items-center space-x-3 sm:space-x-4">
              {showNav && <nav className="hidden md:flex items-center space-x-4">
                <span className="text-gray-300">|</span>
                <span className="text-[13px] font-black uppercase text-gray-400 tracking-tighter truncate max-w-[140px]">
                  {title || "Intelligent Prep"}
                </span>
                <button onClick={onGoHome} className="text-gray-600 hover:text-indigo-600 text-xs font-bold transition-colors">
                  Dashboard
                </button>
                {onOpenStudy && (
                  <button onClick={onOpenStudy} className="text-gray-600 hover:text-indigo-600 text-xs font-bold transition-colors">
                    Study plan
                  </button>
                )}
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
              </nav>}

              {headerExtra}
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
                      <div className="w-5 h-5 rounded-full bg-indigo-600 text-white text-[13px] font-black flex items-center justify-center">
                        {user.displayName?.charAt(0) || 'U'}
                      </div>
                    )}
                    <span className="truncate max-w-[100px] text-gray-800">{user.displayName?.split(' ')[0]}</span>
                    <span className="bg-indigo-600 text-white font-mono text-[13px] font-bold px-1.5 py-0.5 rounded-md hidden sm:inline-block">
                      API KEY ACTIVE
                    </span>
                  </button>
                </div>
              ) : (isNativeApp() || !CLOUD_SIGN_IN) ? null : (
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

      <main className={`flex-1 w-full min-w-0 overflow-x-hidden ${disableScroll ? 'overflow-y-auto lg:overflow-hidden' : 'overflow-y-auto'} custom-scrollbar`}>
        <div className="min-h-full w-full min-w-0 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 sm:py-4 flex flex-col justify-start md:justify-center [&>*]:w-full [&>*]:min-w-0">
          {children}
        </div>
      </main>

      <footer className="bg-[#FAF9F6] border-t border-[#E5E2DC] py-2 shrink-0">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center text-[#75716A] text-[13px] font-medium">
          Your AI keys stay on this device. Sign in under Study plan → Backup to keep your progress safe.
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
