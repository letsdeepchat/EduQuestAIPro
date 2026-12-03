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
    <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-3xl sm:rounded-[2rem] p-4 sm:p-6 space-y-4">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between gap-3 text-left"
        aria-expanded={open}
      >
        <span className="flex items-center gap-3 min-w-0">
          <span className="w-9 h-9 rounded-xl bg-emerald-500/20 flex items-center justify-center shrink-0">
            <Gift className="w-4 h-4 text-emerald-400" />
          </span>
          <span>
            <span className="block text-sm font-black uppercase tracking-tight text-white">Add any AI key: Gemini, OpenRouter, Claude, OpenAI</span>
            <span className="block text-[11px] text-emerald-200/80 font-medium">One key is enough. Gemini and OpenRouter have free options. Keys stay on this device.</span>
          </span>
        </span>
        <ChevronDown className={`w-4 h-4 text-emerald-300 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="space-y-3">
          {KEY_PROVIDERS.map(p => (
            <div key={p.name} className="bg-black/30 border border-white/10 rounded-2xl p-3 sm:p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0 text-xs font-black uppercase tracking-tight text-white">
                  <span>{p.name}</span>
                  <span className={`px-2 py-0.5 rounded-full text-[9px] tracking-widest whitespace-nowrap ${p.free ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'}`}>{p.badge}</span>
                </p>
                <button
                  type="button"
                  onClick={() => openExternal(p.url)}
                  className="shrink-0 flex items-center gap-1 text-[11px] font-bold text-indigo-300 hover:text-white whitespace-nowrap"
                >
                  Get key <ExternalLink className="w-3 h-3" />
                </button>
              </div>
              <ol className="list-decimal list-inside text-[11px] text-gray-300 space-y-0.5">
                {p.steps.map(s => <li key={s}>{s}</li>)}
              </ol>
              <p className="text-[10px] text-gray-500">{p.note}</p>
            </div>
          ))}
          <p className="text-[10px] text-gray-400 leading-relaxed">
            Auto-switch: the provider you pick as primary is used first. When it runs out of tokens or credit
            (or a key stops working), the app retries the same request on the next provider you added, in the
            order Gemini, OpenRouter, Claude, OpenAI. Inside Gemini and OpenRouter it first tries other free models.
          </p>
        </div>
      )}
    </div>
  );
};

export default FreeKeyGuide;
