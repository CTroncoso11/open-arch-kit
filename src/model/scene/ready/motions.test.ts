import { describe, expect, it } from 'vitest';
import { READY_ARROWS, READY_LOOKS, READY_MOTIONS, playAction, sendAction, setAction } from './motions.js';

describe('ready motions', () => {
  it('has all thirteen motions with the mock values', () => {
    expect(Object.keys(READY_MOTIONS)).toEqual([
      'rebote', 'giro', 'parpadeo', 'explosion', 'cae', 'conecta', 'gelatina', 'golpe', 'flota', 'brilla', 'saluda', 'voltea', 'tiembla',
    ]);
    expect(READY_MOTIONS.rebote?.definition.durationMs).toBe(1000);
    expect(READY_MOTIONS.rebote?.definition.frames).toHaveLength(7);
    expect(READY_MOTIONS.brilla?.definition.frames[1]).toMatchObject({ at: 45, fill: '#ffd9b0', stroke: '#ff883d', weight: 4, ease: 'out' });
    expect(READY_MOTIONS.tiembla?.hidden).toBe(true);
    expect(READY_MOTIONS.tiembla?.definition.frames[1]).toEqual({ at: 25, x: -6 });
  });

  it('keeps the definition apart and says which piece it suits and which format it needs', () => {
    const entry = READY_MOTIONS.explosion;
    expect(entry?.definition.burst).toBe(14);
    expect(entry?.suits).toBe('box');
    expect(entry?.format).toBe(3);
    expect(READY_MOTIONS.voltea?.definition.frames).toEqual([{ at: 0, scaleX: 1 }, { at: 50, scaleX: -1 }, { at: 100, scaleX: 1 }]);
    expect(READY_MOTIONS.voltea?.format).toBe(3);
    expect(READY_MOTIONS.conecta?.suits).toBe('line');
    expect(READY_MOTIONS.parpadeo?.suits).toBe('both');
    for (const [id, entry] of Object.entries(READY_MOTIONS)) {
      if (id !== 'explosion' && id !== 'voltea') expect(entry.format).toBe(2);
      expect(entry.definition).not.toBe(entry);
    }
  });

  it('keeps the looks and arrows of the mock', () => {
    expect(READY_LOOKS.bien).toEqual({ fill: '#e6f4df', stroke: '#3e8a2c', weight: 3 });
    expect(READY_LOOKS.duda).toEqual({ fill: '#fdf3cf', stroke: '#8a6d00', weight: 3 });
    expect(READY_ARROWS.cortada).toEqual({ color: '#b23a48', weight: 2.4, line: 'dashed' });
    expect(READY_ARROWS.entera).toEqual({ color: '#c33c00', weight: 1.4, line: 'solid' });
  });

  it('makes actions with the defaults of the mock', () => {
    expect(sendAction('pedido', ['a', 'b', 'c'])).toEqual({ do: 'send', packet: 'pedido', path: ['a', 'b', 'c'], overMs: 1600 });
    expect(sendAction('ok', ['a', 'b'], { delayMs: 10, overMs: 500 })).toMatchObject({ overMs: 500, delayMs: 10 });
    expect(playAction('golpe', 'a', { times: 2 })).toEqual({ do: 'play', motion: 'golpe', on: 'a', times: 2 });
    expect(setAction('a', READY_LOOKS.mal, { delayMs: 50 })).toEqual({ do: 'set', on: 'a', look: READY_LOOKS.mal, overMs: 300, delayMs: 50 });
  });
});
