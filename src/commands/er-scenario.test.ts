import { describe, expect, it } from 'vitest';
import { SQL_DIALECTS, type SqlDialect } from '../convert/to-sql/dialects.js';
import { toSql } from '../convert/to-sql/index.js';
import { catalogToModel, type Catalog } from '../discover/db/catalog.js';
import { erDiagram } from '../discover/er.js';
import { isObject, type JsonObject } from '../model/index.js';
import { ErSpecSchema } from 'oak-format/engine/specs/er.js';
import { runCommand, runCommands } from './run.js';
import type { CommandCtx, CommandResult } from './types.js';

const CTX: CommandCtx = {
  boxes: {},
  now: '2026-12-21T10:00:00.000Z',
  author: { name: 'Tester', agent: false },
};

function changed(result: CommandResult): JsonObject {
  if (result.refused !== undefined) throw new Error(result.refused);
  if (!result.doc) throw new Error(`sin cambios: ${result.summary}`);
  return result.doc;
}

function entityColumns(doc: JsonObject, id: string): JsonObject[] {
  const entities = Array.isArray(doc.entities) ? doc.entities : [];
  const entity = entities.find((item) => isObject(item) && item.id === id);
  if (!isObject(entity) || !Array.isArray(entity.columns)) return [];
  return entity.columns.filter(isObject);
}

const quote = (name: string, dialect: SqlDialect): string =>
  dialect === 'mysql' || dialect === 'mariadb' ? `\`${name}\`` : dialect === 'sqlserver' ? `[${name}]` : `"${name}"`;

describe('ER key scenario: commands only', () => {
  it('binds a typed fk column, exports one FK, and clears it when the relation is deleted', () => {
    const blank: JsonObject = { type: 'er', entities: [], relations: [] };
    const bound = changed(
      runCommands(
        blank,
        [
          { name: 'add_node', args: { label: 'Cliente' } },
          { name: 'add_node', args: { label: 'Cliente' } },
          { name: 'rename', args: { id: 'cliente_2', to: 'pedido' } },
          { name: 'set_fields', args: { ids: ['cliente'], fields: { columns: [{ name: 'id', type: 'uuid', key: 'pk' }] } } },
          { name: 'set_fields', args: { ids: ['pedido'], fields: { columns: [{ name: 'cliente_id', type: 'uuid', key: 'fk' }] } } },
          { name: 'connect', args: { from: 'cliente', to: 'pedido' } },
        ],
        CTX,
      ),
    );
    const exported = toSql(ErSpecSchema.parse(bound), 'postgres');
    expect(exported.losses).toEqual([]);
    expect(exported.text.match(/FOREIGN KEY/g)).toHaveLength(1);
    expect(exported.text).toContain(
      'CREATE TABLE "pedido" (\n  "cliente_id" UUID NOT NULL,\n  CONSTRAINT "fk_pedido_cliente" FOREIGN KEY ("cliente_id") REFERENCES "cliente" ("id")\n);',
    );
    expect(exported.text).not.toContain('"pedido_id"');
    expect(exported.text).not.toContain('"cliente_id_2"');

    const deleted = changed(runCommand(bound, { name: 'delete', args: { ids: ['relations.0'] } }, CTX));
    expect(entityColumns(deleted, 'pedido')).toEqual([{ name: 'cliente_id', type: 'uuid' }]);
    const after = toSql(ErSpecSchema.parse(deleted), 'postgres');
    expect(after.losses).toEqual([]);
    expect(after.text).not.toContain('FOREIGN KEY');
  });
});

describe('ER key scenario: database catalog', () => {
  const catalog: Catalog = {
    dialect: 'postgres',
    defaultSchema: 'public',
    tables: [
      {
        schema: 'public',
        name: 'addresses',
        columns: [{ name: 'id', type: 'int', nullable: false, pk: 1 }],
        uniques: [],
        foreignKeys: [],
      },
      {
        schema: 'public',
        name: 'orders',
        columns: [
          { name: 'id', type: 'int', nullable: false, pk: 1 },
          { name: 'billing_address_id', type: 'int', nullable: false },
          { name: 'shipping_address_id', type: 'int', nullable: false },
        ],
        uniques: [],
        foreignKeys: [
          { columns: ['billing_address_id'], refSchema: 'public', refTable: 'addresses', refColumns: ['id'] },
          { columns: ['shipping_address_id'], refSchema: 'public', refTable: 'addresses', refColumns: ['id'] },
        ],
      },
    ],
  };

  const spec = ErSpecSchema.parse(erDiagram(catalogToModel(catalog)).spec);

  it('keeps both foreign keys with their original columns in every dialect', () => {
    expect(spec.relations).toHaveLength(2);
    expect(spec.relations.map((relation) => relation.toColumns)).toEqual([['billing_address_id'], ['shipping_address_id']]);
    for (const dialect of SQL_DIALECTS) {
      const { text, losses } = toSql(spec, dialect);
      expect(losses).toEqual([]);
      expect(text.match(/FOREIGN KEY/g)).toHaveLength(2);
      expect(text).toContain(`FOREIGN KEY (${quote('billing_address_id', dialect)}) REFERENCES ${quote('addresses', dialect)} (${quote('id', dialect)})`);
      expect(text).toContain(`FOREIGN KEY (${quote('shipping_address_id', dialect)}) REFERENCES ${quote('addresses', dialect)} (${quote('id', dialect)})`);
      expect(text).not.toContain(quote('addresses_id', dialect));
    }
  });
});
