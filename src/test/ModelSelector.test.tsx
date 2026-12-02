import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import ModelSelector from '../../components/ModelSelector';
import React from 'react';

describe('ModelSelector', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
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
    const keyInputs = screen.getAllByPlaceholderText(/Paste your/i);
    // Providers are listed Gemini, Claude, OpenAI: OpenAI is index 2.
    // Pasted keys often carry spaces or a trailing newline: they must be stripped.
    fireEvent.change(keyInputs[2], { target: { value: '  sk-test-key\n' } });
    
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

  it('defaults Gemini to a free-tier model, not the paid Pro preview', () => {
    render(<ModelSelector onSelect={() => {}} />);
    const modelSelect = screen.getByRole('combobox') as HTMLSelectElement;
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
    const modelSelect = screen.getByRole('combobox') as HTMLSelectElement;
    expect(modelSelect.value).toBe('claude-sonnet-5-5');
    
    // Check if key is loaded
    expect(screen.getByDisplayValue('ant-test-key')).toBeInTheDocument();
  });
});
