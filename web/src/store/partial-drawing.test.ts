// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Analysis, Problem } from 'oak-format/engine/analysis/types.js';
import { noFileRefs } from '../../../src/diagram-ref.ts';
import { drawPreview } from '../../../src/draw-preview.ts';
import { landOn } from 'oak-format/engine/model/edit/placement.js';
import { deleteSelection, nudgeSelection, selectAllNodes } from '../components/canvas/actions';
import { trackAlign } from '../components/canvas/align-next';
import { allBoxes } from '../components/canvas/boxes';
import { CanvasController } from '../components/canvas/controller';
import { handleCanvasKey } from '../hooks/useCanvasKeys';
import { setupDom } from '../test/setup-dom';
import { currentDoc, useDoc } from './doc';
import { usePreview } from './preview';
import { useSelection } from './selection';

const reply = vi.hoisted(() => vi.fn<(file: string, text: string) => Promise<unknown>>());
vi.mock('../drawing/index', () => ({ drawing: { preview: reply, start: vi.fn() } }));

setupDom();

/** Its first connection is wrong, so the second one is the first of the drawing. */
const TEXT = JSON.stringify({ type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], edges: [{ from: 'a', to: 'ghost' }, { from: 'b', to: 'c' }] });
const RIGHT = { type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], edges: [{ from: 'b', to: 'c' }] };
const PROBLEM: Problem = { line: 1, col: 80, endCol: 85, message: 'No existe «ghost».', path: 'edges.0.to', fixes: [] };

let canvas: CanvasController;
let root: HTMLElement;
let page: Document;

/** jsdom does not load a `srcdoc`: the drawing is written in the frame that waits for it. */
function loadFrame(html: string): void {
  const frame = [...root.querySelectorAll('iframe')].find((f) => f.srcdoc !== '');
  const doc = frame?.contentDocument;
  if (!frame || !doc) throw new Error('sin marco');
  Object.assign(doc, { fonts: { ready: Promise.resolve() } });
  doc.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML;
  const ctm = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  for (const svg of doc.querySelectorAll('svg')) Object.assign(svg, { getScreenCTM: () => ({ ...ctm, inverse: () => ctm }) });
  page = doc;
  frame.dispatchEvent(new Event('load'));
}

async function open(analysis: Analysis, text = TEXT): Promise<void> {
  const out = await drawPreview({ file: 'a.json', text }, noFileRefs, analysis);
  reply.mockResolvedValue(out);
  useDoc.setState({ file: 'a.json', text, saved: text, autosave: false });
  await vi.waitFor(() => expect(usePreview.getState().html).toBe(out.html));
  loadFrame(out.html);
}

beforeEach(() => {
  vi.stubGlobal('CSS', { escape: (s: string) => s });
  vi.stubGlobal('ResizeObserver', class {
    observe = (): void => undefined;
    disconnect = (): void => undefined;
  });
  root = document.createElement('div');
  document.body.replaceChildren(root);
  canvas = new CanvasController(root);
});

afterEach(() => canvas.dispose());

const press = (selector: string): void => {
  const on = page.querySelector(selector);
  if (!on) throw new Error(`sin ${selector}`);
  for (const type of ['pointerdown', 'pointerup']) on.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', clientX: 5, clientY: 5 }));
};

it('is on the canvas, and the canvas changes nothing of the text from it', async () => {
  await open({ problems: [PROBLEM], drawable: RIGHT });
  expect(currentDoc()).toBeDefined();
  expect(page.querySelectorAll('g.oak-node')).toHaveLength(3);
  expect(page.querySelectorAll('g.oak-edge')).toHaveLength(1);
  expect(canvas.svg()).toBeUndefined();
  expect(page.body.classList.contains('oak-edit')).toBe(false);

  press('g.oak-edge');
  press('g.oak-node');
  expect(useSelection.getState().selection).toEqual({ kind: 'none' });
  expect(selectAllNodes()).toBe(false);
  for (const key of ['Delete', 'ArrowLeft', 'Tab', 'r']) expect(handleCanvasKey(new KeyboardEvent('keydown', { key }))).toBe(false);
  expect(deleteSelection()).toBe(false);
  expect(nudgeSelection({ x: 8, y: 0 })).toBe(false);
  expect(useDoc.getState().text).toBe(TEXT);
});

it('gives no measures that an edit of another panel would write', async () => {
  await open({ problems: [] }, JSON.stringify(RIGHT));
  expect(Object.keys(allBoxes())).toEqual(['a', 'b', 'c']);
  await open({ problems: [PROBLEM], drawable: RIGHT });
  await vi.waitFor(() => expect(allBoxes()).toEqual({}));
});

it('does not move a new box to its spot', async () => {
  const spot = { x: 900, y: 900, w: 10, h: 10 };
  useDoc.setState({ file: 'a.json' });
  trackAlign('b', spot, 'right', false);
  expect(landOn(spot, { x: 0, y: 0, w: 10, h: 10 }, 'right')).not.toEqual({ x: 0, y: 0 });
  await open({ problems: [PROBLEM], drawable: RIGHT });
  await new Promise((r) => setTimeout(r, 200));
  expect(useDoc.getState().text).toBe(TEXT);
});
