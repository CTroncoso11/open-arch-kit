import { describe, expect, it } from 'vitest';
import type { Body, BodyFormat } from 'oak-format/engine/model/data/types.js';
import { contentTypeOf, problemOf } from 'oak-format/engine/model/data/body/content.js';
import { diffBodies } from './diff.js';
import { readBody } from 'oak-format/engine/model/data/body/read.js';
import type { BodyNode } from 'oak-format/engine/model/data/body/types.js';
import { toFormat, type DataFormat } from './write.js';

const body = (format: BodyFormat, text: string, type?: string): Body => ({ format, text, ...(type ? { type } : {}) });
const tree = (of: Body): BodyNode => {
  const read = readBody(of);
  if ('problem' in read) throw new Error(`${read.problem} at ${read.line}: ${of.text}`);
  return read.tree;
};

const ORDER = body(
  'json',
  '{"cliente": {"nombre": "Ana", "correo": "a@b.cl"}, "productos": [{"nombre": "Zapatillas", "precio": 45990}, {"nombre": "Polera", "precio": 12990}], "etiquetas": ["x"], "id": 123456789012345678901, "regalo": false, "nota": null, "codigo": "007", "texto": "a\\nb <c> \\"d\\"", "vacio": [], "n": "true"}',
);

describe('toFormat and diffBodies', () => {
  it.each<DataFormat>(['json', 'xml', 'yaml'])('writes %s that reads back as the same data', (format) => {
    const written = body(format, toFormat(tree(ORDER), format));
    expect(diffBodies(ORDER, written)).toEqual([]);
    expect(diffBodies(written, ORDER)).toEqual([]);
    expect(written.text).toContain('123456789012345678901');
  });
  it.each<DataFormat>(['csv', 'form'])('writes %s with dotted names, so private stays private', (format) => {
    const written = body(format, toFormat(tree(ORDER), format));
    const read = tree(written);
    const row = format === 'csv' ? read.children?.[0] : read;
    expect(row?.children?.find((c) => c.key === 'cliente.correo')).toMatchObject({ private: true, value: 'a@b.cl' });
  });
  it('round trips a list as csv', () => {
    const list = body('json', '[{"a": 1, "b": "x,y"}, {"a": 2, "b": "z\\"w"}]');
    expect(diffBodies(list, body('csv', toFormat(tree(list), 'csv')))).toEqual([]);
  });
  it('keeps the yaml reader and writer in step with odd shapes', () => {
    const odd = body('json', '[[1, [2]], {"a b": {}}, "", " x ", "- y", "k: v", "#", "yes"]');
    expect(diffBodies(odd, body('yaml', toFormat(tree(odd), 'yaml')))).toEqual([]);
  });
  it('lists new, gone and other, with private marked and covered', () => {
    const before = body('json', '{"a": 1, "b": [1], "token": "x", "token2": 1}');
    const after = body('json', '{"a": "1.0", "b": [1, 2], "token": "y", "c": {"rut": "1-9"}}');
    expect(diffBodies(before, after)).toEqual([
      { path: '$.b[1]', kind: 'new', after: '2', private: false },
      { path: '$.token', kind: 'other', before: 'x', after: 'y', private: true },
      { path: '$.token2', kind: 'gone', before: '1', private: true },
      { path: '$.c', kind: 'new', after: '{"rut":"•••"}', private: false },
    ]);
  });
  it('tells null from empty between typed formats only', () => {
    expect(diffBodies(body('json', '{"a": null}'), body('json', '{"a": ""}'))).toHaveLength(1);
    expect(diffBodies(body('json', '{"a": null}'), body('form', 'a='))).toEqual([]);
  });
  it('compares unreadable bodies as text', () => {
    expect(diffBodies(body('json', '{'), body('json', '{'))).toEqual([]);
    expect(diffBodies(body('json', '{'), body('json', '[token'))).toEqual([{ path: '$', kind: 'other', private: true }]);
  });
});

describe('content', () => {
  it('says the content type', () => {
    expect(contentTypeOf(body('form', ''))).toBe('application/x-www-form-urlencoded');
    expect(contentTypeOf(body('json', '', 'application/problem+json'))).toBe('application/problem+json');
  });
  it('knows problem details by their type', () => {
    const text = '{"type": "https://e.cl/x", "title": "Tarjeta rechazada", "status": 402, "detail": "No"}';
    expect(problemOf(body('json', text, 'application/problem+json; charset=utf-8'))).toEqual({ type: 'https://e.cl/x', title: 'Tarjeta rechazada', status: 402, detail: 'No' });
    expect(problemOf(body('json', text))).toBeUndefined();
    expect(problemOf(body('json', '{', 'application/problem+json'))).toBeUndefined();
  });
});
