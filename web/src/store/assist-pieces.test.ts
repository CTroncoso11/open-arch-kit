import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { SAMPLES } from 'oak-format/engine/render/test-samples.js';
import { DIAGRAM_TYPES } from 'oak-format/engine/model/diagram-types.js';
import { isRead, pairPieces, piecesOf } from './assist-pieces';

const labels = (doc: JsonObject): string[] => piecesOf(doc).map(({ label }) => label);

const steps = (...labels: string[]): JsonObject => ({ type: 'sequence', participants: [{ id: 'x' }, { id: 'y' }], steps: labels.map((label) => ({ from: 'x', to: 'y', label })) });
const ideas = (root: string, ...labels: string[]): JsonObject => ({ type: 'mindmap', root: { label: root, children: labels.map((label) => ({ label })) } });

function told(before: JsonObject, after: JsonObject): { added: string[]; removed: string[]; changed: string[] } {
  const { removed, kept } = pairPieces(piecesOf(before), piecesOf(after));
  const names = (is: (status: string) => boolean): string[] => kept.filter(({ status }) => is(status)).map(({ piece }) => piece.label);
  return { added: names((s) => s === 'added'), removed: removed.map(({ label }) => label), changed: names((s) => s === 'changed') };
}

describe('piecesOf', () => {
  it('names the nodes and the free shapes of a graph diagram', () => {
    expect(labels({ type: 'flow', nodes: [{ id: 'a', label: 'Inicio' }, { id: 'b' }], edges: [{ from: 'a', to: 'b' }] })).toEqual(['Inicio', 'b']);
    expect(labels({ type: 'flow', nodes: [], edges: [], shapes: [{ id: 's', kind: 'rect', text: 'Foto' }, { id: 'o', kind: 'ellipse' }] })).toEqual(['Foto', 'Elipse']);
  });

  it.each<[string, JsonObject, string[]]>([
    ['gantt', { type: 'gantt', sections: [{ title: 'Fase', tasks: [{ id: 't', name: 'Diseño', start: '2026-01-01' }] }], markers: [{ date: '2026-01-02', label: 'Entrega' }] }, ['Diseño', 'Entrega']],
    ['sequence', { type: 'sequence', participants: [{ id: 'x' }], steps: [{ from: 'x', to: 'x', label: 'Hola' }, { note: 'Ojo', over: ['x'] }, { divider: 'Fin' }] }, ['x', 'x → x (Hola)', 'Ojo', 'Fin']],
    ['mindmap', ideas('Idea', 'Rama'), ['Idea', 'Rama']],
    ['gitgraph', { type: 'gitgraph', actions: [{ do: 'commit' }, { do: 'branch', name: 'dev' }, { do: 'checkout', name: 'dev' }] }, ['Commit', 'dev']],
    ['chart of bars', { type: 'chart', categories: ['Ene', 'Feb'], series: [{ name: 'Ventas', values: [1, 2] }] }, ['Ventas', 'Ene', 'Feb']],
    ['chart of points', { type: 'chart', kind: 'scatter', points: [{ x: 1, y: 2, label: 'p' }, { x: 3, y: 2 }] }, ['p', '3, 2']],
    ['chart of heat', { type: 'chart', kind: 'heatmap', matrix: { x: ['Lun', 'Mar'], y: ['8 h'], values: [[1, 2]] } }, ['8 h', 'Lun', 'Mar']],
    ['wireframe', { type: 'wireframe', screens: [{ title: 'Inicio', elements: [{ kind: 'button', text: 'Entrar' }] }] }, ['Inicio', 'Botón · Entrar']],
    ['sankey', { type: 'sankey', links: [{ from: 'a', to: 'b', value: 3 }] }, ['a', 'b', 'a → b']],
    ['topic', { type: 'topic', id: 't', events: [{ label: 'Pedido' }], groups: [{ id: 'g', title: 'Cobros' }] }, ['Pedido', 'Cobros']],
  ])('names what a person counts in a %s', (_name, doc, names) => {
    expect(labels(doc)).toEqual(names);
    expect(labels({ ...doc, shapes: [{ id: 's', kind: 'rect', text: 'Foto' }] })).toEqual([...names, 'Foto']);
  });

  it.each(DIAGRAM_TYPES)('finds pieces in the sample of a %s', (type) => {
    expect(piecesOf(SAMPLES[type] as unknown as JsonObject).length).toBeGreaterThan(1);
  });

  it('does not take the steps of the animation for pieces', () => {
    expect(labels({ ...ideas('Idea'), animate: { steps: [{ ids: ['root'], label: 'Uno' }] } })).toEqual(['Idea']);
    expect(labels({ ...steps(), animate: { steps: [{ ids: ['x'], label: 'Uno' }] } })).toEqual(['x', 'y']);
  });

  it('is empty for what has no pieces, and for what reads them from a table', () => {
    expect(piecesOf({})).toEqual([]);
    expect(piecesOf({ type: 'pages', pages: [] })).toEqual([]);
    const read: JsonObject = { type: 'sankey', nodes: [{ id: 'a' }], data: { from: 'rutas' } };
    expect([piecesOf(read), isRead(read), isRead(steps('uno'))]).toEqual([[], true, false]);
  });
});

