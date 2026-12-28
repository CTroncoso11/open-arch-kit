import { describe, expect, it } from 'vitest';
import {
  edgeAt,
  findNode,
  KEY_REFUSAL_TEXT,
  REFUSAL_TEXT,
  type JsonObject,
} from '../model/index.js';
import { runCommand } from './run.js';
import type { CommandCtx, CommandResult } from './types.js';

const CTX: CommandCtx = { boxes: {}, now: '2026-12-18T10:00:00.000Z', author: { name: 'Agente', agent: true } };

const run = (doc: JsonObject, name: string, args: unknown): CommandResult => runCommand(doc, { name, args }, CTX);

function changed(result: CommandResult): JsonObject {
  if (result.refused !== undefined) throw new Error(result.refused);
  if (!result.doc) throw new Error(`sin cambios: ${result.summary}`);
  return result.doc;
}

const pk = (name = 'id'): JsonObject => ({ name, type: 'uuid', key: 'pk' });

const er = (entities: JsonObject[], relations: JsonObject[] = []): JsonObject => ({ type: 'er', entities, relations });

const docs = (): JsonObject =>
  er([
    { id: 'users', columns: [pk()] },
    { id: 'orders', columns: [pk()] },
  ]);

const bound = (): JsonObject =>
  er(
    [
      { id: 'users', columns: [pk()] },
      { id: 'orders', columns: [pk(), { name: 'users_id', type: 'uuid', key: 'fk' }] },
      { id: 'invoices', columns: [pk()] },
      { id: 'addresses', columns: [pk()] },
    ],
    [{ from: 'users', to: 'orders', fromCard: 'one', toCard: 'zero-many', fromColumns: ['id'], toColumns: ['users_id'] }],
  );

describe('connect on ER', () => {
  it('binds the new relation and creates the missing fk column', () => {
    const next = changed(run(docs(), 'connect', { from: 'users', to: 'orders' }));
    expect(edgeAt(next, 0)).toMatchObject({ from: 'users', to: 'orders', fromColumns: ['id'], toColumns: ['users_id'] });
    expect(findNode(next, 'orders')?.columns).toEqual([pk(), { name: 'users_id', type: 'uuid', key: 'fk' }]);
  });

  it('lets a second relation between the same tables use a free fk column', () => {
    const doc = er([
      { id: 'users', columns: [pk()] },
      {
        id: 'orders',
        columns: [pk(), { name: 'users_id', type: 'uuid', key: 'fk' }, { name: 'billing_id', type: 'uuid', key: 'fk' }],
      },
    ]);
    const first = changed(run(doc, 'connect', { from: 'users', to: 'orders' }));
    expect(edgeAt(first, 0)).toMatchObject({ fromColumns: ['id'], toColumns: ['users_id'] });
    const second = changed(run(first, 'connect', { from: 'users', to: 'orders' }));
    expect(edgeAt(second, 1)).toMatchObject({ fromColumns: ['id'], toColumns: ['billing_id'] });
  });

  it('refuses a second relation with the needs-column text and adds nothing when no column is free', () => {
    const first = changed(run(docs(), 'connect', { from: 'users', to: 'orders' }));
    const snapshot = JSON.stringify(first);
    const second = run(first, 'connect', { from: 'users', to: 'orders' });
    expect(second.refused).toBe(KEY_REFUSAL_TEXT['needs-column']);
    expect(second.doc).toBeUndefined();
    expect(JSON.stringify(first)).toBe(snapshot);
  });

  it('writes explicit key columns and marks the child column fk', () => {
    const doc = er([
      { id: 'users', columns: [pk()] },
      { id: 'orders', columns: [pk(), { name: 'cliente_id', type: 'uuid' }] },
    ]);
    const next = changed(run(doc, 'connect', { from: 'users', to: 'orders', fromColumns: ['id'], toColumns: ['cliente_id'] }));
    expect(edgeAt(next, 0)).toMatchObject({ fromColumns: ['id'], toColumns: ['cliente_id'] });
    expect(findNode(next, 'orders')?.columns).toEqual([pk(), { name: 'cliente_id', type: 'uuid', key: 'fk' }]);
  });

  it('refuses explicit columns elsewhere, refuses bad columns and leaves N:N or no-pk relations unbound', () => {
    const flow: JsonObject = { type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }], edges: [] };
    expect(run(flow, 'connect', { from: 'a', to: 'b', fromColumns: ['id'], toColumns: ['x'] }).refused).toMatch(/solo aplican a relaciones ER/);
    const bad = run(docs(), 'connect', { from: 'users', to: 'orders', fromColumns: ['id'], toColumns: ['no_existe'] });
    expect(bad.refused).toMatch(/inexistentes/);
    expect(bad.doc).toBeUndefined();
    const many = changed(run(docs(), 'connect', { from: 'users', to: 'orders', fromCard: 'many', toCard: 'zero-many' }));
    expect(edgeAt(many, 0)).not.toHaveProperty('fromColumns');
    const noPk = changed(
      run(
        er([{ id: 'users', columns: [{ name: 'nombre' }] }, { id: 'orders', columns: [pk()] }]),
        'connect',
        { from: 'users', to: 'orders' },
      ),
    );
    expect(edgeAt(noPk, 0)).not.toHaveProperty('fromColumns');
  });
});

