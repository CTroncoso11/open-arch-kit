import { describe, expect, test } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { edgeAt, findNode } from 'oak-format/engine/model/ops.js';
import {
  bindRelation,
  clearRelationKey,
  KEY_REFUSAL_TEXT,
  renameKeyColumns,
  setRelationKey,
  settleErKeys,
  type KeyRefusal,
} from './bind.js';
import type { KeyColumn } from 'oak-format/engine/model/er/keys.js';

const er = (entities: JsonObject[], relations: JsonObject[] = []): JsonObject => ({ type: 'er', entities, relations });

const users = (): JsonObject => ({ id: 'users', columns: [{ name: 'id', type: 'uuid', key: 'pk' }] });
const orders = (columns: JsonObject[] = [{ name: 'id', type: 'uuid', key: 'pk' }]): JsonObject => ({ id: 'orders', columns });

const boundDoc = (): JsonObject =>
  er(
    [users(), orders([{ name: 'id', type: 'uuid', key: 'pk' }, { name: 'users_id', type: 'uuid', key: 'fk' }])],
    [{ from: 'users', to: 'orders', fromColumns: ['id'], toColumns: ['users_id'] }],
  );

describe('bindRelation', () => {
  test('reuses a matching child column by name and marks it fk', () => {
    const doc = er(
      [users(), orders([{ name: 'id', type: 'uuid', key: 'pk' }, { name: 'user_id', type: 'uuid' }])],
      [{ from: 'users', to: 'orders' }],
    );
    const result = bindRelation(doc, 0, { create: true });
    if ('refused' in result) throw new Error(result.refused);
    expect(edgeAt(result.doc, 0)).toMatchObject({ fromColumns: ['id'], toColumns: ['user_id'] });
    expect(findNode(result.doc, 'orders')?.columns).toEqual([
      { name: 'id', type: 'uuid', key: 'pk' },
      { name: 'user_id', type: 'uuid', key: 'fk' },
    ]);
  });

  test('reuses a free fk column when no name matches', () => {
    const doc = er(
      [users(), orders([{ name: 'id', type: 'uuid', key: 'pk' }, { name: 'cliente_id', type: 'uuid', key: 'fk' }])],
      [{ from: 'users', to: 'orders' }],
    );
    const result = bindRelation(doc, 0, { create: false });
    if ('refused' in result) throw new Error(result.refused);
    expect(edgeAt(result.doc, 0)).toMatchObject({ fromColumns: ['id'], toColumns: ['cliente_id'] });
    expect(findNode(result.doc, 'orders')?.columns).toEqual([
      { name: 'id', type: 'uuid', key: 'pk' },
      { name: 'cliente_id', type: 'uuid', key: 'fk' },
    ]);
  });

  test('creates a missing fk column with the type of a serial pk and nullable for a zero-one parent', () => {
    const doc = er(
      [{ id: 'users', columns: [{ name: 'id', type: 'serial', key: 'pk' }] }, orders()],
      [{ from: 'users', to: 'orders', fromCard: 'zero-one', toCard: 'zero-many' }],
    );
    const result = bindRelation(doc, 0, { create: true });
    if ('refused' in result) throw new Error(result.refused);
    expect(edgeAt(result.doc, 0)).toMatchObject({ fromColumns: ['id'], toColumns: ['users_id'] });
    expect(findNode(result.doc, 'orders')?.columns).toEqual([
      { name: 'id', type: 'uuid', key: 'pk' },
      { name: 'users_id', type: 'integer', key: 'fk', nullable: true },
    ]);
  });

  test('a created column omits type when the pk has none', () => {
    const doc = er([{ id: 'users', columns: [{ name: 'id', key: 'pk' }] }, orders()], [{ from: 'users', to: 'orders' }]);
    const result = bindRelation(doc, 0, { create: true });
    if ('refused' in result) throw new Error(result.refused);
    const columns = findNode(result.doc, 'orders')?.columns;
    expect(Array.isArray(columns) ? columns[1] : undefined).toEqual({ name: 'users_id', key: 'fk' });
    expect(Array.isArray(columns) && typeof columns[1] === 'object' && columns[1] !== null && 'type' in columns[1]).toBe(false);
  });

  test('pairs every column of a composite parent key in pk order', () => {
    const doc = er(
      [
        { id: 'users', columns: [{ name: 'tenant_id', type: 'uuid', key: 'pk' }, { name: 'id', type: 'bigserial', key: 'pk' }] },
        orders(),
      ],
      [{ from: 'users', to: 'orders' }],
    );
    const result = bindRelation(doc, 0, { create: true });
    if ('refused' in result) throw new Error(result.refused);
    expect(edgeAt(result.doc, 0)).toMatchObject({
      fromColumns: ['tenant_id', 'id'],
      toColumns: ['users_tenant_id', 'users_id'],
    });
    expect(findNode(result.doc, 'orders')?.columns).toEqual([
      { name: 'id', type: 'uuid', key: 'pk' },
      { name: 'users_tenant_id', type: 'uuid', key: 'fk' },
      { name: 'users_id', type: 'bigint', key: 'fk' },
    ]);
  });

  test('handles a self relation without reusing its pk column', () => {
    const doc = er(
      [{ id: 'categories', columns: [{ name: 'id', type: 'uuid', key: 'pk' }] }],
      [{ from: 'categories', to: 'categories' }],
    );
    const result = bindRelation(doc, 0, { create: true });
    if ('refused' in result) throw new Error(result.refused);
    expect(edgeAt(result.doc, 0)).toMatchObject({ fromColumns: ['id'], toColumns: ['categories_id'] });
    expect(findNode(result.doc, 'categories')?.columns).toEqual([
      { name: 'id', type: 'uuid', key: 'pk' },
      { name: 'categories_id', type: 'uuid', key: 'fk' },
    ]);
  });

  test('skips child columns taken by another relation and picks another free fk column', () => {
    const doc = er(
      [
        users(),
        orders([
          { name: 'id', type: 'uuid', key: 'pk' },
          { name: 'users_id', type: 'uuid', key: 'fk' },
          { name: 'billing_id', type: 'uuid', key: 'fk' },
        ]),
      ],
      [
        { from: 'users', to: 'orders', fromColumns: ['id'], toColumns: ['users_id'] },
        { from: 'users', to: 'orders' },
      ],
    );
    const result = bindRelation(doc, 1, { create: false });
    if ('refused' in result) throw new Error(result.refused);
    expect(edgeAt(result.doc, 1)).toMatchObject({ fromColumns: ['id'], toColumns: ['billing_id'] });
  });

  test('pairs the child side on from when the parent is to', () => {
    const doc = er(
      [users(), orders([{ name: 'id', type: 'uuid', key: 'pk' }, { name: 'user_id', type: 'uuid' }])],
      [{ from: 'orders', to: 'users', fromCard: 'zero-many', toCard: 'one' }],
    );
    const result = bindRelation(doc, 0, { create: true });
    if ('refused' in result) throw new Error(result.refused);
    expect(edgeAt(result.doc, 0)).toMatchObject({
      from: 'orders',
      to: 'users',
      fromColumns: ['user_id'],
      toColumns: ['id'],
    });
  });

  test.each<[string, JsonObject, { create: boolean }, KeyRefusal]>([
    [
      'many-to-many',
      er([users(), orders()], [{ from: 'users', to: 'orders', fromCard: 'many', toCard: 'zero-many' }]),
      { create: true },
      'many-to-many',
    ],
    [
      'no-primary-key',
      er([{ id: 'users', columns: [{ name: 'nombre' }] }, orders()], [{ from: 'users', to: 'orders' }]),
      { create: true },
      'no-primary-key',
    ],
    ['needs-column', er([users(), orders()], [{ from: 'users', to: 'orders' }]), { create: false }, 'needs-column'],
    ['missing end', er([users()], [{ from: 'users', to: 'ghost' }]), { create: true }, 'missing'],
  ])('refuses %s', (_label, doc, opts, refusal) => {
    expect(bindRelation(doc, 0, opts)).toEqual({ refused: refusal });
  });

  test('refuses a missing relation index', () => {
    expect(bindRelation(er([users()]), 4, { create: true })).toEqual({ refused: 'missing' });
  });

  test('has the Spanish refusal texts of the design', () => {
    expect(KEY_REFUSAL_TEXT).toEqual({
      'many-to-many': 'Una relación N:N no lleva columnas: el SQL crea una tabla de unión.',
      'no-primary-key': 'La tabla referenciada no tiene clave primaria: marca una columna con pk.',
      'needs-column':
        'Ya hay una relación entre estas tablas. Para otra clave foránea agrega antes la columna (por ejemplo "direccion_envio_id uuid fk") o indica fromColumns y toColumns.',
      missing: 'No existe la relación o una de sus tablas.',
    });
  });
});

