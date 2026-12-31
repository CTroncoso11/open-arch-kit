import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { erDiagram, erDiagramOfFiles, readSchemaFiles, type ErDiagram } from './er.js';
import { readRepo } from './walk.js';
import type { ErInput } from '../convert/shared.js';

const extractEr = async (dir: string, opts?: Parameters<typeof erDiagramOfFiles>[1]): Promise<ErDiagram | undefined> =>
  erDiagramOfFiles([...(await readRepo(dir)).files, ...(await readSchemaFiles(dir))], opts);
const here = (rel: string): string => fileURLToPath(new URL(rel, import.meta.url));
/** Outside src/ so neither tsc nor discovering this repository reads them as code. */
const FIXTURES = here('../../test/fixtures/er');

async function found(pending: Promise<ErDiagram | undefined>): Promise<ErDiagram> {
  const d = await pending;
  if (!d) throw new Error('sin modelo de datos');
  expect((await renderDiagram(parseDiagram(d.spec))).svg).toContain('<svg');
  return d;
}
/** The milliseconds of a reading that has nothing slow in it. */
async function timeOf(read: () => Promise<unknown>): Promise<number> {
  const start = performance.now();
  await read();
  return performance.now() - start;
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

describe('data models that lost tables, columns or lines', () => {
  const sql = async (content: string): Promise<ErInput> => (await found(erDiagramOfFiles([{ path: 'db/schema.sql', content }]))).spec;
  const files = (list: Record<string, string>) => found(erDiagramOfFiles(Object.entries(list).map(([path, content]) => ({ path, content }))));

  it('reads a script of SQL Server: GO, bracketed types, ordered keys and WITH CHECK', async () => {
    const spec = await sql(`CREATE TABLE [dbo].[person](
  [id] [int] IDENTITY(1,1) NOT NULL,
  [first name] [nvarchar](50) NULL,
 CONSTRAINT [PK person] PRIMARY KEY CLUSTERED ([id] ASC)
) ON [PRIMARY]
GO
CREATE TABLE [dbo].[order](
  [id] [int] NOT NULL,
  [person_id] [int] NOT NULL,
  [total] [decimal](10, 2) NOT NULL DEFAULT((0)),
 CONSTRAINT [PK order] PRIMARY KEY CLUSTERED ([id] DESC)
)\r
GO\r
ALTER TABLE [dbo].[order]  WITH CHECK ADD  CONSTRAINT [FK order person] FOREIGN KEY([person_id])
REFERENCES [dbo].[person] ([id])
GO
`);
    expect(entity(spec, 'person')?.columns).toEqual([{ name: 'id', type: 'int', key: 'pk' }, { name: 'first name', type: 'nvarchar(50)', nullable: true }]);
    expect(entity(spec, 'order')?.columns).toEqual([{ name: 'id', type: 'int', key: 'pk' }, { name: 'person_id', type: 'int', key: 'fk' }, { name: 'total', type: 'decimal(10, 2)' }]);
    expect(rels(spec)).toEqual(['person one-zero-many order']);
  });

  it('keeps tables with the same name in two schemas, each with its own keys', async () => {
    const spec = await sql(`CREATE TABLE users (id int PRIMARY KEY);
CREATE TABLE auth.users (uid uuid PRIMARY KEY);
CREATE TABLE a (user_id int NOT NULL REFERENCES public.users);
CREATE TABLE b (user_id uuid NOT NULL REFERENCES auth.users (uid));`);
    expect(spec.entities.map((e) => e.id)).toEqual(['a', 'auth.users', 'b', 'users']);
    expect(rels(spec)).toEqual(['auth.users one-zero-many b', 'users one-zero-many a']);
  });

  it('reads names with an apostrophe, a comma or a space', async () => {
    const spec = await sql(`CREATE TABLE "owner's" (id int PRIMARY KEY, "a, b" text);
CREATE TABLE pet (id int PRIMARY KEY, owner int, CONSTRAINT "the owner" FOREIGN KEY (owner) REFERENCES "owner's" (id));`);
    expect(spec.entities.map((e) => [e.label ?? e.id, e.columns?.map((c) => c.name)])).toEqual([["owner's", ['id', 'a, b']], ['pet', ['id', 'owner']]]);
    expect(rels(spec)).toEqual(["owner_s zero-one-zero-many pet"]);
  });

  it('is one-to-one through a unique index, until it is dropped', async () => {
    const tables = 'CREATE TABLE p (id int PRIMARY KEY); CREATE TABLE c (p_id int NOT NULL REFERENCES p, on_sale int);';
    expect(rels(await sql(`${tables} CREATE UNIQUE INDEX ON c (p_id);`))).toEqual(['p one-zero-one c']);
    expect(rels(await sql(`${tables} CREATE UNIQUE INDEX IF NOT EXISTS ux ON public.c USING btree (p_id) WHERE p_id IS NOT NULL;`))).toEqual(['p one-zero-one c']);
    expect(rels(await sql(`${tables} CREATE UNIQUE INDEX ux ON c (p_id) WHERE on_sale = 1;`))).toEqual(['p one-zero-many c']);
    expect(rels(await sql(`${tables} CREATE UNIQUE INDEX ux ON c (p_id); DROP INDEX ux;`))).toEqual(['p one-zero-many c']);
  });

  const DJANGO = 'from django.db import models\n';
  it('tells apart the models of two Django apps, and finds the user model of the settings', async () => {
    const { spec } = await files({
      'shop/models.py': `${DJANGO}class User(models.Model):\n    name = models.CharField(help_text="a, (b", max_length=9)\nclass Cart(models.Model):\n    user = models.ForeignKey(User, on_delete=models.CASCADE)\n`,
      'staff/models.py': `${DJANGO}class User(models.Model):\n    code = models.CharField()\nclass Shift(models.Model):\n    who = models.ForeignKey('shop.User', on_delete=models.CASCADE)\n    boss = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)\n`,
      'site/settings.py': "AUTH_USER_MODEL = 'staff.User'\n",
    });
    expect(spec.entities.map((e) => e.id)).toEqual(['Cart', 'Shift', 'shop.User', 'staff.User']);
    expect(rels(spec)).toEqual(['shop.User one-zero-many Cart', 'shop.User one-zero-many Shift', 'staff.User one-zero-many Shift']);
  });

  it('keeps the column of a key whose table is not in the code', async () => {
    const django = await files({ 'shop/models.py': `${DJANGO}class Cart(models.Model):\n    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.CASCADE)\n` });
    expect(entity(django.spec, 'Cart')?.columns).toContainEqual({ name: 'user_id', type: 'ForeignKey', nullable: true });
    const typeorm = await files({ 'src/cart.entity.ts': "import { Entity, PrimaryColumn, ManyToOne, JoinColumn } from 'typeorm';\nimport { User } from '@acme/users';\n@Entity() export class Cart { @PrimaryColumn() id: number; @ManyToOne(() => User, { nullable: false }) @JoinColumn({ name: 'user_id' }) user: User; }\n" });
    expect(entity(typeorm.spec, 'Cart')?.columns).toContainEqual({ name: 'user_id', type: 'User' });
  });

  it('follows the import of a TypeORM entity when two have the same name', async () => {
    const user = (column: string) => `import { Entity, PrimaryColumn } from 'typeorm';\n@Entity() export class User { @PrimaryColumn() ${column}: number; }\n`;
    const { spec } = await files({
      'src/auth/user.entity.ts': user('a'),
      'src/billing/user.entity.ts': user('b'),
      'src/billing/bill.entity.ts': "import { Entity, PrimaryColumn, ManyToOne } from 'typeorm';\nimport { User } from '../auth/user.entity.js';\n@Entity() export class Bill { @PrimaryColumn() id: number; @ManyToOne(() => User) user: User; }\n",
    });
    expect(spec.entities.map((e) => e.id)).toEqual(['Bill', 'auth.User', 'billing.User']);
    expect(rels(spec)).toEqual(['auth.User zero-one-zero-many Bill']);
  });

  it('draws a Prisma tree once, and a many-to-many of a model with itself', async () => {
    const { spec } = await files({
      'schema.prisma': `model Category {
  id       Int        @id
  parentId Int?
  parent   Category?  @relation("Tree", fields: [parentId], references: [id])
  children Category[] @relation("Tree")
}
model Person {
  id        Int      @id
  follows   Person[] @relation("Follow")
  followers Person[] @relation("Follow")
}
`,
    });
    expect(rels(spec)).toEqual(['Category zero-one-zero-many Category', 'Person zero-many-zero-many Person']);
  });

  it('says which models it could not tell apart', async () => {
    const model = (field: string) => `model User {\n  id Int @id\n  ${field} Int\n}\n`;
    const { warnings } = await files({ 'a/schema.prisma': model('x'), 'b/schema.prisma': model('y') });
    expect(warnings).toEqual([expect.stringContaining('User')]);
  });

  it('reads the names of an import in any of its forms', async () => {
    const typeorm = "import { Entity, PrimaryColumn, ManyToOne } from 'typeorm';\n";
    const user = (column: string) => `${typeorm}@Entity() export class User { @PrimaryColumn() ${column}: number; }\n`;
    const bill = (clause: string) => `${typeorm}import 'reflect-metadata';\n${clause}\n@Entity() export class Bill { @PrimaryColumn() id: number; @ManyToOne(() => User) user: User; }\n`;
    for (const clause of ["import { User } from '../auth/user';", "import type { Role, User } from '../auth/user.js'", "import User from '../auth/user';", "import{type User}from'../auth/user';", "import User, {\n  Role, // the user's role\n} from \"../auth/user.ts\";"]) {
      const { spec } = await files({ 'src/auth/user.ts': user('a'), 'src/billing/user.ts': user('b'), 'src/billing/bill.ts': bill(clause) });
      expect(rels(spec)).toEqual(['auth.User zero-one-zero-many Bill']);
    }
  });

  it('answers at once to an import that never ends', async () => {
    const bill = (text: string) => `import { Entity } from 'typeorm';\n${text};\n@Entity() export class Bill { id: number }\n`;
    for (const never of [`// import${' '.repeat(50_000)}x`, `// import${'\n'.repeat(50_000)}x`, `/*${'import {'.repeat(30_000)}*/`, `import { a${' '.repeat(50_000)}x } from './a';`]) {
      expect(await timeOf(() => files({ 'src/bill.ts': bill(never) }))).toBeLessThan(2000);
    }
  });

  it.each([
    ['ALTER TABLE orders DROP INDEX ux', 'CREATE UNIQUE INDEX ux ON orders(user_id)'],
    ['ALTER TABLE orders DROP KEY `ux`, ADD total int', 'CREATE UNIQUE INDEX ux ON orders(user_id)'],
    ['ALTER TABLE orders DROP INDEX ux', 'ALTER TABLE orders ADD UNIQUE KEY ux (user_id)'],
    ['ALTER TABLE orders DROP CONSTRAINT IF EXISTS ux CASCADE', 'ALTER TABLE orders ADD CONSTRAINT ux UNIQUE (user_id)'],
    ['ALTER TABLE orders DROP CONSTRAINT orders_user_id_key', 'ALTER TABLE orders ADD UNIQUE (user_id)'],
  ])('forgets a unique index after %s', async (drop, create) => {
    const tables = 'CREATE TABLE users (id int PRIMARY KEY);\nCREATE TABLE orders (id int PRIMARY KEY, user_id int NOT NULL REFERENCES users(id));\n';
    expect(rels(await sql(`${tables}${create};`))).toEqual(['users one-zero-one orders']);
    expect(rels(await sql(`${tables}${create};\n${drop};`))).toEqual(['users one-zero-many orders']);
  });

  it('answers at once to Django fields that never close', async () => {
    const text = `${DJANGO}class Cart(models.Model):\n    ok = models.CharField(null=True)\n${'    a = models.CharField("\n'.repeat(8000)}`;
    expect(await timeOf(() => files({ 'shop/models.py': text }))).toBeLessThan(2000);
  });

  it('looks for a table without a schema in the one of the table that holds the key, and says when it cannot tell', async () => {
    const tables = 'CREATE TABLE crm.users (id int PRIMARY KEY);\nCREATE TABLE hr.users (id int PRIMARY KEY);\n';
    const orders = 'CREATE TABLE shop.orders (id int PRIMARY KEY, user_id int NOT NULL REFERENCES users(id));';
    const found = await files({ 'a.sql': `${tables}CREATE TABLE shop.users (id int PRIMARY KEY);\n${orders}` });
    expect(rels(found.spec)).toEqual(['shop.users one-zero-many orders']);
    expect(found.warnings).toBeUndefined();
    const unclear = await files({ 'a.sql': `${tables}${orders}` });
    expect(rels(unclear.spec)).toEqual([]);
    expect(unclear.warnings).toEqual([expect.stringMatching(/shop\.orders → users/)]);
    expect((await files({ 'a.sql': `${tables}${orders.replace('users(id)', 'public.users(id)')}` })).warnings).toHaveLength(1);
  });

  it('reads the columns after an array whose text has a semicolon', async () => {
    for (const array of ["ARRAY[lower('a;b')]", "ARRAY [lower('a;b')]", "ARRAY[[lower('a;b')]]"]) {
      const spec = await sql(`CREATE TABLE t (id int primary key, a text[] DEFAULT ${array}, z int);\nCREATE TABLE u (id int);`);
      expect(spec.entities.map((e) => [e.id, e.columns?.map((c) => c.name)])).toEqual([['t', ['id', 'a', 'z']], ['u', ['id']]]);
    }
  });

  it.each([
    ['brackets that never close', '[a'.repeat(50_000)],
    ['a list of tables with brackets that never close', `DROP TABLE ${'[a'.repeat(50_000)}`],
    ['a type with brackets that never close', `CREATE TABLE t (id ${'[a'.repeat(50_000)})`],
    ['a dropped index', `DROP INDEX a${' '.repeat(50_000)}x`],
    ['a dropped index in quotes', `DROP INDEX "a${' '.repeat(50_000)}x" y`],
    ['a dropped table', `DROP TABLE a${' '.repeat(50_000)}x`],
    ['a dropped table among comments', `DROP TABLE a${'/**/ '.repeat(20_000)}x`],
    ['a unique column', `CREATE TABLE t (id int, unique(a${' '.repeat(50_000)}b))`],
    ['a unique column in quotes', `CREATE TABLE t (id int, unique("a${' '.repeat(50_000)}b"))`],
    ['a changed type', `CREATE TABLE t (id int); ALTER TABLE t ALTER COLUMN id TYPE a${' '.repeat(50_000)}b`],
    ['a word that repeats', `CREATE TABLE t (id int, foreign key ${'unique'.repeat(20_000)})`],
    ['comments that never close', '/*'.repeat(100_000)],
    ['quotes after a backslash', `CREATE TABLE t (id int, "${'\\"'.repeat(50_000)})`],
  ])('answers at once to %s', async (_name, text) => {
    expect(await timeOf(() => files({ 'a.sql': `CREATE TABLE ok (id int);\n${text}` }))).toBeLessThan(1000);
  });
});
