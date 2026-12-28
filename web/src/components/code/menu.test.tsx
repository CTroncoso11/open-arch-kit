// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useDoc } from '../../store/doc';
import { setupDom } from '../../test/setup-dom';
import { CodeEditor } from './CodeEditor';

setupDom();

const TEXT = 'architecture right format 3\nweb "Tienda" [tech: react]\npagos "Pagos" [tech: go]\ndb "Datos" [icon: db]\nweb -> db\n';

function open(text: string, isFinger = false): HTMLTextAreaElement {
  if (isFinger) vi.stubGlobal('matchMedia', (media: string) => ({ media, matches: media === '(pointer: coarse)', addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  useDoc.setState({ file: 'flujo.oak', text, saved: text, loading: false, access: 'edit', past: [], future: [] });
  render(<CodeEditor />);
  const code = screen.getByRole<HTMLTextAreaElement>('combobox');
  act(() => code.focus());
  code.setSelectionRange(text.length, text.length);
  act(() => void document.dispatchEvent(new Event('selectionchange')));
  return code;
}

const key = (code: HTMLElement, name: string, more = {}): boolean => fireEvent.keyDown(code, { key: name, ...more });
const ask = (code: HTMLElement): boolean => key(code, ' ', { ctrlKey: true });
const type = (code: HTMLTextAreaElement, letters: string): void => {
  code.setRangeText(letters, code.selectionStart, code.selectionEnd, 'end');
  fireEvent.input(code);
};
const rows = (): string[] => screen.getAllByRole('option').map((el) => el.textContent ?? '');
const row = (name: RegExp): HTMLElement => screen.getAllByRole('option', { name })[0]!;
const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });
const selected = (code: HTMLTextAreaElement): string => code.value.slice(code.selectionStart, code.selectionEnd);

describe('the menu with a mouse and keys', () => {
  it('asks first what to do, and opens it with its keys', () => {
    const code = open(TEXT);
    ask(code);
    ['Crear', 'Conectar', 'Cambiar', 'Animar', 'Estilo', 'Datos'].forEach((name, i) => expect(rows()[i]).toMatch(new RegExp(`^${name}`)));
    key(code, 'ArrowRight');
    expect(rows()[0]).toMatch(/^Caja vacía/);
    expect(button('Crear')).toBeTruthy();
    key(code, 'ArrowLeft');
    expect(rows()[0]).toMatch(/^Crear/);
    key(code, 'ArrowDown');
    key(code, 'Enter');
    expect(rows()[0]).toMatch(/^Pagos/);
    key(code, 'Escape');
    expect(rows()[0]).toMatch(/^Crear/);
    key(code, 'Escape');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(code.value).toBe(TEXT);
  });

  it('Backspace goes back, and does not take a letter', () => {
    const code = open(TEXT);
    ask(code);
    key(code, 'Enter');
    expect(key(code, 'Backspace')).toBe(false);
    expect(rows()[0]).toMatch(/^Crear/);
    expect(code.value).toBe(TEXT);
  });

  it('the word that found an action goes away when it opens', () => {
    const code = open(TEXT);
    type(code, 'crear');
    key(code, 'Tab');
    expect(code.value).toBe(TEXT);
    expect(rows()[0]).toMatch(/^Caja vacía/);
  });

  it('writes a box with its name selected, as one step', () => {
    const code = open(TEXT);
    ask(code);
    key(code, 'Enter');
    key(code, 'Enter');
    expect(code.value).toBe(`${TEXT}caja "Caja"`);
    expect(selected(code)).toBe('Caja');
    key(code, 'z', { ctrlKey: true });
    expect(code.value).toBe(TEXT);
  });

  it('goes through the ways of a row with the arrows, and takes one with a click', () => {
    const code = open(TEXT);
    ask(code);
    key(code, 'Enter');
    key(code, 'ArrowDown');
    expect(row(/^Servidor/).textContent).toContain('Simple');
    key(code, 'ArrowRight');
    expect(row(/^Servidor/).textContent).toContain('NestJS');
    fireEvent.click(within(row(/^Servidor/)).getByTitle('Python'));
    expect(code.value.slice(TEXT.length)).toContain('tech: python');
  });

  it('changes a box in its own line, and one undo takes all back', () => {
    const code = open(TEXT);
    type(code, 'cambiar pagos');
    key(code, 'Tab');
    const changed = TEXT.replace('[tech: go]', '[tech: go, ]');
    expect(code.value).toBe(changed);
    expect(code.selectionStart).toBe(changed.indexOf('go, ]') + 4);
    expect(screen.getByRole('listbox')).toBeTruthy();
    key(code, 'z', { ctrlKey: true });
    expect(code.value).not.toContain('go, ]');
  });

  it('makes a box beat with two edits in one step', () => {
    const code = open(TEXT);
    ask(code);
    fireEvent.click(row(/^Animar/));
    fireEvent.click(row(/^Pagos/));
    expect(code.value).toContain('motion latido');
    expect(code.value).toContain('[tech: go, motion: latido]');
    key(code, 'z', { ctrlKey: true });
    expect(code.value).toBe(TEXT);
  });

  it('the pointer over a row does not make Enter take it in an empty line', () => {
    const code = open('architecture right format 3\n');
    key(code, 'Enter');
    fireEvent.pointerMove(row(/^Servidor/));
    expect(row(/^Servidor/).getAttribute('aria-selected')).toBe('true');
    key(code, 'Enter');
    expect(code.value).toBe('architecture right format 3\n\n\n');
  });
});

describe('the menu with a finger', () => {
  it('has the six actions in sight, and opens the ways under a row', () => {
    const code = open(TEXT, true);
    const actions = within(screen.getByRole('group', { name: 'Qué quieres hacer' })).getAllByRole('button');
    expect(actions.map((el) => el.textContent)).toEqual(['Crear', 'Conectar', 'Cambiar', 'Animar', 'Estilo', 'Datos']);
    fireEvent.click(actions[0]!);
    fireEvent.click(button(/^Base de datos/));
    fireEvent.click(button('MongoDB'));
    expect(code.value.slice(TEXT.length)).toContain('tech: mongodb');
    expect(document.activeElement).toBe(code);
  });

  it('goes back from an action', () => {
    open(TEXT, true);
    fireEvent.click(button('Conectar'));
    fireEvent.click(button('Volver: Conectar'));
    expect(button('Crear')).toBeTruthy();
  });

  it('looks for words in a field of its own, which writes nothing in the code', () => {
    const code = open(TEXT, true);
    const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'Buscar' });
    act(() => field.focus());
    expect(document.activeElement).toBe(field);
    fireEvent.change(field, { target: { value: 'zzzz' } });
    expect(code.value).toBe(TEXT);
    fireEvent.change(field, { target: { value: 'mongo' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(document.activeElement).toBe(code);
    expect(code.value.slice(TEXT.length)).toContain('tech: mongodb');
  });

  it('its search ends with the button, and the menu is whole again', () => {
    const code = open(TEXT, true);
    const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'Buscar' });
    act(() => field.focus());
    fireEvent.change(field, { target: { value: 'mongo' } });
    fireEvent.click(button('Listo'));
    expect(document.activeElement).toBe(code);
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Buscar' }).value).toBe('');
    expect(button('Animar')).toBeTruthy();
  });

  it('leaves its place to the keys of Oak while a word is written', () => {
    const code = open(TEXT, true);
    expect(screen.queryByRole('group', { name: 'Teclas de Oak' })).toBeNull();
    type(code, 'web');
    expect(screen.getByRole('group', { name: 'Teclas de Oak' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Buscar' })).toBeNull();
  });
});
