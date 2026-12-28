import { describe, expect, it } from 'vitest';
import { readyEn } from '../../../i18n/en/ready.js';
import { readyEs } from '../../../i18n/es/ready.js';
import { CHAIN_ORDERS, chain, way } from './chain.js';
import { READY_MOTIONS } from './motions.js';
import type { ReadyDrawing } from './index.js';

const boxes = [
  { id: 'a', title: 'A', x: 100, y: 0 },
  { id: 'b', title: 'B', x: 0, y: 50 },
  { id: 'c', title: 'C', x: 200, y: 50 },
  { id: 'd', title: 'D', x: 100, y: 100 },
];
const links = [
  { from: 'a', to: 'b' },
  { from: 'a', to: 'c' },
  { from: 'b', to: 'd' },
];
const drawing: ReadyDrawing = { pieces: boxes, links };

describe('way', () => {
  it('goes with the arrows and turns around when there is no forward way', () => {
    expect(way(links, 'a', 'd')).toEqual(['a', 'b', 'd']);
    expect(way(links, 'd', 'a')).toEqual(['d', 'b', 'a']);
    expect(way(links, 'b', 'c')).toEqual(['b', 'a', 'c']);
  });

  it('returns the start when there is no link, and handles cycles and odd names', () => {
    expect(way(links, 'a', 'z')).toEqual(['a']);
    expect(way(links, 'a', 'a')).toEqual(['a']);
    expect(way([{ from: 'constructor', to: '__proto__' }], 'constructor', '__proto__')).toEqual(['constructor', '__proto__']);
    expect(way(links, 'constructor', 'toString')).toEqual(['constructor']);
    expect(way([], 'a', 'b')).toEqual(['a']);
  });
});

describe('chain', () => {
  it('orders pieces by arrows, top to bottom, left to right and from the center', () => {
    expect(CHAIN_ORDERS.flechas(boxes, links)).toEqual(['a', 'b', 'c', 'd']);
    expect(CHAIN_ORDERS.arriba(boxes, links)).toEqual(['a', 'b', 'c', 'd']);
    expect(CHAIN_ORDERS.izquierda(boxes, links)).toEqual(['b', 'a', 'd', 'c']);
    expect(CHAIN_ORDERS.centro(boxes, links)).toEqual(['a', 'd', 'b', 'c']);
  });

  it('does not drop pieces in a cycle or without links', () => {
    const cycle = [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }];
    expect(CHAIN_ORDERS.flechas(boxes.slice(0, 3), cycle).sort()).toEqual(['a', 'b', 'c']);
    expect(CHAIN_ORDERS.flechas([], [])).toEqual([]);
    expect(CHAIN_ORDERS.centro([], [])).toEqual([]);
  });

  it('plays the effect on every piece with growing waits and only its motion', () => {
    const result = chain(drawing, { effect: 'rebote', order: 'flechas', gapMs: 120 }, readyEs);
    expect('missing' in result).toBe(false);
    if ('missing' in result) return;
    expect(result.format).toBe(2);
    expect(result.packets).toEqual({});
    expect(Object.keys(result.motions)).toEqual(['rebote']);
    expect(result.motions.rebote).toEqual(READY_MOTIONS.rebote?.definition);
    expect(result.steps).toHaveLength(1);
    expect(result.steps[0]).toEqual({
      label: 'Rebote, siguiendo las flechas',
      holdMs: 1200,
      actions: [
        { do: 'play', motion: 'rebote', on: 'a', delayMs: 0 },
        { do: 'play', motion: 'rebote', on: 'b', delayMs: 120 },
        { do: 'play', motion: 'rebote', on: 'c', delayMs: 240 },
        { do: 'play', motion: 'rebote', on: 'd', delayMs: 360 },
      ],
    });
  });

  it('shows pieces for aparece, in English, and still needs no motion', () => {
    const result = chain(drawing, { effect: 'aparece', order: 'izquierda', gapMs: 80 }, readyEn);
    if ('missing' in result) throw new Error('unexpected missing');
    expect(result.motions).toEqual({});
    expect(result.steps[0]).toMatchObject({
      label: 'Appear, left to right',
      actions: [
        { do: 'show', on: ['b'], with: 'grow', overMs: 450, delayMs: 0 },
        { do: 'show', on: ['a'], with: 'grow', overMs: 450, delayMs: 80 },
        { do: 'show', on: ['d'], with: 'grow', overMs: 450, delayMs: 160 },
        { do: 'show', on: ['c'], with: 'grow', overMs: 450, delayMs: 240 },
      ],
    });
  });

  it('falls back to safe values on hostile options', () => {
    const result = chain(drawing, { effect: 'constructor' as never, order: '__proto__' as never, gapMs: Number.NaN }, readyEs);
    if ('missing' in result) throw new Error('unexpected missing');
    expect(Object.keys(result.motions)).toEqual(['rebote']);
    expect(result.steps[0]?.actions).toHaveLength(4);
    expect(result.steps[0]?.actions?.[0]).toMatchObject({ do: 'play', delayMs: 0 });
  });
});
