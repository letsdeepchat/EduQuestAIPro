import React, { useState } from 'react';
import { Gift, ChevronDown, ExternalLink } from 'lucide-react';
import { openExternal } from '../lib/native';

/**
 * Explains how a student can get a free AI key in about a minute.
 * EduQuestAI never ships with a shared key: each student uses their own
 * free-tier quota, so the app stays free without a paid backend.
 */
const FREE_PROVIDERS = [
  {
    name: 'Google Gemini',
    badge: 'Recommended',
    url: 'https://aistudio.google.com/app/apikey',
    steps: [
      'Open Google AI Studio and sign in with any Google account.',
      'Tap "Create API key" and copy it.',
      'Paste it into the Google Gemini row below.',
    ],
    note: 'Free tier, no card needed. Unlocks web-researched syllabi from official sources.',
  },
  {
    name: 'Groq (Llama)',
    badge: 'Fast backup',
    url: 'https://console.groq.com/keys',
    steps: [
      'Sign up at the Groq console (Google or email login).',
      'Create an API key and copy it.',
      'Paste it into the Meta Llama (Groq) row below.',
    ],
    note: 'Free tier, no card needed. Very fast; no web search or images.',
  },
];

const FreeKeyGuide: React.FC = () => {
  const [open, setOpen] = useState(true);

  return (
    <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-[2rem] p-6 space-y-4">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between gap-3 text-left"
        aria-expanded={open}
      >
        <span className="flex items-center gap-3">
          <span className="w-9 h-9 rounded-xl bg-emerald-500/20 flex items-center justify-center shrink-0">
            <Gift className="w-4 h-4 text-emerald-400" />
          </span>
          <span>
            <span className="block text-sm font-black uppercase tracking-tight text-white">100% free: get your key in 1 minute</span>
            <span className="block text-[11px] text-emerald-200/80 font-medium">No payment, no subscription. Your key stays on this device.</span>
          </span>
        </span>
        <ChevronDown className={`w-4 h-4 text-emerald-300 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="space-y-3">
          {FREE_PROVIDERS.map(p => (
            <div key={p.name} className="bg-black/30 border border-white/10 rounded-2xl p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-black uppercase tracking-tight text-white">
                  {p.name}
                  <span className="ml-2 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[9px] tracking-widest">{p.badge}</span>
                </p>
                <button
                  type="button"
                  onClick={() => openExternal(p.url)}
                  className="flex items-center gap-1 text-[11px] font-bold text-indigo-300 hover:text-white"
                >
                  Get free key <ExternalLink className="w-3 h-3" />
                </button>
              </div>
              <ol className="list-decimal list-inside text-[11px] text-gray-300 space-y-0.5">
                {p.steps.map(s => <li key={s}>{s}</li>)}
              </ol>
              <p className="text-[10px] text-gray-500">{p.note}</p>
            </div>
          ))}
          <p className="text-[10px] text-gray-400 leading-relaxed">
            Tip: add keys for both, and pick Gemini as the primary provider. If one hits its daily free limit,
            the app switches to the next key automatically.
          </p>
        </div>
      )}
    </div>
  );
};

export default FreeKeyGuide;
