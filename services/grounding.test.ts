import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import {
  fetchDynamicSyllabus, resetKeyStates, setFallbackSpacingForTests, searchGroundingOffReason,
  clearSearchGroundingOff, geminiQuotaDetails, validateKey, formatError,
} from './aiService';
import type { UserPreferences } from '../types';

const KEY = 'AIzaGroundingTestKey1';
const prefs: UserPreferences = {
  language: 'English', className: 'Class 3', examType: 'SOF IMO (Math)',
  aiConfig: { provider: 'google', model: 'gemini-3.8-flash' },
  apiKeys: [{ provider: 'google', key: KEY, status: 'active', usageCount: 0 }],
  ignoreSystemKeys: true,
};

const syllabus = {
  title: 'SOF IMO', examInfo: 'x', studyPlan: 'x', totalQuestions: '35', duration: '60', totalMarks: '40',
  negativeMarking: 'none', cutoff: 'x', examPattern: 'x', rankAnalysis: 'x', hasInterview: false,
  sections: [{ name: 'Logical Reasoning', icon: 'brain', description: 'x', topics: [{ id: 't1', name: 'Patterns', description: 'x', section: 'Logical Reasoning' }] }],
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const searchQuota429 = {
  error: {
    code: 429, status: 'RESOURCE_EXHAUSTED',
    message: 'You exceeded your current quota, please check your plan and billing details.',
    details: [
      { '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [
        { quotaMetric: 'generativelanguage.googleapis.com/generate_content_search_request_free_tier', quotaId: 'SearchRequestsPerDay', quotaDimensions: { model: 'gemini-3.8-flash' }, quotaValue: '0' },
      ] },
      { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '30s' },
    ],
  },
};

describe('Google Search grounding fallback', () => {
  beforeEach(() => { resetKeyStates(); clearSearchGroundingOff(KEY); setFallbackSpacingForTests(0); });
  afterEach(() => vi.unstubAllGlobals());

  it('retries the same model without search when the grounded request gets 429, then keeps search off', async () => {
    const sent: { model: string; tools: boolean }[] = [];
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string, init: any) => {
      const body = JSON.parse(init.body);
      const model = String(url).match(/models\/([^:]+):/)![1];
      sent.push({ model, tools: !!body.tools?.length });
      if (body.tools?.length) return json(429, searchQuota429);
      return json(200, { candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(syllabus) }] }, finishReason: 'STOP' }] });
    }));

    const data = await fetchDynamicSyllabus({ ...prefs, examType: 'SOF IMO (Math) A' });
    expect(data.sections[0].name).toBe('Logical Reasoning');
    expect(sent).toEqual([{ model: 'gemini-3.8-flash', tools: true }, { model: 'gemini-3.8-flash', tools: false }]);
    expect(searchGroundingOffReason(KEY)).toMatch(/HTTP 429/);

    // Next request goes straight to the plain request: no wasted grounded call.
    sent.length = 0;
    await fetchDynamicSyllabus({ ...prefs, examType: 'SOF IMO (Math) B' });
    expect(sent).toEqual([{ model: 'gemini-3.8-flash', tools: false }]);
  });

  it('reports the real error when the request fails without search too', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => json(429, searchQuota429)));
    const err = await fetchDynamicSyllabus({ ...prefs, examType: 'SOF IMO (Math) C' }).catch(e => e);
    expect(formatError(err)).toMatch(/HTTP 429/);
    expect(searchGroundingOffReason(KEY)).toBeNull();
  });

  it('names the exact quota from QuotaFailure details', () => {
    expect(geminiQuotaDetails(searchQuota429)).toBe('quota: generate_content_search_request_free_tier for gemini-3.8-flash, limit 0');
  });

  it('key check reports when the model works but web search does not', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string, init: any) => {
      if (init.method === 'GET') return json(200, { models: [{ name: 'models/gemini-3.8-flash', displayName: 'Gemini 3.8 Flash', supportedGenerationMethods: ['generateContent'] }] });
      const body = JSON.parse(init.body);
      return body.tools ? json(429, searchQuota429) : json(200, { candidates: [] });
    }));
    const res = await validateKey('google', KEY);
    expect(res.valid).toBe(true);
    expect(res.note).toMatch(/Key works with gemini-3\.8-flash\. Web search grounding is not available for this key/);
    expect(res.note).toMatch(/generate_content_search_request_free_tier/);
    expect(searchGroundingOffReason(KEY)).toMatch(/refused web search/);
  });
});
