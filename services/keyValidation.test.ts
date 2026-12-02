import { describe, it, expect, vi, afterEach } from 'vitest';
import { validateKey, classifyError, formatError, rankGeminiModels, providerErrorMessage } from './aiService';

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('validateKey (status-based)', () => {
  afterEach(() => vi.unstubAllGlobals());

  const geminiList = {
    models: [
      { name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-3.5-pro-preview', displayName: 'Gemini 3.5 Pro Preview', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-3.5-flash', displayName: 'Gemini 3.5 Flash', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/text-embedding-004', displayName: 'Embedding', supportedGenerationMethods: ['embedContent'] },
      { name: 'models/gemini-3.5-flash-image', displayName: 'Image', supportedGenerationMethods: ['generateContent'] },
    ],
  };

  it('lists the live Gemini models, then test-calls the newest one', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string, init: any) =>
      init.method === 'GET' ? jsonResponse(200, geminiList) : jsonResponse(200, { candidates: [] }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await validateKey('google', '  AIzaTestKey \n');
    expect(res.valid).toBe(true);
    expect(res.models!.map(m => m.id)).toEqual(['gemini-3.5-pro-preview', 'gemini-3.5-flash', 'gemini-2.5-flash']);
    expect(res.probedModel).toBe('gemini-3.5-pro-preview');
    const [listUrl, listInit] = fetchMock.mock.calls[0];
    expect(listUrl).toMatch(/^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\?/);
    expect(listInit.headers['x-goog-api-key']).toBe('AIzaTestKey'); // trimmed
    expect(fetchMock.mock.calls[1][0]).toMatch(/models\/gemini-3\.5-pro-preview:generateContent$/);
  });

  it('falls back to the newest Flash model and says why when the newest model refuses the key', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string, init: any) => {
      if (init.method === 'GET') return jsonResponse(200, geminiList);
      if (url.includes('pro-preview')) return jsonResponse(429, { error: { code: 429, status: 'RESOURCE_EXHAUSTED',
        message: 'Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 0, model: gemini-3.5-pro' } });
      return jsonResponse(200, { candidates: [] });
    }));
    const res = await validateKey('google', 'AIza');
    expect(res.valid).toBe(true);
    expect(res.probedModel).toBe('gemini-3.5-flash');
    expect(res.note).toMatch(/gemini-3\.5-pro-preview refused it: Quota exceeded \(HTTP 429\)\. Provider says: "Quota exceeded for metric/);
    expect(res.note).toMatch(/free tier/);
  });

  it('reports the exact reply when the chosen model fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string, init: any) =>
      init.method === 'GET' ? jsonResponse(200, geminiList)
        : jsonResponse(429, { error: { code: 429, message: 'Your project has exceeded its monthly spending cap.' } })));
    const res = await validateKey('google', 'AIza', 'gemini-2.5-flash');
    expect(res.valid).toBe(false);
    expect(res.kind).toBe('quota');
    expect(res.error).toBe('Key accepted, but gemini-2.5-flash answered: Quota exceeded (HTTP 429). Provider says: "Your project has exceeded its monthly spending cap."');
  });

  it('reports an invalid Gemini key (400 API_KEY_INVALID) as invalid, not quota', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(400, {
      error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT',
        details: [{ reason: 'API_KEY_INVALID' }] },
    })));
    const res = await validateKey('google', 'bad');
    expect(res.valid).toBe(false);
    expect(res.error).toMatch(/Invalid API key/);
    expect(res.error).not.toMatch(/quota/i);
  });

  it('reports 403 as a permission problem', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(403, { error: { message: 'Permission denied' } })));
    const res = await validateKey('openai', 'sk-x');
    expect(res.error).toMatch(/HTTP 403/);
    expect(res.error).not.toMatch(/quota/i);
  });

  it('only says quota on a real 429', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(429, { error: { message: 'Resource exhausted' } })));
    const res = await validateKey('anthropic', 'sk-ant-x');
    expect(res.error).toMatch(/Quota exceeded \(HTTP 429\)/);
  });

  it('reports a network failure as a network error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const res = await validateKey('google', 'AIza');
    expect(res.error).toMatch(/Network error/);
  });

  it('rejects an empty key without a request', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect((await validateKey('google', '   ')).valid).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('rankGeminiModels', () => {
  it('keeps chat models only, newest version first, Pro before Flash before Lite, unknown ids last', () => {
    const ranked = rankGeminiModels([
      { name: 'models/gemini-3-flash-preview', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-3.1-flash-lite-preview', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-3.1-pro-preview', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/some-codename', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-2.5-flash-preview-tts', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-embedding-001', supportedGenerationMethods: ['embedContent'] },
    ]).map(m => m.id);
    expect(ranked).toEqual(['gemini-3.1-pro-preview', 'gemini-3.1-flash-lite-preview', 'gemini-3-flash-preview', 'some-codename']);
  });
});

describe('providerErrorMessage', () => {
  it('pulls the provider text out of each SDK error shape', () => {
    expect(providerErrorMessage(new Error('{"error":{"code":429,"message":"Resource has been exhausted"}}'))).toBe('Resource has been exhausted');
    expect(providerErrorMessage(Object.assign(new Error('400 {"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low"}}'), { status: 400 })))
      .toBe('Your credit balance is too low');
    expect(providerErrorMessage({ status: 429, message: '429 You exceeded your current quota', error: { message: 'You exceeded your current quota' } }))
      .toBe('You exceeded your current quota');
  });
});

describe('classifyError / formatError', () => {
  it('uses the HTTP status before message text', () => {
    expect(classifyError({ status: 429, message: 'whatever' })).toBe('quota');
    expect(classifyError({ status: 401, message: 'x' })).toBe('auth');
    expect(classifyError({ status: 400, message: 'API key not valid' })).toBe('auth');
    expect(classifyError({ status: 400, message: 'Your credit balance is too low' })).toBe('quota');
    expect(classifyError({ status: 503, message: 'overloaded' })).toBe('unavailable');
    // A 400 that mentions neither a key nor credit is not a quota problem.
    expect(classifyError({ status: 400, message: 'Invalid value at contents' })).toBe('other');
  });

  it('reads the status out of a Gemini JSON error message', () => {
    const err = new Error(JSON.stringify({ error: { code: 429, message: 'Quota exceeded', status: 'RESOURCE_EXHAUSTED' } }));
    expect(classifyError(err)).toBe('quota');
    expect(formatError(err)).toMatch(/^Quota Exceeded \(HTTP 429\)/);
  });

  it('does not call a 404 a quota error', () => {
    expect(formatError({ status: 404, message: 'models/x is not found' })).toMatch(/^Resource Not Found/);
  });
});
