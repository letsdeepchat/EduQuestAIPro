import { fireEvent, screen, within } from '@testing-library/react';

/** Opens a SelectMenu by its label and picks an option, as a student would. */
export const choose = (label: string | RegExp, option: string | RegExp) => {
  fireEvent.click(screen.getByRole('combobox', { name: label }));
  fireEvent.click(within(screen.getByRole('listbox', { name: label })).getByRole('option', { name: option }));
};

/** The value a SelectMenu currently holds. */
export const menuValue = (label: string | RegExp) => screen.getByRole('combobox', { name: label }).getAttribute('data-value');
