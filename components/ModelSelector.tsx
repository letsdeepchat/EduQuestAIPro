import React, { useEffect, useMemo, useState } from 'react';
import { ChevronRight, KeyRound, ListOrdered, Shield, Sparkles } from 'lucide-react';
import { AIConfig, AIKeyEntry, AIProvider } from '../types';
import {
  DEFAULT_MODELS, FAILOVER_ORDER, OPENROUTER_FREE_ROUTER, buildAutomaticChain, getCachedGeminiModels, getCachedOpenRouterModels,
  isOpenRouterFreeModel, listGeminiModels, listOpenRouterModels, loadAIPriority, loadProviderModels, resetKeyStates, saveAIPriority,
  saveProviderModels, validateKey, type GeminiModelInfo, type KeyCheckResult, type OpenRouterModelInfo,
} from '../services/aiService';
import { openExternal } from '../lib/native';
import AIPriorityList from './AIPriorityList';
import { CollapsibleSection, KeyManagementList, ProviderSetupCard } from './aicore/AICoreCards';
import { PROVIDERS, providerInfo } from './aicore/providers';

interface ModelSelectorProps {
  /** `verified` is false when no key could be checked (provider unreachable) and the student chose to continue anyway. */
  onSelect: (config: AIConfig, allKeys: AIKeyEntry[], verified?: boolean) => void;
}

/** Set when the student continued past a key check that never reached the provider. */
import { readKeysRaw, saveKeysRaw } from '../services/storage/keyVault';
import { CORE_UNVERIFIED_KEY } from './aicore/coreKeys';
export { CORE_UNVERIFIED_KEY };

/** Keys baked in at build time (web development only; the Android app ships with none). */
const getEnvKey = (provider: AIProvider): string | undefined => {
  try {
    if (provider === 'google') return process.env.GEMINI_API_KEY || process.env.API_KEY || undefined;
    if (provider === 'openai') return process.env.OPENAI_API_KEY || undefined;
    if (provider === 'anthropic') return process.env.ANTHROPIC_API_KEY || undefined;
    if (provider === 'openrouter') return process.env.OPENROUTER_API_KEY || undefined;
  } catch { /* no process.env in this build */ }
  return undefined;
};

const SECTIONS_KEY = 'edu_quest_core_sections';
const loadSections = (): { order: boolean; keys: boolean } => {
  try { return { order: false, keys: false, ...JSON.parse(localStorage.getItem(SECTIONS_KEY) || '{}') }; } catch { return { order: false, keys: false }; }
};

const readSaved = <T,>(key: string, fallback: T): T => {
  try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback; } catch { return fallback; }
};

/**
 * AI Core: add keys and choose models. A single provider dropdown shows one
 * provider's setup at a time; the failover order and the key list are
 * collapsible so the screen stays short. Keys stay on this device.
 */
