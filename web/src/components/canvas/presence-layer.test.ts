// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PresencePeer } from '../../api/schemas';
import { moveCursor, resetCursors } from '../../store/cursors';
import { AGENT_FLASH_MS, AGENT_IDLE_MS, AGENT_WAIT_MS, CURSOR_FADE_MS, PresencePainter, refBoxes, refElements } from './presence-layer';

const node = (id: string, x: number, y: number, w: number, h: number): string =>
  `<g class="oak-node" data-id="${id}" data-x="${x}" data-y="${y}" data-w="${w}" data-h="${h}"><rect/></g>`;

let svg: SVGSVGElement;

function draw(kind: string, body: string): SVGSVGElement {
  document.body.innerHTML = `<svg data-oak="${kind}">${body}</svg>`;
  const found = document.querySelector('svg');
  if (!(found instanceof SVGSVGElement)) throw new Error('sin svg');
  Object.defineProperty(found, 'getScreenCTM', { value: () => ({ a: 2, b: 0, c: 0, d: 2, e: 10, f: 20 }) });
  return found;
}

const peer = (clientId: string, over: Partial<PresencePeer> = {}): PresencePeer => ({
  clientId,
  name: clientId === 'agent' ? 'Claude' : 'Bea',
  color: clientId === 'agent' ? '#ae4f2c' : '#1864ab',
  file: 'a.json',
  page: null,
  selection: [],
  cursor: null,
  at: 1,
  ...(clientId === 'agent' ? { agent: true as const } : {}),
  ...over,
});

const cursors = (): SVGElement[] => [...svg.querySelectorAll<SVGElement>('.ov-cursors > .peer')];
const outlines = (): Element[] => [...svg.querySelectorAll('.ov-peers > rect')];
const painter = (): PresencePainter => new PresencePainter({ svg: () => svg, size: () => ({ w: 800, h: 600 }) });

beforeAll(() => {
  if (typeof CSS === 'undefined') vi.stubGlobal('CSS', { escape: (s: string) => s });
});

beforeEach(() => {
  svg = draw('flow', `${node('a', 10, 20, 100, 40)}${node('b', 200, 100, 80, 40)}<g class="oak-edge" data-index="0"><path/></g><g class="oak-node" data-path="steps.2" data-x="0" data-y="0" data-w="10" data-h="10"></g>`);
});

