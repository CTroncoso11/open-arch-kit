import { vi } from 'vitest';
import type { Box, JsonObject, Point } from 'oak-format/engine/model/model.js';
import { useCanvas } from '../../store/canvas';
import { usePreview } from '../../store/preview';
import type { Selection } from '../../store/selected';
import { useSelection } from '../../store/selection';
import { openPartDoc } from '../inspector/parts/test-utils';
import { announceCanvasPress } from '../ui/usePopover';
import { CanvasController } from './controller';
import { readBoxes } from './dom';
import { sayPiecePress } from './piece-press';
import { setActiveCanvas, type CanvasHandle } from './registry';

export interface Matrix {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

export const FLOW: JsonObject = {
  type: 'flow',
  nodes: [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
    { id: 'c', label: 'C' },
  ],
  edges: [
    { from: 'a', to: 'b', label: 'sí' },
    { from: 'b', to: 'c' },
  ],
};

const node = (id: string, [x, y, w, h]: readonly number[]): string =>
  `<g class="oak-node" data-id="${id}" data-x="${x}" data-y="${y}" data-w="${w}" data-h="${h}"><rect/><text>${id}</text></g>`;

const FLOW_SVG =
  node('a', [0, 0, 100, 50]) +
  node('b', [200, 0, 100, 50]) +
  node('c', [400, 0, 100, 50]) +
  '<g class="oak-edge" data-index="0"><path d="M100 25L200 25"/><path class="oak-hit" d="M100 25L200 25"/></g>' +
  '<g class="oak-edge" data-index="1"><path d="M300 25L400 25"/><path class="oak-hit" d="M300 25L400 25"/></g>' +
  '<g class="oak-elabel" data-index="0" data-x="130" data-y="5" data-w="40" data-h="16"><text>sí</text></g>';

export interface Stage {
  svg: SVGSVGElement;
  ctm: Matrix;
  pointer: Point | undefined;
  followed: string[][];
  fits: number;
  revealed: Box[];
}

/** Opens `doc` and draws `body` as its rendered sheet, with a canvas handle that runs `follow` callbacks at once. */
export function stage(doc: JsonObject = FLOW, body = FLOW_SVG, kind = 'flow'): Stage {
  if (typeof CSS === 'undefined' || typeof CSS.escape !== 'function') vi.stubGlobal('CSS', { escape: (s: string) => s });
  openPartDoc(doc, 'flow');
  document.body.innerHTML = `<svg data-oak="${kind}">${body}</svg>`;
  const svg = document.querySelector('svg');
  if (!svg) throw new Error('sin svg');
  const st: Stage = { svg, ctm: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }, pointer: undefined, followed: [], fits: 0, revealed: [] };
  Object.defineProperty(svg, 'getScreenCTM', { value: () => ({ ...st.ctm, inverse: () => st.ctm }) });
  const { nodes, groups } = readBoxes(svg);
  useCanvas.getState().setBoxes(nodes, groups);
  const handle: CanvasHandle = {
    svg: () => svg,
    centerPoint: () => ({ x: 250, y: 300 }),
    pointer: () => st.pointer,
    cancelGesture: () => false,
    reveal: (b) => st.revealed.push(b),
    follow: (ids, then) => {
      st.followed.push(ids);
      then?.(svg);
    },
    fitAfterRender: () => {
      st.fits++;
    },
  };
  setActiveCanvas(handle);
  return st;
}

export interface Mounted {
  canvas: CanvasController;
  /** The drawing on screen now. */
  svg: () => SVGSVGElement;
  /** Another drawing arrives: `source` is the text it was made from; none, as for one that is not of the diagram. */
  draw: (body: string, source: string | undefined) => void;
}

/** The real canvas, with the drawing of `drawn` on it. */
export function mountCanvas(drawn: SVGSVGElement): Mounted {
  vi.stubGlobal('ResizeObserver', class {
    observe = (): void => undefined;
    disconnect = (): void => undefined;
  });
  const sheet = (svg: string): string => `<div class="oak-sheet">${svg}</div>`;
  const { outerHTML } = drawn;
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  const canvas = new CanvasController(root);
  const show = (html: string, source?: string): void => usePreview.setState({ html, source, file: 'demo.json', page: '', revision: usePreview.getState().revision + 1 });
  show('x');
  const frame = root.querySelectorAll('iframe')[1];
  const page = frame?.contentDocument;
  if (!frame || !page) throw new Error('no frame');
  Object.assign(page, { fonts: { ready: Promise.resolve() } });
  page.body.innerHTML = sheet(outerHTML);
  const svg = (): SVGSVGElement => {
    const now = page.querySelector('svg');
    if (!now) throw new Error('no drawing');
    return now;
  };
  const ctm = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  Object.assign(Object.getPrototypeOf(svg()), { getScreenCTM: () => ({ ...ctm, inverse: () => ctm }) });
  frame.dispatchEvent(new Event('load'));
  return { canvas, svg, draw: (body, source) => show(sheet(`<svg data-oak="${drawn.getAttribute('data-oak')}">${body}</svg>`), source) };
}

export const hit = (svg: SVGSVGElement, selector: string): Element => {
  const el = svg.querySelector(selector);
  if (!el) throw new Error(`sin ${selector}`);
  return el;
};

/** A real press on a piece of the drawing, as the canvas says it. */
export function pressPiece(pressed: Selection): void {
  announceCanvasPress(window);
  const { selection: before, select } = useSelection.getState();
  select(pressed);
  sayPiecePress({ before, pressed });
}
