import React, { useState } from 'react';
import { ArrowDown, ArrowUp, ListOrdered, Plus, RotateCcw, X } from 'lucide-react';
import type { AIConfig, AIProvider } from '../types';
import { getModelPauseUntil } from '../services/aiService';

export interface PriorityProvider {
  id: AIProvider;
  shortName: string;
  color: string;
}

interface AIPriorityListProps {
  /** The order shown: the student's own list, or the automatic order. */
  items: AIConfig[];
  /** True when the student has set their own order. */
  custom: boolean;
  providers: PriorityProvider[];
  /** Models that can be added for a provider (free OpenRouter models only). */
  modelsFor: (provider: AIProvider) => { id: string; name: string }[];
  /** Short display name of a model. */
  labelFor: (provider: AIProvider, model: string) => string;
  /** The key that would be used for a provider, if any. */
  keyFor: (provider: AIProvider) => string | undefined;
  onChange: (items: AIConfig[]) => void;
  onReset: () => void;
}

const same = (a: AIConfig, b: AIConfig) => a.provider === b.provider && a.model === b.model;

const pauseText = (until: number) => {
  if (!Number.isFinite(until)) return 'out of tokens for now';
  return `out of tokens until ${new Date(until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
};

/**
 * AI Core's failover order: which provider and model is used first, so the
 * student decides whose tokens run out first. Requests go to the top model
 * until it hits its limit, then move down the list.
 */
export const AIPriorityList: React.FC<AIPriorityListProps> = ({ items, custom, providers, modelsFor, labelFor, keyFor, onChange, onReset }) => {
  const [addProvider, setAddProvider] = useState<AIProvider>(providers[0]?.id || 'google');
  const [addModel, setAddModel] = useState('');

  const addable = modelsFor(addProvider).filter(m => !items.some(c => same(c, { provider: addProvider, model: m.id })));
  const addModelId = addable.some(m => m.id === addModel) ? addModel : addable[0]?.id || '';

  const move = (from: number, to: number) => {
    if (to < 0 || to >= items.length) return;
    const next = [...items];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    onChange(next);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <label className="text-[11px] font-black uppercase tracking-[0.2em] text-[#5C5A55] flex items-center gap-2">
          <ListOrdered className="w-3 h-3" />
          Failover order
        </label>
        {custom ? (
          <button
            type="button"
            onClick={onReset}
            className="flex items-center gap-1 text-[11px] font-black uppercase tracking-widest text-indigo-700 hover:text-[#1F1E1D] px-2 py-1 rounded-lg border border-[#E5E2DC] bg-white"
          >
            <RotateCcw className="w-3 h-3" />
            Automatic
          </button>
        ) : (
          <span className="text-[11px] font-black uppercase tracking-widest text-[#75716A]">Automatic</span>
        )}
      </div>
      <p className="text-[13px] text-[#5C5A55] leading-snug">
        Every request goes to the top model. When its tokens or free limit run out, the next one takes over. Move a model up to use it first, or remove it to never use it.
      </p>

      <ol className="space-y-2" aria-label="Failover order">
        {items.map((c, i) => {
          const p = providers.find(x => x.id === c.provider);
          const name = labelFor(c.provider, c.model);
          const key = keyFor(c.provider);
          const pausedUntil = key ? getModelPauseUntil(key, c.model) : undefined;
          const notes = [
            p?.shortName || c.provider,
            i === 0 ? 'used first' : '',
            !key ? 'no key, skipped' : '',
            pausedUntil ? pauseText(pausedUntil) : '',
          ].filter(Boolean).join(' · ');
          return (
            <li
              key={`${c.provider}:${c.model}`}
              className={
                'flex items-center gap-2 rounded-xl border px-2.5 py-2 ' +
                (i === 0 ? 'bg-indigo-500/10 border-indigo-500/50' : 'bg-white border-[#E5E2DC]') +
                (!key ? ' opacity-60' : '')
              }
            >
              <span className="w-5 shrink-0 text-center text-[13px] font-black text-[#5C5A55]" aria-hidden="true">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-bold text-[#1F1E1D] leading-tight break-words">{name}</p>
                <p className={'text-[11px] font-bold leading-tight mt-0.5 break-words ' + (pausedUntil ? 'text-amber-700' : p?.color || 'text-[#5C5A55]')}>{notes}</p>
              </div>
              <div className="flex shrink-0 gap-1">
                <button type="button" onClick={() => move(i, i - 1)} disabled={i === 0} aria-label={`Move ${name} up`}
                  className="w-8 h-8 rounded-lg border border-[#E5E2DC] bg-white flex items-center justify-center text-[#45433F] hover:text-[#1F1E1D] disabled:opacity-25">
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button type="button" onClick={() => move(i, i + 1)} disabled={i === items.length - 1} aria-label={`Move ${name} down`}
                  className="w-8 h-8 rounded-lg border border-[#E5E2DC] bg-white flex items-center justify-center text-[#45433F] hover:text-[#1F1E1D] disabled:opacity-25">
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button type="button" onClick={() => onChange(items.filter((_, k) => k !== i))} disabled={items.length === 1} aria-label={`Remove ${name}`}
                  className="w-8 h-8 rounded-lg border border-[#E5E2DC] bg-white flex items-center justify-center text-[#5C5A55] hover:text-red-600 disabled:opacity-25">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </li>
          );
        })}
      </ol>

      <div className="grid grid-cols-[6.5rem_minmax(0,1fr)_auto] gap-2">
        <select
          aria-label="Provider to add"
          value={addProvider}
          onChange={e => { setAddProvider(e.target.value as AIProvider); setAddModel(''); }}
          className="min-w-0 bg-white border border-[#E5E2DC] rounded-xl px-2 py-2 text-[13px] font-bold focus:outline-none focus:border-indigo-500"
        >
          {providers.map(p => <option key={p.id} value={p.id} className="bg-white text-[#1F1E1D]">{p.shortName}</option>)}
        </select>
        <select
          aria-label="Model to add"
          value={addModelId}
          onChange={e => setAddModel(e.target.value)}
          disabled={!addable.length}
          className="min-w-0 bg-white border border-[#E5E2DC] rounded-xl px-2 py-2 text-[13px] font-bold focus:outline-none focus:border-indigo-500 disabled:opacity-40"
        >
          {addable.length
            ? addable.map(m => <option key={m.id} value={m.id} className="bg-white text-[#1F1E1D]">{m.name}</option>)
            : <option value="" className="bg-white text-[#1F1E1D]">All added</option>}
        </select>
        <button
          type="button"
          disabled={!addModelId}
          onClick={() => onChange([...items, { provider: addProvider, model: addModelId }])}
          aria-label="Add model to the order"
          className="w-9 h-9 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-30 flex items-center justify-center"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

export default AIPriorityList;
