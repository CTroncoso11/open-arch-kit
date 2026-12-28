// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setupDom } from '../../test/setup-dom';

setupDom();

beforeAll(() => {
  document.documentElement.lang = 'en';
  vi.resetModules();
});

afterAll(() => {
  document.documentElement.lang = '';
});

describe('the editor in English', () => {
  it('shows the new diagram dialog in English', async () => {
    const { NewFileDialog } = await import('./NewFileDialog');
    render(<NewFileDialog open onClose={() => undefined} />);
    expect(screen.getByRole('heading', { name: 'New diagram' })).toBeTruthy();
    expect(screen.getByLabelText('Name (optional)').getAttribute('placeholder')).toBe('New diagram');
    const types = within(screen.getByRole('group', { name: 'Pick a type to open it' }));
    expect(types.getByRole('button', { name: 'Mind map' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
  });

  it('writes cheat sheet examples that .oak reads back', async () => {
    const { codecFor, loadCodecs } = await import('../../spec/codec');
    await loadCodecs();
    const { CheatSheet } = await import('./CheatSheet');
    const { container } = render(<CheatSheet current={undefined} />);
    expect(screen.getByText('Free shapes and comments (any type)')).toBeTruthy();
    const examples = [...container.querySelectorAll('pre')].map((pre) => pre.textContent ?? '');
    expect(examples.length).toBeGreaterThan(0);
    for (const text of examples) expect(codecFor('example.oak').parse(text), text).toBeDefined();
  });

  it('shows the search of actions and the list of shortcuts in English', async () => {
    const { ActionsProvider } = await import('./actions/catalog');
    const { ActionSearch } = await import('./ActionSearch');
    const { ShortcutSheet } = await import('./CheatSheet');
    const { usePopups } = await import('../../store/popup');
    const { useUi } = await import('../../store/ui');
    usePopups.getState().show('search');
    useUi.getState().setShortcutsOpen(true);
    render(
      <>
        <ActionsProvider>
          <ActionSearch />
        </ActionsProvider>
        <ShortcutSheet />
      </>,
    );
    expect(screen.getByRole('combobox', { name: 'Search actions' }).getAttribute('placeholder')).toBe('Type what you want to do');
    expect(screen.getByRole('group', { name: 'Settings' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'General' }).textContent).toContain('Ctrl KSearch actions');
    usePopups.getState().show(undefined);
  });
});
