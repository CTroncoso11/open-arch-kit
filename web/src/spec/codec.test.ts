import { describe, expect, it, vi } from 'vitest';
import { codecFor, oakAvailable, oakText, formatOf, isEditableFormat, stripExtension } from './codec';
import { columnsToText, textToColumns } from './columns';
import type { JsonObject } from 'oak-format/engine/model/model.js';

const er: JsonObject = {
  type: 'er',
  title: 'Datos',
  entities: [
    { id: 'cliente', columns: [{ name: 'id', type: 'uuid', key: 'pk' }] },
    { id: 'pedido', columns: [{ name: 'cliente_id', type: 'uuid', key: 'fk' }] },
  ],
  relations: [{ from: 'cliente', to: 'pedido', label: 'realiza', fromCard: 'one', toCard: 'zero-many' }],
  positions: { cliente: { x: 40, y: 80 } },
};

describe('formatOf / stripExtension', () => {
  it('maps every supported extension, case-insensitively, and defaults to json', () => {
    expect(formatOf('a.json')).toBe('json');
    expect(formatOf('dir/a.OAK')).toBe('oak');
    expect(formatOf('a.mmd')).toBe('mermaid');
    expect(formatOf('a.mermaid')).toBe('mermaid');
    expect(formatOf('a.d2')).toBe('d2');
    expect(formatOf('a.dsl')).toBe('structurizr');
    expect(formatOf('a.txt')).toBe('json');
    expect(formatOf(undefined)).toBe('json');
  });

  it('strips only supported extensions', () => {
    for (const ext of ['json', 'oak', 'mmd', 'mermaid', 'd2', 'dsl', 'JSON']) expect(stripExtension(`dir/plano.${ext}`)).toBe('dir/plano');
    expect(stripExtension('plano.txt')).toBe('plano.txt');
  });

  it('only json and oak are editable', () => {
    expect(isEditableFormat('json')).toBe(true);
    expect(isEditableFormat('oak')).toBe(true);
    expect(isEditableFormat('mermaid')).toBe(false);
    expect(isEditableFormat('d2')).toBe(false);
    expect(isEditableFormat('structurizr')).toBe(false);
  });
});

describe('codecFor', () => {
  it('json: parses objects only and serializes with 2 spaces and a trailing newline', () => {
    const c = codecFor('a.json');
    expect(c.editable).toBe(true);
    expect(c.parse('{"type":"flow"}')).toEqual({ type: 'flow' });
    expect(c.parse('[1]')).toBeUndefined();
    expect(c.parse('{oops')).toBeUndefined();
    expect(c.serialize({ a: 1 })).toBe('{\n  "a": 1\n}\n');
  });

  it('read-only formats never parse nor serialize', () => {
    for (const file of ['a.mmd', 'a.d2', 'a.dsl']) {
      const c = codecFor(file);
      expect(c.editable).toBe(false);
      expect(c.parse('flowchart LR\n A --> B')).toBeUndefined();
      expect(c.serialize({ type: 'flow' })).toBeUndefined();
    }
  });

  it('oak: round-trips a document through toOak / parseOak', () => {
    const c = codecFor('modelo.oak');
    expect(c.format).toBe('oak');
    expect(c.editable).toBe(true);
    expect(oakAvailable()).toBe(true);
    const text = c.serialize(er);
    expect(text).toBeDefined();
    expect(text?.endsWith('\n')).toBe(true);
    expect(oakText(er)).toBe(text);
    const back = c.parse(text ?? '');
    expect(back?.type).toBe('er');
    expect(back?.positions).toEqual(er.positions);
    expect(back?.relations).toEqual(er.relations);
  });

  it('the .oak language and the JSON patcher come on demand: before loadCodecs .oak reads and writes nothing, JSON is rewritten whole', async () => {
    vi.resetModules();
    const fresh = await import('./codec');
    const oak = fresh.codecFor('modelo.oak');
    const json = fresh.codecFor('flujo.json');
    const previous = '{ "type": "flow", "title": "a" }\n';
    expect(oak.serialize(er)).toBeUndefined();
    expect(json.serialize({ type: 'flow', title: 'b' }, previous)).toBe('{\n  "type": "flow",\n  "title": "b"\n}\n');
    expect(fresh.oakAvailable()).toBe(true);
    await fresh.loadCodecs();
    const text = oak.serialize(er);
    expect(text).toBe(oakText(er));
    expect(oak.parse(text ?? '')?.type).toBe('er');
    expect(json.serialize({ type: 'flow', title: 'b' }, previous)).toBe(previous.replace('"a"', '"b"'));
  });

  it('oak: invalid text parses to undefined instead of throwing', () => {
    expect(codecFor('x.oak').parse('er\nentity "sin cerrar')).toBeUndefined();
  });
});

describe('ER columns text', () => {
  it('writes one column per line with type, key, null and note', () => {
    expect(
      columnsToText([
        { name: 'id', type: 'uuid', key: 'pk' },
        { name: 'nota', type: 'text', nullable: true, note: 'libre' },
        { name: 'solo' },
      ]),
    ).toBe('id uuid pk\nnota text null # libre\nsolo');
    expect(columnsToText(undefined)).toBe('');
  });

  it('parses keys and null in any order, keeps multi-word types and skips blank lines', () => {
    expect(textToColumns('id PK uuid\n\n  total numeric(10, 2) null # en CLP\nref uk')).toEqual([
      { name: 'id', type: 'uuid', key: 'pk' },
      { name: 'total', type: 'numeric(10, 2)', nullable: true, note: 'en CLP' },
      { name: 'ref', key: 'uk' },
    ]);
  });

  it('round-trips', () => {
    const text = 'id uuid pk\ncliente_id uuid fk\nborrado timestamptz null # soft delete';
    expect(columnsToText(textToColumns(text))).toBe(text);
  });
});

describe('JSON codec · hand formatting', () => {
  const TEXT = [
    '{',
    '  "type": "flow",',
    '  "nodes": [',
    '    { "id": "a", "label": "Recibir" },',
    '    { "id": "b", "label": "Validar" }',
    '  ],',
    '  "edges": [{ "from": "a", "to": "b" }]',
    '}',
    '',
  ].join('\n');

  it('given the previous text, rewrites only what changed', () => {
    const codec = codecFor('flujo.json');
    const doc = codec.parse(TEXT);
    if (!doc) throw new Error('sin doc');
    const renamed = { ...doc, nodes: [{ id: 'a', label: 'Recibir mensaje' }, { id: 'b', label: 'Validar' }] };
    expect(codec.serialize(renamed, TEXT)).toBe(TEXT.replace('"Recibir"', '"Recibir mensaje"'));
  });

  it('without it, writes the whole document pretty-printed', () => {
    expect(codecFor('flujo.json').serialize({ type: 'flow' })).toBe('{\n  "type": "flow"\n}\n');
  });
});
