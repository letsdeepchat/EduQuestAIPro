/**
 * The AI provider SDKs, loaded only when a request needs them. Together they
 * are about half of the app's JavaScript; keeping them out of the start-up
 * bundle is the biggest single cold-start saving. Each loads once and is
 * cached by the module system. `preloadSdk` warms the one a student uses,
 * after the first screen is drawn.
 */
import type { GoogleGenAI as GoogleGenAIType } from '@google/genai';
import type AnthropicType from '@anthropic-ai/sdk';
import type OpenAIType from 'openai';
import type { Mistral as MistralType } from '@mistralai/mistralai';

/** Same string values as @google/genai's Type and ThinkingLevel enums (no SDK needed to build a schema). */
export const Type = { TYPE_UNSPECIFIED: 'TYPE_UNSPECIFIED', STRING: 'STRING', NUMBER: 'NUMBER', INTEGER: 'INTEGER', BOOLEAN: 'BOOLEAN', ARRAY: 'ARRAY', OBJECT: 'OBJECT', NULL: 'NULL' } as unknown as typeof import('@google/genai').Type;
export const ThinkingLevel = { LOW: 'LOW', MEDIUM: 'MEDIUM', HIGH: 'HIGH' } as unknown as typeof import('@google/genai').ThinkingLevel;
export type { GoogleGenAIType as GoogleGenAI };

/**
 * Hard ceiling for one HTTP request to an AI provider. Each request also has
 * its own, shorter limit (see withDeadline in aiService), which cancels it
 * through an AbortSignal; this ceiling only catches anything that slips past.
 */
export const SDK_HARD_TIMEOUT_MS = 620000; // just above the longest per-request limit (Lens: 10 min)

export const newGoogleGenAI = async (opts: ConstructorParameters<typeof GoogleGenAIType>[0]): Promise<GoogleGenAIType> =>
  new (await import('@google/genai')).GoogleGenAI({ ...opts, httpOptions: { timeout: SDK_HARD_TIMEOUT_MS, ...(opts as any)?.httpOptions } });
export const newAnthropic = async (opts: ConstructorParameters<typeof AnthropicType>[0]): Promise<AnthropicType> =>
  new (await import('@anthropic-ai/sdk')).default({ timeout: SDK_HARD_TIMEOUT_MS, ...opts });
export const newOpenAI = async (opts: ConstructorParameters<typeof OpenAIType>[0]): Promise<OpenAIType> =>
  new (await import('openai')).default({ timeout: SDK_HARD_TIMEOUT_MS, ...opts });
export const newMistral = async (opts: ConstructorParameters<typeof MistralType>[0]): Promise<MistralType> =>
  new (await import('@mistralai/mistralai')).Mistral({ timeoutMs: SDK_HARD_TIMEOUT_MS, ...opts });

/** Starts loading the SDK a provider needs, so its first request does not wait for it. */
export function preloadSdk(provider?: string): void {
  const load = provider === 'google' ? () => import('@google/genai')
    : provider === 'anthropic' ? () => import('@anthropic-ai/sdk')
    : provider === 'mistral' ? () => import('@mistralai/mistralai')
    : provider ? () => import('openai') : null;
  load?.().catch(() => { /* loaded again when needed */ });
}
