import { describe, expect, it } from 'vitest';
import type { JsonValue } from './canvas-ops.js';
import { patchJson } from './json-patch.js';

const COMPACT = `{
  "type": "flow",
  "nodes": [
    { "id": "a", "label": "A" },
    { "id": "b", "label": "B", "status": "prop" }
  ],
  "edges": [{ "from": "a", "to": "b" }]
}
`;

describe('patchJson', () => {
  it('changes one value and keeps the rest of the layout', () => {
    const out = patchJson(COMPACT, {
      type: 'flow',
      nodes: [
        { id: 'a', label: 'Recibido' },
        { id: 'b', label: 'B', status: 'prop' },
      ],
      edges: [{ from: 'a', to: 'b' }],
    });
    expect(out).toBe(COMPACT.replace('"label": "A"', '"label": "Recibido"'));
  });

  it('removes a field and adds another without touching other lines', () => {
    const next: JsonValue = {
      type: 'flow',
      nodes: [
        { id: 'a', label: 'A', status: 'risk' },
        { id: 'b', label: 'B' },
      ],
      edges: [{ from: 'a', to: 'b' }],
    };
    const out = patchJson(COMPACT, next);
    expect(JSON.parse(out)).toEqual(next);
    expect(out).toContain('"edges": [{ "from": "a", "to": "b" }]');
    expect(out.startsWith('{\n  "type": "flow",\n  "nodes": [\n')).toBe(true);
  });

  it('replaces an array that changed length and keeps the others', () => {
    const next: JsonValue = {
      type: 'flow',
      nodes: [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B', status: 'prop' },
        { id: 'c', label: 'C' },
      ],
      edges: [{ from: 'a', to: 'b' }],
    };
    const out = patchJson(COMPACT, next);
    expect(JSON.parse(out)).toEqual(next);
    expect(out).toContain('"edges": [{ "from": "a", "to": "b" }]');
    expect(out.startsWith('{\n  "type": "flow",\n')).toBe(true);
  });

  it('keeps tabs and CRLF', () => {
    const text = '{\r\n\t"type": "flow",\r\n\t"title": "X"\r\n}\r\n';
    expect(patchJson(text, { type: 'flow', title: 'Y', lead: 'Z' })).toMatch(/^\{\r\n\t"type": "flow",\r\n\t"title": "Y",\r\n\t"lead": "Z"\r\n\}\r\n$/);
  });

  it('returns the text unchanged when nothing changed', () => {
    expect(patchJson(COMPACT, JSON.parse(COMPACT))).toBe(COMPACT);
  });

  it.each<[string, JsonValue[]]>([
    ['appends', [{ id: 'a', label: 'A' }, { id: 'b', label: 'B', status: 'prop' }, { id: 'c', label: 'C' }, { id: 'd' }]],
    ['prepends', [{ id: 'z' }, { id: 'a', label: 'A' }, { id: 'b', label: 'B', status: 'prop' }]],
  ])('%s array items on their own lines without rewriting the items that stay', (_label, nodes) => {
    const next: JsonValue = { type: 'flow', nodes, edges: [{ from: 'a', to: 'b' }] };
    const out = patchJson(COMPACT, next);
    expect(JSON.parse(out)).toEqual(next);
    expect(out).toContain('    { "id": "a", "label": "A" },\n    { "id": "b", "label": "B", "status": "prop" }');
    expect(out).toContain('"edges": [{ "from": "a", "to": "b" }]');
    expect(out.split('\n')).toHaveLength(COMPACT.split('\n').length + nodes.length - 2);
  });

  it('indents an inserted item like its multi-line neighbours', () => {
    const pretty = `${JSON.stringify({ type: 'flow', nodes: [{ id: 'a' }] }, null, 2)}\n`;
    const out = patchJson(pretty, { type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }] });
    expect(out).toBe(`${JSON.stringify({ type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }] }, null, 2)}\n`);
  });

  it('removes array items without rewriting the others', () => {
    const next: JsonValue = { type: 'flow', nodes: [{ id: 'b', label: 'B', status: 'prop' }], edges: [] };
    const out = patchJson(COMPACT, next);
    expect(JSON.parse(out)).toEqual(next);
    expect(out).toContain('{ "id": "b", "label": "B", "status": "prop" }');
  });

  it('replaces an array whose middle changed and its length too', () => {
    const next: JsonValue = { type: 'flow', nodes: [{ id: 'x' }, { id: 'y' }, { id: 'w' }], edges: [{ from: 'a', to: 'b' }] };
    expect(JSON.parse(patchJson(COMPACT, next))).toEqual(next);
  });
});
