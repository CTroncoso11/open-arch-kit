import { describe, expect, it } from 'vitest';
import { exportMermaid } from '../../convert/to-mermaid/index.js';
import { toSql } from '../../convert/to-sql/index.js';
import { parseOak, toOak } from 'oak-format/engine/dsl/index.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { ErSpecSchema } from 'oak-format/engine/specs/er.js';
import { erDiagram } from '../er.js';
import { catalogToModel, type Catalog, type CatalogColumn, type CatalogForeignKey, type CatalogRoutine, type CatalogTable } from './catalog.js';

const column = (name: string, extra: Partial<CatalogColumn> = {}): CatalogColumn => ({ name, type: 'int', nullable: false, ...extra });
const table = (name: string, columns: CatalogColumn[], extra: Partial<CatalogTable> = {}): CatalogTable => ({
  schema: 'public',
  name,
  columns,
  uniques: [],
  foreignKeys: [],
  ...extra,
});
const fk = (columns: string[], refTable: string, extra: Partial<CatalogForeignKey> = {}): CatalogForeignKey => ({
  columns,
  refSchema: 'public',
  refTable,
  refColumns: columns.length === 1 ? ['id'] : columns,
  ...extra,
});
const keyed = (name: string): CatalogTable => table(name, [column('id', { pk: 1 })]);
const join = (name: string, a: string, b: string, extra: Partial<CatalogTable> = {}, keys: Partial<CatalogForeignKey> = {}): CatalogTable =>
  table(name, [column(`${a}_a`, { pk: 1 }), column(`${b}_b`, { pk: 2 })], {
    foreignKeys: [fk([`${a}_a`], a, keys), fk([`${b}_b`], b, keys)],
    ...extra,
  });
const catalogOf = (tables: CatalogTable[], extra: Partial<Catalog> = {}): Catalog => ({ dialect: 'postgres', defaultSchema: 'public', tables, ...extra });

const specOf = (catalog: Catalog) => ErSpecSchema.parse(erDiagram(catalogToModel(catalog)).spec);
const entity = (catalog: Catalog, id: string) => specOf(catalog).entities.find((e) => e.id === id);
const links = (catalog: Catalog): string[] =>
  specOf(catalog).relations.map((r) => `${r.from} ${r.fromCard}/${r.toCard} ${r.to}${r.label ? ` [${r.label}]` : ''}`);

const shop = (): Catalog =>
  catalogOf(
    [
      table(
        'customer',
        [
          column('id', { pk: 1, identity: true, default: "nextval('customer_id_seq')" }),
          column('email', { type: 'text' }),
          column('state', { type: 'mood', values: ['new', 'active'] }),
          column('joined', { type: 'timestamp', default: 'now()' }),
          column('search', { type: 'text', generated: { expression: 'lower(email)', stored: true } }),
        ],
        {
          indexes: [{ name: 'ix_email', unique: true, parts: [{ column: 'email' }, { column: 'state', desc: true }], where: "state = 'active'" }],
        },
      ),
      table('orders', [column('id', { pk: 1 }), column('customer_id')], {
        foreignKeys: [fk(['customer_id'], 'customer', { onDelete: 'cascade', onUpdate: 'set null' })],
      }),
    ],
    {
      views: [
        {
          schema: 'public',
          name: 'big_orders',
          materialized: true,
          columns: [column('id'), column('total', { type: 'numeric', nullable: true })],
          uses: [{ schema: 'public', name: 'orders', access: 'read' }],
        },
      ],
      routines: [
        {
          schema: 'public',
          name: 'close_order',
          kind: 'procedure',
          parameters: [
            { name: 'p_id', type: 'int', mode: 'in' },
            { type: 'text', mode: 'inout', optional: true },
          ],
          uses: [
            { schema: 'public', name: 'orders', access: 'write' },
            { schema: 'public', name: 'orders', access: 'read' },
            { schema: 'public', name: 'total_of', access: 'call' },
            { schema: 'public', name: 'gone', access: 'read' },
          ],
        },
        {
          schema: 'public',
          name: 'total_of',
          kind: 'function',
          parameters: [{ name: 'returns', type: 'int', mode: 'in' }],
          returns: 'numeric',
          uses: [],
        },
      ],
    },
  );

