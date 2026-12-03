import React, { useState } from 'react';
import { Gift, ChevronDown, ExternalLink } from 'lucide-react';
import { openExternal } from '../lib/native';

/**
 * Explains how a student gets AI keys. Gemini has a genuinely free tier and is
 * the recommended primary. Claude and OpenAI keys are optional backups that
 * need prepaid API credit; when one provider runs out of tokens/credits the
 * app fails over to the next (see withProviderFailover in aiService).
 * No key ever ships inside the app.
 */
const KEY_PROVIDERS = [
  {
    name: 'Google Gemini',
    badge: 'Free',
    free: true,
    url: 'https://aistudio.google.com/app/apikey',
    steps: [
      'Open Google AI Studio and sign in with any Google account.',
      'Tap "Create API key" and copy it.',
      'Paste it into the Google Gemini row below.',
    ],
    note: 'Free tier, no card needed. Recommended as your primary: web-researched syllabi from official sources.',
  },
  {
    name: 'OpenRouter',
    badge: 'Free models',
    free: true,
    url: 'https://openrouter.ai/settings/keys',
    steps: [
      'Sign in to OpenRouter and create an API key.',
      'Paste it into the OpenRouter row below.',
      'Pick "Free router" or any model marked (free).',
    ],
    note: 'Only free models are used: 20 requests a minute and 50 a day (1,000 a day after buying 10 credits). No paid models, no charges.',
  },
  {
    name: 'Anthropic Claude',
    badge: 'Backup · paid credit',
    free: false,
    url: 'https://console.anthropic.com/settings/keys',
    steps: [
      'Sign in to the Claude Console and add API credit under Billing.',
      'Create an API key and copy it.',
      'Paste it into the Anthropic Claude row below.',
    ],
    note: 'Pay-as-you-go. Haiku 5.5 is the cheapest Claude model for practice.',
  },
  {
    name: 'OpenAI',
    badge: 'Backup · paid credit',
    free: false,
    url: 'https://platform.openai.com/api-keys',
    steps: [
      'Sign in to the OpenAI Platform and add credit under Billing.',
      'Create a secret key and copy it.',
      'Paste it into the OpenAI GPT row below.',
    ],
    note: 'Pay-as-you-go. GPT-5 mini keeps the cost per test low.',
  },
];

const FreeKeyGuide: React.FC = () => {
  const [open, setOpen] = useState(true);

  return (
    <div className="bg-emerald-50 border border-emerald-200 rounded-3xl sm:rounded-[2rem] p-4 sm:p-6 space-y-4">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between gap-3 text-left"
        aria-expanded={open}
      >
        <span className="flex items-center gap-3 min-w-0">
          <span className="w-9 h-9 rounded-xl bg-emerald-100 flex items-center justify-center shrink-0">
            <Gift className="w-4 h-4 text-emerald-700" />
          </span>
          <span>
            <span className="block text-sm font-black uppercase tracking-tight text-[#1F1E1D]">Add any AI key: Gemini, OpenRouter, Claude, OpenAI</span>
            <span className="block text-[13px] text-[#45433F] font-medium mt-0.5">One key is enough. Gemini and OpenRouter have free options. Keys stay on this device.</span>
          </span>
        </span>
        <ChevronDown className={`w-4 h-4 text-emerald-700 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="space-y-3">
          {KEY_PROVIDERS.map(p => (
            <div key={p.name} className="bg-white border border-[#E5E2DC] rounded-2xl p-3 sm:p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0 text-[13px] font-black uppercase tracking-tight text-[#1F1E1D]">
                  <span>{p.name}</span>
                  <span className={`px-2 py-0.5 rounded-full text-[11px] tracking-widest whitespace-nowrap ${p.free ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}`}>{p.badge}</span>
                </p>
                <button
                  type="button"
                  onClick={() => openExternal(p.url)}
                  className="shrink-0 flex items-center gap-1 text-[13px] font-bold text-indigo-700 hover:text-[#1F1E1D] whitespace-nowrap"
                >
                  Get key <ExternalLink className="w-3 h-3" />
                </button>
              </div>
              <ol className="list-decimal list-inside text-[13px] text-[#45433F] space-y-0.5">
                {p.steps.map(s => <li key={s}>{s}</li>)}
              </ol>
              <p className="text-[13px] leading-snug text-[#5C5A55]">{p.note}</p>
            </div>
          ))}
          <p className="text-[13px] text-[#5C5A55] leading-relaxed">
            Auto-switch: models are used in your failover order, top first. When one runs out of tokens or credit
            (or a key stops working), the same request moves to the next model in the list.
          </p>
        </div>
      )}
    </div>
  );
};

export default FreeKeyGuide;
