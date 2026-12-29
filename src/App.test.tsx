import 'fake-indexeddb/auto';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import App from './App';
import { useNavigation } from './state/navigation';

describe('CareerLens shell', () => {
  beforeEach(() => useNavigation.getState().navigate('dashboard'));

  it('opens the dashboard and navigates to each workspace section', async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(
      screen.getByRole('heading', { name: 'Dashboard' }),
    ).toBeInTheDocument();
    const nav = within(
      screen.getByRole('navigation', { name: 'Main navigation' }),
    );

    for (const label of [
      'Applications',
      'Email updates',
      'Analytics',
      'Settings',
      'Dashboard',
    ]) {
      const button = nav.getByRole('button', { name: label });
      await user.click(button);
      expect(
        screen.getByRole('heading', { name: label, level: 1 }),
      ).toBeInTheDocument();
      expect(button).toHaveAttribute('aria-current', 'page');
    }
  });

  it('exposes data management from Settings', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    expect(
      await screen.findByRole('heading', { name: 'Data management' }),
    ).toBeInTheDocument();
    for (const name of ['Export CSV', 'Download JSON backup']) {
      expect(screen.getByRole('button', { name })).toBeEnabled();
    }
    expect(screen.getByLabelText('Import CSV')).toBeEnabled();
    expect(screen.getByLabelText('Restore JSON backup')).toBeEnabled();
  });
});