describe('setRelationKey', () => {
  test('writes an explicit key when the columns exist, counts match and no column repeats', () => {
    const doc = er(
      [users(), orders([{ name: 'id', type: 'uuid', key: 'pk' }, { name: 'cliente_id', type: 'uuid' }])],
      [{ from: 'users', to: 'orders' }],
    );
    const result = setRelationKey(doc, 0, ['id'], ['cliente_id']);
    if ('refused' in result) throw new Error(result.refused);
    expect(edgeAt(result.doc, 0)).toMatchObject({ fromColumns: ['id'], toColumns: ['cliente_id'] });
    expect(edgeAt(doc, 0)).toEqual({ from: 'users', to: 'orders' });
  });

  test('refuses malformed keys, missing columns and repeated columns', () => {
    const doc = er(
      [users(), orders([{ name: 'id', type: 'uuid', key: 'pk' }, { name: 'user_id', type: 'uuid' }, { name: 'other_id', type: 'uuid' }])],
      [{ from: 'users', to: 'orders' }],
    );
    const refused = (fromColumns: string[], toColumns: string[]): string => {
      const result = setRelationKey(doc, 0, fromColumns, toColumns);
      if (!('refused' in result)) throw new Error('expected a refusal');
      return result.refused;
    };
    expect(refused(['id', 'other'], ['user_id'])).toMatch(/misma cantidad/);
    expect(refused([], [])).toMatch(/al menos una columna/);
    expect(refused(['id'], ['no_existe'])).toMatch(/inexistentes/);
    expect(refused(['id', 'id'], ['user_id', 'other_id'])).toMatch(/repite/);
    const nxn = er(
      [users(), orders([{ name: 'id', type: 'uuid', key: 'pk' }, { name: 'user_id', type: 'uuid' }])],
      [{ from: 'users', to: 'orders', fromCard: 'many', toCard: 'many' }],
    );
    const result = setRelationKey(nxn, 0, ['id'], ['user_id']);
    expect('refused' in result && result.refused).toMatch(/N:N/);
    expect(setRelationKey(doc, 9, ['id'], ['user_id'])).toEqual({ refused: KEY_REFUSAL_TEXT.missing });
  });
});

