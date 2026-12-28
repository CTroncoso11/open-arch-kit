import { describe, expect, it } from 'vitest';
import { markLineOf } from './caret';

const json = '{\n  "nodes": [\n    { "id": "a" },\n    { "id": "b" }\n  ],\n  "relations": [\n    { "from": "a", "to": "b" },\n    { "from": "b", "to": "a" }\n  ]\n}';
const oak = 'er "Datos"\n# comentario -> no cuenta\nentity cliente\nentity pedido\ncliente -> pedido\npedido --> cliente';

describe('markLineOf', () => {
  it('json: finds ids and the n-th edge of any edge list', () => {
    expect(markLineOf(json, { kind: 'node', ids: ['b'] }, 'json')).toBe(4);
    expect(markLineOf(json, { kind: 'edge', index: 1 }, 'json')).toBe(8);
    expect(markLineOf(json, { kind: 'node', ids: ['a', 'b'] }, 'json')).toBe(0);
    expect(markLineOf(json, { kind: 'none' }, 'json')).toBe(0);
  });

  it('oak: finds the first whole-word mention and the n-th arrow line, skipping comments', () => {
    expect(markLineOf(oak, { kind: 'node', ids: ['pedido'] }, 'oak')).toBe(4);
    expect(markLineOf(oak, { kind: 'zone', id: 'clie' }, 'oak')).toBe(0);
    expect(markLineOf(oak, { kind: 'edge', index: 0 }, 'oak')).toBe(5);
    expect(markLineOf(oak, { kind: 'edge', index: 1 }, 'oak')).toBe(6);
    expect(markLineOf(oak, { kind: 'edge', index: 2 }, 'oak')).toBe(0);
  });
});

describe('markLineOf .oak declarations', () => {
  it('prefers the line that declares the id over an earlier mention', () => {
    const text = 'er\ntitle "Tienda y tienda"\nentity cliente\nentity tienda "Tienda"\ncliente -> tienda';
    expect(markLineOf(text, { kind: 'node', ids: ['tienda'] }, 'oak')).toBe(4);
    expect(markLineOf('a -> b\nb', { kind: 'node', ids: ['b'] }, 'oak')).toBe(2);
  });
});