describe('reverse_edge on ER', () => {
  it('swaps the ends, cardinalities and key arrays', () => {
    const next = changed(run(bound(), 'reverse_edge', { id: 'relations.0' }));
    expect(edgeAt(next, 0)).toEqual({
      from: 'orders',
      to: 'users',
      fromCard: 'zero-many',
      toCard: 'one',
      fromColumns: ['users_id'],
      toColumns: ['id'],
    });
  });
});

describe('reconnect_edge on ER', () => {
  it('rebinds a bound relation and clears the old child fk mark', () => {
    const next = changed(run(bound(), 'reconnect_edge', { id: 'relations.0', end: 'to', node: 'invoices' }));
    expect(edgeAt(next, 0)).toMatchObject({ from: 'users', to: 'invoices', fromColumns: ['id'], toColumns: ['users_id'] });
    expect(findNode(next, 'invoices')?.columns).toEqual([pk(), { name: 'users_id', type: 'uuid', key: 'fk' }]);
    expect(findNode(next, 'orders')?.columns).toEqual([pk(), { name: 'users_id', type: 'uuid' }]);
  });

  it('refuses with needs-column when the new ends cannot reuse a free column', () => {
    const doc = er(
      [
        { id: 'users', columns: [pk()] },
        { id: 'orders', columns: [pk(), { name: 'users_id', type: 'uuid', key: 'fk' }] },
        { id: 'invoices', columns: [pk(), { name: 'billing_id', type: 'uuid', key: 'fk' }] },
      ],
      [
        { from: 'users', to: 'orders', fromCard: 'one', toCard: 'zero-many', fromColumns: ['id'], toColumns: ['users_id'] },
        { from: 'users', to: 'invoices', fromCard: 'one', toCard: 'zero-many', fromColumns: ['id'], toColumns: ['billing_id'] },
      ],
    );
    const result = run(doc, 'reconnect_edge', { id: 'relations.0', end: 'to', node: 'invoices' });
    expect(result.refused).toBe(KEY_REFUSAL_TEXT['needs-column']);
    expect(result.doc).toBeUndefined();
  });

  it('refuses duplicate ends with the same key and allows them with a different key', () => {
    const duplicate = er(
      [
        { id: 'users', columns: [pk()] },
        { id: 'orders', columns: [pk(), { name: 'users_id', type: 'uuid', key: 'fk' }] },
        { id: 'invoices', columns: [pk(), { name: 'users_id', type: 'uuid', key: 'fk' }] },
      ],
      [
        { from: 'users', to: 'orders', fromColumns: ['id'], toColumns: ['users_id'] },
        { from: 'users', to: 'invoices', fromColumns: ['id'], toColumns: ['users_id'] },
      ],
    );
    expect(run(duplicate, 'reconnect_edge', { id: 'relations.1', end: 'to', node: 'orders' }).refused).toBe(REFUSAL_TEXT.duplicate);
    const different = er(
      [
        { id: 'users', columns: [pk()] },
        {
          id: 'orders',
          columns: [pk(), { name: 'users_id', type: 'uuid', key: 'fk' }, { name: 'billing_id', type: 'uuid', key: 'fk' }],
        },
        { id: 'invoices', columns: [pk(), { name: 'billing_id', type: 'uuid', key: 'fk' }] },
      ],
      [
        { from: 'users', to: 'orders', fromColumns: ['id'], toColumns: ['users_id'] },
        { from: 'users', to: 'invoices', fromColumns: ['id'], toColumns: ['billing_id'] },
      ],
    );
    const next = changed(run(different, 'reconnect_edge', { id: 'relations.1', end: 'to', node: 'orders' }));
    expect(edgeAt(next, 1)).toMatchObject({ from: 'users', to: 'orders', fromColumns: ['id'], toColumns: ['billing_id'] });
  });

  it('leaves an unbound relation unbound', () => {
    const doc = er(
      [{ id: 'users', columns: [pk()] }, { id: 'orders', columns: [pk()] }, { id: 'invoices', columns: [pk()] }],
      [{ from: 'users', to: 'orders' }],
    );
    const next = changed(run(doc, 'reconnect_edge', { id: 'relations.0', end: 'to', node: 'invoices' }));
    expect(edgeAt(next, 0)).toEqual({ from: 'users', to: 'invoices' });
  });
});