describe('clearRelationKey', () => {
  test('removes both arrays and leaves an unbound relation untouched', () => {
    const doc = boundDoc();
    const cleared = clearRelationKey(doc, 0);
    expect(edgeAt(cleared, 0)).toEqual({ from: 'users', to: 'orders' });
    expect(clearRelationKey(cleared, 0)).toBe(cleared);
  });
});

describe('renameKeyColumns', () => {
  test('follows a positional rename on the matching end', () => {
    const doc = boundDoc();
    const before: KeyColumn[] = [{ name: 'id', type: 'uuid', key: 'pk' }, { name: 'users_id', type: 'uuid', key: 'fk' }];
    const after: KeyColumn[] = [{ name: 'id', type: 'uuid', key: 'pk' }, { name: 'cliente_id', type: 'uuid', key: 'fk' }];
    const next = renameKeyColumns(doc, 'orders', before, after);
    expect(edgeAt(next, 0)).toMatchObject({ fromColumns: ['id'], toColumns: ['cliente_id'] });
  });

  test('renames both sides of a self relation', () => {
    const doc = er(
      [{ id: 'categories', columns: [{ name: 'id', type: 'uuid', key: 'pk' }, { name: 'parent_id', type: 'uuid', key: 'fk' }] }],
      [{ from: 'categories', to: 'categories', fromColumns: ['parent_id'], toColumns: ['id'] }],
    );
    const before: KeyColumn[] = [{ name: 'id', type: 'uuid', key: 'pk' }, { name: 'parent_id', type: 'uuid', key: 'fk' }];
    const after: KeyColumn[] = [{ name: 'category_id', type: 'uuid', key: 'pk' }, { name: 'parent_id', type: 'uuid', key: 'fk' }];
    const next = renameKeyColumns(doc, 'categories', before, after);
    expect(edgeAt(next, 0)).toMatchObject({ fromColumns: ['parent_id'], toColumns: ['category_id'] });
  });

  test('does not rename when the column count changes', () => {
    const doc = boundDoc();
    const before: KeyColumn[] = [{ name: 'id', type: 'uuid', key: 'pk' }, { name: 'users_id', type: 'uuid', key: 'fk' }];
    const after: KeyColumn[] = [{ name: 'cliente_id', type: 'uuid', key: 'fk' }];
    expect(renameKeyColumns(doc, 'orders', before, after)).toBe(doc);
  });
});