describe('catalogToModel with details', () => {
  it('writes defaults, identity, generated values, enum values and leading indexes as column notes', () => {
    expect(entity(shop(), 'customer')?.columns).toEqual([
      { name: 'id', type: 'int', key: 'pk', note: 'identity' },
      { name: 'email', type: 'text', note: "ix_email (email, state desc) unique where state = 'active'" },
      { name: 'state', type: 'mood', note: 'enum: new, active' },
      { name: 'joined', type: 'timestamp', note: 'default now()' },
      { name: 'search', type: 'text', note: 'generated stored as lower(email)' },
    ]);
  });

  it('cuts a long note at 60 characters on one line', () => {
    const catalog = catalogOf([table('t', [column('c', { default: `'${'x'.repeat(30)}'\n || '${'y'.repeat(40)}'` })])]);
    const note = entity(catalog, 't')?.columns[0]?.note;
    expect(note).toBe(`default '${'x'.repeat(30)}' || '${'y'.repeat(14)}…`);
    expect(note).toHaveLength(60);
  });

  it('adds views and routines with their rows', () => {
    expect(entity(shop(), 'big_orders')).toEqual({
      id: 'big_orders',
      kind: 'view',
      stereotype: 'materialized view',
      columns: [
        { name: 'id', type: 'int' },
        { name: 'total', type: 'numeric', nullable: true },
      ],
    });
    expect(entity(shop(), 'close_order')).toEqual({
      id: 'close_order',
      kind: 'routine',
      stereotype: 'procedure',
      columns: [
        { name: 'p_id', type: 'int' },
        { name: '$2', type: 'text', note: 'inout, optional' },
      ],
    });
    expect(entity(shop(), 'total_of')?.columns).toEqual([
      { name: 'returns', type: 'int' },
      { name: 'returns_2', type: 'numeric' },
    ]);
  });

  it('keeps the returned type of a routine with more than 30 parameters', () => {
    const parameters = Array.from({ length: 40 }, (_, i) => ({ name: `p${i}`, type: 'int', mode: 'in' as const }));
    const catalog = catalogOf([], { routines: [{ schema: 'public', name: 'f', kind: 'function', parameters, returns: 'text', uses: [] }] });
    const columns = entity(catalog, 'f')?.columns ?? [];
    expect(columns).toHaveLength(30);
    expect(columns.slice(-2)).toEqual([{ name: 'returns', type: 'text' }, { name: '… y 12 más' }]);
  });

  it('draws one line for each pair used, and foreign key actions in the label', () => {
    expect(links(shop())).toEqual([
      'big_orders none/none orders [lee]',
      'close_order none/none orders [lee, escribe]',
      'close_order none/none total_of [llama]',
      'customer one/zero-many orders [on delete cascade, on update set null]',
    ]);
  });

  it('gives overloaded routines and names shared with a table their own readable ids', () => {
    const routine = (name: string, types: string[]): CatalogRoutine => ({
      schema: 'public',
      name,
      kind: 'function',
      parameters: types.map((type) => ({ type, mode: 'in' })),
      uses: [],
    });
    const catalog = catalogOf([keyed('audit')], { routines: [routine('f', ['int']), routine('f', ['int', 'text']), routine('audit', [])] });
    expect(specOf(catalog).entities.map((e) => [e.id, e.label])).toEqual([
      ['audit', undefined],
      ['audit_2', 'audit()'],
      ['f_int', 'f(int)'],
      ['f_int_text', 'f(int, text)'],
    ]);
  });

  it('qualifies every name when a routine lives in another schema', () => {
    const catalog = catalogOf([keyed('a')], {
      routines: [{ schema: 'ops', name: 'p', kind: 'procedure', parameters: [], uses: [{ schema: 'public', name: 'a', access: 'write' }] }],
    });
    expect(links(catalog)).toEqual(['ops.p none/none public.a [escribe]']);
  });

  it('gives the same model with empty views and routines as without details', () => {
    const tables = [keyed('a'), keyed('b'), join('ab', 'a', 'b')];
    expect(catalogToModel(catalogOf(tables, { views: [], routines: [] }))).toEqual(catalogToModel(catalogOf(tables)));
  });
});

