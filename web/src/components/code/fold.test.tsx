// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { useDoc } from '../../store/doc';
import { usePreview } from '../../store/preview';
import { useWorkspace } from '../../store/workspace';
import { EMPTY_VOCAB, liveFile, setupDom } from '../../test/setup-dom';
import { CodePanel } from './CodePanel';
import { foldedRows, packageBlocks } from './fold';

setupDom();

const TEXT = 'flow right format 4\npackage acme/brand 1\n  color sea "#112233"\n\n  style .big [weight: 3]\n\na "A"\nb "B"\n';
const LINES = TEXT.split('\n');

const open = (file = 'flujo.oak', text = TEXT): void => {
  useWorkspace.setState({ files: [liveFile(file, 'flow', 'oak')], current: file, vocab: EMPTY_VOCAB });
  useDoc.setState({ file, text, saved: text, loading: false, access: 'edit' });
};
const area = (): HTMLTextAreaElement | null => screen.queryByRole<HTMLTextAreaElement>('combobox', { name: 'Código .oak del spec' });

describe('the blocks of the packages', () => {
  it('go on over blank lines, and end where a line goes back to the left', () => {
    expect(packageBlocks(LINES)).toEqual([{ name: 'acme/brand', start: 1, end: 5 }]);
    expect(packageBlocks(['package a/b 1', 'package c/d 1', '  color x "#000"'])).toEqual([
      { name: 'a/b', start: 0, end: 1 },
      { name: 'c/d', start: 1, end: 3 },
    ]);
  });

  it('show only their first line until they are open', () => {
    const blocks = packageBlocks(LINES);
    expect(foldedRows(LINES.length, blocks, new Set()).map(({ line }) => line)).toEqual([0, 1, 5, 6, 7, 8]);
    expect(foldedRows(LINES.length, blocks, new Set(['acme/brand']))).toHaveLength(LINES.length);
  });
});

describe('the code panel', () => {
  it('opens with the packages folded, and each one opens and folds again', async () => {
    open();
    render(<CodePanel />);
    expect(area()).toBeNull();
    const region = screen.getByRole('region', { name: /plegados/ });
    expect(region.textContent).not.toContain('#112233');
    const more = screen.getByRole('button', { name: 'Lo que lleva acme/brand' });
    expect(more.textContent).toBe('3 líneas más');
    await userEvent.click(more);
    expect(region.textContent).toContain('#112233');
    await userEvent.click(screen.getByRole('button', { name: 'Lo que lleva acme/brand' }));
    expect(region.textContent).not.toContain('#112233');
  });

  it('a press on a line goes on to write at its end, and the packages can be folded again', async () => {
    open();
    render(<CodePanel />);
    await userEvent.click(screen.getByText(/^b$/));
    const text = area();
    expect(document.activeElement).toBe(text);
    expect(text?.value).toBe(TEXT);
    expect(text?.selectionStart).toBe(TEXT.indexOf('b "B"') + 5);
    await userEvent.click(screen.getByRole('button', { name: 'Plegar los paquetes' }));
    expect(area()).toBeNull();
  });

  it('never folds what somebody is writing, nor a text with errors', async () => {
    open('flujo.oak', 'flow right\na "A"\n');
    render(<CodePanel />);
    act(() => area()?.focus());
    act(() => useDoc.setState({ text: TEXT }));
    expect(area()).not.toBeNull();
    act(() => open('otro.oak'));
    expect(area()).toBeNull();
    act(() => usePreview.setState({ diagnostics: [{ line: 7, col: 1, endCol: 2, message: 'mal', path: '' }] }));
    expect(area()).not.toBeNull();
  });
});
