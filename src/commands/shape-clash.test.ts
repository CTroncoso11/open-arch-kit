import { describe, expect, it } from 'vitest';
import { serverTexts } from 'oak-format/engine/i18n/server.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { checkDiagram, readDiagram } from 'oak-format/engine/read-diagram.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import { runCommand } from './run.js';

const CTX = { boxes: {}, now: '2026-12-26T10:00:00.000Z', author: { name: 'A', agent: true } };
const shape = (id: string): JsonObject => ({ id, kind: 'rect', x: 0, y: 0 });
const sankey: JsonObject = { type: 'sankey', format: 3, nodes: [{ id: 'a' }, { id: 'b' }], links: [{ from: 'a', to: 'b', value: 1 }], shapes: [shape('c')] };

describe('a new piece beside a free shape', () => {
  it('refuses the id of the shape', () => {
    const made = runCommand(sankey, { name: 'sankey_edit', args: { action: 'add_node', id: 'c', title: 'C' } }, CTX);
    expect(made.doc).toBeUndefined();
    expect(made.refused).toContain(serverTexts().render.shapeIdTaken('c'));
  });

  it('takes a free id for a name that the shape has as id', () => {
    const { doc } = runCommand(sankey, { name: 'sankey_edit', args: { action: 'add_link', from: 'a', to: 'c', value: 2 } }, CTX);
    expect(doc?.nodes).toEqual([{ id: 'a' }, { id: 'b' }, { id: 'c-2', title: 'c' }]);
    expect(() => checkDiagram(doc)).not.toThrow();
  });

  it('gives a scenario any id, since nothing is drawn with it', () => {
    const { doc } = runCommand({ type: 'flow', format: 3, nodes: [{ id: 'a' }], edges: [], shapes: [shape('s')] }, { name: 'scenario_edit', args: { action: 'add', id: 's' } }, CTX);
    expect(() => checkDiagram(doc)).not.toThrow();
  });
});

it('refuses a technology that is not in the catalogue', () => {
  const add = (tech: string): string | undefined => runCommand({ type: 'flow', nodes: [], edges: [] }, { name: 'add_node', args: { label: 'A', tech } }, CTX).refused;
  expect(add('nada')).toContain('nada');
  expect(add('postgres')).toBeUndefined();
});

it('refuses a cardinality that a relation of tables does not have', () => {
  const er: JsonObject = { type: 'er', entities: [{ id: 'a', columns: [] }], relations: [] };
  expect(runCommand(er, { name: 'connect', args: { from: 'a', to: 'a', toCard: '1..*' } }, CTX).refused).toContain('zero-many');
  const related: JsonObject = { ...er, relations: [{ from: 'a', to: 'a' }] };
  expect(runCommand(related, { name: 'style', args: { ids: ['a->a'], fromCard: 'n' } }, CTX).refused).toContain('zero-many');
});

it('leaves a comment in its place when the part that it is on is deleted', () => {
  const doc: JsonObject = { ...sankey, comments: [{ id: 'k', x: 5, y: 6, on: 'a', by: 'A', at: 'x', text: 'Hola' }] };
  const { doc: next } = runCommand(doc, { name: 'part_delete', args: { ids: ['a'] } }, CTX);
  expect(next?.comments).toEqual([{ id: 'k', x: 5, y: 6, by: 'A', at: 'x', text: 'Hola' }]);
});

it('draws an arrow to something named like a property of every object', async () => {
  const { spec } = readDiagram({ type: 'topic', format: 3, id: 'constructor', shapes: [shape('s'), { id: 'f', kind: 'arrow', x: 0, y: 0, x2: 9, y2: 9, from: 's', to: 'constructor' }] });
  await expect(renderDiagram(spec)).resolves.toHaveProperty('svg');
});
