// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useDoc } from '../../store/doc';
import { usePreview } from '../../store/preview';
import { useWorkspace } from '../../store/workspace';
import { EMPTY_VOCAB, setupDom } from '../../test/setup-dom';
import { CodeEditor } from './CodeEditor';

setupDom();

const open = (text: string, access: 'edit' | 'view' = 'edit'): HTMLTextAreaElement => {
  useDoc.setState({ file: 'flujo.oak', text, saved: text, loading: false, access });
  render(<CodeEditor />);
  const code = screen.getByRole<HTMLTextAreaElement>('combobox');
  code.focus();
  return code;
};

const at = (code: HTMLTextAreaElement, offset: number): void => code.setSelectionRange(offset, offset);

describe('CodeEditor keys', () => {
  it('indents with Tab and Enter, and leaves Shift+Tab to the browser', () => {
    const code = open('a [');
    at(code, 3);
    expect(fireEvent.keyDown(code, { key: 'Enter' })).toBe(false);
    fireEvent.keyDown(code, { key: 'Escape' });
    fireEvent.keyDown(code, { key: 'Tab' });
    expect(useDoc.getState().text).toBe('a [\n    ');
    expect(fireEvent.keyDown(code, { key: 'Tab', shiftKey: true })).toBe(true);
  });

  it('Enter in an empty line writes one more line, and Tab takes the first of the list', () => {
    const text = 'flow right format 3\n';
    const code = open(text);
    at(code, text.length);
    fireEvent.keyDown(code, { key: 'Enter' });
    expect(screen.getByRole('listbox')).toBeTruthy();
    fireEvent.keyDown(code, { key: 'Enter' });
    expect(code.value).toBe(`${text}\n\n`);
    fireEvent.keyDown(code, { key: 'Tab' });
    expect(code.value.trimEnd().length).toBeGreaterThan(text.length);
  });

  it('the list does not come back in the place where the caret goes later', () => {
    const text = 'flow right format 3\nmotion late 600ms\n';
    const code = open(text);
    at(code, text.length);
    fireEvent.keyDown(code, { key: 'Enter' });
    expect(screen.getByRole('listbox')).toBeTruthy();
    at(code, text.length);
    act(() => void document.dispatchEvent(new Event('selectionchange')));
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('Enter opens a level after a line that holds others', () => {
    const text = 'flow right format 3\nmotion late 600ms';
    const code = open(text);
    at(code, text.length);
    fireEvent.keyDown(code, { key: 'Enter' });
    expect(code.value).toBe(`${text}\n  `);
  });

  it('does nothing while a character is composed', () => {
    const code = open('a');
    expect(fireEvent.keyDown(code, { key: 'Tab', keyCode: 229 })).toBe(true);
    expect(fireEvent.keyDown(code, { key: 'Tab', isComposing: true })).toBe(true);
    expect(code.value).toBe('a');
  });

  it('leaves the editor with Escape, also when read-only', () => {
    const code = open('a', 'view');
    expect(fireEvent.keyDown(code, { key: 'Tab' })).toBe(true);
    expect(fireEvent.keyDown(code, { key: 'Escape' })).toBe(false);
    expect(document.activeElement).not.toBe(code);
  });

  it('moves in the list with the arrows, around both ends, and closes only the list', async () => {
    useWorkspace.setState({ vocab: EMPTY_VOCAB });
    const text = 'flow right format 2\nstyle .uno [weight: 3]\nstyle .dos [weight: 3]\na "A" [class: ]\n';
    const code = open(text);
    at(code, text.indexOf(' ]') + 1);
    fireEvent.keyDown(code, { key: ' ', ctrlKey: true });
    const options = await screen.findAllByRole('option');
    const selected = (): string[] => options.map((o) => o.getAttribute('aria-selected') ?? '');
    fireEvent.keyDown(code, { key: 'ArrowUp' });
    expect(selected()).toEqual(['false', 'true']);
    fireEvent.keyDown(code, { key: 'ArrowDown' });
    expect(selected()).toEqual(['true', 'false']);
    expect(fireEvent.keyDown(code, { key: 'ArrowLeft' })).toBe(true);
    expect(screen.queryByRole('listbox')).toBeNull();
    fireEvent.keyDown(code, { key: ' ', ctrlKey: true });
    await screen.findByRole('listbox');
    fireEvent.keyDown(code, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(code);
  });

  it('selects the place of a problem', () => {
    const code = open('ab\ncdef\n');
    act(() => usePreview.setState({ file: 'flujo.oak', diagnostics: [{ line: 2, col: 2, endCol: 4, message: 'mal', path: '' }] }));
    fireEvent.click(screen.getByRole('button', { name: 'Ver' }));
    expect(document.activeElement).toBe(code);
    expect(code.value.slice(code.selectionStart, code.selectionEnd)).toBe('de');
  });
});
