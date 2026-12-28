// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { setupDom } from '../../../test/setup-dom';
import { stage } from '../canvas-fixture';
import { animateOf, elementNamer, elementsOf, outlineStep, selectionOfStep } from './step-elements';

setupDom();

const node = (attrs: string, x: number): string => `<g class="oak-node" ${attrs} data-x="${x}" data-y="0" data-w="80" data-h="20"><rect x="${x}" y="0" width="80" height="20"/></g>`;

const GANTT: JsonObject = {
  type: 'gantt',
  start: '2026-01-05',
  sections: [{ name: 'Plan', tasks: [{ id: 'dis', name: 'Diseño', start: '2026-01-05', days: 3 }, { name: 'Pruebas', start: '2026-01-08', days: 2 }] }],
};
const DISENO = 'sections.0.tasks.0';
const PRUEBAS = 'sections.0.tasks.1';
const GANTT_SVG = node(`data-id="dis" data-path="${DISENO}"`, 0) + node(`data-path="${PRUEBAS}"`, 100);

describe('step elements', () => {
  it('reads the block of the document and ignores a wrong one', () => {
    expect(animateOf({ steps: [{ ids: ['a'] }], loop: false })).toEqual({ steps: [{ ids: ['a'] }], loop: false });
    expect(animateOf('walkthrough')).toEqual({});
    expect(animateOf(undefined)).toEqual({});
  });

  it('takes the nodes, the members of a zone and the ends of a connection', () => {
    const doc: JsonObject = {
      type: 'architecture',
      nodes: [{ id: 'a', title: 'A' }],
      zones: [{ id: 'z', title: 'Zona', nodes: [{ id: 'b', title: 'B' }, { id: 'c', title: 'C' }] }],
      edges: [{ from: 'a', to: 'b' }],
    };
    expect(elementsOf(doc, { kind: 'node', ids: ['c', 'a'] })).toEqual({ ids: ['c', 'a'] });
    expect(elementsOf(doc, { kind: 'edge', index: 0 })).toEqual({ ids: ['a', 'b'], edges: [{ from: 'a', to: 'b' }] });
    expect(elementsOf(doc, { kind: 'zone', id: 'z' })).toEqual({ ids: ['b', 'c'] });
    expect(elementsOf(doc, { kind: 'none' })).toBeUndefined();
    expect(elementsOf(doc, { kind: 'edge', index: 9 })).toBeUndefined();
  });

  it('knows a part by its id or, without one, by its path, and selects it back', () => {
    const { svg } = stage(GANTT, GANTT_SVG, 'gantt');
    const step = elementsOf(GANTT, { kind: 'node', ids: [DISENO, PRUEBAS] });
    expect(step).toEqual({ ids: [DISENO, PRUEBAS] });
    expect(selectionOfStep({ ids: ['dis', PRUEBAS] }, svg)).toEqual({ kind: 'node', ids: [DISENO, PRUEBAS] });
    const nameOf = elementNamer(GANTT, undefined, svg);
    expect([nameOf('dis'), nameOf(PRUEBAS), nameOf('nada')]).toEqual(['Diseño', 'Pruebas', undefined]);
  });

  it('outlines nodes and lines, and takes the outlines away', () => {
    const { svg } = stage();
    outlineStep(svg, { nodes: ['a', 'b', 'gone'], edges: [0], startMs: 0, holdMs: 500 });
    expect(svg.querySelectorAll('.ov-drop .tgt')).toHaveLength(3);
    outlineStep(svg, undefined);
    expect(svg.querySelectorAll('.ov-drop .tgt')).toHaveLength(0);
  });
});
