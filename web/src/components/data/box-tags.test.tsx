// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Box } from 'oak-format/engine/model/model.js';
import { useCanvas } from '../../store/canvas';
import { useDoc } from '../../store/doc';
import { setupDom } from '../../test/setup-dom';
import { stage, type Stage } from '../canvas/canvas-fixture';
import { drawBoxTags, spotOf, tagsOf, useBoxTags } from './box-tags';
import type { DataRow } from './kinds';

setupDom();

const value = (name: string, ...boxes: string[]): DataRow => ({ key: { kind: 'value', caseId: 'c', name }, name, about: '', held: '1', boxes });
const packet = (name: string, ...boxes: string[]): DataRow => ({ key: { kind: 'packet', name, level: 'file' }, name, about: '', boxes });
const ROWS = [value('stock', 'b'), packet('pedido', 'a', 'b'), packet('ok', 'b')];
const drawn = ({ svg }: Stage): [string | null, (string | null)[]][] => [...svg.querySelectorAll('.ov-data > g')].map((tag) => [tag.getAttribute('data-tag'), [...tag.querySelectorAll('text')].map((text) => text.textContent)]);
const box = (x: number, y: number, w = 100, h = 50): Box => ({ x, y, w, h });

describe('the tags of the boxes', () => {
  it('say the first datum of each box and how many more it has', () => {
    expect(tagsOf(ROWS)).toEqual([
      { box: 'b', kind: 'value', name: 'stock', more: 2 },
      { box: 'a', kind: 'packet', name: 'pedido', more: 0 },
    ]);
  });

  it('are on the canvas while the panel is, and not in the file', () => {
    const st = stage();
    const { text } = useDoc.getState();
    const hook = renderHook(({ rows }) => useBoxTags(rows), { initialProps: { rows: ROWS } });
    expect(drawn(st)).toEqual([['b', ['stock', '+2']], ['a', ['pedido']]]);
    expect(st.svg.querySelector('[data-tag=a]')?.getAttribute('class')).toBe('box-tag of-packet');
    expect(st.svg.querySelectorAll('[data-tag=a] g path[d]').length).toBeGreaterThan(0);
    hook.rerender({ rows: [value('otro', 'c')] });
    expect(drawn(st)).toEqual([['c', ['otro']]]);
    hook.unmount();
    expect(drawn(st)).toEqual([]);
    expect(useDoc.getState().text).toBe(text);
  });

  it('take the size of where the view stops, when it glides to another zoom', async () => {
    const st = stage();
    Object.assign(st.svg.ownerDocument.body, { getAnimations: () => [{ finished: Promise.resolve() }] });
    const look = (): string | null | undefined => st.svg.querySelector('[data-tag=c]')?.getAttribute('transform');
    const rows = [packet('ok', 'c')];
    renderHook(() => useBoxTags(rows));
    const before = look();
    st.ctm = { ...st.ctm, a: 0.5, d: 0.5 };
    await waitFor(() => expect(look()).not.toBe(before));
  });

  it('leave out what is not in the drawing', () => {
    const st = stage();
    drawBoxTags(st.svg, tagsOf([packet('p', 'gone', 'c')]));
    expect(drawn(st)).toEqual([['c', ['p']]]);
  });
});

describe('the place of a tag', () => {
  const tag = { name: 'pedido', more: 0 };

  it('is at the foot of its box, off its corner and its middle, and grows when the drawing is small', () => {
    const near = spotOf(tag, box(0, 0), [], 1);
    expect(near.size).toBe(1);
    expect(near.y).toBeGreaterThan(40);
    const wide = spotOf(tag, box(0, 0, 300), [], 1);
    expect(wide.x).toBe(12);
    expect(wide.x + wide.width).toBeLessThan(140);
    const tight = spotOf(tag, box(0, 0, 40), [], 1);
    expect(tight.x + tight.width / 2).toBeCloseTo(20);
    expect(spotOf(tag, box(0, 0), [], 3).size).toBe(3);
    expect(spotOf(tag, box(0, 0), [], 20).size).toBeLessThan(4);
  });

  it('never gets to the box under it', () => {
    for (const unit of [1, 2, 3, 8]) {
      const spot = spotOf(tag, box(0, 0), [box(20, 90)], unit);
      expect(spot.y + 20 * spot.size).toBeLessThan(90);
    }
  });

  it('cuts its name, and leaves only the icon, when the next box is close', () => {
    const [left, own, right] = [box(-140, 0), box(0, 0), box(140, 0)];
    const spots = [1, 2, 3, 3.6].map((unit) => spotOf({ name: 'pedido-de-la-tienda', more: 3 }, own, [left, own, right], unit));
    for (const { x, width, size } of spots) {
      expect(x).toBeGreaterThanOrEqual(-20);
      expect(x + width * size).toBeLessThanOrEqual(120);
    }
    expect(spots[0]?.name).toMatch(/^pedido.*…$/);
    expect(spots.at(-1)?.name).toBe('');
  });

  it('keeps the size of the others on a tall box that is close to the next one, over its foot', () => {
    const [tall, low] = [box(0, 0, 200, 160), box(0, 0, 200, 40)];
    const near = (own: Box): Box => box(0, own.h + 25, 200, 40);
    expect(spotOf(tag, tall, [near(tall)], 2.2).size).toBe(2.2);
    expect(spotOf(tag, tall, [near(tall)], 2.2).y).toBeGreaterThan(120);
    expect(spotOf(tag, low, [near(low)], 2.2).y).toBeGreaterThanOrEqual(30);
  });

  it('with a long name is about as wide as its box, and starts where the box does', () => {
    const [own, right] = [box(0, 0, 160, 40), box(200, 0, 160, 40)];
    const long = { name: 'nombre-larguisimo-de-una-tabla', more: 12 };
    for (const unit of [1, 1.5, 2.8]) {
      const { x, width, size, name } = spotOf(long, own, [own, right], unit);
      expect(width * size).toBeLessThanOrEqual(Math.max(160, 100 * size));
      expect(x).toBeGreaterThanOrEqual(-12 * size);
      expect(name).toMatch(/^no.*…$/);
    }
    expect(spotOf(long, own, [own, right], 1).x).toBeGreaterThanOrEqual(0);
  });

  it('does not count the zone that has the box, nor what is inside it', () => {
    expect(spotOf(tag, box(0, 0), [box(-50, -50, 300, 300), box(10, 10, 20, 20)], 1)).toEqual(spotOf(tag, box(0, 0), [], 1));
  });
});

it('is quick with 300 boxes, also while one of them moves', () => {
  const at = (i: number): string => `<g class="oak-node" data-id="n${i}" data-x="${(i % 20) * 160}" data-y="${Math.floor(i / 20) * 110}" data-w="120" data-h="60"><rect/><text>n${i}</text></g>`;
  const st = stage(undefined, Array.from({ length: 300 }, (_, i) => at(i)).join(''));
  const tags = tagsOf(Array.from({ length: 1000 }, (_, i) => packet(`paquete-${i}`, `n${i % 300}`)));
  const times = Array.from({ length: 5 }, () => {
    const from = performance.now();
    drawBoxTags(st.svg, tags);
    return performance.now() - from;
  }).sort((a, b) => a - b);
  process.stderr.write(`tags ms ${times.map((ms) => ms.toFixed(1)).join(' ')}\n`);
  expect(st.svg.querySelectorAll('[data-tag]')).toHaveLength(300);
  expect(useCanvas.getState().nodeBoxes).toHaveProperty('n299');
  expect(times[0]).toBeLessThan(250);
});
