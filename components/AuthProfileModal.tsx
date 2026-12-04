import React, { useState } from 'react';
import { UserProfile, signInWithGoogle, signOutUser } from '../firebase';
import { LogIn, LogOut, Key, Check, Copy, Sparkles, UserCheck } from 'lucide-react';

interface AuthProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserProfile | null;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

export const AuthProfileModal: React.FC<AuthProfileModalProps> = ({
  isOpen,
  onClose,
  user,
  onSignIn,
  onSignOut
}) => {
  const [copied, setCopied] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleCopyApiKey = () => {
    if (user?.apiKey) {
      navigator.clipboard.writeText(user.apiKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleGoogleLogin = async () => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      await onSignIn();
      onClose();
    } catch (err: any) {
      console.error("Login modal error:", err);
      setAuthError(err?.message || "Failed to sign in with Google.");
    } finally {
      setIsSigningIn(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-white rounded-[2.5rem] p-8 max-w-md w-full shadow-2xl border border-gray-100 relative overflow-hidden space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Key className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-xl font-black text-gray-900">Google Account & API Key</h3>
              <p className="text-xs text-gray-500 font-bold">Firebase Automated Authentication</p>
            </div>
          </div>
          <button 
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 p-2 rounded-xl hover:bg-gray-100 transition-colors"
          >
            ✕
          </button>
        </div>

        {authError && (
          <div className="bg-red-50 text-red-600 text-xs font-bold p-4 rounded-2xl border border-red-100">
            {authError}
          </div>
        )}

        {user ? (
          <div className="space-y-6">
            {/* User Info Card */}
            <div className="bg-gray-50 p-5 rounded-2xl border border-gray-100 flex items-center gap-4">
              {user.photoURL ? (
                <img src={user.photoURL} alt={user.displayName} className="w-12 h-12 rounded-full border-2 border-indigo-500" referrerPolicy="no-referrer" />
              ) : (
                <div className="w-12 h-12 rounded-full bg-indigo-600 text-white font-black flex items-center justify-center text-lg">
                  {user.displayName?.charAt(0) || 'U'}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <h4 className="text-sm font-black text-gray-900 truncate">{user.displayName}</h4>
                <p className="text-xs text-gray-500 truncate">{user.email}</p>
                <span className="inline-flex items-center gap-1 text-[13px] text-emerald-600 font-bold mt-1">
                  <UserCheck className="w-3 h-3" /> Authenticated & Connected
                </span>
              </div>
            </div>

            {/* Generated API Key Card */}
            <div className="bg-gradient-to-br from-slate-900 to-indigo-950 p-5 rounded-2xl text-white space-y-3 shadow-lg">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-black uppercase tracking-wider text-indigo-300 flex items-center gap-1.5">
                  <Sparkles className="w-3 h-3 text-amber-400" />
                  Your Auto-Generated Exam API Key
                </span>
                <span className="text-[13px] text-emerald-400 font-bold bg-emerald-950/60 px-2 py-0.5 rounded-full border border-emerald-500/30">
                  Active
                </span>
              </div>
              <p className="text-xs text-gray-300 leading-relaxed font-medium">
                This API key was automatically generated based on your verified email (<span className="text-white font-bold">{user.email}</span>) and saves in your login to attempt and store exams.
              </p>
              <div className="flex items-center justify-between bg-black/50 p-3 rounded-xl border border-white/10">
                <code className="text-xs font-mono font-bold text-amber-300 truncate max-w-[230px]">
                  {user.apiKey}
                </code>
                <button
                  onClick={handleCopyApiKey}
                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 rounded-lg text-xs font-bold transition-all flex items-center gap-1"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-green-300" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>

            {/* Sign Out Button */}
            <button
              onClick={async () => {
                await onSignOut();
                onClose();
              }}
              className="w-full py-3.5 border border-red-200 text-red-600 hover:bg-red-50 rounded-2xl font-bold text-sm transition-all flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          </div>
        ) : (
          <div className="space-y-6 text-center">
            <div className="p-4 bg-indigo-50/60 rounded-2xl text-left space-y-2 border border-indigo-100">
              <p className="text-xs font-bold text-indigo-900 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-indigo-600" />
                Automatic Google Login & Exam Key
              </p>
              <p className="text-xs text-indigo-700 leading-relaxed">
                Sign in with Google to automatically generate your personalized AI Exam Key, securely store full attempted question papers in your Firebase history, and track real-time analytics.
              </p>
            </div>

            <button
              onClick={handleGoogleLogin}
              disabled={isSigningIn}
              className="w-full py-4 bg-white border-2 border-gray-200 hover:border-indigo-600 rounded-2xl font-black text-gray-800 hover:text-indigo-600 text-base transition-all shadow-md flex items-center justify-center gap-3 active:scale-95 disabled:opacity-50"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
              </svg>
              <span>{isSigningIn ? 'Authenticating with Google...' : 'Sign in with Google'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
