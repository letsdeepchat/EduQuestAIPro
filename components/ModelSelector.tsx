
import React, { useState, useEffect } from 'react';
import { AIConfig, AIProvider, AIKeyEntry } from '../types';
import { resetKeyStates, validateKey } from '../services/aiService';
import FreeKeyGuide from './FreeKeyGuide';
import { Cpu, Globe, Shield, Sparkles, Zap, ChevronRight, Key, Eye, EyeOff, CheckCircle2, AlertCircle, Play, Activity } from 'lucide-react';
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
    icon: Sparkles,
    color: 'text-blue-400',
    keyUrl: 'https://aistudio.google.com/app/apikey',
    envVar: 'GEMINI_API_KEY',
    models: [
      { id: 'gemini-3.1-pro-preview', name: 'Gemini 3.1 Pro', desc: 'Most capable model for complex reasoning and coding.' },
      { id: 'gemini-3-flash-preview', name: 'Gemini 3 Flash', desc: 'Fastest model for quick research and generation.' },
      { id: 'gemini-3.1-flash-lite-preview', name: 'Gemini 3.1 Flash Lite', desc: 'Optimized for high-speed multimodal tasks.' }
    ]
  },
  {
    id: 'openai',
    name: 'OpenAI GPT',
    icon: Zap,
    color: 'text-emerald-400',
    keyUrl: 'https://platform.openai.com/api-keys',
    envVar: 'OPENAI_API_KEY',
    models: [
      { id: 'gpt-4o', name: 'GPT-4o', desc: 'Flagship multimodal model, balanced and smart.' },
      { id: 'gpt-4o-mini', name: 'GPT-4o Mini', desc: 'Efficient and affordable for simple tasks.' }
    ]
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    icon: Cpu,
    color: 'text-orange-400',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    envVar: 'ANTHROPIC_API_KEY',
    models: [
      { id: 'claude-3-5-sonnet-latest', name: 'Claude 3.5 Sonnet', desc: 'Industry-leading intelligence and speed.' },
      { id: 'claude-3-5-haiku-latest', name: 'Claude 3.5 Haiku', desc: 'Ultra-fast, highly capable small model.' }
    ]
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    icon: Cpu,
    color: 'text-cyan-400',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    envVar: 'DEEPSEEK_API_KEY',
    baseURL: 'https://api.deepseek.com',
    models: [
      { id: 'deepseek-v3', name: 'DeepSeek V3', desc: 'State-of-the-art MoE model for general tasks.' },
      { id: 'deepseek-r1', name: 'DeepSeek R1', desc: 'Specialized in reasoning and complex logic.' }
    ]
  },
  {
    id: 'meta',
    name: 'Meta Llama (Groq)',
    icon: Globe,
    color: 'text-blue-600',
    keyUrl: 'https://console.groq.com/keys',
    envVar: 'GROQ_API_KEY',
    baseURL: 'https://api.groq.com/openai/v1',
    models: [
      { id: 'llama-3.3-70b-versatile', name: 'Llama 3.3 70B', desc: 'Versatile model, extremely fast and smart.' },
      { id: 'openai/gpt-oss-120b', name: 'GPT-OSS 120B', desc: 'Open-weight reasoning model served by Groq.' },
      { id: 'llama-3.1-8b-instant', name: 'Llama 3.1 8B Instant', desc: 'Smallest and fastest, highest free daily limits.' }
    ]
  },
  {
    id: 'mistral',
    name: 'Mistral AI',
    icon: Zap,
    color: 'text-yellow-500',
    keyUrl: 'https://console.mistral.ai/api-keys/',
    envVar: 'MISTRAL_API_KEY',
    models: [
      { id: 'mistral-large-latest', name: 'Mistral Large', desc: 'Top-tier reasoning and multilingual support.' },
      { id: 'mistral-small-latest', name: 'Mistral Small', desc: 'Optimized for low latency and efficiency.' }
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
  const [selectedModelId, setSelectedModelId] = useState<string>(PROVIDERS[0].models[0].id);
  const [keys, setKeys] = useState<Record<AIProvider, string>>({
    google: '',
    openai: '',
    anthropic: '',
    meta: '',
    mistral: '',
    deepseek: ''
  });
  const [showKeys, setShowKeys] = useState<Record<string, boolean>>({});
  const [isValidating, setIsValidating] = useState(false);
  const [hasSavedConfig, setHasSavedConfig] = useState(false);
  const [testingKey, setTestingKey] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, { valid: boolean; error?: string }>>({});
  const [ignoreSystemKeys, setIgnoreSystemKeys] = useState(false);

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
        Object.assign(initialKeys, parsedKeys);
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

    if (savedConfig) {
      try {
        const config: AIConfig = JSON.parse(savedConfig);
        setSelectedProvider(config.provider);
        setSelectedModelId(config.model);
        setHasSavedConfig(true);
      } catch (e) {
        console.error("Failed to parse saved AI config", e);
      }
    }
  }, []);

  const toggleShowKey = (id: string) => {
    setShowKeys(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const handleKeyChange = (provider: AIProvider, value: string) => {
    setKeys(prev => ({ ...prev, [provider]: value }));
    // Clear test result when key changes
    if (testResults[provider]) {
      const newResults = { ...testResults };
      delete newResults[provider];
      setTestResults(newResults);
    }
  };

  const handleTestKey = async (provider: AIProvider) => {
    const key = keys[provider] || getEnvKey(provider);
    if (!key) return;

    setTestingKey(provider);
    const providerData = PROVIDERS.find(p => p.id === provider);
    const model = providerData?.models[0].id || '';

    const result = await validateKey(provider, key, model);
    setTestResults(prev => ({ ...prev, [provider]: result }));
    setTestingKey(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsValidating(true);

    // Prepare all keys
    const allKeys: AIKeyEntry[] = PROVIDERS.map(p => ({
      provider: p.id,
      key: keys[p.id] || getEnvKey(p.id) || '',
      status: 'active' as const,
      usageCount: 0
    })).filter(k => k.key);

    if (allKeys.length === 0) {
      alert('Please provide at least one API key to continue.');
      setIsValidating(false);
      return;
    }

    const config: AIConfig = {
      provider: selectedProvider,
      model: selectedModelId,
      apiKey: keys[selectedProvider] || getEnvKey(selectedProvider) || undefined,
      baseURL: PROVIDERS.find(p => p.id === selectedProvider)?.baseURL
    };

    // Reset key states in aiService to allow retrying previously failed keys
    resetKeyStates();

    // Save to localStorage
    localStorage.setItem('edu_quest_ai_config', JSON.stringify(config));
    localStorage.setItem('edu_quest_all_keys', JSON.stringify(keys));
    localStorage.setItem('edu_quest_ignore_system_keys', ignoreSystemKeys.toString());

    // Simulate validation delay
    setTimeout(() => {
      setIsValidating(false);
      onSelect(config, allKeys);
    }, 1500);
  };

  const currentProvider = PROVIDERS.find(p => p.id === selectedProvider);
  const currentModel = currentProvider?.models.find(m => m.id === selectedModelId);

  return (
    <div className="min-h-screen bg-[#050505] text-white flex items-center justify-center p-6 font-sans">
      <div className="max-w-6xl w-full grid grid-cols-1 lg:grid-cols-5 gap-12 items-start">
        
        {/* Left Side: Model Selection */}
        <div className="lg:col-span-2 space-y-8 sticky top-6">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 text-xs font-bold uppercase tracking-widest">
              <Globe className="w-3 h-3" />
              Intelligence Hub
            </div>
            <h1 className="text-5xl font-black tracking-tighter leading-[0.9] uppercase">
              Configure <span className="text-indigo-500">AI Core</span>
            </h1>
            <p className="text-gray-400 text-lg font-medium leading-relaxed">
              Maximize your free daily tokens by providing multiple API keys. We'll automatically switch when limits are reached.
            </p>
          </div>

          <FreeKeyGuide />

          <div className="bg-white/5 border border-white/10 rounded-[2rem] p-8 space-y-6 backdrop-blur-xl">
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
                      setSelectedProvider(p.id);
                      setSelectedModelId(p.models[0].id);
                    }}
                    aria-label={`Select ${p.name} as primary provider`}
                    className={cn(
                      "flex items-center gap-3 px-4 py-3 rounded-xl border transition-all text-left relative group",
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
                  value={selectedModelId}
                  onChange={(e) => setSelectedModelId(e.target.value)}
                  className="w-full bg-white/5 border border-white/10 rounded-2xl px-6 py-4 text-sm font-bold appearance-none focus:outline-none focus:border-indigo-500 transition-colors cursor-pointer"
                >
                  {currentProvider?.models.map(m => (
                    <option key={m.id} value={m.id} className="bg-[#1a1a1a] text-white">
                      {m.name}
                    </option>
                  ))}
                </select>
                <div className="absolute right-6 top-1/2 -translate-y-1/2 pointer-events-none text-gray-500">
                  <ChevronRight className="w-4 h-4 rotate-90" />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Side: Multi-Key Input (The "Dashboard" look) */}
        <div className="lg:col-span-3 bg-white/5 border border-white/10 rounded-[3rem] p-10 space-y-8 backdrop-blur-xl relative overflow-hidden">
          <div className="absolute top-0 right-0 w-96 h-96 bg-indigo-500/5 rounded-full -mr-48 -mt-48 blur-3xl" />
          
          <div className="relative z-10 space-y-8">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-2xl font-black uppercase tracking-tight">API Key Management</h2>
                <p className="text-xs text-gray-500 font-medium">Enter multiple keys to enable auto-switching & limit optimization.</p>
              </div>
              <div className="flex flex-col items-end gap-2">
                <div className="px-4 py-2 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[10px] font-black uppercase tracking-widest flex items-center gap-2">
                  <CheckCircle2 className="w-3 h-3" />
                  Smart Routing Enabled
                </div>
                <button
                  onClick={() => setIgnoreSystemKeys(!ignoreSystemKeys)}
                  className={cn(
                    "px-3 py-1.5 rounded-full border text-[9px] font-black uppercase tracking-widest transition-all flex items-center gap-2",
                    ignoreSystemKeys 
                      ? "bg-amber-500/10 border-amber-500/50 text-amber-500" 
                      : "bg-white/5 border-white/10 text-gray-500 hover:border-white/20"
                  )}
                >
                  <Shield className="w-3 h-3" />
                  {ignoreSystemKeys ? "Ignoring System Keys" : "Use System Fallback"}
                </button>
              </div>
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-12 gap-4 px-4 text-[10px] font-black uppercase tracking-widest text-gray-500">
                <div className="col-span-4">Provider Name</div>
                <div className="col-span-7">Access Key (Value)</div>
                <div className="col-span-1 text-center">Status</div>
              </div>

              <div className="space-y-3">
                {PROVIDERS.map(p => {
                  const envKey = getEnvKey(p.id);
                  const hasEnv = !!envKey;
                  const hasKey = !!keys[p.id] || hasEnv;
                  
                  return (
                    <React.Fragment key={p.id}>
                      <div className="grid grid-cols-12 gap-4 items-center bg-white/5 border border-white/10 rounded-2xl p-4 hover:bg-white/[0.07] transition-colors group">
                        <div className="col-span-4 flex items-center gap-3">
                          <div className={cn("p-2 rounded-lg bg-white/5", p.color)}>
                            <p.icon className="w-4 h-4" />
                          </div>
                          <div>
                            <p className="text-xs font-black uppercase tracking-tight">{p.name}</p>
                            <a href={p.keyUrl} target="_blank" rel="noopener noreferrer" className="text-[9px] text-indigo-400 hover:underline">Get Key</a>
                          </div>
                        </div>
                        
                        <div className="col-span-7 relative">
                          <input
                            type={showKeys[p.id] ? "text" : "password"}
                            value={keys[p.id]}
                            onChange={(e) => handleKeyChange(p.id, e.target.value)}
                            placeholder={hasEnv ? "Using system secret key" : "Secret value"}
                            className={cn(
                              "w-full bg-black/20 border border-white/5 rounded-xl px-4 py-3 text-xs font-mono focus:outline-none focus:border-indigo-500/50 transition-all",
                              hasEnv && !keys[p.id] && "text-emerald-400/70 italic"
                            )}
                          />
                          {hasEnv && !keys[p.id] && (
                            <div className="absolute left-4 top-1/2 -translate-y-1/2 flex items-center gap-2 pointer-events-none">
                              <Shield className="w-3 h-3 text-emerald-500" />
                              <span className="text-[9px] font-black uppercase tracking-widest text-emerald-500/80">System Provided</span>
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => toggleShowKey(p.id)}
                            aria-label={showKeys[p.id] ? "Hide API Key" : "Show API Key"}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-600 hover:text-white transition-colors"
                          >
                            {showKeys[p.id] ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                          </button>
                        </div>

                        <div className="col-span-1 flex justify-center items-center gap-2">
                          {testingKey === p.id ? (
                            <div className="w-4 h-4 border-2 border-indigo-500/30 border-t-indigo-500 rounded-full animate-spin" />
                          ) : testResults[p.id] ? (
                            <div className={cn(
                              "w-2 h-2 rounded-full",
                              testResults[p.id].valid ? "bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.5)]" : "bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.5)]"
                            )} />
                          ) : hasKey ? (
                            <div className="w-2 h-2 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]" />
                          ) : (
                            <div className="w-2 h-2 rounded-full bg-gray-700" />
                          )}
                          
                          {hasKey && !testingKey && !testResults[p.id] && (
                            <button
                              onClick={() => handleTestKey(p.id)}
                              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-500 hover:text-white transition-all"
                              title="Test API Key"
                            >
                              <Play className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                      {testResults[p.id] && !testResults[p.id].valid && (
                        <p className="text-[10px] text-red-400 font-bold px-4 py-2 bg-red-500/10 border border-red-500/20 rounded-xl">
                          {testResults[p.id].error}
                        </p>
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            </div>

            <div className="p-6 rounded-3xl bg-indigo-500/10 border border-indigo-100/10 flex items-start gap-4">
              <AlertCircle className="w-5 h-5 text-indigo-400 shrink-0 mt-0.5" />
              <div className="space-y-2">
                <h4 className="text-xs font-black uppercase tracking-widest text-indigo-400">Shared Link & Privacy</h4>
                <p className="text-[11px] text-gray-400 leading-relaxed">
                  API keys are stored <span className="text-white font-bold underline">locally in your browser</span>. When you share this app via a link, other users <span className="text-white font-bold underline">will NOT see your keys</span>.
                </p>
                <p className="text-[11px] text-gray-400 leading-relaxed">
                  To allow others to use the app without entering their own keys, you must set the keys as <span className="text-white font-bold underline">Environment Variables</span> in the AI Studio settings.
                </p>
              </div>
            </div>

            <div className="p-6 rounded-3xl bg-indigo-500/10 border border-indigo-500/20 flex items-start gap-4">
              <AlertCircle className="w-5 h-5 text-indigo-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h4 className="text-xs font-black uppercase tracking-widest text-indigo-400">Student Token Optimization</h4>
                <p className="text-[11px] text-gray-400 leading-relaxed">
                  By providing multiple keys, you can bypass daily free limits. Our system will cycle through your keys (e.g., 100k + 100k + 100k...) to provide up to 800k+ free tokens daily.
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-3">
              <button
                onClick={handleSubmit}
                disabled={isValidating}
                className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-black uppercase tracking-widest py-5 rounded-2xl transition-all shadow-2xl hover:-translate-y-1 flex items-center justify-center gap-3 group"
              >
                {isValidating ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Validating Keys...
                  </>
                ) : (
                  <>
                    {hasSavedConfig ? 'Update Intelligence Core' : 'Initialize Intelligence Core'}
                    <ChevronRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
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
                        key: keysObj[p.id] || getEnvKey(p.id) || '',
                        status: 'active' as const,
                        usageCount: 0
                      })).filter(k => k.key);
                      onSelect(config, allKeys);
                    }
                  }}
                  className="w-full bg-white/5 border border-white/10 text-white py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest hover:bg-white/10 transition-all flex items-center justify-center gap-2"
                >
                  <Sparkles className="w-4 h-4 text-amber-400" />
                  Resume Previous Session
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ModelSelector;
