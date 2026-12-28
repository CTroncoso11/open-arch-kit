import { describe, expect, it } from 'vitest';
import { FILL_SWATCHES, STROKE_SWATCHES } from '../ui/palette';
import type { DefinitionUse } from '../../../../src/model/look/edit.ts';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { placesOf, withFileColors } from './look';

const same = (value: string | undefined, swatches = STROKE_SWATCHES, colors = {}): string[] => withFileColors(swatches, colors, value).filter((s) => s.value === value).map((s) => s.label);

describe('placesOf', () => {
  const diagram: JsonObject = {
    type: 'architecture',
    nodes: [{ id: 'api', endpoints: [{ id: 'crear' }] }, { title: 'Sin id' }, {}],
    edges: [{ from: 'web', to: 'api' }, { to: 'api' }],
    scenarios: [{ id: 'uno', title: 'Compra' }, { id: 'dos' }],
    taps: [{ on: 'api' }],
    traces: [{ title: 'Lenta' }],
  };
  const file: JsonObject = { type: 'pages', pages: [{ id: 'p', name: 'Hoja', diagram }] };
  const holderAt = (path: DefinitionUse['path']): JsonObject => path.reduce<unknown>((value, key) => (Object(value) as Record<string | number, unknown>)[key], diagram) as JsonObject;

  it.each<[string, DefinitionUse['path'], string]>([
    ['a step of a case', ['scenarios', 0, 'steps', 1, 'actions', 0], 'paso 2 de «Compra»'],
    ['a case without a title', ['scenarios', 1, 'steps', 0, 'actions', 0], 'paso 1 de «dos»'],
    ['the place of a value', ['scenarios', 0, 'seen', 'stock', 'on'], 'caso «Compra»'],
    ['a tap', ['taps', 0, 'actions', 0], 'al tocar api'],
    ['a trace', ['traces', 0, 'calls', 0, 'to'], 'traza «Lenta»'],
    ['the heat map', ['heat', 'data'], 'el mapa de calor'],
    ['a chart', ['shapes', 0, 'data', 'from'], 'un gráfico'],
    ['a row of a box', ['nodes', 0, 'endpoints', 0], 'api.crear'],
    ['a piece without an id', ['nodes', 1], 'Sin id'],
    ['a piece without anything', ['nodes', 2], 'una pieza sin nombre'],
    ['a connection', ['edges', 0], 'web → api'],
    ['a connection without one end', ['edges', 1], 'una pieza sin nombre'],
  ])('says %s', (_, path, said) => {
    const holder = ['nodes', 'edges'].includes(String(path[0])) ? holderAt(path) : {};
    expect(placesOf(file, [{ holder, path, key: 'x', page: 'p' }])).toEqual([`Hoja: ${said}`]);
  });
});

describe('withFileColors', () => {
  it('a palette name takes the swatch of its colour, without a second one', () => {
    expect(withFileColors(STROKE_SWATCHES, {}, 'red')).toHaveLength(STROKE_SWATCHES.length);
    expect(same('red')).toEqual(['Rojo']);
  });

  it('a palette name whose colour no swatch shows has its own, with the name that a person reads', () => {
    expect(withFileColors(FILL_SWATCHES, {}, 'amber')).toHaveLength(FILL_SWATCHES.length + 1);
    expect(same('amber', FILL_SWATCHES)).toEqual(['Ámbar']);
  });

  it('a colour of the file with a palette name is the one of the file', () => {
    expect(withFileColors(STROKE_SWATCHES, { red: '#110000' }, 'red').at(-1)).toEqual({ value: 'red', hex: '#110000', label: 'red' });
    expect(same('red', STROKE_SWATCHES, { red: '#110000' })).toEqual(['red']);
  });
});