describe('settleErKeys', () => {
  test.each<[string, JsonObject]>([
    ['missing one array', er([users(), orders()], [{ from: 'users', to: 'orders', fromColumns: ['id'] }])],
    ['non-array columns', er([users(), orders()], [{ from: 'users', to: 'orders', fromColumns: 'id', toColumns: 'users_id' }])],
    ['different lengths', er([users(), orders()], [{ from: 'users', to: 'orders', fromColumns: ['id', 'email'], toColumns: ['users_id'] }])],
    ['empty arrays', er([users(), orders()], [{ from: 'users', to: 'orders', fromColumns: [], toColumns: [] }])],
    ['repeated columns', er([users(), orders()], [{ from: 'users', to: 'orders', fromColumns: ['id', 'id'], toColumns: ['users_id', 'users_id'] }])],
    ['N:N', er([users(), orders()], [{ from: 'users', to: 'orders', fromCard: 'many', toCard: 'zero-many', fromColumns: ['id'], toColumns: ['users_id'] }])],
    ['missing end entity', er([users()], [{ from: 'users', to: 'ghost', fromColumns: ['id'], toColumns: ['ghost_id'] }])],
    ['missing named column', er([users(), orders()], [{ from: 'users', to: 'orders', fromColumns: ['id'], toColumns: ['nope'] }])],
  ])('drops the key when %s', (_label, after) => {
    const next = settleErKeys(er([users(), orders()]), after);
    const relation = edgeAt(next, 0);
    expect(relation?.from).toBe('users');
    expect(relation).not.toHaveProperty('fromColumns');
    expect(relation).not.toHaveProperty('toColumns');
  });

  test('marks the child columns of a bound relation as fk', () => {
    const after = er(
      [users(), orders([{ name: 'id', type: 'uuid', key: 'pk' }, { name: 'user_id', type: 'uuid' }])],
      [{ from: 'users', to: 'orders', fromColumns: ['id'], toColumns: ['user_id'] }],
    );
    const next = settleErKeys(er([users(), orders()]), after);
    expect(findNode(next, 'orders')?.columns).toEqual([
      { name: 'id', type: 'uuid', key: 'pk' },
      { name: 'user_id', type: 'uuid', key: 'fk' },
    ]);
  });

  test('clears an fk mark that came from a key in before, but keeps a hand-typed fk', () => {
    const before = boundDoc();
    const after = er(
      [
        users(),
        orders([
          { name: 'id', type: 'uuid', key: 'pk' },
          { name: 'users_id', type: 'uuid', key: 'fk' },
          { name: 'legacy_id', type: 'uuid', key: 'fk' },
        ]),
      ],
      [],
    );
    const next = settleErKeys(before, after);
    expect(findNode(next, 'orders')?.columns).toEqual([
      { name: 'id', type: 'uuid', key: 'pk' },
      { name: 'users_id', type: 'uuid' },
      { name: 'legacy_id', type: 'uuid', key: 'fk' },
    ]);
  });

  test('keeps the fk mark when the column is still the child column of a key in after', () => {
    const before = boundDoc();
    const next = settleErKeys(before, structuredClone(before));
    expect(findNode(next, 'orders')?.columns).toEqual([
      { name: 'id', type: 'uuid', key: 'pk' },
      { name: 'users_id', type: 'uuid', key: 'fk' },
    ]);
  });

  test('returns after itself when nothing changes and leaves other diagram types alone', () => {
    const doc = boundDoc();
    expect(settleErKeys(doc, doc)).toBe(doc);
    const flow: JsonObject = { type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b' }] };
    expect(settleErKeys(doc, flow)).toBe(flow);
    const after = structuredClone(doc);
    expect(settleErKeys(doc, after)).toBe(after);
  });
});
