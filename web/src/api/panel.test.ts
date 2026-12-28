import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Selection } from 'oak-format/engine/model/model.js';
import { PANEL_CLIENT_ID, newClientId, selectionRefs } from './panel';

describe('selectionRefs', () => {
  const er = { type: 'er', entities: [], relations: [] };

  it.each<[string, Selection, string[]]>([
    ['nothing', { kind: 'none' }, []],
    ['nodes', { kind: 'node', ids: ['a', 'b'] }, ['a', 'b']],
    ['a zone', { kind: 'zone', id: 'z' }, ['z']],
    ['a lane', { kind: 'lane', id: 'l' }, ['l']],
  ])('maps %s to element ids', (_label, sel, ids) => {
    expect(selectionRefs(sel, undefined)).toEqual(ids);
  });

  it('maps an edge to a JSON path in the type edge array', () => {
    expect(selectionRefs({ kind: 'edge', index: 2 }, er)).toEqual(['relations.2']);
    expect(selectionRefs({ kind: 'edge', index: 0 }, undefined)).toEqual(['edges.0']);
  });

  it('has a stable id per tab', () => {
    expect(PANEL_CLIENT_ID).toMatch(/^[0-9a-f]{32}$/);
  });
});

describe('newClientId', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('works without crypto.randomUUID, as on plain HTTP over the LAN', () => {
    const native = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: native.getRandomValues.bind(native) });
    expect(newClientId()).toMatch(/^[0-9a-f]{32}$/);
  });

  it('gives a different id each time', () => {
    expect(new Set(Array.from({ length: 50 }, newClientId)).size).toBe(50);
  });
});
