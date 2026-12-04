import React, { memo, useId, useState } from 'react';
import { ChevronDown, ExternalLink, Eye, EyeOff, Pencil, X } from 'lucide-react';
import type { AIProvider } from '../../types';
import type { KeyCheckResult } from '../../services/aiService';
import { MASK, PROVIDERS, type ProviderInfo } from './providers';

/*
 * Pre-built pieces of the AI Core screen. ModelSelector holds the state;
 * these only lay it out. Keys are always masked unless the eye is tapped.
 */

const LABEL = 'text-[13px] font-bold uppercase tracking-wider text-[#5C5A55]';

/** A section that opens and closes; the header says whether it is in use. */
export const CollapsibleSection = memo(({ title, icon: Icon, active, summary, open, onToggle, children }: {
  title: string;
  icon: typeof ChevronDown;
  active: boolean;
  summary: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) => {
  const id = useId();
  return (
    <section className="min-w-0 rounded-3xl border border-[#E5E2DC] bg-white shadow-[0_1px_2px_rgba(31,30,29,0.04)]">
      <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={id} className="flex w-full min-w-0 items-center gap-3 p-4 text-left">
        <Icon className="h-4 w-4 shrink-0 text-indigo-600" />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-[15px] font-extrabold text-[#1F1E1D]">{title}</span>
            {active && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[13px] font-bold text-emerald-700">Active</span>}
          </span>
          <span className="mt-0.5 block break-words text-[13px] leading-snug text-[#5C5A55]">{summary}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1 text-[13px] font-bold text-[#5C5A55]">
          {open ? 'Open' : 'Collapsed'}
          <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} />
        </span>
      </button>
      {open && <div id={id} className="min-w-0 border-t border-[#E5E2DC] p-4">{children}</div>}
    </section>
  );
});
CollapsibleSection.displayName = 'CollapsibleSection';

/** Password-style key input with an explicit show/hide toggle. */
export const KeyField = memo(({ id, provider, value, placeholder, onChange }: {
  id: string; provider: ProviderInfo; value: string; placeholder: string; onChange: (v: string) => void;
}) => {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input
        id={id}
        type={show ? 'text' : 'password'}
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        className="h-12 w-full rounded-xl border border-[#E5E2DC] bg-white pl-4 pr-12 font-mono text-[14px] text-ellipsis outline-none focus:border-indigo-500/60"
      />
      <button
        type="button"
        onClick={() => setShow(s => !s)}
        aria-label={show ? `Hide ${provider.name} key` : `Show ${provider.name} key`}
        aria-pressed={show}
        className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-[#5C5A55] hover:text-[#1F1E1D]"
      >
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
});
KeyField.displayName = 'KeyField';

export const statusText = (r: KeyCheckResult | undefined, testing: boolean, hasKey: boolean, envOnly: boolean) =>
  testing ? 'Checking key…'
    : r ? (r.valid ? (r.note || 'Key works.') : (r.error || 'Key check failed.'))
    : envOnly ? 'System key available.' : hasKey ? 'Tap Test to check this key.' : 'No key added yet.';

interface ProviderSetupProps {
  provider: ProviderInfo;
  keys: Record<string, string>;
  onProvider: (id: AIProvider) => void;
  keyValue: string;
  envKey?: string;
  onKey: (v: string) => void;
  onTest: () => void;
  testing: boolean;
  result?: KeyCheckResult;
  models: { id: string; name: string }[];
  model: string;
  onModel: (id: string) => void;
  modelNote?: string;
  onOpenLink: (url: string) => void;
}

/** One dropdown picks a provider; only that provider's steps, link, key and model are shown. */
export const ProviderSetupCard = memo(({ provider, keys, onProvider, keyValue, envKey, onKey, onTest, testing, result, models, model, onModel, modelNote, onOpenLink }: ProviderSetupProps) => {
  const keyId = `api-key-${provider.id}`;
  const hasKey = !!keyValue || !!envKey;
  const text = statusText(result, testing, hasKey, !keyValue && !!envKey);
  const [full, setFull] = useState(false);
  return (
    <section className="min-w-0 space-y-4 rounded-3xl border border-[#E5E2DC] bg-white p-4 shadow-[0_1px_2px_rgba(31,30,29,0.04)] sm:p-6">
      <div className="space-y-1.5">
        <label htmlFor="provider-select" className={LABEL}>Select Provider</label>
        <select
          id="provider-select"
          value={provider.id}
          onChange={e => onProvider(e.target.value as AIProvider)}
          className="h-12 w-full rounded-xl border border-[#E5E2DC] bg-white pl-4 text-[15px] font-bold text-[#1F1E1D] outline-none focus:border-indigo-500"
        >
          {PROVIDERS.map(p => (
            <option key={p.id} value={p.id}>{p.name} · {p.badge}{keys[p.id] ? ' ✓' : ''}</option>
          ))}
        </select>
      </div>

      <div className="flex min-w-0 items-start justify-between gap-3">
        <p className="min-w-0 text-[14px] leading-snug text-[#45433F]">{provider.note}</p>
        <button type="button" onClick={() => onOpenLink(provider.keyUrl)} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 text-[13px] font-bold text-indigo-700 active:bg-indigo-100">
          Get key <ExternalLink className="h-3.5 w-3.5" />
        </button>
      </div>
      <ol className="list-decimal space-y-0.5 pl-5 text-[14px] leading-snug text-[#45433F]">
        {provider.steps.map(s => <li key={s}>{s}</li>)}
      </ol>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={keyId} className={LABEL}>{provider.shortName} API key</label>
          <button
            type="button"
            onClick={onTest}
            disabled={!hasKey || testing}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E5E2DC] bg-white px-3 text-[13px] font-bold text-[#45433F] disabled:opacity-40"
          >
            <span className={`h-2 w-2 rounded-full ${testing ? 'animate-pulse bg-amber-500' : result ? (result.valid ? 'bg-green-500' : 'bg-red-500') : hasKey ? 'bg-emerald-500/60' : 'bg-[#D4D0C8]'}`} />
            {testing ? 'Testing' : 'Test'}
          </button>
        </div>
        <KeyField id={keyId} provider={provider} value={keyValue} onChange={onKey} placeholder={envKey ? 'Using system secret key' : `Paste your ${provider.name} key`} />
        <p aria-live="polite" className={`break-words text-[13px] font-semibold leading-snug ${!full && text.length > 110 ? 'line-clamp-2' : ''} ${!result ? 'text-[#5C5A55]' : result.valid ? 'text-green-700' : 'text-red-600'}`}>{text}</p>
        {text.length > 110 && !testing && (
          <button type="button" onClick={() => setFull(f => !f)} className="text-[13px] font-bold text-[#5C5A55] underline-offset-2 hover:underline">{full ? 'Less' : 'Full reply'}</button>
        )}
      </div>

      <div className="space-y-1.5">
        <label htmlFor="provider-model" className={LABEL}>{provider.shortName} model</label>
        <select
          id="provider-model"
          value={model}
          onChange={e => onModel(e.target.value)}
          className="h-12 w-full rounded-xl border border-[#E5E2DC] bg-white pl-4 text-[14px] font-semibold text-[#1F1E1D] outline-none focus:border-indigo-500"
        >
          {!models.some(m => m.id === model) && <option value={model}>{model}</option>}
          {models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        {modelNote && <p className="text-[13px] leading-snug text-[#5C5A55]">{modelNote}</p>}
      </div>
    </section>
  );
});
ProviderSetupCard.displayName = 'ProviderSetupCard';

/** Every provider's key at a glance, masked, with edit and remove. */
export const KeyManagementList = memo(({ keys, envKeys, results, onEdit, onRemove }: {
  keys: Record<string, string>;
  envKeys: Partial<Record<AIProvider, string>>;
  results: Record<string, KeyCheckResult>;
  onEdit: (id: AIProvider) => void;
  onRemove: (id: AIProvider) => void;
}) => (
  <ul className="space-y-2" aria-label="API keys">
    {PROVIDERS.map(p => {
      const key = keys[p.id] || '';
      const r = results[p.id];
      const state = !key && !envKeys[p.id] ? 'No key' : r ? (r.valid ? 'Works' : 'Check failed') : envKeys[p.id] && !key ? 'System key' : 'Not tested';
      const tone = state === 'Works' ? 'text-green-700 bg-green-50' : state === 'Check failed' ? 'text-red-600 bg-red-50' : 'text-[#5C5A55] bg-[#F4F3EE]';
      return (
        <li key={p.id} className="flex min-w-0 items-center gap-2 rounded-2xl border border-[#E5E2DC] bg-[#FAF9F6] px-3 py-2.5">
          <p.icon className={`h-4 w-4 shrink-0 ${p.color}`} />
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="text-[14px] font-bold text-[#1F1E1D]">{p.shortName}</span>
              <span className={`whitespace-nowrap rounded-full px-2 py-px text-[13px] font-bold ${tone}`}>{state}</span>
            </span>
            <span className="block whitespace-nowrap font-mono text-[13px] tracking-wider text-[#75716A]">{key || envKeys[p.id] ? MASK : 'Not added'}</span>
          </span>
          <button type="button" onClick={() => onEdit(p.id)} aria-label={`Edit ${p.name} key`} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E5E2DC] bg-white text-[#45433F]">
            <Pencil className="h-4 w-4" />
          </button>
          <button type="button" onClick={() => onRemove(p.id)} disabled={!key} aria-label={`Remove ${p.name} key`} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E5E2DC] bg-white text-[#5C5A55] hover:text-red-600 disabled:opacity-30">
            <X className="h-4 w-4" />
          </button>
        </li>
      );
    })}
  </ul>
));
KeyManagementList.displayName = 'KeyManagementList';