const ModelSelector: React.FC<ModelSelectorProps> = ({ onSelect }) => {
  const savedKeys = useMemo(() => {
    try { return (JSON.parse(readKeysRaw() || 'null') ?? {}) as Record<string, unknown>; } catch { return {}; }
  }, []);
  const savedConfig = useMemo(() => readSaved<AIConfig | null>('edu_quest_ai_config', null), []);
  const [keys, setKeys] = useState<Record<string, string>>(() =>
    Object.fromEntries(PROVIDERS.map(p => [p.id, typeof savedKeys[p.id] === 'string' ? String(savedKeys[p.id]).trim() : ''])));
  const envKeys = useMemo(() => Object.fromEntries(PROVIDERS.map(p => [p.id, getEnvKey(p.id)]).filter(([, k]) => k)) as Partial<Record<AIProvider, string>>, []);
  const [provider, setProvider] = useState<AIProvider>(() => savedConfig?.provider && providerInfo(savedConfig.provider) ? savedConfig.provider : FAILOVER_ORDER[0]);
  const [models, setModels] = useState<Partial<Record<AIProvider, string>>>(() => {
    const chosen = loadProviderModels();
    if (savedConfig && !chosen[savedConfig.provider]) chosen[savedConfig.provider] = savedConfig.model;
    return chosen;
  });
  const [priority, setPriority] = useState<AIConfig[]>(() => loadAIPriority() || []);
  const [results, setResults] = useState<Record<string, KeyCheckResult>>({});
  const [testing, setTesting] = useState<Partial<Record<AIProvider, boolean>>>({});
  const [liveGemini, setLiveGemini] = useState<GeminiModelInfo[]>(() => getCachedGeminiModels());
  const [liveOpenRouter, setLiveOpenRouter] = useState<OpenRouterModelInfo[]>(() => getCachedOpenRouterModels());
  const [ignoreSystemKeys, setIgnoreSystemKeys] = useState(() => readSaved<boolean>('edu_quest_ignore_system_keys', false) === true);
  const [isValidating, setIsValidating] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // The check could not reach any provider: ask before continuing with keys nobody verified.
  const [unverified, setUnverified] = useState<string | null>(null);
  const [sections, setSections] = useState(loadSections);
  const hasSavedConfig = !!savedConfig;

  useEffect(() => {
    listOpenRouterModels().then(list => { if (list.length) setLiveOpenRouter(list); });
    if (keys.google) listGeminiModels(keys.google).then(({ models: list }) => { if (list?.length) setLiveGemini(list); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const modelsFor = (id: AIProvider): { id: string; name: string }[] => {
    if (id === 'openrouter' && liveOpenRouter.length) {
      return liveOpenRouter.filter(m => isOpenRouterFreeModel(m.id)).slice(0, 40).map(m => ({
        id: m.id,
        name: m.id === OPENROUTER_FREE_ROUTER ? 'Free router (any free model)' : `${m.name.replace(/^[^:]+:\s*/, '').replace(/\s*\(free\)\s*$/i, '')} (free)`,
      }));
    }
    if (id === 'google' && liveGemini.length) return liveGemini.map(m => ({ id: m.id, name: m.displayName === m.id ? m.id : m.displayName }));
    return providerInfo(id)?.models || [];
  };
  const modelFor = (id: AIProvider) => models[id] || DEFAULT_MODELS[id];
  const labelFor = (id: AIProvider, model: string) => modelsFor(id).find(m => m.id === model)?.name || providerInfo(id)?.models.find(m => m.id === model)?.name || model;
  const keyFor = (id: AIProvider) => (keys[id] || '').trim() || (ignoreSystemKeys ? undefined : envKeys[id]) || undefined;
  const orderList = priority.length ? priority : buildAutomaticChain(null, models);

  const toggleSection = (name: 'order' | 'keys') => setSections(prev => {
    const next = { ...prev, [name]: !prev[name] };
    try { localStorage.setItem(SECTIONS_KEY, JSON.stringify(next)); } catch { /* storage blocked */ }
    return next;
  });

  const setKey = (id: AIProvider, value: string) => {
    const clean = value.replace(/\s+/g, ''); // pasted keys often carry spaces or a newline
    setKeys(prev => ({ ...prev, [id]: clean }));
    setResults(prev => { const next = { ...prev }; delete next[id]; return next; });
    setSubmitError(null);
    setUnverified(null);
  };

  const applyGemini = (r: KeyCheckResult) => {
    if (r.models?.length) setLiveGemini(r.models);
    if (r.valid && r.probedModel && !loadProviderModels().google) setModels(prev => ({ ...prev, google: r.probedModel }));
  };

  const testKey = async (id: AIProvider) => {
    const key = keyFor(id);
    if (!key) return;
    setTesting(prev => ({ ...prev, [id]: true }));
    try {
      const r = await validateKey(id, key, id === 'google' ? models.google : undefined);
      setResults(prev => ({ ...prev, [id]: r }));
      if (id === 'google') applyGemini(r);
    } finally {
      setTesting(prev => ({ ...prev, [id]: false }));
    }
  };

  const checkKey = async (id: AIProvider, key: string): Promise<KeyCheckResult> => {
    const r = await validateKey(id, key, id === 'google' ? models.google : undefined);
    if (r.valid || r.kind !== 'network') return r;
    // One quiet retry: a dropped connection or a slow first DNS lookup often clears in a moment.
    await new Promise(res => setTimeout(res, 800));
    return validateKey(id, key, id === 'google' ? models.google : undefined);
  };

  const save = async (continueUnverified = false) => {
    setSubmitError(null);
    setUnverified(null);
    const entered = PROVIDERS.filter(p => keys[p.id]);
    const systemOnly = ignoreSystemKeys ? [] : PROVIDERS.filter(p => !keys[p.id] && envKeys[p.id]);
    if (!entered.length && !systemOnly.length) {
      setSubmitError('Add at least one API key. A free OpenRouter or Gemini key is enough.');
      return;
    }
    setIsValidating(true);
    const checks = await Promise.all(entered.map(async p => [p.id, await checkKey(p.id, keys[p.id])] as const));
    setResults(prev => ({ ...prev, ...Object.fromEntries(checks) }));
    const gemini = checks.find(([id]) => id === 'google')?.[1];
    if (gemini) applyGemini(gemini);
    // A key the provider refused is left out; quota-limited keys are kept (they recover).
    const rejected = new Set(checks.filter(([, r]) => !r.valid && r.kind === 'auth').map(([id]) => id));
    const usable = [...entered.filter(p => !rejected.has(p.id)), ...systemOnly];
    const verified = systemOnly.length > 0 || checks.some(([, r]) => r.valid);
    const unreachable = checks.some(([, r]) => r.kind === 'network');
    if (!usable.length || !(verified || unreachable)) {
      setIsValidating(false);
      setSubmitError('None of your keys can be used right now. Open API key management to see each provider\'s reply.');
      if (!sections.keys) toggleSection('keys');
      return;
    }
    if (!verified && !continueUnverified) {
      // Nothing was verified, only "could not reach the provider": say so instead of going on as if all is well.
      setIsValidating(false);
      const names = checks.filter(([, r]) => r.kind === 'network').map(([id]) => providerInfo(id)?.name || id).join(', ');
      setUnverified(`Couldn't verify your key: ${names} could not be reached. You may be offline, or the provider may be blocked on this network. Check your connection and try again, or continue anyway.`);
      return;
    }
    const chosen = { ...models, ...(gemini?.valid && gemini.probedModel && !models.google ? { google: gemini.probedModel } : {}) };
    const order = (priority.length ? priority : buildAutomaticChain(null, chosen)).filter(c => usable.some(p => p.id === c.provider));
    const first = order[0] || { provider: usable[0].id, model: chosen[usable[0].id] || DEFAULT_MODELS[usable[0].id] };
    const config: AIConfig = { provider: first.provider, model: first.model };
    resetKeyStates(); // a fresh start for keys that were paused or rejected earlier
    saveProviderModels(chosen);
    saveAIPriority(priority.length ? priority : null);
    try {
      localStorage.setItem('edu_quest_ai_config', JSON.stringify(config));
      saveKeysRaw(JSON.stringify(Object.fromEntries(Object.entries(keys).filter(([, k]) => k))));
      localStorage.setItem('edu_quest_ignore_system_keys', String(ignoreSystemKeys));
      if (verified) localStorage.removeItem(CORE_UNVERIFIED_KEY); else localStorage.setItem(CORE_UNVERIFIED_KEY, 'true');
    } catch { /* storage full: keys still work for this session */ }
    setIsValidating(false);
    onSelect(config, usable.map(p => ({ provider: p.id, key: keys[p.id] || envKeys[p.id] || '', status: 'active' as const, usageCount: 0 })), verified);
  };

  const resume = () => {
    if (!savedConfig) return;
    const all: AIKeyEntry[] = PROVIDERS.map(p => ({ provider: p.id, key: keys[p.id] || envKeys[p.id] || '', status: 'active' as const, usageCount: 0 })).filter(k => k.key);
    resetKeyStates();
    onSelect(savedConfig, all, readSaved<boolean>(CORE_UNVERIFIED_KEY, false) !== true);
  };

  const info = providerInfo(provider)!;
  const keyCount = PROVIDERS.filter(p => keyFor(p.id)).length;
  const orderSummary = priority.length
    ? `Your order · ${priority.length} models, ${labelFor(priority[0].provider, priority[0].model)} first`
    : 'Automatic: OpenRouter free (Nemotron first) → Gemini free → OpenAI → Claude';

  return (
    <div className="mx-auto w-full min-w-0 max-w-2xl space-y-3 py-1 text-[#1F1E1D] sm:space-y-4">
      <header className="space-y-1 px-1">
        <p className="text-[13px] font-bold uppercase tracking-[0.16em] text-indigo-600">AI Core</p>
        <h1 className="font-display text-[26px] font-extrabold leading-tight sm:text-[32px]">Configure AI Core</h1>
        <p className="text-[14px] leading-snug text-[#5C5A55]">One key is enough. Free models are used first; paid keys are only a backup.</p>
      </header>

      <ProviderSetupCard
        provider={info}
        keys={keys}
        onProvider={setProvider}
        keyValue={keys[provider] || ''}
        envKey={ignoreSystemKeys ? undefined : envKeys[provider]}
        onKey={v => setKey(provider, v)}
        onTest={() => testKey(provider)}
        testing={!!testing[provider]}
        result={results[provider]}
        models={modelsFor(provider)}
        model={modelFor(provider)}
        onModel={id => setModels(prev => ({ ...prev, [provider]: id }))}
        modelNote={provider === 'openrouter'
          ? 'If this model is busy, the other free models are tried next (up to 10), then Gemini.'
          : provider === 'google' ? (liveGemini.length ? `${liveGemini.length} models your key can use, newest first.` : 'Test a key to load the models it can use.') : undefined}
        onOpenLink={openExternal}
      />

      <CollapsibleSection title="Failover order" icon={ListOrdered} active={keyCount > 0} summary={orderSummary} open={sections.order} onToggle={() => toggleSection('order')}>
        <AIPriorityList
          items={orderList}
          custom={priority.length > 0}
          providers={PROVIDERS}
          modelsFor={modelsFor}
          labelFor={labelFor}
          keyFor={keyFor}
          onChange={list => setPriority(list.map(c => ({ provider: c.provider, model: c.model })))}
          onReset={() => setPriority([])}
        />
      </CollapsibleSection>

      <CollapsibleSection title="API key management" icon={KeyRound} active={keyCount > 0} summary={`${keyCount} of ${PROVIDERS.length} keys added · stored only on this device`} open={sections.keys} onToggle={() => toggleSection('keys')}>
        <div className="space-y-3">
          <KeyManagementList
            keys={keys}
            envKeys={ignoreSystemKeys ? {} : envKeys}
            results={results}
            onEdit={id => { setProvider(id); window.scrollTo?.({ top: 0, behavior: 'smooth' }); setTimeout(() => document.getElementById(`api-key-${id}`)?.focus(), 0); }}
            onRemove={id => setKey(id, '')}
          />
          {Object.keys(envKeys).length > 0 && (
            <button type="button" onClick={() => setIgnoreSystemKeys(v => !v)} aria-pressed={ignoreSystemKeys} className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E2DC] bg-white px-3 py-1.5 text-[13px] font-bold text-[#5C5A55]">
              <Shield className="h-3.5 w-3.5" /> {ignoreSystemKeys ? 'Ignoring system keys' : 'Using system keys as fallback'}
            </button>
          )}
          <p className="text-[13px] leading-snug text-[#5C5A55]">
            Keys are masked, saved only on this device and sent only to the provider they belong to. They are never written to logs.
          </p>
        </div>
      </CollapsibleSection>

      <div className="space-y-2.5 pt-1">
        <button
          type="button"
          onClick={() => save()}
          disabled={isValidating}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-4 py-3.5 text-[14px] font-black uppercase tracking-wider text-white shadow-[0_6px_16px_rgba(201,100,66,0.25)] hover:bg-indigo-700 disabled:opacity-50"
        >
          {isValidating
            ? <><span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" /> Checking keys…</>
            : <>{hasSavedConfig ? 'Save and continue' : 'Start with these keys'} <ChevronRight className="h-4 w-4" /></>}
        </button>
        {hasSavedConfig && !isValidating && (
          <button type="button" onClick={resume} className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#E5E2DC] bg-white px-4 py-3 text-[13px] font-black uppercase tracking-widest text-[#1F1E1D] hover:bg-[#F4F3EE]">
            <Sparkles className="h-4 w-4 text-amber-700" /> Resume previous session
          </button>
        )}
        {unverified && !isValidating && (
          <div role="alert" className="space-y-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-3">
            <p className="text-[13px] font-semibold leading-snug text-amber-800">{unverified}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => save()} className="rounded-xl bg-amber-600 px-3.5 py-2 text-[13px] font-black text-white hover:bg-amber-700">Try again</button>
              <button type="button" onClick={() => save(true)} className="rounded-xl border border-amber-300 bg-white px-3.5 py-2 text-[13px] font-black text-amber-800 hover:bg-amber-100">Continue anyway</button>
            </div>
          </div>
        )}
        {submitError && <p role="alert" className="px-1 text-[13px] font-semibold leading-snug text-red-600">{submitError}</p>}
      </div>
    </div>
  );
};

export default ModelSelector;
