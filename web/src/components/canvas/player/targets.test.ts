// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { pieceIndex } from 'oak-format/engine/model/scene/targets.js';
import { refNamer } from '../../inspector/refs';
import { namedBy, nextStops, pieceNames, pieceOptions, targetOf, targetsOf, toggled, wayOf, wayWith } from './targets';

const DOC: JsonObject = {
  type: 'flow',
  nodes: [{ id: 'a', label: 'App' }, { id: 'b', label: 'Base' }, { id: 'c' }],
  lanes: [{ id: 'l', label: 'Carril', nodes: ['c'] }],
  edges: [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c' },
  ],
};
const index = pieceIndex(DOC);
const names = pieceNames(DOC, undefined, index);

describe('the pieces of the actions', () => {
  it('reads the selection of the canvas', () => {
    expect(targetsOf(DOC, { kind: 'edge', index: 1 })).toEqual([{ from: 'b', to: 'c' }]);
    expect(targetsOf(DOC, { kind: 'node', ids: ['c', 'zz', 'a'] })).toEqual(['c', 'a']);
    expect(targetsOf(DOC, { kind: 'lane', id: 'l' })).toEqual(['l']);
    expect(targetsOf(DOC, { kind: 'none' })).toEqual([]);
  });

  it('makes a way only through connections, in any direction', () => {
    expect(wayWith([], 'a', index)).toEqual(['a']);
    expect(wayWith(['a', 'b'], 'a', index)).toEqual(['a', 'b', 'a']);
    expect(wayWith(['a'], 'c', index)).toEqual({ from: 'a', to: 'c' });
    expect(wayWith(['a'], { from: 'a', to: 'b' }, index)).toEqual(['a', 'b']);
    expect(wayWith(['c'], { from: 'b', to: 'c' }, index)).toEqual(['c', 'b']);
    expect(wayWith([], { from: 'b', to: 'c' }, index)).toEqual(['b', 'c']);
    expect(wayOf(['a', 'b', 'c'], index)).toEqual(['a', 'b', 'c']);
    expect(wayOf(['a', 'c'], index)).toBeUndefined();
    expect(wayOf(['a'], index)).toBeUndefined();
    expect(wayOf([{ from: 'a', to: 'b' }], index)).toEqual(['a', 'b']);
    expect(nextStops(DOC, index, 'b')).toEqual(['c', 'a']);
  });

  it('names what exists and says what does not', () => {
    expect(names.target({ from: 'a', to: 'b' })).toBe('App → Base');
    expect(names.piece('l')).toBe('Carril');
    expect(names.piece('zz')).toBe('zz (no existe)');
    expect(names.exists({ from: 'a', to: 'c' })).toBe(false);
  });

  it('offers every piece in a list and reads the choice back', () => {
    const options = pieceOptions(DOC, index, names);
    expect(options.map(({ label }) => label)).toEqual(['App · a', 'Base · b', 'c', 'Carril · l', 'App → Base', 'Base → c']);
    expect(options.map(({ value }) => targetOf(value)).at(-1)).toEqual({ from: 'b', to: 'c' });
    expect(targetOf(options[0]?.value ?? '')).toBe('a');
  });

  it('names every piece as the walk of the diagram does, and says each connection once', () => {
    const doc: JsonObject = {
      type: 'architecture',
      format: 6,
      nodes: [{ id: 'api', title: ' API {{v}} ', endpoints: [{ id: 'get', label: 'GET /' }] }, { id: 'db', tech: 'postgres' }, { id: 'n' }],
      zones: [{ id: 'z', label: 'Zone', nodes: [{ id: 'in', title: 'Inside' }], zones: [{ id: 'z2', nodes: [] }] }],
      shapes: [{ id: 's', kind: 'text', text: 'Note' }],
      edges: [{ from: 'api', to: 'db' }, { from: 'api', to: 'db' }, { from: 'db', to: 'api' }, { from: 'in', to: 'n' }],
    };
    const found = pieceIndex(doc);
    const vocab = { tech: [{ key: 'postgres', title: 'PostgreSQL' }] } as never;
    const named = pieceNames(doc, vocab, found, { v: '2' });
    const known = refNamer(doc, vocab, { v: '2' });
    for (const id of found.ids) if (known(id) !== undefined) expect(named.piece(id)).toBe(known(id));
    expect(['api', 'db', 'z', 'in'].map(named.piece)).toEqual(['API 2', 'PostgreSQL', 'Zone', 'Inside']);
    expect(pieceOptions(doc, found, named).map(({ value }) => targetOf(value)).filter((target) => typeof target === 'object')).toEqual([{ from: 'api', to: 'db' }, { from: 'db', to: 'api' }, { from: 'in', to: 'n' }]);
  });

  it('adds and takes out, and says what an action names', () => {
    expect(toggled(['a', { from: 'a', to: 'b' }], { from: 'a', to: 'b' })).toEqual(['a']);
    expect(toggled(['a'], 'b')).toEqual(['a', 'b']);
    expect(namedBy({ do: 'send', packet: 'p', path: ['a', 'b', 'c'] })).toEqual([{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }]);
  });
});
