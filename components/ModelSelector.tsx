
import React, { useState, useEffect } from 'react';
import { AIConfig, AIProvider, AIKeyEntry } from '../types';
import { resetKeyStates, validateKey, getCachedGeminiModels, listGeminiModels, getCachedOpenRouterModels, listOpenRouterModels, isOpenRouterFreeModel, OPENROUTER_FREE_ROUTER, buildAutomaticChain, loadAIPriority, saveAIPriority, type GeminiModelInfo, type OpenRouterModelInfo, type KeyCheckResult } from '../services/aiService';
import FreeKeyGuide from './FreeKeyGuide';
import AIPriorityList from './AIPriorityList';
import { Cpu, Globe, Shield, Shuffle, Sparkles, Zap, ChevronRight, Eye, EyeOff, CheckCircle2, AlertCircle, ExternalLink } from 'lucide-react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

interface ModelSelectorProps {
  onSelect: (config: AIConfig, allKeys: AIKeyEntry[]) => void;
}

const PROVIDERS: { 
  id: AIProvider; 
  name: string; 
  shortName: string;
  icon: any; 
  color: string; 
  keyUrl: string;
  envVar: string;
  baseURL?: string;
  models: { id: string; name: string; desc: string }[] 
}[] = [
  {
    id: 'google',
    name: 'Google Gemini',
    shortName: 'Gemini',
    icon: Sparkles,
    color: 'text-blue-400',
    keyUrl: 'https://aistudio.google.com/app/apikey',
    envVar: 'GEMINI_API_KEY',
    models: [
      { id: 'gemini-3-flash-preview', name: 'Gemini 3 Flash', desc: 'Recommended. Fast, strong reasoning, works on the free tier.' },
      { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', desc: 'Stable model with a generous free tier.' },
      { id: 'gemini-3.1-flash-lite-preview', name: 'Gemini 3.1 Flash Lite', desc: 'Lightest and fastest, highest free-tier limits.' },
      { id: 'gemini-3.1-pro-preview', name: 'Gemini 3.1 Pro', desc: 'Most capable. Needs a paid (billing-enabled) key.' }
    ]
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    shortName: 'OpenRouter',
    icon: Shuffle,
    color: 'text-violet-400',
    keyUrl: 'https://openrouter.ai/settings/keys',
    envVar: 'OPENROUTER_API_KEY',
    models: [
      { id: 'openrouter/free', name: 'Free router (picks a free model)', desc: 'OpenRouter picks a free model for each request and only falls back to other free models.' },
      { id: 'google/gemma-4-31b-it:free', name: 'Gemma 4 31B (free)', desc: 'Free model, 262K context.' },
      { id: 'nvidia/nemotron-3-ultra-550b-a55b:free', name: 'Nemotron 3 Ultra 550B (free)', desc: 'Free model built for multi-step reasoning, 1M context.' }
    ]
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    shortName: 'Claude',
    icon: Cpu,
    color: 'text-orange-400',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    envVar: 'ANTHROPIC_API_KEY',
    models: [
      { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', desc: 'Most capable Claude for deep reasoning and tough exam questions.' },
      { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', desc: 'Fast and highly capable, lower cost per question.' },
      { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', desc: 'Fastest and cheapest Claude, great for quick practice.' }
    ]
  },
  {
    id: 'openai',
    name: 'OpenAI GPT',
    shortName: 'OpenAI',
    icon: Zap,
    color: 'text-emerald-400',
    keyUrl: 'https://platform.openai.com/api-keys',
    envVar: 'OPENAI_API_KEY',
    models: [
      { id: 'gpt-5-mini', name: 'GPT-5 mini', desc: 'Fast and affordable, good default for practice tests.' },
      { id: 'gpt-5', name: 'GPT-5', desc: 'Flagship reasoning model.' },
      { id: 'gpt-4.1-mini', name: 'GPT-4.1 mini', desc: 'Low-latency, no reasoning overhead.' }
    ]
  }
];

const getEnvKey = (provider: AIProvider): string | undefined => {
  try {
    // Static access for Vite replacement
    if (provider === 'google') {
      const gKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_MAPS_PLATFORM_KEY || process.env.API_KEY;
      if (gKey) return gKey;
    }
    if (provider === 'openai') return process.env.OPENAI_API_KEY;
    if (provider === 'anthropic') return process.env.ANTHROPIC_API_KEY;
    if (provider === 'openrouter') return process.env.OPENROUTER_API_KEY;
    if (provider === 'mistral') return process.env.MISTRAL_API_KEY;
    if (provider === 'deepseek') return process.env.DEEPSEEK_API_KEY;
    if (provider === 'meta') return process.env.GROQ_API_KEY || process.env.META_API_KEY;
  } catch (e) {}

  try {
    // Dynamic fallback if process is polyfilled
    const proc = (window as any).process;
    if (proc?.env && typeof proc.env === 'object') {
      const envVars: Record<AIProvider, string | undefined> = {
        google: proc.env.GEMINI_API_KEY || proc.env.GOOGLE_MAPS_PLATFORM_KEY || proc.env.API_KEY,
        openai: proc.env.OPENAI_API_KEY,
        anthropic: proc.env.ANTHROPIC_API_KEY,
        openrouter: proc.env.OPENROUTER_API_KEY,
        mistral: proc.env.MISTRAL_API_KEY,
        deepseek: proc.env.DEEPSEEK_API_KEY,
        meta: proc.env.GROQ_API_KEY || proc.env.META_API_KEY
      };
      return envVars[provider];
    }
  } catch (e) {}

  return undefined;
};

const ModelSelector: React.FC<ModelSelectorProps> = ({ onSelect }) => {
  const [selectedProvider, setSelectedProvider] = useState<AIProvider>('google');
  // Default to the first listed model (Gemini 3 Flash: works on the free tier).
  const [selectedModelId, setSelectedModelId] = useState<string>(PROVIDERS[0].models[0].id);
  const [keys, setKeys] = useState<Record<AIProvider, string>>({
    google: '',
    openai: '',
    anthropic: '',
    openrouter: '',
    meta: '',
    mistral: '',
    deepseek: ''
  });
  const [showKeys, setShowKeys] = useState<Record<string, boolean>>({});
  const [isValidating, setIsValidating] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [hasSavedConfig, setHasSavedConfig] = useState(false);
  const [testingKeys, setTestingKeys] = useState<Partial<Record<AIProvider, boolean>>>({});
  const [testResults, setTestResults] = useState<Record<string, KeyCheckResult>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  // Gemini models this key can use, fetched live from Google (newest first).
  const [liveGemini, setLiveGemini] = useState<GeminiModelInfo[]>(() => getCachedGeminiModels());
  // OpenRouter's public model catalogue (free models first).
  const [liveOpenRouter, setLiveOpenRouter] = useState<OpenRouterModelInfo[]>(() => getCachedOpenRouterModels());
  // Until the student picks a model themselves, Gemini follows the newest one that works.
  const [modelTouched, setModelTouched] = useState<boolean>(() => {
    try { return localStorage.getItem('edu_quest_model_user_chosen') === 'true'; } catch { return false; }
  });

  const modelsFor = (id: AIProvider) => {
    if (id === 'openrouter' && liveOpenRouter.length) {
      // Free models only: paid OpenRouter models are never offered.
      const free = liveOpenRouter.filter(m => isOpenRouterFreeModel(m.id)).slice(0, 60);
      const list = free.some(m => m.id === OPENROUTER_FREE_ROUTER) ? free : [{ id: OPENROUTER_FREE_ROUTER, name: 'Free router', free: true }, ...free];
      return list.map(m => ({
        id: m.id,
        name: m.id === OPENROUTER_FREE_ROUTER ? 'Free router (picks a free model)' : `${m.name.replace(/\s*\(free\)\s*$/i, '')} (free)`,
        desc: m.id,
      }));
    }
    if (id === 'google' && liveGemini.length) {
      return liveGemini.map(m => ({ id: m.id, name: m.displayName === m.id ? m.id : `${m.displayName} (${m.id})`, desc: m.description || '' }));
    }
    return PROVIDERS.find(p => p.id === id)?.models || [];
  };

  const applyGeminiResult = (result: KeyCheckResult) => {
    if (result.models?.length) setLiveGemini(result.models);
    if (selectedProvider === 'google' && !modelTouched) {
      const next = result.probedModel || result.models?.[0]?.id;
      if (next) setSelectedModelId(next);
    }
  };
  const [ignoreSystemKeys, setIgnoreSystemKeys] = useState(false);
  // The student's failover order; empty = automatic order.
  const [priority, setPriority] = useState<AIConfig[]>(() => loadAIPriority() || []);
  const orderList: AIConfig[] = priority.length
    ? priority
    : buildAutomaticChain({ provider: selectedProvider, model: selectedModelId });

  const markModelChosen = () => {
    setModelTouched(true);
    try { localStorage.setItem('edu_quest_model_user_chosen', 'true'); } catch { /* ignore */ }
  };

  /** A new order from the list: its top model becomes the primary model. */
  const applyOrder = (list: AIConfig[]) => {
    const clean = list.map(c => ({ provider: c.provider, model: c.model }));
    if (!clean.length) return;
    setPriority(clean);
    setSelectedProvider(clean[0].provider);
    setSelectedModelId(clean[0].model);
    if (clean[0].provider === 'google') markModelChosen();
  };

  /** A primary picked above moves to the top of the student's own order. */
  const promote = (provider: AIProvider, model: string) => {
    if (!priority.length) return;
    setPriority(prev => [{ provider, model }, ...prev.filter(c => !(c.provider === provider && c.model === model))]);
  };

  const modelLabel = (provider: AIProvider, model: string): string => {
    if (provider === 'openrouter' && model === OPENROUTER_FREE_ROUTER) return 'Free router';
    if (provider === 'google') {
      const live = liveGemini.find(m => m.id === model);
      if (live && live.displayName && live.displayName !== live.id) return live.displayName;
    }
    if (provider === 'openrouter') {
      const live = liveOpenRouter.find(m => m.id === model);
      if (live) return `${live.name.replace(/\s*\(free\)\s*$/i, '')} (free)`;
    }
    return PROVIDERS.find(p => p.id === provider)?.models.find(m => m.id === model)?.name || model;
  };

  useEffect(() => {
    const savedConfig = localStorage.getItem('edu_quest_ai_config');
    const savedKeys = localStorage.getItem('edu_quest_all_keys');
    const savedIgnore = localStorage.getItem('edu_quest_ignore_system_keys');
    
    if (savedIgnore) {
      setIgnoreSystemKeys(savedIgnore === 'true');
    }

    const initialKeys = { ...keys };

    if (savedKeys) {
      try {
        const parsedKeys = JSON.parse(savedKeys);
        for (const [id, k] of Object.entries(parsedKeys)) {
          if (typeof k === 'string') (initialKeys as any)[id] = k.trim();
        }
      } catch (e) {
        console.error("Failed to parse saved keys", e);
      }
    }

    // Pre-fill from environment if still empty
    PROVIDERS.forEach(p => {
      if (!initialKeys[p.id]) {
        const envKey = getEnvKey(p.id);
        if (envKey) {
          initialKeys[p.id] = envKey;
        }
      }
    });

    setKeys(initialKeys);

    listOpenRouterModels().then(models => { if (models.length) setLiveOpenRouter(models); });

    if (initialKeys.google) {
      listGeminiModels(initialKeys.google).then(({ models }) => {
        if (!models?.length) return;
        setLiveGemini(models);
      });
    }

    if (savedConfig) {
      try {
        const config: AIConfig = JSON.parse(savedConfig);
        const provider = PROVIDERS.find(p => p.id === config.provider);
        if (provider) {
          setSelectedProvider(provider.id);
          const known = provider.id === 'google' ? [...getCachedGeminiModels().map(m => m.id), ...provider.models.map(m => m.id)]
            : provider.id === 'openrouter' ? [...getCachedOpenRouterModels().map(m => m.id), ...provider.models.map(m => m.id)]
            : provider.models.map(m => m.id);
          const savedModel = provider.id === 'openrouter' && !isOpenRouterFreeModel(config.model) ? OPENROUTER_FREE_ROUTER : config.model;
          setSelectedModelId(known.includes(savedModel) ? savedModel : (provider.id === 'google' && getCachedGeminiModels()[0]?.id) || provider.models[0].id);
          setHasSavedConfig(true);
        }
      } catch (e) {
        console.error("Failed to parse saved AI config", e);
      }
    }
  }, []);

  const toggleShowKey = (id: string) => {
    setShowKeys(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const handleKeyChange = (provider: AIProvider, value: string) => {
    // Keys never contain whitespace: strip accidental spaces/newlines from paste.
    const clean = value.replace(/\s+/g, '');
    if (clean === keys[provider]) return;
    setKeys(prev => ({ ...prev, [provider]: clean }));
    // Clear test result when key changes
    if (testResults[provider]) {
      const newResults = { ...testResults };
      delete newResults[provider];
      setTestResults(newResults);
    }
  };

  const handleTestKey = async (provider: AIProvider) => {
    const key = (keys[provider] || getEnvKey(provider) || '').trim();
    if (!key) return;

    setTestingKeys(prev => ({ ...prev, [provider]: true }));
    try {
      const model = provider === 'google' && selectedProvider === 'google' && modelTouched ? selectedModelId : undefined;
      const result = await validateKey(provider, key, model);
      setTestResults(prev => ({ ...prev, [provider]: result }));
      if (provider === 'google') applyGeminiResult(result);
    } finally {
      setTestingKeys(prev => ({ ...prev, [provider]: false }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    const trimmedKeys = Object.fromEntries(
      Object.entries(keys).map(([id, k]) => [id, (k || '').trim()])
    ) as Record<AIProvider, string>;
    setKeys(trimmedKeys);

    // Backup keys are optional: only the keys the student typed are checked.
    const entered = PROVIDERS.filter(p => trimmedKeys[p.id]);
    const systemOnly = ignoreSystemKeys ? [] : PROVIDERS.filter(p => !trimmedKeys[p.id] && getEnvKey(p.id));
    if (entered.length === 0 && systemOnly.length === 0) {
      setSubmitError('Add at least one API key. A free Google Gemini key is enough.');
      return;
    }

    setIsValidating(true);
    const geminiModel = selectedProvider === 'google' && modelTouched ? selectedModelId : undefined;
    const checks = await Promise.all(entered.map(async p =>
      [p.id, await validateKey(p.id, trimmedKeys[p.id], p.id === 'google' ? geminiModel : undefined)] as const));
    setTestResults(prev => ({ ...prev, ...Object.fromEntries(checks) }));
    const geminiCheck = checks.find(([id]) => id === 'google')?.[1];
    if (geminiCheck) applyGeminiResult(geminiCheck);

    // A key the provider refused is left out. Keys that hit a quota are kept
    // (they may recover), but at least one key has to work right now, unless
    // the check couldn't reach the provider at all (offline).
    const rejected = new Set(checks.filter(([, r]) => !r.valid && r.kind === 'auth').map(([id]) => id));
    const usable = [...entered.filter(p => !rejected.has(p.id)), ...systemOnly];
    const anyWorks = systemOnly.length > 0 || checks.some(([, r]) => r.valid || r.kind === 'network');
    if (usable.length === 0 || !anyWorks) {
      setIsValidating(false);
      setSubmitError('None of your keys can be used right now. The reason from each provider is shown under its key.');
      return;
    }

    const allKeys: AIKeyEntry[] = usable.map(p => ({
      provider: p.id,
      key: trimmedKeys[p.id] || getEnvKey(p.id) || '',
      status: 'active' as const,
      usageCount: 0
    }));

    // Without a model picked by hand, Gemini uses the model that just answered.
    const model = selectedProvider === 'google' && !modelTouched && geminiCheck?.valid && geminiCheck.probedModel
      ? geminiCheck.probedModel
      : selectedModelId;
    const config: AIConfig = {
      provider: selectedProvider,
      model,
      apiKey: trimmedKeys[selectedProvider] || getEnvKey(selectedProvider) || undefined,
      baseURL: PROVIDERS.find(p => p.id === selectedProvider)?.baseURL
    };

    // Give previously exhausted/invalid keys a fresh start.
    resetKeyStates();

    if (config.provider === 'openrouter' && !isOpenRouterFreeModel(config.model)) config.model = OPENROUTER_FREE_ROUTER;
    // The student's own order starts with the primary model; automatic otherwise.
    saveAIPriority(priority.length
      ? [{ provider: config.provider, model: config.model }, ...priority.filter(c => !(c.provider === config.provider && c.model === config.model))]
      : null);
    localStorage.setItem('edu_quest_ai_config', JSON.stringify(config));
    localStorage.setItem('edu_quest_all_keys', JSON.stringify(trimmedKeys));
    localStorage.setItem('edu_quest_ignore_system_keys', ignoreSystemKeys.toString());

    setIsValidating(false);
    onSelect(config, allKeys);
  };

  const currentProvider = PROVIDERS.find(p => p.id === selectedProvider);
  const currentModel = currentProvider?.models.find(m => m.id === selectedModelId);

  return (
    <div className="min-h-screen bg-[#050505] text-white flex items-start lg:items-center justify-center -mx-4 -my-3 sm:m-0 px-3 py-5 sm:p-6 rounded-none sm:rounded-3xl font-sans">
      <div className="max-w-6xl w-full min-w-0 grid grid-cols-1 lg:grid-cols-5 gap-6 lg:gap-12 items-start">
        
        {/* Left Side: Model Selection */}
        <div className="lg:col-span-2 min-w-0 space-y-6 lg:space-y-8 lg:sticky lg:top-6">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 text-xs font-bold uppercase tracking-widest">
              <Globe className="w-3 h-3" />
              Intelligence Hub
            </div>
            <h1 className="text-4xl sm:text-5xl font-black tracking-tighter leading-[0.9] uppercase">
              Configure <span className="text-indigo-500">AI Core</span>
            </h1>
            <p className="text-gray-400 text-base sm:text-lg font-medium leading-relaxed">
              Add keys for Gemini, OpenRouter, Claude or OpenAI. One key is enough. When a model runs out of tokens or hits a limit, the app switches to the next model or provider.
            </p>
          </div>

          <FreeKeyGuide />

          <div className="bg-white/5 border border-white/10 rounded-3xl sm:rounded-[2rem] p-5 sm:p-8 space-y-6 backdrop-blur-xl">
            <div className="space-y-4">
              <label className="text-[10px] font-black uppercase tracking-[0.2em] text-gray-500 flex items-center gap-2">
                <Zap className="w-3 h-3" />
                Primary Provider
              </label>
              <div className="grid grid-cols-2 gap-3">
                {PROVIDERS.map(p => (
                  <button
                    key={p.id}
                    onClick={() => {
                      const model = priority.find(c => c.provider === p.id)?.model || modelsFor(p.id)[0]?.id || p.models[0].id;
                      setSelectedProvider(p.id);
                      setSelectedModelId(model);
                      promote(p.id, model);
                    }}
                    aria-label={`Select ${p.name} as primary provider`}
                    className={cn(
                      "flex items-center gap-2 sm:gap-3 px-3 sm:px-4 py-3 rounded-xl border transition-all text-left relative group min-w-0",
                      selectedProvider === p.id 
                        ? "bg-indigo-500/10 border-indigo-500 text-white" 
                        : "bg-white/5 border-white/10 text-gray-500 hover:border-white/20"
                    )}
                  >
                    <p.icon className={cn("w-4 h-4", selectedProvider === p.id ? p.color : "text-gray-600")} />
                    <span className="text-xs font-bold">{p.name}</span>
                    { (keys[p.id] || getEnvKey(p.id)) && (
                      <div className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-green-500 rounded-full border-2 border-[#050505] shadow-lg shadow-green-500/20" />
                    )}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-4">
              <label className="text-[10px] font-black uppercase tracking-[0.2em] text-gray-500 flex items-center gap-2">
                <Cpu className="w-3 h-3" />
                Capabilities & Tools
              </label>
              <div className="grid grid-cols-2 gap-3">
                <div className={cn(
                  "p-4 rounded-2xl border flex items-center gap-3 transition-all",
                  selectedProvider === 'google' ? "bg-indigo-500/10 border-indigo-500/20" : "bg-white/5 border-white/10 opacity-50"
                )}>
                  <div className="w-8 h-8 rounded-xl bg-blue-500/20 flex items-center justify-center">
                    <Globe className="w-4 h-4 text-blue-400" />
                  </div>
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-widest text-white">Search</p>
                    <p className="text-[8px] font-bold text-gray-500">Web Research</p>
                  </div>
                </div>
                <div className={cn(
                  "p-4 rounded-2xl border flex items-center gap-3 transition-all",
                  selectedProvider === 'google' ? "bg-indigo-500/10 border-indigo-500/20" : "bg-white/5 border-white/10 opacity-50"
                )}>
                  <div className="w-8 h-8 rounded-xl bg-purple-500/20 flex items-center justify-center">
                    <Sparkles className="w-4 h-4 text-purple-400" />
                  </div>
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-widest text-white">Image Gen</p>
                    <p className="text-[8px] font-bold text-gray-500">Visuals</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-4">
              <label className="text-[10px] font-black uppercase tracking-[0.2em] text-gray-500 flex items-center gap-2">
                <Cpu className="w-3 h-3" />
                Default Architecture
              </label>
              <div className="relative">
                <select
                  aria-label="Primary model"
                  value={selectedModelId}
                  onChange={(e) => {
                    setSelectedModelId(e.target.value);
                    markModelChosen();
                    promote(selectedProvider, e.target.value);
                  }}
                  className="w-full bg-white/5 border border-white/10 rounded-2xl px-4 sm:px-6 py-3.5 sm:py-4 text-sm font-bold appearance-none focus:outline-none focus:border-indigo-500 transition-colors cursor-pointer"
                >
                  {!modelsFor(selectedProvider).some(m => m.id === selectedModelId) && (
                    <option value={selectedModelId} className="bg-[#1a1a1a] text-white">{selectedModelId}</option>
                  )}
                  {modelsFor(selectedProvider).map((m, i) => (
                    <option key={m.id} value={m.id} className="bg-[#1a1a1a] text-white">
                      {m.name}{selectedProvider === 'google' && liveGemini.length && i === 0 ? ' · newest' : ''}
                    </option>
                  ))}
                </select>
                <div className="absolute right-6 top-1/2 -translate-y-1/2 pointer-events-none text-gray-500">
                  <ChevronRight className="w-4 h-4 rotate-90" />
                </div>
              </div>
              {selectedProvider === 'google' && (
                <p className="text-[11px] text-gray-500 leading-snug">
                  {liveGemini.length
                    ? `${liveGemini.length} models your key can use, loaded live from Google, newest first.${modelTouched ? '' : ' The newest model that answers your key is used.'}`
                    : 'Add and test a Gemini key to load the live list of models your key can use.'}
                </p>
              )}
              {selectedProvider === 'openrouter' && (
                <p className="text-[11px] text-gray-500 leading-snug">
                  {liveOpenRouter.length ? `${liveOpenRouter.length} free models loaded live from OpenRouter. ` : ''}
                  Only free models are listed and used, so OpenRouter never charges you. The free router picks a free model for each request; if a model hits its limit, the app tries other free models next.
                </p>
              )}
            </div>
          </div>

          <div className="bg-white/5 border border-white/10 rounded-3xl sm:rounded-[2rem] p-4 sm:p-8 backdrop-blur-xl">
            <AIPriorityList
              items={orderList}
              custom={priority.length > 0}
              providers={PROVIDERS}
              modelsFor={modelsFor}
              labelFor={modelLabel}
              keyFor={p => (keys[p] || '').trim() || (ignoreSystemKeys ? undefined : getEnvKey(p)) || undefined}
              onChange={applyOrder}
              onReset={() => setPriority([])}
            />
          </div>
        </div>

        {/* Right Side: Multi-Key Input */}
        <div className="lg:col-span-3 min-w-0 bg-white/5 border border-white/10 rounded-3xl sm:rounded-[3rem] p-4 sm:p-10 space-y-6 sm:space-y-8 backdrop-blur-xl relative overflow-hidden">
          <div className="absolute top-0 right-0 w-96 h-96 bg-indigo-500/5 rounded-full -mr-48 -mt-48 blur-3xl pointer-events-none" />
          
          <div className="relative z-10 space-y-6 sm:space-y-8">
            <div className="space-y-3">
              <div>
                <h2 className="text-xl sm:text-2xl font-black uppercase tracking-tight">API Key Management</h2>
                <p className="text-xs text-gray-500 font-medium">One key per provider. If one runs out, requests switch to the next.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[10px] font-black uppercase tracking-widest flex items-center gap-1.5 whitespace-nowrap">
                  <CheckCircle2 className="w-3 h-3" />
                  Smart Routing Enabled
                </div>
                <button
                  type="button"
                  onClick={() => setIgnoreSystemKeys(!ignoreSystemKeys)}
                  className={cn(
                    "px-3 py-1.5 rounded-full border text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-1.5 whitespace-nowrap",
                    ignoreSystemKeys 
                      ? "bg-amber-500/10 border-amber-500/50 text-amber-500" 
                      : "bg-white/5 border-white/10 text-gray-400 hover:border-white/20"
                  )}
                >
                  <Shield className="w-3 h-3" />
                  {ignoreSystemKeys ? "Ignoring System Keys" : "Use System Fallback"}
                </button>
              </div>
            </div>

            <div className="space-y-3">
              {PROVIDERS.map(p => {
                const envKey = getEnvKey(p.id);
                const hasEnv = !!envKey;
                const hasKey = !!keys[p.id] || hasEnv;
                const result = testResults[p.id];
                const inputId = `api-key-${p.id}`;

                return (
                  <div key={p.id} className="bg-white/5 border border-white/10 rounded-2xl p-3 sm:p-4 space-y-3 hover:bg-white/[0.07] transition-colors">
                    {/* Row 1: provider + actions */}
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor={inputId} className="flex items-center gap-2 sm:gap-3 min-w-0">
                        <span className={cn("p-2 rounded-lg bg-white/5 shrink-0", p.color)}>
                          <p.icon className="w-4 h-4" />
                        </span>
                        <span className="text-[13px] sm:text-sm font-black uppercase tracking-tighter sm:tracking-tight truncate">
                          <span className="sm:hidden">{p.shortName}</span>
                          <span className="hidden sm:inline">{p.name}</span>
                        </span>
                      </label>
                      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                        <a href={p.keyUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-[11px] font-bold text-indigo-300 hover:text-white whitespace-nowrap">
                          Get key <ExternalLink className="w-3 h-3" />
                        </a>
                        {testingKeys[p.id] ? (
                          <span className="w-7 h-7 flex items-center justify-center" aria-label="Testing key">
                            <span className="w-4 h-4 border-2 border-indigo-500/30 border-t-indigo-500 rounded-full animate-spin" />
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleTestKey(p.id)}
                            disabled={!hasKey}
                            className="flex items-center gap-1.5 px-2 sm:px-2.5 h-7 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-40 text-[10px] font-black uppercase tracking-widest text-gray-300 transition-all"
                            title="Test API key"
                          >
                            <span className={cn(
                              "w-2 h-2 rounded-full",
                              result ? (result.valid ? "bg-green-500" : "bg-red-500") : hasKey ? "bg-emerald-500/60" : "bg-gray-600"
                            )} />
                            Test
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Row 2: full-width key input */}
                    <div className="relative">
                      <input
                        id={inputId}
                        type={showKeys[p.id] ? "text" : "password"}
                        value={keys[p.id]}
                        onChange={(e) => handleKeyChange(p.id, e.target.value)}
                        placeholder={hasEnv ? "Using system secret key" : `Paste your ${p.name} key`}
                        autoComplete="off"
                        autoCapitalize="off"
                        autoCorrect="off"
                        spellCheck={false}
                        className={cn(
                          "w-full bg-black/30 border border-white/10 rounded-xl pl-4 pr-11 py-3 text-xs font-mono focus:outline-none focus:border-indigo-500/60 transition-all text-ellipsis",
                          hasEnv && !keys[p.id] && "text-emerald-400/70 italic"
                        )}
                      />
                      <button
                        type="button"
                        onClick={() => toggleShowKey(p.id)}
                        aria-label={showKeys[p.id] ? "Hide API Key" : "Show API Key"}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-gray-500 hover:text-white transition-colors"
                      >
                        {showKeys[p.id] ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>

                    {/* Row 3: reserved two-line status, so results don't shift the layout.
                        Long provider replies open on demand. */}
                    {(() => {
                      const text = testingKeys[p.id]
                        ? 'Checking key…'
                        : result
                          ? (result.valid ? (result.note || 'Key works.') : (result.error || 'Key check failed.'))
                          : hasEnv && !keys[p.id] ? 'System key available.' : hasKey ? 'Tap Test to check this key.' : 'No key added.';
                      const long = text.length > 90;
                      const open = !!expanded[p.id];
                      return (
                        <div className="min-h-8 px-1">
                          <p
                            aria-live="polite"
                            className={cn(
                              "text-[11px] leading-4 font-semibold break-words",
                              !open && "line-clamp-2",
                              !result && "text-gray-500",
                              result?.valid && "text-green-400",
                              result && !result.valid && "text-red-400"
                            )}
                          >
                            {text}
                          </p>
                          {long && !testingKeys[p.id] && (
                            <button
                              type="button"
                              onClick={() => setExpanded(prev => ({ ...prev, [p.id]: !open }))}
                              className="mt-0.5 text-[10px] font-black uppercase tracking-widest text-gray-400 hover:text-white"
                            >
                              {open ? 'Less' : 'Full reply'}
                            </button>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                );
              })}
            </div>

            <div className="p-4 sm:p-6 rounded-3xl bg-indigo-500/10 border border-indigo-500/20 flex items-start gap-3 sm:gap-4">
              <AlertCircle className="w-5 h-5 text-indigo-400 shrink-0 mt-0.5" />
              <div className="space-y-2 min-w-0">
                <h4 className="text-xs font-black uppercase tracking-widest text-indigo-400">Privacy &amp; auto-switching</h4>
                <p className="text-[12px] text-gray-400 leading-relaxed">
                  Keys are stored <span className="text-white font-bold">only on this device</span> and are sent only to the provider they belong to.
                </p>
                <p className="text-[12px] text-gray-400 leading-relaxed">
                  Models are used in your failover order, top first. If one runs out of tokens or credit, or a key stops working, the same request moves to the next model in the list.
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-3">
              <button
                onClick={handleSubmit}
                disabled={isValidating}
                className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-black uppercase tracking-wider text-xs sm:text-sm whitespace-nowrap py-3.5 sm:py-4 px-4 rounded-2xl transition-all shadow-2xl hover:-translate-y-0.5 flex items-center justify-center gap-2 group"
              >
                {isValidating ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Validating Keys...
                  </>
                ) : (
                  <>
                    <span>{hasSavedConfig ? 'Update Intelligence Core' : 'Initialize Intelligence Core'}</span>
                    <ChevronRight className="w-4 h-4 shrink-0 group-hover:translate-x-1 transition-transform" />
                  </>
                )}
              </button>

              {hasSavedConfig && !isValidating && (
                <button 
                  onClick={() => {
                    const savedConfig = localStorage.getItem('edu_quest_ai_config');
                    const savedKeys = localStorage.getItem('edu_quest_all_keys');
                    if (savedConfig && savedKeys) {
                      const config = JSON.parse(savedConfig);
                      const keysObj = JSON.parse(savedKeys);
                      const allKeys: AIKeyEntry[] = PROVIDERS.map(p => ({
                        provider: p.id,
                        key: (typeof keysObj[p.id] === 'string' ? keysObj[p.id].trim() : '') || getEnvKey(p.id) || '',
                        status: 'active' as const,
                        usageCount: 0
                      })).filter(k => k.key);
                      resetKeyStates();
                      onSelect(config, allKeys);
                    }
                  }}
                  className="w-full bg-white/5 border border-white/10 text-white py-3 rounded-2xl font-black text-[11px] uppercase tracking-widest whitespace-nowrap hover:bg-white/10 transition-all flex items-center justify-center gap-2"
                >
                  <Sparkles className="w-4 h-4 text-amber-400" />
                  Resume Previous Session
                </button>
              )}

              {submitError && (
                <p role="alert" className="text-[12px] leading-snug font-semibold text-red-400 px-1">{submitError}</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ModelSelector;
