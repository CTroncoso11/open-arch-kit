import { describe, expect, it } from 'vitest';
import type { SqlDialect } from '../../convert/to-sql/dialects.js';
import { speakIn } from '../../i18n/request-lang.js';
import { catalogToModel, type Catalog } from './catalog.js';
import { loadCatalog, type CatalogFilter, type QueryRow } from './queries.js';

type Answers = readonly (readonly [RegExp, readonly QueryRow[]])[];

/** Answers each query with the rows of the first pattern that it fits, and keeps what was asked. */
async function read(dialect: SqlDialect, answers: Answers, filter: CatalogFilter = {}, details = false): Promise<{ catalog: Catalog; asked: string[] }> {
  const asked: string[] = [];
  const catalog = await speakIn('en', () =>
    loadCatalog(
      dialect,
      async (sql) => {
        asked.push(sql);
        return answers.find(([pattern]) => pattern.test(sql))?.[1] ?? [];
      },
      filter,
      { details },
    ),
  );
  return { catalog, asked };
}

const row = (schema: string, table: string, column: string, extra: QueryRow = {}): QueryRow => ({
  schema_name: schema,
  table_name: table,
  column_name: column,
  column_type: 'integer',
  type_name: 'int',
  is_nullable: 'YES',
  ...extra,
});

describe('the schema that is read', () => {
  const postgres = (current: string | null, ...schemas: string[]): Answers => [
    [/current_schema/, [{ db: current }]],
    [/WITH RECURSIVE domains/, schemas.map((schema) => row(schema, 'person', 'id'))],
  ];

  it('is the one of the session', async () => {
    const { catalog } = await read('postgres', postgres('hr', 'hr', 'public'));
    expect(catalog.defaultSchema).toBe('hr');
    expect(catalog.tables.map((table) => table.schema)).toEqual(['hr']);
    expect(catalog.warnings).toEqual([]);
  });

  it('is public when the session has none, or one without tables', async () => {
    for (const current of [null, 'mine']) expect((await read('postgres', postgres(current, 'hr', 'public'))).catalog.tables.map((table) => table.schema)).toEqual(['public']);
  });

  it('says which schemas have tables when nothing was found', async () => {
    const { catalog } = await read('postgres', postgres('public', 'hr', 'Sales'), { schemas: ['sales'] });
    expect(catalog.tables).toEqual([]);
    expect(catalog.warnings).toEqual(['No table fits what was asked for. These schemas have tables: Sales, hr. Ask for one of them by its name.']);
    expect((await read('postgres', postgres('public'))).catalog.warnings).toEqual([]);
  });

  it('is the only one that MySQL is asked about, written as the server writes it', async () => {
    const answers: Answers = [
      [/DATABASE\(\)/, [{ db: 'shop' }]],
      [/SCHEMATA/, [{ schema_name: 'Shop', has_tables: 1 }, { schema_name: "it's", has_tables: 1 }]],
      [/information_schema\.COLUMNS c\s+JOIN/, [row('Shop', 'person', 'id')]],
    ];
    const { catalog, asked } = await read('mysql', answers, {}, true);
    expect(catalog.tables).toHaveLength(1);
    const wide = asked.filter((sql) => sql.includes('information_schema') && !sql.includes("IN ('Shop')"));
    expect(wide).toEqual([expect.stringContaining('SCHEMATA')]);
    expect((await read('mysql', answers, { schemas: ["it's"] })).asked.at(-1)).toContain("IN ('it''s')");
    expect((await read('mysql', answers, { schemas: ['nope'] })).catalog.warnings).toEqual([expect.stringContaining("have tables: Shop, it's.")]);
  });
});