afterEach(() => {
  resetCursors();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('refElements / refBoxes', () => {
  it('finds groups by data-path, data-id and "edges.N", never overlay elements', () => {
    expect(refElements(svg, 'a').map((e) => e.getAttribute('data-id'))).toEqual(['a']);
    expect(refElements(svg, 'steps.2')).toHaveLength(1);
    expect(refElements(svg, 'edges.0').map((e) => e.getAttribute('class'))).toEqual(['oak-edge']);
    expect(refElements(svg, 'relations.0')).toEqual([]);
    expect(refElements(svg, 'nada')).toEqual([]);
    svg.insertAdjacentHTML('beforeend', '<g class="oak-ov"><circle class="hdl" data-id="zz"/></g>');
    expect(refElements(svg, 'zz')).toEqual([]);
  });

  it('reads the layout box of a group', () => {
    expect(refBoxes(svg, 'b')).toEqual([{ x: 200, y: 100, w: 80, h: 40 }]);
  });
});

/** Where an element is moved to; a browser may leave out a zero y. */
function placeOf(el: HTMLElement | SVGElement | null | undefined): [number, number] {
  const [x = NaN, y = 0] = (/^translate\((.*)\)$/.exec(el?.style.transform ?? '')?.[1] ?? '').split(',').map(parseFloat);
  return [x, y];
}

describe('PresencePainter', () => {
  it('draws the pointers of their own channel frame by frame until they are still, on the same element', () => {
    vi.useFakeTimers();
    const p = painter();
    p.paint([peer('7')], 0);
    expect(cursors()).toEqual([]);
    moveCursor('7', { t: 1000, x: 0, y: 0, rest: true });
    p.move();
    vi.advanceTimersToNextFrame();
    const [cursor] = cursors();
    expect(placeOf(cursor)).toEqual([0, 0]);
    vi.advanceTimersByTime(500);
    expect(vi.getTimerCount()).toBe(0);
    moveCursor('7', { t: 1540, x: 100, y: 0, rest: true });
    p.move();
    const seen = new Set<string>();
    for (let i = 0; i < 20; i++) {
      vi.advanceTimersToNextFrame();
      seen.add(cursor?.style.transform ?? '');
    }
    expect(seen.size).toBeGreaterThan(2);
    expect(placeOf(cursor)).toEqual([100, 0]);
    expect(cursors()).toEqual([cursor]);
    expect(vi.getTimerCount()).toBe(0);
    p.dispose();
  });

  it('draws each peer\'s cursor with its name and color, and outlines its selection', () => {
    vi.useFakeTimers();
    const p = painter();
    p.paint([peer('bea', { cursor: { x: 5, y: 6 }, selection: ['a'] })], 0);
    const [cursor] = cursors();
    expect(placeOf(cursor)).toEqual([5, 6]);
    expect(cursor?.style.getPropertyValue('--c')).toBe('#1864ab');
    expect(cursor?.querySelector('text')?.textContent).toBe('Bea');
    expect(outlines()).toHaveLength(1);
    expect(outlines()[0]?.getAttribute('class')).toBe('peer-box');

    p.paint([peer('bea', { cursor: { x: 50, y: 60 }, selection: ['a'] })], 0);
    vi.advanceTimersByTime(1000);
    expect(cursors()).toEqual([cursor]);
    expect(placeOf(cursor)).toEqual([50, 60]);

    p.paint([peer('bea', { cursor: null, selection: [] })], 0);
    expect(cursors()).toEqual([]);
    expect(outlines()).toEqual([]);
  });

  it('draws again on a new drawing (sheet swap)', () => {
    const p = painter();
    p.paint([peer('bea', { cursor: { x: 1, y: 1 } })], 0);
    svg = draw('flow', node('a', 0, 0, 10, 10));
    p.paint([peer('bea', { cursor: { x: 1, y: 1 } })], 0);
    expect(cursors()).toHaveLength(1);
  });

  it('glides the agent to the first touched element after the render, flashes the touched elements, then fades', () => {
    vi.useFakeTimers();
    const p = painter();
    const agent = peer('agent', { selection: ['ghost', 'b', 'a'] });
    p.paint([agent], 1);
    expect(cursors()).toEqual([]);
    p.rendered();
    const [cursor] = cursors();
    expect(cursor?.dataset.peer).toBe('agent');
    expect(cursor?.classList.contains('glide')).toBe(true);
    expect(placeOf(cursor)).toEqual([240, 120]);
    expect(outlines().map((r) => r.getAttribute('class'))).toEqual(['peer-box flash', 'peer-box flash']);

    vi.advanceTimersByTime(AGENT_FLASH_MS);
    expect(outlines()).toEqual([]);
    expect(cursor?.classList.contains('idle')).toBe(false);
    vi.advanceTimersByTime(AGENT_IDLE_MS - AGENT_FLASH_MS);
    expect(cursor?.classList.contains('idle')).toBe(true);
    vi.advanceTimersByTime(CURSOR_FADE_MS);
    expect(cursors()).toEqual([]);
    p.dispose();
  });

  it('glides the agent to the cursor point it sends instead of the first touched element', () => {
    vi.useFakeTimers();
    const p = painter();
    p.paint([peer('agent', { selection: ['a'], cursor: { x: 7, y: 9 } })], 1);
    p.rendered();
    expect(placeOf(cursors()[0])).toEqual([7, 9]);
    p.dispose();
  });

  it('places the agent on what is shown when no render comes, and shows no cursor when nothing it touched is drawn', () => {
    vi.useFakeTimers();
    const p = painter();
    p.paint([peer('agent', { selection: ['a'] })], 1);
    vi.advanceTimersByTime(AGENT_WAIT_MS);
    expect(cursors().map((c) => c.dataset.peer)).toEqual(['agent']);

    const q = painter();
    svg = draw('flow', node('a', 0, 0, 10, 10));
    q.paint([peer('agent', { selection: ['ghost'] })], 1);
    q.rendered();
    expect(cursors()).toEqual([]);
    p.dispose();
    q.dispose();
  });

  it('ignores an agent that was already there (snapshot) until it edits again', () => {
    const p = new PresencePainter({ svg: () => svg, size: () => ({ w: 800, h: 600 }) }, 3);
    p.paint([peer('agent', { selection: ['a'] })], 3);
    p.rendered();
    expect(cursors()).toEqual([]);
    p.dispose();
  });
});
