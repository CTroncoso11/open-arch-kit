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

  it.each([
    ['one line', '{"a":1,"b":[1,2]}', '{"a":1,"b":[1,2,3],"c":{"d":1}}'],
    ['one line with spaces', '{ "a": 1, "b": [ 1, 2 ] }', '{ "a": 1, "b": [ 1, 2, 3 ], "c": { "d": 1 } }'],
    ['no final line break', '{\n    "a": 1,\n    "b": [1, 2]\n}', '{\n    "a": 1,\n    "b": [1, 2, 3],\n    "c": {\n        "d": 1\n    }\n}'],
    ['a byte order mark, tabs and CRLF', '\uFEFF{\r\n\t"a": 1,\r\n\t"b": [1, 2]\r\n}\r\n', '\uFEFF{\r\n\t"a": 1,\r\n\t"b": [1, 2, 3],\r\n\t"c": {\r\n\t\t"d": 1\r\n\t}\r\n}\r\n'],
  ])('writes what is new like the rest of a file with %s', (_name, text, expected) => {
    expect(patchJson(text, { a: 1, b: [1, 2, 3], c: { d: 1 } })).toBe(expected);
  });

  it('follows the order of the keys only when it is asked to', () => {
    const text = '{ "type": "flow",  "title": "T" }\n';
    const next: JsonValue = { type: 'flow', lang: 'en', title: 'T' };
    expect(patchJson(text, next)).toBe('{ "type": "flow",  "title": "T",  "lang": "en" }\n');
    expect(Object.keys(JSON.parse(patchJson(text, next, { keyOrder: true })))).toEqual(['type', 'lang', 'title']);
  });

  it('writes a text that is not JSON whole', () => {
    expect(patchJson('{ broken', { a: 1 })).toBe('{\n  "a": 1\n}\n');
  });

  it('gives any change of a hand-made file its data, and the first text back', () => {
    const text = '{ "type":"flow",\n\n  "nodes": [\n     {"id":"a","label":"A"},   {"id":"b"},\n   { "id": "c", "at": {"x":1,  "y":2} }\n  ],\n "edges": [ ] }';
    const nodes = [{ id: 'a', label: 'A' }, { id: 'b' }, { id: 'c', at: { x: 1, y: 2 } }];
    for (const next of [[], [nodes[2], nodes[0]], [nodes[0], { id: 'z', at: { x: 0 } }, nodes[1], nodes[2]], [{ ...nodes[0], w: 1 }, nodes[2]], [nodes[2], nodes[1], nodes[0]]]) {
      const data: JsonValue = JSON.parse(JSON.stringify({ type: 'flow', nodes: next, edges: [] }));
      const out = patchJson(text, data, { keyOrder: true });
      expect(JSON.stringify(JSON.parse(out))).toBe(JSON.stringify(data));
      expect(JSON.parse(patchJson(out, JSON.parse(text)))).toEqual(JSON.parse(text));
    }
  });

  it('replaces an array whose middle changed and its length too', () => {
    const next: JsonValue = { type: 'flow', nodes: [{ id: 'x' }, { id: 'y' }, { id: 'w' }], edges: [{ from: 'a', to: 'b' }] };
    expect(JSON.parse(patchJson(COMPACT, next))).toEqual(next);
  });
});
