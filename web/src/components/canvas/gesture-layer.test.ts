// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GestureFrame } from '../../../../src/gesture.ts';
import { GesturePainter, type PeerGesture } from './gesture-layer';
import { GestureRecorder } from './gesture-record';

let svg: SVGSVGElement;
let shown: readonly PeerGesture[] = [];

beforeAll(() => {
  if (typeof CSS === 'undefined') vi.stubGlobal('CSS', { escape: (s: string) => s });
});

function draw(): SVGSVGElement {
  document.body.innerHTML =
    '<svg data-oak="flow">' +
    '<g class="oak-node" data-id="a" data-x="0" data-y="0" data-w="10" data-h="10"><rect/></g>' +
    '<g class="oak-node" data-id="b" data-x="40" data-y="0" data-w="10" data-h="10" transform="translate(1 1)"><rect/></g>' +
    '<g class="oak-edge" data-index="0"><path d="M10 5L40 5"/></g>' +
    '</svg>';
  const found = document.querySelector('svg');
  if (!(found instanceof SVGSVGElement)) throw new Error('sin svg');
  Object.defineProperty(found, 'getScreenCTM', { value: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) });
  return found;
}

const node = (id: string): Element => svg.querySelector(`g[data-id="${id}"]`) ?? svg;
const edgePath = (): Element => svg.querySelector('g.oak-edge path') ?? svg;
const peer = (frame: Partial<GestureFrame>, clientId = 'bea'): PeerGesture => ({
  clientId,
  name: 'Bea',
  color: '#1864ab',
  frame: { seq: 1, page: null, kind: 'drag', sets: [], shapes: [], ...frame },
});
const move = (dx: number): Partial<GestureFrame> => ({
  sets: [
    { attr: 'transform', value: `translate(${dx} 0)`, add: false, at: [['id', 'oak-node', 'a']] },
    { attr: 'transform', value: `translate(${dx} 0)`, add: true, at: [['id', 'oak-node', 'b']] },
    { attr: 'd', value: `M10 5L${40 + dx} 5`, add: false, at: [['index', 'oak-edge', '0', 0]] },
  ],
});
const layer = (): Element => svg.querySelector('.ov-gestures') ?? svg;

function show(gestures: readonly PeerGesture[]): void {
  shown = gestures;
  painterOf?.draw();
}
let painterOf: GesturePainter | undefined;

function setup(): { painter: GesturePainter; recorder: GestureRecorder } {
  svg = draw();
  shown = [];
  const recorder = new GestureRecorder((el, attr) => painter.original(el, attr));
  const painter: GesturePainter = new GesturePainter({ gestures: () => shown, svg: () => svg, isLocal: (el) => recorder.touches(el), mute: (w) => recorder.mute(w) });
  painterOf = painter;
  return { painter, recorder };
}

