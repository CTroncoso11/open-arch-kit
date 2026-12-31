// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useDoc } from '../../store/doc';
import { setupDom } from '../../test/setup-dom';
import { CodeEditor } from './CodeEditor';

const menus = vi.hoisted(() => ({ asked: 0 }));
vi.mock('oak-format/engine/analysis/menu-at.js', async (original) => {
  const actual = await original<typeof import('oak-format/engine/analysis/menu-at.js')>();
  return { ...actual, menuAt: (...args: Parameters<typeof actual.menuAt>) => (menus.asked++, actual.menuAt(...args)) };
});

setupDom();

const TEXT = 'architecture right\nweb "Store" [tech: react]\ndb "Data" [icon: db]\nweb -> db\n';

function open(isFinger = false): HTMLTextAreaElement {
  if (isFinger) vi.stubGlobal('matchMedia', (media: string) => ({ media, matches: media === '(pointer: coarse)', addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  useDoc.setState({ file: 'flow.oak', text: TEXT, saved: TEXT, loading: false, access: 'edit', past: [], future: [] });
  render(<CodeEditor />);
  const code = screen.getByRole<HTMLTextAreaElement>('combobox');
  act(() => code.focus());
  return code;
}
function caretAt(code: HTMLTextAreaElement, at: number): void {
  code.setSelectionRange(at, at);
  act(() => void document.dispatchEvent(new Event('selectionchange')));
}

beforeEach(() => {
  menus.asked = 0;
});

describe('the work of the list of suggestions', () => {
  it('a caret that only moves does not read the text for a list that nobody sees', () => {
    const code = open();
    for (const at of [20, 25, 30, 40, TEXT.length]) caretAt(code, at);
    expect(menus.asked).toBe(0);
    fireEvent.keyDown(code, { key: ' ', ctrlKey: true });
    expect(menus.asked).toBeGreaterThan(0);
    expect(screen.getAllByRole('option').length).toBeGreaterThan(0);
  });

  it('with a finger the list follows the caret', () => {
    const code = open(true);
    caretAt(code, TEXT.length);
    expect(menus.asked).toBeGreaterThan(0);
  });
});
