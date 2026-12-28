// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { analyze } from 'oak-format/engine/analysis/analyze.js';
import { describe, expect, it, vi } from 'vitest';
import { useDoc } from '../../store/doc';
import { usePreview } from '../../store/preview';
import { setupDom } from '../../test/setup-dom';
import { CodeEditor } from './CodeEditor';

setupDom();

const HEAD = 'flow right format 3\nstyle .critico [weight: 3]\n';
const WRONG = `${HEAD}a "A" [class: critco]\nb "B" [class: urgente]\na -> b\n`;

/** What the worker answers for the text of now. */
const read = (): void => {
  const { text } = useDoc.getState();
  act(() => usePreview.setState({ problems: analyze(text).problems, analyzed: text }));
};

function open(text: string, { access = 'edit', isFinger = false }: { access?: 'edit' | 'view'; isFinger?: boolean } = {}): HTMLTextAreaElement {
  if (isFinger) vi.stubGlobal('matchMedia', (media: string) => ({ media, matches: media === '(pointer: coarse)', addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  useDoc.setState({ file: 'flujo.oak', text, saved: text, loading: false, access, past: [], future: [] });
  render(<CodeEditor />);
  read();
  const code = screen.getByRole<HTMLTextAreaElement>('combobox');
  act(() => code.focus());
  return code;
}

const goTo = (code: HTMLTextAreaElement, at: number): void => {
  code.setSelectionRange(at, at);
  act(() => void document.dispatchEvent(new Event('selectionchange')));
};
const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });
const type = (code: HTMLTextAreaElement, letters: string): void => {
  const at = code.selectionStart;
  code.setRangeText(letters, at, code.selectionEnd, 'end');
  fireEvent.input(code);
};

describe('the bar of problems', () => {
  it('tells the nearest problem to the caret and mends it in one step', () => {
    const code = open(WRONG);
    expect(screen.getByText('1 de 2')).toBeTruthy();
    goTo(code, WRONG.indexOf('urgente') + 2);
    expect(screen.getByText('2 de 2')).toBeTruthy();
    goTo(code, WRONG.indexOf('critco') + 2);
    fireEvent.click(button('Usar critico'));
    const mended = WRONG.replace('critco', 'critico');
    expect(code.value).toBe(mended);
    expect(code.selectionStart).toBe(mended.indexOf('critico]') + 'critico'.length);
    fireEvent.keyDown(code, { key: 'z', ctrlKey: true });
    expect(code.value).toBe(WRONG);
  });

  it('on a phone, the problem of another line leaves its room to the chips', () => {
    const code = open(`${WRONG}\n`, { isFinger: true });
    goTo(code, WRONG.length);
    expect(screen.queryByRole('button', { name: /^(Usar|Crear) |^Ver$/ })).toBeNull();
    goTo(code, WRONG.indexOf('"A"') + 1);
    expect(button('Usar critico')).toBeTruthy();
    goTo(code, WRONG.length);
    act(() => code.blur());
    expect(button(/^(Usar|Crear) |^Ver$/)).toBeTruthy();
  });

  it('a fix with many edits is one step too', () => {
    const text = `${HEAD}a "A"\na -> z\nz -> a\n`;
    const code = open(text);
    const fix = button(/^Crear caja/);
    fireEvent.click(fix);
    read();
    expect(usePreview.getState().problems).toEqual([]);
    expect(screen.queryByRole('button', { name: /^Crear/ })).toBeNull();
    fireEvent.keyDown(code, { key: 'z', ctrlKey: true });
    expect(code.value).toBe(text);
  });

  it('does not mend a text that changed after it was read', () => {
    const code = open(WRONG);
    const fix = button('Usar critico');
    act(() => useDoc.setState({ text: `# hola\n${WRONG}` }));
    fireEvent.click(fix);
    expect(code.value).toBe(`# hola\n${WRONG}`);
  });

  it('goes from one to the next, without taking the focus', () => {
    const code = open(WRONG);
    act(() => code.blur());
    fireEvent.click(button(/^Siguiente problema/));
    expect(code.value.slice(code.selectionStart, code.selectionEnd)).toBe('urgente');
    expect(document.activeElement).not.toBe(code);
    fireEvent.click(button(/^Siguiente problema/));
    expect(code.value.slice(code.selectionStart, code.selectionEnd)).toBe('critco');
  });

  it('who can only read sees the problem, and nothing to change', () => {
    open(WRONG, { access: 'view' });
    expect(button('Ver')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Usar/ })).toBeNull();
  });

  it('a word that is being written is not wrong yet', () => {
    const code = open(`${HEAD}a "A" [class: ]\n`);
    goTo(code, code.value.indexOf(']\n', HEAD.length));
    type(code, 'crit');
    read();
    expect(usePreview.getState().problems).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /^Crear/ })).toBeNull();
    fireEvent.keyDown(code, { key: 'Escape' });
    expect(button('Crear estilo crit')).toBeTruthy();
  });
});

describe('the number at the caret', () => {
  const TEXT = 'flow right format 3\na "A" [motion: late]\nmotion late 600ms\n  at 50% [scale: 1.2]\n';

  it('moves live, as one step of the history', () => {
    const code = open(TEXT);
    goTo(code, TEXT.indexOf('600ms') + 1);
    const slider = screen.getByRole('slider');
    fireEvent.change(slider, { target: { value: '800' } });
    fireEvent.change(slider, { target: { value: '900' } });
    expect(code.value).toBe(TEXT.replace('600ms', '900ms'));
    expect(useDoc.getState().past).toHaveLength(1);
    fireEvent.keyDown(code, { key: 'z', ctrlKey: true });
    expect(code.value).toBe(TEXT);
  });

  it('goes away with the caret, also when the slider did not tell its end', () => {
    const code = open(TEXT);
    goTo(code, TEXT.indexOf('600ms') + 1);
    fireEvent.change(screen.getByRole('slider'), { target: { value: '800' } });
    goTo(code, 0);
    expect(screen.queryByRole('slider')).toBeNull();
  });

  it('is only for who can write', () => {
    const code = open(TEXT, { access: 'view' });
    goTo(code, TEXT.indexOf('600ms') + 1);
    expect(screen.queryByRole('slider')).toBeNull();
  });
});

describe('the play button of a line', () => {
  it('is in the lines that move something', () => {
    open('flow right format 3\na "A"\nb "B"\nanimate scene\n  step : Uno\n    show a\n');
    expect(button('Reproducir la línea 4')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reproducir la línea 2' })).toBeNull();
  });
});

describe('with a finger', () => {
  it('has the suggestions over the keys, and no list', () => {
    const text = `${HEAD}a "A" [class: ]\n`;
    const code = open(text, { isFinger: true });
    goTo(code, text.indexOf(']\n', HEAD.length));
    fireEvent.click(button(/^critico/));
    expect(code.value).toContain('[class: critico]');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('its keys write, go in, undo and hide the keyboard', () => {
    const code = open('flow right format 3\na', { isFinger: true });
    goTo(code, code.value.length);
    fireEvent.click(button('Flecha'));
    expect(code.value).toBe('flow right format 3\na -> ');
    fireEvent.click(button('Un paso más adentro'));
    expect(code.value).toBe('flow right format 3\n  a -> ');
    expect(code.selectionStart).toBe(code.value.length);
    fireEvent.click(button('Deshacer'));
    expect(code.value).toBe('flow right format 3\na');
    fireEvent.click(button('Ocultar el teclado'));
    expect(document.activeElement).not.toBe(code);
    expect(screen.queryByRole('group', { name: 'Teclas de Oak' })).toBeNull();
  });
});
