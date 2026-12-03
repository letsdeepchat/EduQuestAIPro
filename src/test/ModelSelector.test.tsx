import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import ModelSelector from '../../components/ModelSelector';
import React from 'react';

describe('ModelSelector', () => {
  const okResponse = () => new Response('{"data":[]}', { status: 200, headers: { 'Content-Type': 'application/json' } });

  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    // Key checks hit each provider's models list; keep tests offline.
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => okResponse()));
  });

  it('renders the configuration title', () => {
    render(<ModelSelector onSelect={() => {}} />);
    expect(screen.getByText(/Configure/i)).toBeInTheDocument();
    expect(screen.getByText(/AI Core/i)).toBeInTheDocument();
  });

  it('saves configuration to localStorage on submit', async () => {
    const onSelect = vi.fn();
    render(<ModelSelector onSelect={onSelect} />);
    
    // Select OpenAI by clicking the button in the provider list
    const providerButtons = screen.getAllByRole('button');
    const openaiButton = providerButtons.find(b => b.textContent?.includes('OpenAI GPT'));
    if (openaiButton) fireEvent.click(openaiButton);
    
    // Enter API Key in the OpenAI input
    // Pasted keys often carry spaces or a trailing newline: they must be stripped.
    fireEvent.change(screen.getByPlaceholderText(/Paste your OpenAI/i), { target: { value: '  sk-test-key\n' } });
    
    // Submit
    const submitButton = screen.getByText(/Initialize Intelligence Core/i);
    fireEvent.click(submitButton);
    
    // Wait for the simulated validation delay (1500ms)
    await waitFor(() => {
      expect(onSelect).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: 'openai',
          model: 'gpt-5-mini'
        }),
        expect.any(Array)
      );
    }, { timeout: 2000 });
    
    const savedConfig = localStorage.getItem('edu_quest_ai_config');
    expect(savedConfig).toContain('openai');
    
    const savedKeys = JSON.parse(localStorage.getItem('edu_quest_all_keys') || '{}');
    expect(savedKeys.openai).toBe('sk-test-key');
  });

  it('continues with only a Gemini key and checks only that key', async () => {
    const onSelect = vi.fn();
    render(<ModelSelector onSelect={onSelect} />);
    fireEvent.change(screen.getAllByPlaceholderText(/Paste your/i)[0], { target: { value: 'AIzaFreeKey' } });
    fireEvent.click(screen.getByText(/Initialize Intelligence Core/i));
    await waitFor(() => expect(onSelect).toHaveBeenCalled());
    const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    // The public OpenRouter model catalogue is loaded on open (no key sent).
    const urls = fetchMock.mock.calls.map(c => String(c[0]));
    const keyChecks = urls.filter(u => !u.startsWith('https://openrouter.ai/api/v1/models'));
    // Gemini: one models.list call; empty list here, so no model to test-call.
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
    fireEvent.change(screen.getByPlaceholderText(/Paste your Google Gemini/i), { target: { value: 'AIzaFreeKey' } });
    fireEvent.change(screen.getByPlaceholderText(/Paste your Anthropic/i), { target: { value: 'sk-ant-bad' } });
    fireEvent.click(screen.getByText(/Initialize Intelligence Core/i));
    await waitFor(() => expect(onSelect).toHaveBeenCalled());
    expect(onSelect.mock.calls[0][1].map((k: any) => k.provider)).toEqual(['google']);
  });

  it('stops with a message when every entered key is rejected', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () =>
      new Response('{"error":{"code":400,"message":"API key not valid. Please pass a valid API key."}}', { status: 400 })));
    const onSelect = vi.fn();
    render(<ModelSelector onSelect={onSelect} />);
    fireEvent.change(screen.getAllByPlaceholderText(/Paste your/i)[0], { target: { value: 'AIzaBad' } });
    fireEvent.click(screen.getByText(/Initialize Intelligence Core/i));
    expect(await screen.findByText(/None of your keys can be used right now/i)).toBeInTheDocument();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('defaults Gemini to a free-tier model, not the paid Pro preview', () => {
    render(<ModelSelector onSelect={() => {}} />);
    const modelSelect = screen.getByRole('combobox', { name: 'Primary model' }) as HTMLSelectElement;
    expect(modelSelect.value).toBe('gemini-3-flash-preview');
  });

  it('has no maxLength on key inputs', () => {
    render(<ModelSelector onSelect={() => {}} />);
    for (const input of screen.getAllByPlaceholderText(/Paste your/i)) {
      expect(input).not.toHaveAttribute('maxLength');
    }
  });

  it('loads saved configuration from localStorage on mount', () => {
    const config = {
      provider: 'anthropic',
      model: 'claude-sonnet-5-5'
    };
    const keys = {
      anthropic: 'ant-test-key'
    };
    localStorage.setItem('edu_quest_ai_config', JSON.stringify(config));
    localStorage.setItem('edu_quest_all_keys', JSON.stringify(keys));
    
    render(<ModelSelector onSelect={() => {}} />);
    
    // Check if Anthropic is selected (it should have the active classes)
    const anthropicButton = screen.getAllByRole('button').find(b => b.textContent?.includes('Anthropic Claude'));
    expect(anthropicButton).toHaveClass('bg-indigo-500/10');
    
    // Check if model is selected in the dropdown
    const modelSelect = screen.getByRole('combobox', { name: 'Primary model' }) as HTMLSelectElement;
    expect(modelSelect.value).toBe('claude-sonnet-5-5');
    
    // Check if key is loaded
    expect(screen.getByDisplayValue('ant-test-key')).toBeInTheDocument();
  });

  it('lets the student set the failover order; the top model becomes the primary and the order is saved', async () => {
    const onSelect = vi.fn();
    render(<ModelSelector onSelect={onSelect} />);
    const order = () => Array.from(screen.getByRole('list', { name: 'Failover order' }).querySelectorAll('li')).map(li => li.textContent || '');
    // Automatic order: Gemini first.
    expect(order()[0]).toMatch(/Gemini 3 Flash/);
    expect(screen.queryByRole('button', { name: /Automatic/ })).toBeNull();
    // Move Claude Opus up until it is first.
    for (let i = 0; i < 20 && !/Claude Opus 5\.5/.test(order()[0]); i++) {
      fireEvent.click(screen.getByRole('button', { name: 'Move Claude Opus 5.5 up' }));
    }
    expect(order()[0]).toMatch(/Claude Opus 5\.5.*used first/);
    expect((screen.getByRole('combobox', { name: 'Primary model' }) as HTMLSelectElement).value).toBe('claude-opus-5-5');
    // Remove OpenAI's default model: it will never be used.
    fireEvent.click(screen.getByRole('button', { name: 'Remove GPT-5 mini' }));
    expect(order().some(t => /GPT-5 mini/.test(t))).toBe(false);
    // Rows without a key say they are skipped.
    expect(order()[0]).toMatch(/no key, skipped/);

    fireEvent.change(screen.getAllByPlaceholderText(/Paste your/i)[0], { target: { value: 'AIzaFreeKey' } });
    fireEvent.change(screen.getByPlaceholderText(/Paste your Anthropic|Paste your Claude/i), { target: { value: 'sk-ant-key' } });
    fireEvent.click(screen.getByText(/Initialize Intelligence Core/i));
    await waitFor(() => expect(onSelect).toHaveBeenCalled());
    expect(onSelect.mock.calls[0][0]).toEqual(expect.objectContaining({ provider: 'anthropic', model: 'claude-opus-5-5' }));
    const saved = JSON.parse(localStorage.getItem('edu_quest_ai_priority') || '[]');
    expect(saved[0]).toEqual({ provider: 'anthropic', model: 'claude-opus-5-5' });
    expect(saved.some((c: any) => c.model === 'gpt-5-mini')).toBe(false);

    // Back to automatic: nothing saved.
    fireEvent.click(screen.getByRole('button', { name: /Automatic/ }));
    fireEvent.click(screen.getByText(/Initialize Intelligence Core|Update Intelligence Core/i));
    await waitFor(() => expect(onSelect).toHaveBeenCalledTimes(2));
    expect(localStorage.getItem('edu_quest_ai_priority')).toBeNull();
  });

  it('adds a model to the end of the order', () => {
    render(<ModelSelector onSelect={() => {}} />);
    const items = () => screen.getByRole('list', { name: 'Failover order' }).querySelectorAll('li');
    const before = items().length;
    fireEvent.change(screen.getByRole('combobox', { name: 'Provider to add' }), { target: { value: 'anthropic' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Model to add' }), { target: { value: 'claude-haiku-5-5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add model to the order' }));
    expect(items()).toHaveLength(before + 1);
    expect(items()[before].textContent).toMatch(/Claude Haiku 5\.5/);
  });
});
