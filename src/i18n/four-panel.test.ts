import { describe, expect, it } from 'vitest';
import { fourPanelEn } from './en/four-panel.js';
import { fourPanelEs } from './es/four-panel.js';

const shape = (value: unknown, path = ''): string[] => {
  if (typeof value === 'function') return [`${path}:function`];
  if (typeof value !== 'object' || value === null) return [`${path}:${typeof value}`];
  return Object.entries(value)
    .flatMap(([key, inside]) => shape(inside, `${path}.${key}`))
    .sort();
};

describe('four panel texts', () => {
  it('has the same keys and types in both languages', () => {
    expect(shape(fourPanelEn)).toEqual(shape(fourPanelEs));
  });

  it('names the panels in both languages', () => {
    expect(fourPanelEs.tabs.constants).toBe('Constantes');
    expect(fourPanelEn.tabs.constants).toBe('Constants');
    expect(fourPanelEs.format.raised).toContain('más nuevo');
    expect(fourPanelEn.format.raised).toContain('newer');
  });
});
