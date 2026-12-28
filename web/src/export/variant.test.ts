import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { fileWith, heatTimesOf, withCase, withMoment } from './variant';

const flow = (title: string): JsonObject => ({ type: 'flow', title, scenarios: [{ id: 'mal', steps: [{ label: 'x' }] }] });
const PAGES: JsonObject = { type: 'pages', pages: [{ id: 'uno', diagram: flow('uno') }, { id: 'dos', diagram: flow('dos') }, { id: 'aparte', diagram: 'otro.json' }] };
const HEAT: JsonObject = {
  type: 'flow',
  format: 3,
  datasets: { t: { columns: [{ name: 'que', type: 'text' }, { name: 'ms', type: 'number' }, { name: 'hora', type: 'number' }], rows: [['a', 1, 18], ['a', 5, 9], ['a', 3, 13]] } },
  heat: { metric: 'ms', data: 't', on: 'que', time: 'hora' },
  nodes: [{ id: 'a' }],
};

describe('the open file with something else in it', () => {
  it('plays a case in the page that is seen and leaves the others', () => {
    const { file, text } = withCase('carpeta/plan.oak', PAGES, 'dos', 'mal');
    expect(file).toBe('carpeta/plan.json');
    const { pages } = JSON.parse(text) as { pages: { diagram: { animate?: object } }[] };
    expect(pages.map(({ diagram }) => diagram.animate)).toEqual([undefined, { preset: 'scene', loop: false, steps: [{ label: 'x' }] }, undefined]);
    expect(JSON.parse(withCase('a.oak', flow('x'), undefined, 'mal').text)).toMatchObject({ title: 'x', animate: { loop: false } });
  });

  it('is the same with a page or a case that is not there', () => {
    expect(JSON.parse(withCase('a.oak', PAGES, 'tres', 'mal').text)).toEqual(PAGES);
    expect(JSON.parse(withCase('a.oak', PAGES, 'aparte', 'mal').text)).toEqual(PAGES);
    expect(JSON.parse(withCase('a.oak', flow('x'), undefined, 'constructor').text)).toEqual(flow('x'));
    expect(JSON.parse(fileWith('a.oak', PAGES, undefined, () => ({})).text)).toMatchObject({ pages: [{ diagram: {} }, { diagram: { title: 'dos' } }, {}] });
  });

  it('shows one instant of a heat map with the scale of all', () => {
    expect(heatTimesOf(HEAT)).toEqual({ column: 'hora', moments: [9, 13, 18] });
    const seen = JSON.parse(withMoment('a.oak', HEAT, undefined, HEAT, 13).text) as { heat: { data: string; max: number }; datasets: Record<string, { rows: unknown[] }> };
    expect(seen.heat.max).toBe(5);
    expect(seen.datasets[seen.heat.data]?.rows).toEqual([['a', 3, 13]]);
  });

  it('has nothing to choose without a time', () => {
    const { heat: _heat, ...plain } = HEAT;
    expect(heatTimesOf(plain)).toBeUndefined();
    expect(heatTimesOf(undefined)).toBeUndefined();
    expect(heatTimesOf({ ...HEAT, heat: { metric: 'ms', data: 'constructor', on: 'que' } })).toBeUndefined();
  });
});
