import { describe, it, expect, vi, afterEach } from 'vitest';
import { validateKey, classifyError, formatError } from './aiService';

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('validateKey (status-based)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('checks Gemini keys on the free models-list endpoint, not a paid model', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { models: [] }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await validateKey('google', '  AIzaTestKey \n');
    expect(res).toEqual({ valid: true });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models/);
    expect(init.headers['x-goog-api-key']).toBe('AIzaTestKey'); // trimmed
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