describe('set_fields on ER', () => {
  it('rebinds a bound relation when the cardinality flip changes the key role', () => {
    const next = changed(
      run(bound(), 'set_fields', { ids: ['relations.0'], fields: { fromCard: 'zero-many', toCard: 'one' } }),
    );
    expect(edgeAt(next, 0)).toMatchObject({
      from: 'users',
      to: 'orders',
      fromCard: 'zero-many',
      toCard: 'one',
      fromColumns: ['orders_id'],
      toColumns: ['id'],
    });
    expect(findNode(next, 'users')?.columns).toEqual([pk(), { name: 'orders_id', type: 'uuid', key: 'fk' }]);
    expect(findNode(next, 'orders')?.columns).toEqual([pk(), { name: 'users_id', type: 'uuid' }]);
  });

  it('leaves a bound relation unbound when the flip makes it N:N', () => {
    const next = changed(run(bound(), 'set_fields', { ids: ['relations.0'], fields: { fromCard: 'many', toCard: 'many' } }));
    const relation = edgeAt(next, 0);
    expect(relation).toMatchObject({ from: 'users', to: 'orders', fromCard: 'many', toCard: 'many' });
    expect(relation).not.toHaveProperty('fromColumns');
    expect(findNode(next, 'orders')?.columns).toEqual([pk(), { name: 'users_id', type: 'uuid' }]);
  });

  it('renames the key columns when the entity columns change at the same positions', () => {
    const next = changed(
      run(bound(), 'set_fields', {
        ids: ['orders'],
        fields: { columns: [pk(), { name: 'cliente_id', type: 'uuid' }] },
      }),
    );
    expect(edgeAt(next, 0)).toMatchObject({ fromColumns: ['id'], toColumns: ['cliente_id'] });
    expect(findNode(next, 'orders')?.columns).toEqual([pk(), { name: 'cliente_id', type: 'uuid', key: 'fk' }]);
  });

  it('redirects fromColumns and toColumns to relation_key', () => {
    expect(run(bound(), 'set_fields', { ids: ['relations.0'], fields: { fromColumns: ['id'] } })).toMatchObject({ refused: expect.stringMatching(/cambia la clave/), instead: ['relation_key'] });
    expect(run(bound(), 'set_fields', { ids: ['relations.0'], fields: { toColumns: ['users_id'] } }).instead).toEqual(['relation_key']);
  });
});

describe('deleting ER elements', () => {
  it('clears the fk mark when the relation is deleted', () => {
    const next = changed(run(bound(), 'delete', { ids: ['relations.0'] }));
    expect(next.relations).toEqual([]);
    expect(findNode(next, 'orders')?.columns).toEqual([pk(), { name: 'users_id', type: 'uuid' }]);
  });

  it('clears the fk mark when the parent entity is deleted', () => {
    const next = changed(run(bound(), 'delete', { ids: ['users'] }));
    expect(findNode(next, 'users')).toBeUndefined();
    expect(next.relations).toEqual([]);
    expect(findNode(next, 'orders')?.columns).toEqual([pk(), { name: 'users_id', type: 'uuid' }]);
  });
});

