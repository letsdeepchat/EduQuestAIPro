import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SelectMenu } from './SelectMenu';

const options = Array.from({ length: 15 }, (_, i) => ({ value: `v${i}`, label: `Exam ${i}`, group: i < 8 ? 'School' : 'Competitive' }));

describe('SelectMenu', () => {
  it('opens a rounded list with groups and search, and picks with the keyboard', () => {
    const onChange = vi.fn();
    render(<SelectMenu label="Target exam" value="v1" options={options} onChange={onChange} placeholder="Select" />);
    const trigger = screen.getByRole('combobox', { name: 'Target exam' });
    expect(trigger).toHaveTextContent('Exam 1');
    fireEvent.click(trigger);
    const list = screen.getByRole('listbox', { name: 'Target exam' });
    expect(list.closest('.rounded-lg')).not.toBeNull();
    expect(screen.getByText('Competitive')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Exam 1' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.change(screen.getByRole('textbox', { name: 'Search Target exam' }), { target: { value: '1' } });
    expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual(['Exam 1', 'Exam 10', 'Exam 11', 'Exam 12', 'Exam 13', 'Exam 14']);
    fireEvent.keyDown(list, { key: 'ArrowDown' });
    fireEvent.keyDown(list, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('v10');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('closes on Escape without changing the value', () => {
    const onChange = vi.fn();
    render(<SelectMenu label="Language" value="" options={options.slice(0, 3)} onChange={onChange} placeholder="Select Language" />);
    expect(screen.getByRole('combobox', { name: 'Language' })).toHaveTextContent('Select Language');
    fireEvent.click(screen.getByRole('combobox', { name: 'Language' }));
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });
});