describe('GesturePainter', () => {
  let painter: GesturePainter;
  let recorder: GestureRecorder;
  beforeEach(() => {
    ({ painter, recorder } = setup());
  });

  it('measures nothing when nobody moves anything, and leaves nothing behind when they stop', () => {
    const measured = vi.fn(() => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }));
    const still = svg.cloneNode(true);
    if (!(still instanceof SVGSVGElement)) throw new Error('no drawing');
    Object.defineProperty(still, 'getScreenCTM', { value: measured });
    svg.replaceWith(still);
    svg = still;
    show([]);
    expect(measured).not.toHaveBeenCalled();
    show([peer(move(30))]);
    expect(measured).toHaveBeenCalled();
    show([]);
    expect(node('a').hasAttribute('transform')).toBe(false);
    expect(layer().childElementCount).toBe(0);
  });

  it('moves and reshapes the same elements here, outlined in the person\'s color with the name', () => {
    show([peer(move(30))]);
    expect(node('a').getAttribute('transform')).toBe('translate(30 0)');
    expect(node('b').getAttribute('transform')).toBe('translate(1 1) translate(30 0)');
    expect(edgePath().getAttribute('d')).toBe('M10 5L70 5');
    const pg = layer().querySelector('.pg[data-peer="bea"]');
    expect(pg?.getAttribute('style')).toContain('#1864ab');
    expect([...(pg?.querySelectorAll('.pg-moves rect.peer-box') ?? [])]).toHaveLength(2);
    expect(pg?.querySelector('.pg-moves > g')?.getAttribute('transform')).toBe('translate(30 0)');
    expect(pg?.querySelector('.pg-trace')?.getAttribute('d')).toBe('M10 5L70 5');
    expect(pg?.querySelector('.pg-chip')?.textContent).toBe('Bea');
  });

  it('draws a replaced drawing without the gesture that was released, in the same paint', () => {
    show([peer({ ...move(30), end: 'commit' })]);
    expect(node('a').getAttribute('transform')).toBe('translate(30 0)');
    const old = svg;
    svg = draw();
    shown = [];
    painter.draw();
    expect(old).not.toBe(svg);
    expect(node('a').hasAttribute('transform')).toBe(false);
    expect(node('b').getAttribute('transform')).toBe('translate(1 1)');
    expect(layer().querySelector('.pg')).toBeNull();
  });

  it('follows each frame by shifting the same outlines, and puts everything back when the gesture ends', () => {
    show([peer(move(30))]);
    const outline = layer().querySelector('.pg-moves rect');
    show([peer(move(50))]);
    expect(layer().querySelector('.pg-moves rect')).toBe(outline);
    expect(layer().querySelector('.pg-moves > g')?.getAttribute('transform')).toBe('translate(50 0)');
    expect(node('b').getAttribute('transform')).toBe('translate(1 1) translate(50 0)');
    show([]);
    expect(node('a').hasAttribute('transform')).toBe(false);
    expect(node('b').getAttribute('transform')).toBe('translate(1 1)');
    expect(edgePath().getAttribute('d')).toBe('M10 5L40 5');
    expect(layer().children).toHaveLength(0);
  });

  it('lets this tab\'s own gesture win over the element it drags, and gives it the clean starting value', () => {
    show([peer(move(30))]);
    painter.revert();
    expect(node('b').getAttribute('transform')).toBe('translate(1 1)');
    recorder.start(svg);
    node('b').setAttribute('transform', 'translate(1 1) translate(0 9)');
    painter.draw();
    expect(node('b').getAttribute('transform')).toBe('translate(1 1) translate(0 9)');
    expect(node('a').getAttribute('transform')).toBe('translate(30 0)');
    expect(recorder.sets()).toEqual([{ attr: 'transform', value: 'translate(0 9)', add: true, at: [['id', 'oak-node', 'b']] }]);
    recorder.stop();
    node('b').setAttribute('transform', 'translate(1 1)');
    painter.draw();
    expect(node('b').getAttribute('transform')).toBe('translate(1 1) translate(30 0)');
  });

  it('draws the marks of the gesture and the text being typed, tinted per person', () => {
    show([
      peer({ kind: 'drop', shapes: [{ tag: 'rect', attrs: { x: '1', y: '2', width: '3', height: '4', class: 'ghost' } }] }),
      peer({ kind: 'type', text: { box: { x: 0, y: 0, w: 100, h: 20 }, value: 'Hola\nmundo' } }, 'cai'),
    ]);
    expect(layer().querySelector('[data-peer="bea"] rect.ghost')?.getAttribute('width')).toBe('3');
    const typed = layer().querySelector('[data-peer="cai"] .pg-text');
    expect([...(typed?.querySelectorAll('tspan') ?? [])].map((t) => t.textContent)).toEqual(['Hola', 'mundo', '|']);
    expect(layer().querySelector('[data-peer="cai"] .pg-chip')?.textContent).toBe('Bea');
  });

  it('shows a typed id in a strip under the element, not over its label', () => {
    show([peer({ kind: 'type', text: { box: { x: 0, y: 0, w: 100, h: 20 }, value: 'pago-v2', field: 'id' } })]);
    expect(layer().querySelector('.pg-tbox')?.getAttribute('y')).toBe('26');
    expect(layer().querySelector('.pg-tval')?.textContent).toBe('id: pago-v2|');
  });

  it('starts over on a new drawing (the commit render) without touching the old one', () => {
    show([peer(move(30))]);
    const old = svg;
    svg = draw();
    show([peer(move(10))]);
    expect(old.querySelector('g[data-id="a"]')?.getAttribute('transform')).toBe('translate(30 0)');
    expect(node('a').getAttribute('transform')).toBe('translate(10 0)');
    expect(painter.original(node('a'), 'transform')).toBeNull();
  });
});
