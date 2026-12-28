import { describe, expect, it } from 'vitest';
import { codecFor } from '../spec/codec';
import { mergeTexts } from './merge';

const OAK = '# lo que cobra la tienda\nflow right\n\n# entrada\na "A"\nb "B"\n\na -> b\n';
const JSON_DOC = '{ "type": "flow",\n  "nodes": [{ "id": "a", "label": "A" }, { "id": "b", "label": "B" }],\n  "edges": [{ "from": "a", "to": "b" }] }\n';
const idsOf = (file: string, text: string): string[] => {
  const nodes = codecFor(file).parse(text)?.nodes;
  return Array.isArray(nodes) ? nodes.map((node) => String((node as { id?: unknown }).id)) : [];
};

describe('mergeTexts', () => {
  it('puts the change on top of what others did, with the comments and the order of an .oak file', () => {
    const asked = OAK.replace('b "B"\n', 'b "B"\nerr "Error"\n').replace('a -> b\n', 'a -> b\na -> err\n');
    const theirs = OAK.replace('a "A"', 'a "Inicio"');
    expect(mergeTexts('d.oak', OAK, asked, theirs)?.text).toBe(asked.replace('a "A"', 'a "Inicio"'));
  });

  it('keeps how a JSON file is written', () => {
    const merged = mergeTexts('d.json', JSON_DOC, JSON_DOC.replace('"B"', '"Fin"'), JSON_DOC.replace('"A"', '"Inicio"'));
    expect(merged?.text).toBe(JSON_DOC.replace('"A"', '"Inicio"').replace('"B"', '"Fin"'));
  });

  it('merges by the elements when the two changes are in the same line', () => {
    const add = (id: string): string => JSON_DOC.replace(' }],\n  "edges"', ` }, { "id": "${id}", "label": "${id}" }],\n  "edges"`);
    const merged = mergeTexts('d.json', JSON_DOC, add('mio'), add('suyo'));
    expect(merged && idsOf('d.json', merged.text).sort()).toEqual(['a', 'b', 'mio', 'suyo']);
  });

  it.each([
    ['the text of before', '{', JSON_DOC, JSON_DOC],
    ['the new text', JSON_DOC, '{', JSON_DOC],
    ['what the document says now', JSON_DOC, JSON_DOC.replace('"B"', '"C"'), '{ "type": '],
  ])('gives nothing when %s cannot be read', (_, before, after, current) => {
    expect(mergeTexts('d.json', before, after, current)).toBeUndefined();
  });

  it('gives nothing when none of the change can go in, and the text as it is when it has it already', () => {
    const renamed = OAK.replace('a "A"', 'a "Nuevo"');
    const without = '# lo que cobra la tienda\nflow right\nb "B"\n';
    expect(mergeTexts('d.oak', OAK, renamed, without)).toBeUndefined();
    const same = `${renamed}\n# otra nota\n`;
    expect(mergeTexts('d.oak', OAK, renamed, same)?.text).toContain('# otra nota');
  });

  it('gives nothing for a format that is only read', () => {
    expect(mergeTexts('d.mmd', 'flowchart LR\n a-->b', 'flowchart LR\n a-->c', 'flowchart LR\n a-->b')).toBeUndefined();
  });
});
