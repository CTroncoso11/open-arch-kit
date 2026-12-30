import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { erDiagram, erDiagramOfFiles, extractEr, type ErDiagram } from './er.js';
import type { ErInput } from '../convert/shared.js';

const here = (rel: string): string => fileURLToPath(new URL(rel, import.meta.url));
/** Outside src/ so neither tsc nor discovering this repository reads them as code. */
const FIXTURES = here('../../test/fixtures/er');

async function found(pending: Promise<ErDiagram | undefined>): Promise<ErDiagram> {
  const d = await pending;
  if (!d) throw new Error('sin modelo de datos');
  expect((await renderDiagram(parseDiagram(d.spec))).svg).toContain('<svg');
  return d;
}
const entity = (spec: ErInput, id: string) => spec.entities.find((e) => e.id === id);
const rels = (spec: ErInput): string[] =>
  (spec.relations ?? []).map((r) => `${r.from} ${r.fromCard}-${r.toCard} ${r.to}${r.identifying ? ' id' : ''}${r.label ? ` [${r.label}]` : ''}`);

describe('ER extractor', () => {
  it('reads a Prisma schema: keys, optional fields, one-to-one, implicit many-to-many and composite keys', async () => {
    const { source, spec } = await found(extractEr(`${FIXTURES}/prisma`, { name: 'blog' }));
    expect(source).toBe('prisma');
    expect(spec.title).toBe('blog · datos');
    expect(spec.lead).toContain('Prisma');
    expect(spec.lead).toMatch(/^Generado por Oak /);
    expect(spec.entities.map((e) => e.id)).toEqual(['Post', 'PostView', 'Profile', 'Tag', 'User']);
    expect(entity(spec, 'User')?.columns).toEqual([
      { name: 'id', type: 'Int', key: 'pk' },
      { name: 'email', type: 'String', key: 'uk' },
      { name: 'name', type: 'String', nullable: true },
      { name: 'role', type: 'Role' },
    ]);
    expect(entity(spec, 'Post')?.columns).toContainEqual({ name: 'editorId', type: 'Int', key: 'fk', nullable: true });
    expect(rels(spec)).toEqual([
      'Post one-zero-many PostView id',
      'Post zero-many-zero-many Tag',
      'User one-zero-many Post [author]',
      'User zero-one-zero-many Post [editor]',
      'User one-zero-one Profile',
    ]);
  });

  it('reads TypeORM entities with inherited columns, join columns and string targets', async () => {
    const { source, spec } = await found(extractEr(`${FIXTURES}/typeorm`));
    expect(source).toBe('typeorm');
    expect(spec.entities.map((e) => e.id)).toEqual(['Order', 'Product', 'Profile', 'User']);
    expect(entity(spec, 'User')?.columns).toEqual([
      { name: 'id', type: 'uuid', key: 'pk' },
      { name: 'createdAt', type: 'Date' },
      { name: 'email', type: 'string', key: 'uk' },
      { name: 'name', type: 'varchar', nullable: true },
    ]);
    expect(entity(spec, 'Profile')?.columns).toContainEqual({ name: 'user_id', type: 'User', key: 'fk' });
    expect(entity(spec, 'Order')?.columns).toContainEqual({ name: 'reviewer', type: 'User', key: 'fk', nullable: true });
    expect(rels(spec)).toEqual([
      'Order zero-many-zero-many Product',
      'User one-zero-many Order [customer]',
      'User zero-one-zero-many Order [reviewer]',
      'User one-zero-one Profile',
    ]);
  });

  it('reads MikroORM entities: Ref<> targets, optional properties, enums and owning one-to-one sides', async () => {
    const { source, spec } = await found(extractEr(`${FIXTURES}/mikro-orm`));
    expect(source).toBe('mikro-orm');
    expect(entity(spec, 'Book')?.columns).toEqual([
      { name: 'uuid', type: 'uuid', key: 'pk' },
      { name: 'title', type: 'string' },
      { name: 'status', type: 'BookStatus' },
      { name: 'author', type: 'Author', key: 'fk' },
      { name: 'publisher', type: 'Publisher', key: 'fk', nullable: true },
    ]);
    expect(entity(spec, 'Author')?.columns).toContainEqual({ name: 'name', type: 'string', nullable: true });
    expect(rels(spec)).toEqual([
      'Author one-zero-one Bio',
      'Author one-zero-many Book',
      'Book zero-many-zero-many Tag',
      'Publisher zero-one-zero-many Book',
    ]);
  });

  it('reads sequelize-typescript models: @ForeignKey columns, @AllowNull and @HasOne', async () => {
    const { source, spec } = await found(extractEr(`${FIXTURES}/sequelize`));
    expect(source).toBe('sequelize');
    expect(entity(spec, 'Team')?.columns).toEqual([
      { name: 'id', type: 'number', key: 'pk' },
      { name: 'name', type: 'STRING', key: 'uk' },
    ]);
    expect(rels(spec)).toEqual(['Team one-zero-many Player', 'Team zero-one-zero-one Stadium']);
  });

  it('reads Django models with abstract parents, implicit ids and string targets', async () => {
    const { source, spec } = await found(extractEr(`${FIXTURES}/django`));
    expect(source).toBe('django');
    expect(spec.entities.map((e) => e.id)).toEqual(['Author', 'Book', 'Tag']);
    expect(entity(spec, 'Book')?.columns).toEqual([
      { name: 'id', type: 'AutoField', key: 'pk' },
      { name: 'created', type: 'DateTimeField' },
      { name: 'title', type: 'CharField' },
      { name: 'author_id', type: 'Author', key: 'fk' },
      { name: 'editor_id', type: 'Author', key: 'fk', nullable: true },
    ]);
    expect(entity(spec, 'Tag')?.columns).toEqual([{ name: 'code', type: 'SlugField', key: 'pk' }]);
    expect(rels(spec)).toEqual([
      'Author one-zero-many Book [author]',
      'Author zero-one-zero-many Book [editor]',
      'Book zero-many-zero-many Tag',
    ]);
  });

  it('replays SQL migrations in order, skipping strings, function bodies, partitions and down scripts', async () => {
    const { source, spec } = await found(extractEr(`${FIXTURES}/sql`));
    expect(source).toBe('sql');
    expect(spec.entities.map((e) => e.id)).toEqual(['country', 'customer', 'orders', 'store']);
    expect(entity(spec, 'store')?.columns).toEqual([
      { name: 'country_code', type: 'text', key: 'pk' },
      { name: 'store_id', type: 'text', key: 'pk' },
      { name: 'name', type: 'text', nullable: true },
    ]);
    expect(entity(spec, 'orders')?.columns).toEqual([
      { name: 'id', type: 'bigint', key: 'pk' },
      { name: 'customer_id', type: 'bigint', key: 'fk', nullable: true },
      { name: 'amount', type: 'numeric(14, 2)' },
      { name: 'status', type: 'text' },
    ]);
    expect(entity(spec, 'customer')?.columns).toContainEqual({ name: 'note', type: 'text' });
    expect(rels(spec)).toEqual(['country one-zero-many store id', 'customer zero-one-zero-many orders']);
  });

  it('follows a renamed referenced table', async () => {
    const d = await found(
      erDiagramOfFiles([
        { path: 'm/1.sql', content: 'CREATE TABLE team (id int PRIMARY KEY); CREATE TABLE player (id int PRIMARY KEY, team_id int NOT NULL REFERENCES team (id));' },
        { path: 'm/2.sql', content: 'ALTER TABLE team RENAME TO club;' },
      ]),
    );
    expect(rels(d.spec)).toEqual(['club one-zero-many player']);
  });

  it('prefers the ORM schema over the SQL it generates, and finds nothing without a data model', async () => {
    const both = await erDiagramOfFiles([
      { path: 'schema.prisma', content: 'model A {\n  id Int @id\n}\n' },
      { path: 'migrations/1.sql', content: 'CREATE TABLE b (id int PRIMARY KEY);' },
    ]);
    expect(both?.source).toBe('prisma');
    expect(await erDiagramOfFiles([{ path: 'a.ts', content: 'export class A {}' }])).toBeUndefined();
  });

  it('draws a self reference, one-to-one on the primary key, renames and caps long tables', async () => {
    const columns = Array.from({ length: 40 }, (_, i) => `c${i} int`).join(', ');
    const d = await found(
      erDiagramOfFiles([
        {
          path: 'db.sql',
          content: `CREATE TABLE emp (id int PRIMARY KEY, boss int REFERENCES emp (id));
            CREATE TABLE emp_extra (id int PRIMARY KEY REFERENCES emp (id), old_name text);
            ALTER TABLE emp_extra RENAME COLUMN old_name TO nick;
            ALTER TABLE emp_extra RENAME TO "emp info";
            CREATE TABLE wide (${columns});`,
        },
      ]),
    );
    expect(rels(d.spec)).toEqual(['emp zero-one-zero-many emp', 'emp one-zero-one emp_info id']);
    expect(entity(d.spec, 'emp_info')).toEqual({ id: 'emp_info', label: 'emp info', columns: [{ name: 'id', type: 'int', key: 'pk' }, { name: 'nick', type: 'text', nullable: true }] });
    expect(entity(d.spec, 'wide')?.columns).toHaveLength(30);
    expect(entity(d.spec, 'wide')?.columns?.at(-1)).toEqual({ name: '… y 11 más' });
  });

  it('keeps one bound relation per foreign key and labels several between the same pair', () => {
    const d = erDiagram({
      source: 'sql',
      entities: [
        { name: 'User', file: 'db.sql', columns: [{ name: 'id', type: 'int', pk: true }] },
        {
          name: 'Order',
          file: 'db.sql',
          columns: [
            { name: 'id', type: 'int', pk: true },
            { name: 'billing_id', type: 'int' },
            { name: 'shipping_id', type: 'int' },
          ],
        },
      ],
      relations: [
        {
          from: 'Order',
          to: 'User',
          kind: 'many-to-one',
          columns: ['billing_id'],
          refColumns: ['id'],
          optional: false,
          label: 'billing',
        },
        {
          from: 'Order',
          to: 'User',
          kind: 'many-to-one',
          columns: ['shipping_id'],
          refColumns: ['id'],
          optional: false,
        },
      ],
    });
    expect(parseDiagram(d.spec).type).toBe('er');
    expect(d.spec.relations).toEqual([
      {
        from: 'User',
        to: 'Order',
        fromCard: 'one',
        toCard: 'zero-many',
        fromColumns: ['id'],
        toColumns: ['billing_id'],
        label: 'billing',
      },
      {
        from: 'User',
        to: 'Order',
        fromCard: 'one',
        toCard: 'zero-many',
        fromColumns: ['id'],
        toColumns: ['shipping_id'],
        label: 'shipping_id',
      },
    ]);
  });

  it('binds a single foreign key to the parent primary key when referenced columns are omitted', () => {
    const d = erDiagram({
      source: 'sql',
      entities: [
        {
          name: 'padre',
          file: 'db.sql',
          columns: [
            { name: 'a', type: 'int', pk: true },
            { name: 'b', type: 'int', pk: true },
          ],
        },
        {
          name: 'hijo',
          file: 'db.sql',
          columns: [
            { name: 'id', type: 'int', pk: true },
            { name: 'pa', type: 'int' },
            { name: 'pb', type: 'int' },
          ],
        },
      ],
      relations: [
        { from: 'hijo', to: 'padre', kind: 'many-to-one', columns: ['pa', 'pb'], optional: true },
      ],
    });
    expect(parseDiagram(d.spec).type).toBe('er');
    expect(d.spec.relations).toEqual([
      {
        from: 'padre',
        to: 'hijo',
        fromCard: 'zero-one',
        toCard: 'zero-many',
        fromColumns: ['a', 'b'],
        toColumns: ['pa', 'pb'],
      },
    ]);
  });

  it('leaves relations unbound when referenced columns are unknown or cannot be named', () => {
    const d = erDiagram({
      source: 'sql',
      entities: [
        {
          name: 'padre',
          file: 'db.sql',
          columns: [
            { name: 'a', type: 'int', pk: true },
            { name: 'b', type: 'int', pk: true },
          ],
        },
        { name: 'otro', file: 'db.sql', columns: [{ name: 'id', type: 'int', pk: true }] },
        {
          name: 'hijo',
          file: 'db.sql',
          columns: [
            { name: 'id', type: 'int', pk: true },
            { name: 'x', type: 'int' },
            { name: 'y', type: 'int' },
          ],
        },
      ],
      relations: [
        {
          from: 'hijo',
          to: 'padre',
          kind: 'many-to-one',
          columns: ['x'],
          refColumns: ['no_existe'],
          optional: false,
        },
        { from: 'hijo', to: 'otro', kind: 'many-to-one', columns: ['x', 'y'], optional: false },
      ],
    });
    expect(parseDiagram(d.spec).type).toBe('er');
    expect(d.spec.relations).toEqual([
      { from: 'otro', to: 'hijo', fromCard: 'one', toCard: 'zero-many' },
      { from: 'padre', to: 'hijo', fromCard: 'one', toCard: 'zero-many' },
    ]);
  });

  it('truncates long tables without dropping primary keys or columns used by a key', () => {
    const filler = Array.from({ length: 38 }, (_, i) => ({ name: `c${i}`, type: 'int' }));
    const d = erDiagram({
      source: 'sql',
      entities: [
        {
          name: 'padre',
          file: 'db.sql',
          columns: [...filler, { name: 'id', type: 'int', pk: true }, { name: 'codigo', type: 'text', unique: true }],
        },
        {
          name: 'hijo',
          file: 'db.sql',
          columns: [...filler, { name: 'id', type: 'int', pk: true }, { name: 'padre_id', type: 'int' }],
        },
      ],
      relations: [
        {
          from: 'hijo',
          to: 'padre',
          kind: 'many-to-one',
          columns: ['padre_id'],
          refColumns: ['codigo'],
          optional: false,
        },
      ],
    });
    expect(parseDiagram(d.spec).type).toBe('er');
    const child = entity(d.spec, 'hijo');
    expect(child?.columns).toHaveLength(30);
    expect(child?.columns).toContainEqual({ name: 'id', type: 'int', key: 'pk' });
    expect(child?.columns).toContainEqual({ name: 'padre_id', type: 'int', key: 'fk' });
    expect(child?.columns?.at(-1)).toEqual({ name: '… y 11 más' });
    const parent = entity(d.spec, 'padre');
    expect(parent?.columns).toHaveLength(30);
    expect(parent?.columns).toContainEqual({ name: 'id', type: 'int', key: 'pk' });
    expect(parent?.columns).toContainEqual({ name: 'codigo', type: 'text', key: 'uk' });
    expect(parent?.columns?.at(-1)).toEqual({ name: '… y 11 más' });
  });

  it('uses _ for colliding entity ids made from table names', () => {
    const d = erDiagram({
      source: 'sql',
      entities: [
        { name: 'a b', file: 'db.sql', columns: [{ name: 'id', type: 'int', pk: true }] },
        { name: 'a_b', file: 'db.sql', columns: [{ name: 'id', type: 'int', pk: true }] },
      ],
      relations: [],
    });
    expect(d.spec.entities.map((e) => e.id)).toEqual(['a_b', 'a_b_2']);
  });
});