describe('pairPieces', () => {
  it('knows the pieces with no id when only their words change', () => {
    expect(told(steps('pide', 'valida', 'guarda', 'responde'), steps('asks', 'checks', 'saves', 'answers'))).toMatchObject({ added: [], removed: [] });
    expect(told(ideas('Idea', 'uno', 'dos'), ideas('Idea', 'one', 'two'))).toEqual({ added: [], removed: [], changed: ['one', 'two'] });
  });

  it('knows them too when one more comes, or one goes away', () => {
    expect(told(ideas('Idea', 'uno', 'dos'), ideas('Main', 'one', 'two', 'three'))).toEqual({ added: ['three'], removed: [], changed: ['Main', 'one', 'two'] });
    expect(told(ideas('Idea', 'uno', 'dos', 'tres'), ideas('Idea', 'uno', 'tres'))).toEqual({ added: [], removed: ['dos'], changed: [] });
  });

  it('knows a piece that gets an id', () => {
    const tasks = (...list: JsonObject[]): JsonObject => ({ type: 'gantt', sections: [{ title: 'Fase', tasks: list }] });
    const task: JsonObject = { name: 'Diseño', start: '2026-01-01', duration: 3 };
    expect(told(tasks(task), tasks({ id: 't1', ...task }))).toEqual({ added: [], removed: [], changed: ['Diseño'] });
  });

  it('does not join two pieces with different ids, nor of different lists', () => {
    expect(told({ type: 'sequence', participants: [{ id: 'x' }], steps: [] }, { type: 'sequence', participants: [{ id: 'z' }], steps: [] })).toEqual({ added: ['z'], removed: ['x'], changed: [] });
    expect(told({ type: 'chart', categories: ['Ene'], series: [] }, { type: 'chart', kind: 'scatter', points: [{ x: 1, y: 1 }] })).toEqual({ added: ['1, 1'], removed: ['Ene'], changed: [] });
  });

  it('follows a task that becomes a milestone, and a control that goes inside another one', () => {
    const tasks = (more: JsonObject): JsonObject => ({ type: 'gantt', sections: [{ title: 'Fase', tasks: [{ id: 't', name: 'Entrega', start: '2026-01-01', ...more }] }] });
    expect(told(tasks({}), tasks({ milestone: true }))).toEqual({ added: [], removed: [], changed: ['Entrega'] });
    const screen = (...elements: JsonObject[]): JsonObject => ({ type: 'wireframe', screens: [{ title: 'Inicio', elements }] });
    const button: JsonObject = { kind: 'button', text: 'Entrar' };
    expect(told(screen(button), screen({ kind: 'row', children: [button] })).removed).toEqual([]);
  });

  it('does not count what a piece holds as its change', () => {
    expect(told(ideas('Idea', 'uno'), ideas('Idea', 'uno', 'dos'))).toEqual({ added: ['dos'], removed: [], changed: [] });
  });
});