describe('join tables', () => {
  const ends = [keyed('a'), keyed('b')];
  const folds = (joined: CatalogTable, extra: Partial<Catalog> = {}): boolean =>
    !specOf(catalogOf([...ends, joined], extra)).entities.some((e) => e.id === joined.name);

  it('stays a table when folding would hide an index, a trigger, a unique set or a use', () => {
    expect(folds(join('ab', 'a', 'b'))).toBe(true);
    expect(folds(join('ab', 'a', 'b', { indexes: [{ name: 'ix', unique: false, parts: [{ column: 'b_b' }] }] }))).toBe(false);
    expect(folds(join('ab', 'a', 'b', { triggers: [{ name: 't', timing: 'after', events: ['insert'] }] }))).toBe(false);
    expect(folds(join('ab', 'a', 'b', { uniques: [{ columns: ['a_a'] }] }))).toBe(false);
    expect(folds(join('ab', 'a', 'b', { uniques: [{ columns: ['b_b', 'a_a'] }] }))).toBe(true);
    const view = { schema: 'public', name: 'v', columns: [], uses: [{ schema: 'public', name: 'ab', access: 'read' as const }] };
    expect(folds(join('ab', 'a', 'b'), { views: [view] })).toBe(false);
  });

  it('ignores the index an engine makes to back a foreign key', () => {
    const backed = join('ab', 'a', 'b', {
      indexes: [{ name: 'fk_b', unique: false, parts: [{ column: 'b_b' }] }],
      foreignKeys: [fk(['a_a'], 'a'), fk(['b_b'], 'b', { name: 'fk_b' })],
    });
    expect(folds(backed)).toBe(true);
  });

  it('keeps the actions of both keys in the label, and stays a table when they differ', () => {
    expect(links(catalogOf([...ends, join('ab', 'a', 'b', {}, { onDelete: 'cascade' })]))).toEqual(['a zero-many/zero-many b [on delete cascade]']);
    expect(folds(join('ab', 'a', 'b', { foreignKeys: [fk(['a_a'], 'a', { onDelete: 'cascade' }), fk(['b_b'], 'b')] }))).toBe(false);
  });

  it('stays a table when another table references it', () => {
    const child = table('note', [column('id', { pk: 1 }), column('a_a'), column('b_b')], { foreignKeys: [fk(['a_a', 'b_b'], 'ab')] });
    const catalog = catalogOf([...ends, join('ab', 'a', 'b'), child]);
    expect(specOf(catalog).entities.map((e) => e.id)).toEqual(['a', 'ab', 'b', 'note']);
    expect(catalogToModel(catalog, []).relations).toHaveLength(3);
  });

  it('draws one self many-to-many, and tells apart two between the same tables', () => {
    const follows = table('follows', [column('from_id', { pk: 1 }), column('to_id', { pk: 2 })], {
      foreignKeys: [fk(['from_id'], 'a'), fk(['to_id'], 'a')],
    });
    expect(links(catalogOf([keyed('a'), follows]))).toEqual(['a zero-many/zero-many a']);
    expect(links(catalogOf([keyed('a'), follows, { ...follows, name: 'blocks' }]))).toEqual([
      'a zero-many/zero-many a [follows]',
      'a zero-many/zero-many a [blocks]',
    ]);
  });
});

