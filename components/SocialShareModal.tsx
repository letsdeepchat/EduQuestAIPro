import React, { useState, useEffect, useRef } from 'react';
import { useOverlayBack } from '../lib/useOverlayBack';
import { getShareUrl, isNativeApp } from '../lib/native';
import { 
  SocialCardData, 
  generateSocialCardDataUrl, 
  downloadSocialCard, 
  shareSocialCardNative,
  generateSocialCardBlob
} from '../services/canvasCardGenerator';
import { 
  Share2, 
  Download, 
  Copy, 
  Check, 
  X, 
  Sparkles, 
  ExternalLink,
  Smartphone,
  Globe
} from 'lucide-react';

interface SocialShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  data: SocialCardData;
}

export const SocialShareModal: React.FC<SocialShareModalProps> = ({
  isOpen,
  onClose,
  data
}) => {
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [copiedType, setCopiedType] = useState<'image' | 'link' | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const [hasNativeShare, setHasNativeShare] = useState(false);

  useEffect(() => {
    if (isOpen) {
      const url = generateSocialCardDataUrl(data);
      setPreviewUrl(url);
      setHasNativeShare(isNativeApp() || (typeof navigator !== 'undefined' && !!navigator.share));
    }
  }, [isOpen, data]);

  useOverlayBack(isOpen, onClose, true);
  if (!isOpen) return null;

  const shareText = `🎯 Scored ${Math.round(data.percentage)}% (${data.score}/${data.total}) on "${data.topicName || data.examType || 'Assessment'}" on EduQuestAI! #EduQuestAI #ExamPrep #StudyGoals`;
  const shareUrl = getShareUrl();

  const handleDownload = async () => {
    setIsDownloading(true);
    try {
      await downloadSocialCard(data);
    } finally {
      setIsDownloading(false);
    }
  };

  const handleNativeShare = async () => {
    setIsSharing(true);
    try {
      await shareSocialCardNative(data);
    } finally {
      setIsSharing(false);
    }
  };

  const handleCopyImage = async () => {
    try {
      const blob = await generateSocialCardBlob(data);
      if (blob && typeof ClipboardItem !== 'undefined' && navigator.clipboard && navigator.clipboard.write) {
        await navigator.clipboard.write([
          new ClipboardItem({ 'image/png': blob })
        ]);
        setCopiedType('image');
        setTimeout(() => setCopiedType(null), 2500);
        return;
      }
      // Fallback copy text
      await navigator.clipboard.writeText(`${shareText}\n${shareUrl}`);
      setCopiedType('link');
      setTimeout(() => setCopiedType(null), 2500);
    } catch (err) {
      console.warn('Failed to copy image directly, copying text instead:', err);
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(`${shareText}\n${shareUrl}`);
        setCopiedType('link');
        setTimeout(() => setCopiedType(null), 2500);
      }
    }
  };

  const handleCopyLink = async () => {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(`${shareText}\n${shareUrl}`);
      setCopiedType('link');
      setTimeout(() => setCopiedType(null), 2500);
    }
  };

  // Social Intent URLs
  const twitterUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}`;
  const whatsappUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(`${shareText} ${shareUrl}`)}`;
  const linkedInUrl = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`;

  return (
    <div className="always-dark fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 animate-in fade-in duration-200" role="dialog" aria-modal="true" aria-label="Share your score">
      <div className="bg-slate-900 border border-slate-700/80 rounded-lg max-w-2xl w-full p-6 md:p-8 text-white shadow-2xl relative overflow-hidden flex flex-col max-h-[90vh]">
        
        {/* Glow behind modal */}
        <div className="absolute top-0 right-0 w-64 h-64 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none"></div>
        <div className="absolute bottom-0 left-0 w-64 h-64 bg-purple-500/10 rounded-full blur-3xl pointer-events-none"></div>

        {/* Modal Header */}
        <div className="flex items-center justify-between pb-4 border-b border-slate-800 relative z-10">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-indigo-500/20 text-indigo-400 rounded-xl border border-indigo-500/30">
              <Share2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-xl font-black tracking-tight text-white">Share Your Achievement</h2>
              <p className="text-xs text-slate-400 font-medium">Generate & share your verified result scorecard card</p>
            </div>
          </div>
          <button 
            onClick={onClose}
            aria-label="Close"
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body: Scrollable */}
        <div className="space-y-6 py-4 overflow-y-auto custom-scrollbar relative z-10 pr-1">
          
          {/* Card Preview */}
          <div className="relative group rounded-2xl overflow-hidden border border-slate-700 bg-slate-950 shadow-inner">
            {previewUrl ? (
              <img 
                src={previewUrl} 
                alt="Social Scorecard Preview" 
                className="w-full h-auto object-contain rounded-2xl"
              />
            ) : (
              <div className="w-full aspect-[1200/630] flex items-center justify-center bg-slate-950 text-slate-500 text-sm font-medium">
                Generating card...
              </div>
            )}
            
            <div className="absolute top-3 right-3 bg-slate-900/90 px-3 py-1 rounded-full text-[13px] font-black uppercase tracking-wider text-indigo-300 border border-indigo-500/30">
              1200 × 630 HD Card
            </div>
          </div>

          {/* Primary Action Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              onClick={handleDownload}
              disabled={isDownloading}
              className="py-3.5 px-5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/30 hover:scale-[1.02] active:scale-95 transition-all"
            >
              <Download className="w-4 h-4" />
              <span>{isDownloading ? 'Downloading...' : 'Download Image (PNG)'}</span>
            </button>

            {hasNativeShare ? (
              <button
                onClick={handleNativeShare}
                disabled={isSharing}
                className="py-3.5 px-5 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20 hover:scale-[1.02] active:scale-95 transition-all"
              >
                <Smartphone className="w-4 h-4" />
                <span>{isSharing ? 'Sharing...' : 'Share to Device Apps'}</span>
              </button>
            ) : (
              <button
                onClick={handleCopyImage}
                className="py-3.5 px-5 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 border border-slate-700 hover:scale-[1.02] active:scale-95 transition-all"
              >
                {copiedType === 'image' ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-400" />
                    <span className="text-emerald-400">Card Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 text-slate-400" />
                    <span>Copy Card to Clipboard</span>
                  </>
                )}
              </button>
            )}
          </div>

          {/* Social Platform Direct Intent Links */}
          <div className="space-y-2 pt-2">
            <span className="text-[13px] font-black uppercase tracking-widest text-slate-400 block">
              Share Directly to Platforms
            </span>
            
            <div className="grid grid-cols-3 gap-2.5">
              
              {/* Twitter / X */}
              <a
                href={twitterUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="p-3 rounded-2xl bg-slate-800/80 hover:bg-slate-800 border border-slate-700/80 text-white flex flex-col items-center justify-center gap-1.5 transition-all hover:border-sky-500/50 group"
              >
                <svg className="w-4 h-4 text-slate-300 group-hover:text-sky-400 transition-colors" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
                </svg>
                <span className="text-[13px] font-bold text-slate-300">X (Twitter)</span>
              </a>

              {/* WhatsApp */}
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="p-3 rounded-2xl bg-slate-800/80 hover:bg-slate-800 border border-slate-700/80 text-white flex flex-col items-center justify-center gap-1.5 transition-all hover:border-emerald-500/50 group"
              >
                <svg className="w-4 h-4 text-slate-300 group-hover:text-emerald-400 transition-colors" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z"/>
                </svg>
                <span className="text-[13px] font-bold text-slate-300">WhatsApp</span>
              </a>

              {/* LinkedIn */}
              <a
                href={linkedInUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="p-3 rounded-2xl bg-slate-800/80 hover:bg-slate-800 border border-slate-700/80 text-white flex flex-col items-center justify-center gap-1.5 transition-all hover:border-blue-500/50 group"
              >
                <svg className="w-4 h-4 text-slate-300 group-hover:text-blue-400 transition-colors" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.46 8.76a1.45 1.45 0 0 0 1.45-1.45 1.45 1.45 0 0 0-1.45-1.45 1.45 1.45 0 0 0-1.45 1.45 1.45 1.45 0 0 0 1.45 1.45m1.37 9.74v-8.37H5.09v8.37h2.74z"/>
                </svg>
                <span className="text-[13px] font-bold text-slate-300">LinkedIn</span>
              </a>

            </div>
          </div>

          {/* Copy Caption / Link snippet */}
          <div className="bg-slate-950/60 p-3.5 rounded-2xl border border-slate-800 flex items-center justify-between gap-3">
            <p className="text-xs text-slate-400 truncate font-mono">
              {shareText}
            </p>
            <button
              onClick={handleCopyLink}
              className="shrink-0 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-indigo-400 hover:text-indigo-300 font-bold text-xs flex items-center gap-1.5 transition-colors"
            >
              {copiedType === 'link' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedType === 'link' ? 'Copied!' : 'Copy Text'}</span>
            </button>
          </div>

        </div>

        {/* Modal Footer */}
        <div className="pt-3 border-t border-slate-800 flex justify-end">
          <button
            onClick={onClose}
            className="px-6 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white font-bold text-xs uppercase tracking-wider transition-colors"
          >
            Close
          </button>
        </div>

      </div>
    </div>
  );
};