describe('a foreign key to a table that the user may not see', () => {
  const answers: Answers = [
    [/SCHEMA_NAME\(\) AS db/, [{ db: 'dbo' }]],
    [/fk\.name AS constraint_name,\s+c\.name/, [row('dbo', 'pub', 'priv_id', { constraint_name: 'fk_priv', ref_schema: null, ref_table: null, ref_column: null })]],
    [/ty\.name[\s\S]+FROM sys\.tables t/, [row('dbo', 'pub', 'priv_id')]],
  ];

  it.each([false, true])('is told once, with details: %s', async (details) => {
    const { catalog, asked } = await read('sqlserver', answers, {}, details);
    expect(catalog.tables[0]?.foreignKeys).toEqual([]);
    expect(catalog.warnings).toEqual(['The foreign key fk_priv of dbo.pub is not drawn: this user may not see the table it points to.']);
    expect(asked.find((sql) => sql.includes('sys.foreign_key_columns'))).toContain('LEFT JOIN sys.tables rt');
  });
});

describe('a unique index that leaves out the empty rows', () => {
  const kind = async (filter: string | null): Promise<string | undefined> => {
    const { catalog } = await read('postgres', [
      [/current_schema/, [{ db: 'public' }]],
      [/WITH RECURSIVE domains/, [row('public', 'person', 'id'), row('public', 'profile', 'person_id')]],
      [/pg_index/, [row('public', 'profile', 'person_id', { constraint_name: 'ux', position: 1, filter_definition: filter })]],
      [/confrelid/, [row('public', 'profile', 'person_id', { constraint_name: 'fk', position: 1, ref_schema: 'public', ref_table: 'person', ref_column: 'id' })]],
    ]);
    if (filter !== null) expect(catalog.tables.flatMap((table) => table.uniques)).toEqual([]);
    return catalogToModel(catalog).relations[0]?.kind;
  };

  it('makes the relation one-to-one, and one with another condition does not', async () => {
    expect(await kind(null)).toBe('one-to-one');
    expect(await kind('(person_id IS NOT NULL)')).toBe('one-to-one');
    expect(await kind('(active AND (person_id IS NOT NULL))')).toBe('many-to-one');
  });
});

describe('the checks and views of MySQL', () => {
  it('puts each condition with its table, and each column with its view', async () => {
    const { catalog } = await read(
      'mysql',
      [
        [/DATABASE\(\)/, [{ db: 'shop' }]],
        [/SCHEMATA/, [{ schema_name: 'shop', has_tables: 1 }]],
        [/information_schema\.COLUMNS c\s+JOIN/, [row('shop', 'a', 'x'), row('shop', 'b', 'x')]],
        [/SELECT \* FROM information_schema\.COLUMNS/, [{ TABLE_SCHEMA: 'shop', TABLE_NAME: 'v', COLUMN_NAME: 'x', COLUMN_TYPE: 'int', IS_NULLABLE: 'NO' }]],
        [/TABLE_CONSTRAINTS/, [{ schema_name: 'shop', table_name: 'a', constraint_name: 'c1' }, { schema_name: 'shop', table_name: 'b', constraint_name: 'c2' }]],
        [/CHECK_CONSTRAINTS/, [{ schema_name: 'shop', constraint_name: 'c2', clause: '(`x` > 2)' }, { schema_name: 'shop', constraint_name: 'c1', clause: '(`x` > 1)' }]],
        [/information_schema\.VIEWS/, [{ schema_name: 'shop', table_name: 'v', definition: 'select `other`.`t`.`x` from `other`.`t` join `shop`.`a`' }]],
        [/TABLE_TYPE AS table_type\s+FROM/, [{ schema_name: 'other', table_name: 't' }, { schema_name: 'shop', table_name: 'a' }, { schema_name: 'shop', table_name: 'v' }]],
      ],
      {},
      true,
    );
    expect(catalog.tables.map((table) => table.checks)).toEqual([[{ name: 'c1', expression: '(`x` > 1)' }], [{ name: 'c2', expression: '(`x` > 2)' }]]);
    expect(catalog.views).toEqual([
      { schema: 'shop', name: 'v', columns: [{ name: 'x', type: 'int', nullable: false }], uses: [{ schema: 'other', name: 't', access: 'read' }, { schema: 'shop', name: 'a', access: 'read' }] },
    ]);
  });
});
