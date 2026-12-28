import { describe, expect, it } from 'vitest';
import { checkDiagram } from 'oak-format/engine/read-diagram.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { definitionsOf } from 'oak-format/engine/model/look/definitions.js';
import { addDefinitions, definitionsUsed, removeDefinition, renameDefinition, settleFormat, usesOf } from './edit.js';

const DATASET: JsonObject = { columns: [{ name: 'id', type: 'number' }], rows: [[1]] };
const FILE: JsonObject = {
  type: 'architecture',
  format: 3,
  colors: { marca: '#112233' },
  packets: { p: { label: 'P', body: 'carga' } },
  datasets: { d: DATASET, sobra: DATASET },
  bodies: { carga: { format: 'text', text: 'x' }, otra: { format: 'text', text: 'y' }, sobra: { format: 'text', text: 'z' } },
  nodes: [{ id: 'a', title: 'A', table: 'd' }, { id: 'b', title: 'B', endpoints: [{ id: 'e', method: 'GET', path: '/', body: 'otra' }] }],
  edges: [{ from: 'a', to: 'b', carry: 'p' }],
  taps: [{ on: 'a', actions: [{ do: 'set', on: 'a', look: { fill: 'marca' }, then: [{ do: 'show', on: ['b'] }] }] }, { on: 'b', actions: [{ do: 'camera', follow: 'p' }, { do: 'send', packet: 'p', path: ['a', 'b'] }] }],
  scenarios: [{ id: 's', steps: [{ actions: [{ do: 'send', packet: 'p', path: ['a', 'b'] }] }] }],
};

describe('the edits of the definitions of a file with format 3', () => {
  it('finds, renames and takes out what the scenarios and the taps use', () => {
    checkDiagram(FILE);
    expect(usesOf(FILE, '', 'packets', 'p').map(({ path, key }) => [...path, key].join('.'))).toEqual(['edges.0.carry', 'scenarios.0.steps.0.actions.0.packet', 'taps.1.actions.0.follow', 'taps.1.actions.1.packet']);
    const renamed = renameDefinition(renameDefinition(FILE, '', 'packets', 'p', 'q'), '', 'colors', 'marca', 'tinta');
    checkDiagram(renamed);
    expect(renamed).toMatchObject({ taps: [{ actions: [{ look: { fill: 'tinta' } }] }, { actions: [{ follow: 'q' }, { packet: 'q' }] }], scenarios: [{ steps: [{ actions: [{ packet: 'q' }] }] }] });
  });

  it('leaves no action without its packet or its colour', () => {
    const left = removeDefinition(removeDefinition(FILE, '', 'packets', 'p'), '', 'colors', 'marca');
    checkDiagram(left);
    expect(left).toMatchObject({ taps: [{ on: 'a', actions: [{ do: 'show' }] }], scenarios: [{ id: 's', steps: [] }] });
    expect(left.taps).toHaveLength(1);
  });

  it('takes with a copy the tables and the bodies that it names', () => {
    const used = definitionsUsed(FILE, definitionsOf(FILE));
    expect(Object.keys(used.datasets ?? {})).toEqual(['d']);
    expect(Object.keys(used.bodies ?? {})).toEqual(['carga', 'otra']);
    const { datasets: _d, bodies: _b, packets: _p, colors: _c, format: _f, ...bare } = FILE;
    checkDiagram(settleFormat(bare, addDefinitions(bare, used)));
    expect(settleFormat(bare, addDefinitions(bare, used)).format).toBe(3);
  });
});
