// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { usePreview } from '../../store/preview';
import { useSelection } from '../../store/selection';
import { useTools } from '../../store/tools';
import { setupDom } from '../../test/setup-dom';
import { CANVAS_PRESS } from '../ui/usePopover';
import { FLOW, hit, stage } from './canvas-fixture';
import { CanvasController } from './controller';
import { useLabelEdit } from './label-edit';
import { onDoublePress, onPiecePress, type PiecePress } from './piece-press';
import { useTimeline } from './player/timeline-store';

setupDom();

let canvas: CanvasController;
let svg: SVGSVGElement;
let said: PiecePress[];
let stop: () => void;

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe = (): void => undefined;
    disconnect = (): void => undefined;
  });
  const { outerHTML } = stage(FLOW).svg;
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  canvas = new CanvasController(root);
  usePreview.setState({ html: 'x', file: 'demo.json', revision: 1 });
  // jsdom does not load a `srcdoc`: the drawing is written in the frame that waits for it.
  const frame = root.querySelectorAll('iframe')[1];
  const page = frame?.contentDocument;
  if (!frame || !page) throw new Error('sin marco');
  Object.assign(page, { fonts: { ready: Promise.resolve() } });
  page.body.innerHTML = `<div class="oak-sheet">${outerHTML}</div>`;
  svg = page.querySelector('svg') ?? svg;
  const ctm = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  Object.assign(svg, { getScreenCTM: () => ({ ...ctm, inverse: () => ctm }) });
  frame.dispatchEvent(new Event('load'));
  said = [];
  stop = onPiecePress((press) => said.push(press));
});

afterEach(() => {
  stop();
  canvas.dispose();
  useTimeline.getState().leave();
});

const box = (id: string): Element => hit(svg, `g.oak-node[data-id="${id}"] rect`);
const node = (id: string) => ({ kind: 'node', ids: [id] });
const send = (type: string, on: Element, more: PointerEventInit = {}): void => void on.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: 20, ...more }));
function press(on: Element, more: PointerEventInit = {}, up: PointerEventInit = {}): void {
  send('pointerdown', on, more);
  send('pointerup', on, { ...more, ...up });
}

it.each(['mouse', 'touch'])('a press of a %s on a box is said, also when the box was selected already', (pointerType) => {
  press(box('a'), { pointerType });
  press(box('a'), { pointerType });
  expect(said).toEqual([
    { before: { kind: 'none' }, pressed: node('a') },
    { before: node('a'), pressed: node('a') },
  ]);
});

it('a drag, the other buttons, a key and an empty place are not', () => {
  send('pointerdown', box('b'), { clientX: 210 });
  send('pointermove', box('b'), { clientX: 260 });
  send('pointerup', box('b'), { clientX: 260 });
  expect(useSelection.getState().selection).toEqual(node('b'));
  press(box('a'), { button: 2 });
  box('a').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 20, clientY: 20 }));
  expect(useSelection.getState().selection).toEqual(node('a'));
  press(box('a'), { button: 1 });
  press(box('b'), { shiftKey: true });
  press(box('b'), { ctrlKey: true });
  press(svg);
  expect(said).toEqual([]);
});

it('nor one that comes up on another box, two fingers, a cancelled one or one with a tool', () => {
  send('pointerdown', box('a'));
  send('pointerup', box('b'));
  const finger = { pointerType: 'touch' };
  send('pointerdown', box('a'), finger);
  send('pointerdown', box('b'), { ...finger, pointerId: 2 });
  send('pointerup', box('b'), { ...finger, pointerId: 2 });
  send('pointerup', box('a'), finger);
  send('pointerdown', box('a'));
  send('pointercancel', box('a'));
  useTools.getState().setTool('rect');
  press(box('a'));
  expect(said).toEqual([]);
});

it('a double click is said before its text opens', () => {
  const isOpen = (): boolean => useLabelEdit.getState().edit !== undefined;
  const open: boolean[] = [];
  const stopDouble = onDoublePress(() => open.push(isOpen()));
  box('a').dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
  stopDouble();
  expect([...open, isOpen()]).toEqual([false, true]);
  useLabelEdit.getState().set(undefined);
});

it('nor the one that stops what plays', () => {
  const leave = (): void => useTimeline.getState().leave();
  window.addEventListener(CANVAS_PRESS, leave);
  useTimeline.getState().play(0);
  press(box('a'));
  expect(said).toEqual([]);
  press(box('a'));
  expect(said).toHaveLength(1);
  window.removeEventListener(CANVAS_PRESS, leave);
});
