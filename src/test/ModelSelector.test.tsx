import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import ModelSelector from '../../components/ModelSelector';
import React from 'react';
import { choose, menuValue } from './selectMenu';

describe('AI Core (ModelSelector)', () => {
  const okResponse = () => new Response('{"data":[]}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  const NAMES: Record<string, RegExp> = { openrouter: /^OpenRouter/, google: /^Google Gemini/, openai: /^OpenAI/, anthropic: /^Anthropic Claude|^Claude/ };
  const pick = (provider: string) => choose('Select Provider', NAMES[provider]);
  const keyBox = () => screen.getByPlaceholderText(/Paste your/i);
  const save = () => fireEvent.click(screen.getByRole('button', { name: /Start with these keys|Save and continue/ }));

  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    // Key checks hit each provider's models list; keep tests offline.
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => okResponse()));
  });

  it('shows one provider at a time, OpenRouter first, with only its steps, link and masked key', () => {
    render(<ModelSelector onSelect={() => {}} />);
    expect(screen.getByRole('heading', { name: 'Configure AI Core' })).toBeInTheDocument();
    expect(menuValue('Select Provider')).toBe('openrouter');
    fireEvent.click(screen.getByRole('combobox', { name: 'Select Provider' }));
    const names = within(screen.getByRole('listbox', { name: 'Select Provider' })).getAllByRole('option').map(o => o.textContent);
    expect(names.map(n => n?.split(' · ')[0])).toEqual(['OpenRouter', 'Google Gemini', 'OpenAI', expect.stringMatching(/Claude/)]);
    fireEvent.keyDown(screen.getByRole('listbox', { name: 'Select Provider' }), { key: 'Escape' });
    expect(screen.getAllByPlaceholderText(/Paste your/i)).toHaveLength(1);
    expect(keyBox()).toHaveAttribute('type', 'password');
    expect(keyBox()).not.toHaveAttribute('maxLength');
    expect(screen.getByText(/Free models only, NVIDIA Nemotron first/)).toBeInTheDocument();
    expect(menuValue('OpenRouter model')).toBe('nvidia/nemotron-3.5-super-vl:free');
    pick('google');
    expect(screen.getByPlaceholderText(/Paste your Google Gemini/i)).toBeInTheDocument();
    expect(screen.queryByText(/Free models only, NVIDIA Nemotron first/)).toBeNull();
    expect(menuValue('Gemini model')).toBe('gemini-3-flash-preview');
  });

  it('reveals a key only with the eye toggle', () => {
    render(<ModelSelector onSelect={() => {}} />);
    fireEvent.change(keyBox(), { target: { value: 'sk-or-v1-secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show OpenRouter key' }));
    expect(keyBox()).toHaveAttribute('type', 'text');
    fireEvent.click(screen.getByRole('button', { name: 'Hide OpenRouter key' }));
    expect(keyBox()).toHaveAttribute('type', 'password');
  });

  it('saves the keys and starts with the first provider in the free-first order', async () => {
    const onSelect = vi.fn();
    render(<ModelSelector onSelect={onSelect} />);
    pick('openai');
    // Pasted keys often carry spaces or a trailing newline: they must be stripped.
    fireEvent.change(keyBox(), { target: { value: '  sk-test-key\n' } });
    pick('openrouter');
    fireEvent.change(keyBox(), { target: { value: 'sk-or-v1-abc' } });
    save();
    await waitFor(() => expect(onSelect).toHaveBeenCalled());
    expect(onSelect.mock.calls[0][0]).toEqual({ provider: 'openrouter', model: 'nvidia/nemotron-3.5-super-vl:free' });
    const savedKeys = JSON.parse(localStorage.getItem('edu_quest_all_keys') || '{}');
    expect(savedKeys).toEqual({ openai: 'sk-test-key', openrouter: 'sk-or-v1-abc' });
    expect(localStorage.getItem('edu_quest_ai_config')).not.toContain('sk-');
  });

  it('continues with only a Gemini key and checks only that key', async () => {
    const onSelect = vi.fn();
    render(<ModelSelector onSelect={onSelect} />);
    pick('google');
    fireEvent.change(keyBox(), { target: { value: 'AIzaFreeKey' } });
    save();
    await waitFor(() => expect(onSelect).toHaveBeenCalled());
    const urls = (globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.map(c => String(c[0]));
    const keyChecks = urls.filter(u => !u.startsWith('https://openrouter.ai/api/v1/models'));
    expect(keyChecks).toHaveLength(1);
    expect(keyChecks[0]).toMatch(/generativelanguage\.googleapis\.com\/v1beta\/models\?/);
    const [config, keys] = onSelect.mock.calls[0];
    expect(config.provider).toBe('google');
    expect(keys).toEqual([expect.objectContaining({ provider: 'google', key: 'AIzaFreeKey' })]);
  });

  it('leaves out a rejected backup key but still continues with the working one', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) =>
      url.includes('anthropic')
        ? new Response('{"error":{"type":"authentication_error","message":"invalid x-api-key"}}', { status: 401 })
        : okResponse()));
    const onSelect = vi.fn();
    render(<ModelSelector onSelect={onSelect} />);
    pick('google');
    fireEvent.change(keyBox(), { target: { value: 'AIzaFreeKey' } });
    pick('anthropic');
    fireEvent.change(keyBox(), { target: { value: 'sk-ant-bad' } });
    save();
    await waitFor(() => expect(onSelect).toHaveBeenCalled());
    expect(onSelect.mock.calls[0][1].map((k: any) => k.provider)).toEqual(['google']);
  });

  it('stops with a message when every entered key is rejected', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () =>
      new Response('{"error":{"code":400,"message":"API key not valid. Please pass a valid API key."}}', { status: 400 })));
    const onSelect = vi.fn();
    render(<ModelSelector onSelect={onSelect} />);
    pick('google');
    fireEvent.change(keyBox(), { target: { value: 'AIzaBad' } });
    save();
    expect(await screen.findByText(/None of your keys can be used right now/i)).toBeInTheDocument();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('loads the saved provider, model and key', () => {
    localStorage.setItem('edu_quest_ai_config', JSON.stringify({ provider: 'anthropic', model: 'claude-sonnet-5-5' }));
    localStorage.setItem('edu_quest_all_keys', JSON.stringify({ anthropic: 'ant-test-key' }));
    render(<ModelSelector onSelect={() => {}} />);
    expect(menuValue('Select Provider')).toBe('anthropic');
    expect(menuValue('Claude model')).toBe('claude-sonnet-5-5');
    expect(screen.getByDisplayValue('ant-test-key')).toHaveAttribute('type', 'password');
  });

  it('keeps the failover order and key list collapsed until opened, with keys masked', () => {
    localStorage.setItem('edu_quest_all_keys', JSON.stringify({ openrouter: 'sk-or-v1-abcdef' }));
    render(<ModelSelector onSelect={() => {}} />);
    const orderToggle = screen.getByRole('button', { name: /Failover order/ });
    const keysToggle = screen.getByRole('button', { name: /API key management/ });
    expect(orderToggle).toHaveAttribute('aria-expanded', 'false');
    expect(orderToggle).toHaveTextContent(/Active.*Collapsed/);
    expect(screen.queryByRole('list', { name: 'Failover order' })).toBeNull();
    fireEvent.click(keysToggle);
    expect(keysToggle).toHaveTextContent(/Open/);
    const list = screen.getByRole('list', { name: 'API keys' });
    expect(list).toHaveTextContent('••••••••');
    expect(list).not.toHaveTextContent('sk-or-v1-abcdef');
    fireEvent.click(within(list).getByRole('button', { name: 'Remove OpenRouter key' }));
    expect(list).toHaveTextContent(/OpenRouter.*No key/);
  });

  it('lets the student reorder models and saves that order', async () => {
    const onSelect = vi.fn();
    render(<ModelSelector onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('button', { name: /Failover order/ }));
    const order = () => Array.from(screen.getByRole('list', { name: 'Failover order' }).querySelectorAll('li')).map(li => li.textContent || '');
    expect(order()[0]).toMatch(/Nemotron 3\.5 Super/);
    for (let i = 0; i < 30 && !/Claude Haiku 5\.5/.test(order()[0]); i++) {
      fireEvent.click(screen.getByRole('button', { name: 'Move Claude Haiku 5.5 up' }));
    }
    expect(order()[0]).toMatch(/Claude Haiku 5\.5.*used first/);
    fireEvent.click(screen.getByRole('button', { name: 'Remove GPT-5 mini' }));
    expect(order().some(t => /GPT-5 mini/.test(t))).toBe(false);
    expect(order()[0]).toMatch(/no key, skipped/);

    pick('google');
    fireEvent.change(keyBox(), { target: { value: 'AIzaFreeKey' } });
    pick('anthropic');
    fireEvent.change(keyBox(), { target: { value: 'sk-ant-key' } });
    save();
    await waitFor(() => expect(onSelect).toHaveBeenCalled());
    expect(onSelect.mock.calls[0][0]).toEqual({ provider: 'anthropic', model: 'claude-haiku-5-5' });
    const saved = JSON.parse(localStorage.getItem('edu_quest_ai_priority') || '[]');
    expect(saved[0]).toEqual({ provider: 'anthropic', model: 'claude-haiku-5-5' });
    expect(saved.some((c: any) => c.model === 'gpt-5-mini')).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: /Automatic/ }));
    save();
    await waitFor(() => expect(onSelect).toHaveBeenCalledTimes(2));
    expect(localStorage.getItem('edu_quest_ai_priority')).toBeNull();
    // The AI SDK now loads on first use (1.0.20), inside this test rather than at import.
  }, 15000);

  it('adds a model to the end of the order', () => {
    render(<ModelSelector onSelect={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /Failover order/ }));
    const items = () => screen.getByRole('list', { name: 'Failover order' }).querySelectorAll('li');
    const before = items().length;
    choose('Provider to add', 'Claude');
    choose('Model to add', 'Claude Opus 5.5');
    fireEvent.click(screen.getByRole('button', { name: 'Add model to the order' }));
    expect(items()).toHaveLength(before + 1);
    expect(items()[before].textContent).toMatch(/Claude Opus 5\.5/);
  });
  describe('BrowserStack 1.0.12 fixes', () => {
    const offline = () => vi.fn().mockImplementation(async (url: string) => {
      if (String(url).startsWith('https://openrouter.ai/api/v1/models')) return okResponse();
      throw new TypeError('Failed to fetch');
    });

    it('does not let an unchecked key through silently when the provider cannot be reached', async () => {
      vi.stubGlobal('fetch', offline());
      const onSelect = vi.fn();
      render(<ModelSelector onSelect={onSelect} />);
      fireEvent.change(keyBox(), { target: { value: 'sk-or-v1-abc' } });
      save();
      expect(await screen.findByText(/Couldn't verify your key: OpenRouter could not be reached/, {}, { timeout: 4000 })).toBeInTheDocument();
      expect(onSelect).not.toHaveBeenCalled();
      expect(localStorage.getItem('edu_quest_all_keys')).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: 'Continue anyway' }));
      await waitFor(() => expect(onSelect).toHaveBeenCalled(), { timeout: 4000 });
      expect(onSelect.mock.calls[0][2]).toBe(false);
      expect(localStorage.getItem('edu_quest_core_unverified')).toBe('true');
    });

    it('continues as verified once the provider answers on Try again', async () => {
      vi.stubGlobal('fetch', offline());
      const onSelect = vi.fn();
      render(<ModelSelector onSelect={onSelect} />);
      fireEvent.change(keyBox(), { target: { value: 'sk-or-v1-abc' } });
      save();
      await screen.findByRole('button', { name: 'Try again' }, { timeout: 4000 });
      vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => okResponse()));
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      await waitFor(() => expect(onSelect).toHaveBeenCalled());
      expect(onSelect.mock.calls[0][2]).toBe(true);
      expect(localStorage.getItem('edu_quest_core_unverified')).toBeNull();
    });

    it('clears the "Add at least one API key" error as soon as a key is typed', () => {
      render(<ModelSelector onSelect={() => {}} />);
      save();
      expect(screen.getByText(/Add at least one API key/)).toBeInTheDocument();
      fireEvent.change(keyBox(), { target: { value: 'sk-or-v1-abc' } });
      expect(screen.queryByText(/Add at least one API key/)).toBeNull();
    });
  });
});