describe('catalog shapes that used to draw wrong', () => {
  it('draws a foreign key declared twice once, even with its columns in another order', () => {
    const parent = table('p', [column('x', { pk: 1 }), column('y', { pk: 2 })]);
    const child = table('c', [column('id', { pk: 1 }), column('a'), column('b')], {
      foreignKeys: [fk(['a', 'b'], 'p', { refColumns: ['x', 'y'] }), fk(['b', 'a'], 'p', { refColumns: ['y', 'x'], onDelete: 'cascade' })],
    });
    const spec = specOf(catalogOf([parent, child]));
    expect(spec.relations).toHaveLength(1);
    expect(spec.relations[0]).toMatchObject({ fromColumns: ['x', 'y'], toColumns: ['a', 'b'], label: 'on delete cascade' });
  });

  it('is one-to-one through a nullable unique column or a plain unique index, not through a partial one', () => {
    const child = (extra: Partial<CatalogTable>): Catalog =>
      catalogOf([keyed('p'), table('c', [column('id', { pk: 1 }), column('p_id', { nullable: true })], { foreignKeys: [fk(['p_id'], 'p')], ...extra })]);
    expect(links(child({ uniques: [{ columns: ['p_id'] }] }))).toEqual(['p zero-one/zero-one c']);
    expect(links(child({ indexes: [{ name: 'u', unique: true, parts: [{ column: 'p_id' }] }] }))).toEqual(['p zero-one/zero-one c']);
    expect(links(child({ indexes: [{ name: 'u', unique: true, parts: [{ column: 'p_id' }], where: 'p_id > 0' }] }))).toEqual(['p zero-one/zero-many c']);
  });

  it('follows references written in another case, except on PostgreSQL where case tells names apart', () => {
    const tables = [
      table('Users', [column('Id', { pk: 1 })]),
      table('c', [column('id', { pk: 1 }), column('u')], { foreignKeys: [fk(['u'], 'users', { refColumns: ['ID'] })] }),
    ];
    expect(specOf(catalogOf(tables, { dialect: 'sqlite' })).relations).toEqual([
      { from: 'Users', to: 'c', fromCard: 'one', toCard: 'zero-many', identifying: false, fromColumns: ['Id'], toColumns: ['u'] },
    ]);
    expect(specOf(catalogOf(tables)).relations).toEqual([]);
  });

  it('does not link a key to a namesake when the table it names was not loaded', () => {
    const local = { ...keyed('users'), schema: 'tenant' };
    const orders = table('orders', [column('id', { pk: 1 }), column('owner')], {
      schema: 'tenant',
      foreignKeys: [fk(['owner'], 'users', { refSchema: 'shared' })],
    });
    const warnings: string[] = [];
    expect(catalogToModel(catalogOf([local, orders]), warnings).relations).toEqual([]);
    expect(warnings).toEqual([expect.stringContaining('shared.users')]);
  });

  it('does not lose a table whose qualified name equals another one', () => {
    const catalog = catalogOf([
      { ...keyed('c'), schema: 'a.b' },
      { ...keyed('b.c'), schema: 'a' },
    ]);
    expect(specOf(catalog).entities.map((e) => e.id)).toEqual(['a.b.c', 'a.b.c_2']);
  });

  it('keeps keys and unique columns at the end of a long table', () => {
    const filler = Array.from({ length: 35 }, (_, i) => column(`c${i}`));
    const wide = table('w', [...filler, column('code'), column('id', { pk: 1 })], { uniques: [{ columns: ['code'] }] });
    const columns = entity(catalogOf([wide]), 'w')?.columns ?? [];
    expect(columns).toHaveLength(30);
    expect(columns.slice(-3).map((c) => c.name)).toEqual(['code', 'id', '… y 8 más']);
  });

  it('handles 500 tables with details in under a second', () => {
    const tables = Array.from({ length: 500 }, (_, i) =>
      table(`t${i}`, [column('id', { pk: 1 }), column('prev'), column('name', { default: "''" })], {
        foreignKeys: i > 0 ? [fk(['prev'], `t${i - 1}`)] : [],
      }),
    );
    const views = tables.map((t) => ({ schema: 'public', name: `v_${t.name}`, columns: [column('id')], uses: [{ schema: 'public', name: t.name, access: 'read' as const }] }));
    const started = performance.now();
    const spec = erDiagram(catalogToModel(catalogOf(tables, { views }))).spec;
    expect(performance.now() - started).toBeLessThan(1000);
    expect(spec.entities).toHaveLength(1000);
    expect(spec.relations).toHaveLength(999);
  });
});

describe('views and routines in other formats', () => {
  it('leaves them out of SQL and Mermaid and says it once', () => {
    const spec = specOf(shop());
    for (const out of [toSql(spec, 'postgres'), exportMermaid(spec)]) {
      expect(out.text).not.toMatch(/big_orders|close_order|total_of/);
      expect(out.text).toContain('customer');
      expect(out.losses.filter((loss) => loss.includes('big_orders'))).toEqual([
        'Las vistas y rutinas no son tablas y quedaron fuera: big_orders, close_order, total_of.',
      ]);
    }
  });

  it('keeps kind and word through .oak and JSON, and draws them as dashed cards', async () => {
    const spec = specOf(shop());
    expect(ErSpecSchema.parse(parseOak(toOak(spec)).data).entities).toEqual(spec.entities);
    expect(ErSpecSchema.parse(JSON.parse(JSON.stringify(spec)))).toEqual(spec);
    const es = (await renderDiagram(parseDiagram(spec))).svg;
    expect(es.match(/stroke-dasharray="6 4"/g)).toHaveLength(3);
    expect(es).toContain('«vista materializada»');
    expect(es).toContain('«procedimiento»');
    const en = (await renderDiagram(parseDiagram({ ...spec, lang: 'en' }))).svg;
    expect(en).toContain('«materialized view»');
    expect(en).toContain('«function»');
  });
});
