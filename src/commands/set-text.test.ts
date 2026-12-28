import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseOak } from 'oak-format/engine/dsl/index.js';
import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { canRead, readDiagram } from 'oak-format/engine/read-diagram.js';
import { EXAMPLES } from '../test-utils/examples.js';
import { runCommand, type CommandCtx } from './index.js';

const CTX: CommandCtx = { boxes: {}, now: '2026-12-26T10:00:00.000Z', author: { name: 'Agente', agent: true } };
const setText = (doc: JsonObject, id: string, text: string) => runCommand(doc, { name: 'set_text', args: { id, text } }, CTX);

function pathsIn(value: Json, at = ''): string[] {
  const under = (key: string | number): string => (at === '' ? String(key) : `${at}.${key}`);
  if (Array.isArray(value)) return value.flatMap((item, i) => pathsIn(item, under(i)));
  if (!isObject(value)) return [];
  return [...(at === '' ? [] : [at]), ...Object.entries(value).flatMap(([key, item]) => pathsIn(item, under(key)))];
}

function diagramsOf(path: string): JsonObject[] {
  const text = readFileSync(path, 'utf8');
  const data: unknown = path.endsWith('.oak') ? parseOak(text).data : JSON.parse(text);
  if (!isObject(data)) return [];
  return Array.isArray(data.pages) ? data.pages.flatMap((page) => (isObject(page) && isObject(page.diagram) ? [page.diagram] : [])) : [data];
}

describe('set_text', () => {
  it('writes a text that is drawn, or refuses: every piece of the examples', () => {
    const wrong: string[] = [];
    for (const [name, path] of EXAMPLES.filter(([file]) => /\.(?:json|oak)$/.test(file))) {
      for (const doc of diagramsOf(path)) {
        for (const part of pathsIn(doc)) {
          const out = setText(doc, part, 'ZZZ').doc;
          const emptied = setText(doc, part, '').doc;
          if (emptied && !canRead(emptied)) wrong.push(`${name} ${part} empty`);
          if (out && !JSON.stringify(readDiagram(out).spec).includes('ZZZ')) wrong.push(`${name} ${part}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  }, 60_000);

  it.each<[string, JsonObject, string, string]>([
    ['a node of a sankey', { type: 'sankey', format: 3, nodes: [{ id: 'a' }], links: [{ from: 'a', to: 'b', value: 1 }] }, 'a', 'nodes.0.title'],
    ['a group of a topic', { type: 'topic', format: 3, id: 't', partitions: 1, events: [], groups: [{ id: 'g' }] }, 'g', 'groups.0.title'],
    ['an event of a topic', { type: 'topic', format: 3, id: 't', partitions: 1, events: [{ key: 'k' }], groups: [] }, 'events.0', 'events.0.label'],
    ['a scenario', { type: 'flow', format: 3, nodes: [{ id: 'a', label: 'A' }], edges: [], scenarios: [{ id: 's', title: 'S', steps: [{ ids: ['a'] }] }] }, 's', 'scenarios.0.title'],
  ])('changes the text of %s', (_name, doc, id, path) => {
    const next = setText(doc, id, 'Nuevo').doc;
    expect(getAt(next ?? {}, path)).toBe('Nuevo');
    expect(() => readDiagram(next)).not.toThrow();
  });

  it('sends the row of a box to its own command', () => {
    const doc: JsonObject = { type: 'architecture', format: 3, nodes: [{ id: 'api', title: 'API', endpoints: [{ id: 'crear', method: 'POST', path: '/p' }] }], zones: [], edges: [] };
    const out = setText(doc, 'crear', 'Nuevo');
    expect(out.doc).toBeUndefined();
    expect(out.refused).toMatch(/"crear".*endpoints de la caja/);
    expect(out.instead).toContain('endpoint_edit');
  });

  it('refuses to leave a scenario without its title', () => {
    const doc: JsonObject = { type: 'flow', format: 3, nodes: [{ id: 'a', label: 'A' }], edges: [], scenarios: [{ id: 's', title: 'S', steps: [{ ids: ['a'] }] }] };
    expect(setText(doc, 's', '').refused).toBeDefined();
  });
});
