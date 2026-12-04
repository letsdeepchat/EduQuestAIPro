import { Cpu, Shuffle, Sparkles, Zap } from 'lucide-react';
import type { AIProvider } from '../../types';

export interface ProviderInfo {
  id: AIProvider;
  name: string;
  shortName: string;
  icon: typeof Cpu;
  color: string;
  /** Place in the failover order and whether it costs money. */
  badge: string;
  free: boolean;
  keyUrl: string;
  steps: string[];
  note: string;
  models: { id: string; name: string }[];
}

/** AI Core providers in failover order: free OpenRouter, free Gemini, then the paid backups. */
export const PROVIDERS: ProviderInfo[] = [
  {
    id: 'openrouter', name: 'OpenRouter', shortName: 'OpenRouter', icon: Shuffle, color: 'text-violet-600',
    badge: 'Free · 1st', free: true, keyUrl: 'https://openrouter.ai/settings/keys',
    steps: ['Sign in to OpenRouter and open Keys.', 'Create an API key and copy it.', 'Paste it below and tap Test.'],
    note: 'Free models only, NVIDIA Nemotron first. 20 requests a minute and 50 a day (1,000 a day after a one-time $10 credit purchase). Never charged.',
    models: [
      { id: 'nvidia/nemotron-3.5-super-vl:free', name: 'Nemotron 3.5 Super (free)' },
      { id: 'nvidia/nemotron-3-ultra-550b-a55b:free', name: 'Nemotron 3 Ultra (free)' },
      { id: 'nvidia/nemotron-3.5-lightning:free', name: 'Nemotron 3.5 Lightning (free)' },
      { id: 'openrouter/free', name: 'Free router (any free model)' },
    ],
  },
  {
    id: 'google', name: 'Google Gemini', shortName: 'Gemini', icon: Sparkles, color: 'text-blue-600',
    badge: 'Free · 2nd', free: true, keyUrl: 'https://aistudio.google.com/app/apikey',
    steps: ['Open Google AI Studio and sign in.', 'Tap "Create API key" and copy it.', 'Paste it below and tap Test.'],
    note: 'Free tier, no card needed. Takes over when OpenRouter\'s free models are busy, adds web-researched syllabus details and the natural interviewer voice.',
    models: [
      { id: 'gemini-3-flash-preview', name: 'Gemini 3 Flash' },
      { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash' },
      { id: 'gemini-3.1-flash-lite-preview', name: 'Gemini 3.1 Flash Lite' },
      { id: 'gemini-3.1-pro-preview', name: 'Gemini 3.1 Pro (paid key)' },
    ],
  },
  {
    id: 'openai', name: 'OpenAI', shortName: 'OpenAI', icon: Zap, color: 'text-emerald-700',
    badge: 'Paid backup · 3rd', free: false, keyUrl: 'https://platform.openai.com/api-keys',
    steps: ['Sign in to the OpenAI Platform and add credit under Billing.', 'Create a secret key and copy it.', 'Paste it below and tap Test.'],
    note: 'Pay-as-you-go. Used only when both free providers fail.',
    models: [
      { id: 'gpt-5-mini', name: 'GPT-5 mini' },
      { id: 'gpt-5', name: 'GPT-5' },
      { id: 'gpt-4.1-mini', name: 'GPT-4.1 mini' },
    ],
  },
  {
    id: 'anthropic', name: 'Anthropic Claude', shortName: 'Claude', icon: Cpu, color: 'text-orange-600',
    badge: 'Paid backup · 4th', free: false, keyUrl: 'https://console.anthropic.com/settings/keys',
    steps: ['Sign in to the Claude Console and add credit under Billing.', 'Create an API key and copy it.', 'Paste it below and tap Test.'],
    note: 'Pay-as-you-go. The last backup.',
    models: [
      { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5' },
      { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5' },
      { id: 'claude-opus-5-5', name: 'Claude Opus 5.5' },
    ],
  },
];

export const providerInfo = (id: AIProvider) => PROVIDERS.find(p => p.id === id);

/** Key shown as dots; the eye toggle reveals it. */
export const MASK = '••••••••';
