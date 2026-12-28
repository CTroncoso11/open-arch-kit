import { describe, expect, it } from 'vitest';
import { rowId, sameDatum, type DatumKey } from './kinds';

const KEYS: readonly DatumKey[] = [
  { kind: 'value', caseId: 'normal', name: 'stock' },
  { kind: 'value', caseId: 'sin-stock', name: 'stock' },
  { kind: 'packet', name: 'pedido', level: 'file' },
  { kind: 'packet', name: 'pedido', level: 'page' },
  { kind: 'body', name: 'pedido', level: 'file' },
  { kind: 'table', name: 'pedido', level: 'file' },
  { kind: 'endpoint', box: 'api', id: 'pedido' },
];

describe('the key of a datum', () => {
  it('tells one from another, also with the same name', () => {
    expect(new Set(KEYS.map(rowId)).size).toBe(KEYS.length);
    for (const a of KEYS) for (const b of KEYS) expect(sameDatum(a, { ...b })).toBe(a === b);
  });

  it('nothing is only the same as nothing', () => {
    expect(sameDatum(undefined, undefined)).toBe(true);
    expect(sameDatum(KEYS[0], undefined)).toBe(false);
  });
});