describe('relation_key', () => {
  it('auto binds an unbound relation and marks its child column', () => {
    const doc = er(
      [{ id: 'users', columns: [pk()] }, { id: 'orders', columns: [pk(), { name: 'user_id', type: 'uuid' }] }],
      [{ from: 'users', to: 'orders' }],
    );
    const next = changed(run(doc, 'relation_key', { id: 'relations.0', action: 'auto' }));
    expect(edgeAt(next, 0)).toMatchObject({ fromColumns: ['id'], toColumns: ['user_id'] });
    expect(findNode(next, 'orders')?.columns).toEqual([pk(), { name: 'user_id', type: 'uuid', key: 'fk' }]);
  });

  it('auto refuses with the Spanish refusal texts', () => {
    const nxn = er(
      [{ id: 'users', columns: [pk()] }, { id: 'orders', columns: [pk()] }],
      [{ from: 'users', to: 'orders', fromCard: 'many', toCard: 'zero-many' }],
    );
    expect(run(nxn, 'relation_key', { id: 'relations.0', action: 'auto' }).refused).toBe(KEY_REFUSAL_TEXT['many-to-many']);
    const noPk = er(
      [{ id: 'users', columns: [{ name: 'nombre' }] }, { id: 'orders', columns: [pk()] }],
      [{ from: 'users', to: 'orders' }],
    );
    expect(run(noPk, 'relation_key', { id: 'relations.0', action: 'auto' }).refused).toBe(KEY_REFUSAL_TEXT['no-primary-key']);
  });

  it('sets explicit columns and refuses incomplete or invalid keys', () => {
    const doc = er(
      [{ id: 'users', columns: [pk()] }, { id: 'orders', columns: [pk(), { name: 'cliente_id', type: 'uuid' }] }],
      [{ from: 'users', to: 'orders' }],
    );
    expect(run(doc, 'relation_key', { id: 'relations.0', action: 'set', fromColumns: ['id'] }).refused).toMatch(/necesita fromColumns y toColumns/);
    expect(run(doc, 'relation_key', { id: 'relations.0', action: 'set', fromColumns: ['id'], toColumns: ['nope'] }).refused).toMatch(/inexistentes/);
    const next = changed(run(doc, 'relation_key', { id: 'relations.0', action: 'set', fromColumns: ['id'], toColumns: ['cliente_id'] }));
    expect(edgeAt(next, 0)).toMatchObject({ fromColumns: ['id'], toColumns: ['cliente_id'] });
    expect(findNode(next, 'orders')?.columns).toEqual([pk(), { name: 'cliente_id', type: 'uuid', key: 'fk' }]);
  });

  it('clear removes the key and the fk mark', () => {
    const next = changed(run(bound(), 'relation_key', { id: 'relations.0', action: 'clear' }));
    expect(edgeAt(next, 0)).toEqual({ from: 'users', to: 'orders', fromCard: 'one', toCard: 'zero-many' });
    expect(findNode(next, 'orders')?.columns).toEqual([pk(), { name: 'users_id', type: 'uuid' }]);
    const unbound = run(next, 'relation_key', { id: 'relations.0', action: 'clear' });
    expect(unbound.doc).toBeUndefined();
    expect(unbound.summary).toMatch(/^Sin cambios: /);
  });
});

describe('raw edits on ER', () => {
  it('drops a bound key when a raw edit makes its arrays malformed', () => {
    const result = run(bound(), 'raw_set', { id: 'relations.0', fields: { toColumns: null } });
    const next = changed(result);
    expect(edgeAt(next, 0)).toEqual({ from: 'users', to: 'orders', fromCard: 'one', toCard: 'zero-many' });
    expect(edgeAt(next, 0)).not.toHaveProperty('fromColumns');
    expect(edgeAt(next, 0)).not.toHaveProperty('toColumns');
  });

  it('drops a bound key when a raw edit removes one of its columns', () => {
    const result = run(bound(), 'raw_set', { id: 'orders', fields: { columns: [pk()] } });
    const next = changed(result);
    const relation = edgeAt(next, 0);
    expect(relation).toMatchObject({ from: 'users', to: 'orders' });
    expect(relation).not.toHaveProperty('fromColumns');
    expect(relation).not.toHaveProperty('toColumns');
  });

  it('keeps other diagram types on the plain duplicate rule', () => {
    const flow: JsonObject = { type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b' }] };
    expect(run(flow, 'connect', { from: 'a', to: 'b' }).refused).toBe(REFUSAL_TEXT.duplicate);
  });
});
