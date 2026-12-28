import { describe, expect, it } from 'vitest';
import { definitionsFor } from 'oak-format/engine/model/look/definitions.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { withBrand } from './pack-fixture';
import { offeredNames, offeredStyles, withPackages } from './seen';

const seen = (file: JsonObject) => withPackages(definitionsFor(file, undefined));

describe('what a diagram can name', () => {
  it('has what the packages give, and is the same object for the same definitions', () => {
    const definitions = definitionsFor(withBrand({ type: 'flow', nodes: [], edges: [] }), undefined);
    const all = withPackages(definitions);
    expect(all.motions).toHaveProperty('hop');
    expect(all.templates).toHaveProperty(['brand.service']);
    expect(withPackages(definitions)).toBe(all);
  });

  it('offers a name once, and with the package only when the file has its own', () => {
    const free = seen(withBrand({ type: 'flow', nodes: [], edges: [] }));
    expect(offeredNames(free.colors)).toEqual(['sea']);
    expect(offeredNames(free.colors, 'brand.sea')).toEqual(['sea', 'brand.sea']);
    const hidden = seen(withBrand({ type: 'flow', nodes: [], edges: [], colors: { sea: '#000000' }, styles: { '.big': { order: 1, bold: true } } }));
    expect(offeredNames(hidden.colors).sort()).toEqual(['brand.sea', 'sea']);
    expect(offeredStyles(hidden.styles).map(([name]) => name).sort()).toEqual(['big', 'brand.big']);
  });
});
