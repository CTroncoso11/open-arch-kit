// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDoc } from '../../store/doc';
import { setupDom } from '../../test/setup-dom';
import { ColorAtText } from './ColorAtText';
import type { TextMetrics } from './caret';
import { HOVER_MS, useColorAt } from './useColorAt';
import { useCodeText } from './useCodeText';

setupDom();

const TEXT = `flow right format 3
color marca #c33c00
a "A" [fill: marca]
b "B" [fill: marca]
c "C" [fill: #1d5b94]
`;
const METRICS: TextMetrics = { x: 0, y: 0, ch: 9, line: 20 };
const onShown = (): void => undefined;

function Harness({ isEnabled }: { isEnabled: boolean }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const { text, onInput, put } = useCodeText(area, { onShown });
  const color = useColorAt({ area, mirror, metrics: METRICS, text, isEnabled, put });
  return (
    <>
      <textarea ref={area} aria-label="codigo" onInput={onInput} />
      <div ref={mirror} />
      <p>fuera</p>
      <ColorAtText color={color} area={area} mirror={mirror} metrics={METRICS} />
    </>
  );
}

function open(text = TEXT, isEnabled = true): HTMLTextAreaElement {
  useDoc.setState({ file: 'flujo.oak', text, saved: text, loading: false, access: 'edit', past: [], future: [] });
  render(<Harness isEnabled={isEnabled} />);
  // The caret goes to the first line, which has no colour.
  const code = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'codigo' });
  code.setSelectionRange(3, 3);
  return code;
}

/** jsdom measures nothing: each line has its colour at the left edge. */
const on = (line: number): { clientX: number; clientY: number } => ({ clientX: 0, clientY: (line - 1) * 20 + 5 });
const press = (code: HTMLElement, line: number): void => {
  fireEvent.pointerDown(code, on(line));
  fireEvent.click(code, on(line));
};
const hover = (code: HTMLElement, line: number): void => void fireEvent.pointerMove(code, { ...on(line), pointerType: 'mouse', buttons: 0 });
const pass = (ms: number): void => act(() => void vi.advanceTimersByTime(ms));
const card = (): HTMLElement | null => screen.queryByRole('dialog');
const pick = (name: string | RegExp): void => {
  fireEvent.click(screen.getByRole('radio', { name }));
  pass(200);
};
const button = (name: string): void => void fireEvent.click(screen.getByRole('button', { name }));

describe('useColorAt', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('opens when the pointer rests on a colour, and goes away with it', () => {
    const code = open();
    hover(code, 5);
    pass(HOVER_MS - 20);
    expect(card()).toBeNull();
    pass(40);
    expect(card()).toBeTruthy();
    hover(code, 1);
    pass(500);
    expect(card()).toBeNull();
  });

  it('stays when the pointer goes to the card', () => {
    const code = open();
    hover(code, 5);
    pass(HOVER_MS);
    fireEvent.pointerLeave(code);
    fireEvent.pointerEnter(card() as HTMLElement);
    pass(1000);
    expect(card()).toBeTruthy();
  });

  it('does not open while a button is pressed, nor where nobody can write', () => {
    const code = open(TEXT, false);
    hover(code, 5);
    press(code, 5);
    pass(500);
    expect(card()).toBeNull();
  });

  it('changes the colour for all that use its name, in one step to undo, and leaves the caret', () => {
    const code = open();
    code.setSelectionRange(TEXT.length, TEXT.length);
    press(code, 3);
    pick('Rojo');
    pick('Azul');
    expect(code.value).toBe(TEXT.replace('#c33c00', '#2f6db5'));
    expect(code.selectionStart).toBe(TEXT.length);
    expect(useDoc.getState().past).toEqual([TEXT]);
    act(() => useDoc.getState().undo());
    expect(code.value).toBe(TEXT);
  });

  it('takes the change from all to only here, and back', () => {
    const code = open();
    press(code, 3);
    pick('Rojo');
    pick('Solo aquí');
    expect(code.value).toBe(TEXT.replace('a "A" [fill: marca]', 'a "A" [fill: #b23a48]'));
    pick(/^Todo/);
    expect(code.value).toBe(TEXT.replace('#c33c00', '#b23a48'));
    button('Volver');
    expect(code.value).toBe(TEXT);
    expect(card()).toBeNull();
  });

  it('a last colour still on its way arrives after Listo, and not after Volver', () => {
    const code = open();
    press(code, 5);
    const turn = (): void => void fireEvent.keyDown(screen.getByRole('slider', { name: 'Tono' }), { key: 'ArrowRight' });
    turn();
    const first = code.value;
    turn();
    expect(code.value).toBe(first);
    button('Listo');
    expect(code.value).not.toBe(first);
    const second = code.value;
    pass(1000);
    press(code, 5);
    turn();
    turn();
    button('Volver');
    pass(1000);
    expect(code.value).toBe(second);
  });

  it('stays open when the pace of the wheel writes, which shows the text in the middle of the write', () => {
    const code = open();
    press(code, 3);
    const turn = (): void => void fireEvent.keyDown(screen.getByRole('slider', { name: 'Tono' }), { key: 'ArrowRight' });
    turn();
    const first = code.value;
    turn();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false);
    vi.advanceTimersByTime(200);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    expect(code.value).not.toBe(first);
    pass(200);
    expect(card()).toBeTruthy();
  });

  it('gives a name to a colour and goes on with it', () => {
    const code = open();
    press(code, 5);
    button('Guardar con nombre');
    expect(code.value).toBe(TEXT.replace('#c33c00\n', '#c33c00\ncolor marca-2 #1d5b94\n').replace('fill: #1d5b94', 'fill: marca-2'));
    expect(screen.getByRole('radio', { name: 'Todo «marca-2»' })).toBeTruthy();
    pick('Rojo');
    expect(code.value).toContain('color marca-2 #b23a48\n');
  });

  it('goes with its colour when someone else writes before it, and away when they change it', () => {
    const code = open();
    press(code, 5);
    const other = TEXT.replace('a "A"', 'a "Otro nombre"');
    act(() => useDoc.setState({ text: other }));
    expect(card()).toBeTruthy();
    pick('Rojo');
    expect(code.value).toBe(other.replace('#1d5b94', 'red'));
    act(() => useDoc.setState({ text: other }));
    expect(card()).toBeNull();
  });

  it('closes with Escape, with what is written and with a press out of it, but not with one on its word', () => {
    const code = open();
    const outer = vi.fn();
    window.addEventListener('keydown', outer);
    press(code, 5);
    fireEvent.keyDown(code, { key: 'Escape' });
    window.removeEventListener('keydown', outer);
    expect(card()).toBeNull();
    expect(outer).not.toHaveBeenCalled();
    press(code, 5);
    press(code, 5);
    expect(card()).toBeTruthy();
    fireEvent.pointerDown(screen.getByText('fuera'));
    expect(card()).toBeNull();
    press(code, 5);
    code.setRangeText('x', 3, 3);
    fireEvent.input(code);
    expect(card()).toBeNull();
  });

  it('on a phone, a tap opens it without the keyboard', () => {
    vi.stubGlobal('matchMedia', (media: string) => ({ media, matches: media === '(pointer: coarse)', addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const code = open();
    expect(fireEvent.mouseDown(code, on(5))).toBe(false);
    act(() => code.focus());
    press(code, 5);
    expect(card()).toBeTruthy();
    expect(document.activeElement).not.toBe(code);
  });
});
