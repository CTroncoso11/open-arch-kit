import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { introspectDatabase, type DbSource } from './db-introspect.js';
import type { Catalog, CatalogColumn, CatalogRoutine, CatalogTable } from './discover/db/catalog.js';
import { convertTexts } from './i18n/convert.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';
import { START_ENGINE, type Engine } from './test-utils/engines.js';

/** Reads the details of a real SQL Server 2022 in Docker. `npm run test:no-docker` leaves this file out. */

const LONGEST = 'n'.repeat(128);

const TYPES = [
  'CREATE TYPE dbo.Email FROM nvarchar(200) NOT NULL',
  'CREATE SCHEMA audit',
  'CREATE TYPE audit.Money4 FROM decimal(19,4)',
  "CREATE XML SCHEMA COLLECTION dbo.Docs AS N'<xsd:schema xmlns:xsd=\"http://www.w3.org/2001/XMLSchema\"><xsd:element name=\"a\" type=\"xsd:string\"/></xsd:schema>'",
  `CREATE TABLE dbo.kinds (
    c_char char(3), c_varchar varchar(8000), c_varchar_max varchar(max), c_nchar nchar(10), c_nvarchar nvarchar(4000), c_nvarchar_max nvarchar(max),
    c_binary binary(16), c_varbinary_max varbinary(max), c_decimal decimal(38,10), c_numeric numeric(9), c_money money, c_bit bit, c_tinyint tinyint,
    c_bigint bigint, c_float float, c_float24 float(24), c_real real, c_date date, c_datetime datetime, c_datetime2 datetime2, c_datetime2_0 datetime2(0),
    c_time time(3), c_offset datetimeoffset(4), c_small smalldatetime, c_guid uniqueidentifier, c_version rowversion, c_sysname sysname, c_variant sql_variant,
    c_xml xml, c_xml_typed xml(DOCUMENT dbo.Docs), c_geo geography, c_geom geometry, c_tree hierarchyid, c_email dbo.Email, c_money4 audit.Money4, c_text text
  )`,
];

const SHAPES = [
  `CREATE TABLE dbo.item (
    id int IDENTITY(10,5) NOT NULL,
    tenant int NOT NULL,
    code varchar(20) NOT NULL,
    price decimal(10,2) NOT NULL CONSTRAINT df_price DEFAULT -5.50,
    label nvarchar(50) NOT NULL DEFAULT N'it''s (new)',
    made datetime2(3) NOT NULL DEFAULT sysutcdatetime(),
    total AS (price * 2),
    upper_code AS (upper(code)) PERSISTED NOT NULL,
    deleted_at datetime NULL,
    email varchar(100) NULL,
    slug varchar(60) NULL,
    CONSTRAINT pk_item PRIMARY KEY NONCLUSTERED (tenant, id),
    CONSTRAINT uq_item_code UNIQUE (code, tenant),
    CONSTRAINT ck_item_price CHECK (price > -100 AND (label <> ')' OR tenant > 0))
  )`,
  'CREATE CLUSTERED INDEX ix_item_made ON dbo.item (made DESC)',
  'CREATE INDEX ix_item_cover ON dbo.item (label, price DESC, tenant) INCLUDE (slug, email)',
  'CREATE INDEX ix_item_cover_again ON dbo.item (label, price DESC, tenant)',
  'CREATE UNIQUE INDEX ux_item_email ON dbo.item (email) WHERE deleted_at IS NULL',
  'CREATE UNIQUE INDEX ux_item_slug ON dbo.item (slug)',
  'CREATE UNIQUE INDEX ux_item_upper ON dbo.item (upper_code)',
  'CREATE NONCLUSTERED COLUMNSTORE INDEX cs_item ON dbo.item (price, code)',
  'CREATE UNIQUE INDEX ux_item_off ON dbo.item (label)',
  'ALTER INDEX ux_item_off ON dbo.item DISABLE',
  "EXEC sp_addextendedproperty 'MS_Description', N'Things for sale', 'SCHEMA', 'dbo', 'TABLE', 'item'",
  "EXEC sp_addextendedproperty 'MS_Description', N'Net price', 'SCHEMA', 'dbo', 'TABLE', 'item', 'COLUMN', 'price'",
  'CREATE TABLE dbo.facts (day date, amount int)',
  'CREATE CLUSTERED COLUMNSTORE INDEX cc_facts ON dbo.facts',
  `CREATE TABLE dbo.history_of (id int PRIMARY KEY, v int, since datetime2 GENERATED ALWAYS AS ROW START, until datetime2 GENERATED ALWAYS AS ROW END,
    PERIOD FOR SYSTEM_TIME (since, until)) WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE = dbo.history_old))`,
  'CREATE TABLE dbo.sysdiagrams (diagram_id int PRIMARY KEY)',
  "EXEC sp_addextendedproperty 'microsoft_database_tools_support', 1, 'SCHEMA', 'dbo', 'TABLE', 'sysdiagrams'",
  'CREATE TABLE #scratch (id int)',
];

const RELATIONS = [
  'CREATE SCHEMA hr',
  'CREATE TABLE hr.person (id int PRIMARY KEY)',
  'CREATE TABLE hr.room (id int PRIMARY KEY)',
  'CREATE TABLE hr.card (id int PRIMARY KEY, badge int NOT NULL)',
  'CREATE UNIQUE INDEX ux_badge ON hr.card (badge)',
  'CREATE TABLE dbo.depot (country char(2), num int, PRIMARY KEY (num, country))',
  `CREATE TABLE dbo.stock (
    id int PRIMARY KEY, num int NOT NULL, country char(2) NOT NULL, parent int NULL, keeper int NULL, auditor int NULL, room int NULL, badge int NULL,
    CONSTRAINT fk_depot FOREIGN KEY (num, country) REFERENCES dbo.depot (num, country) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_parent FOREIGN KEY (parent) REFERENCES dbo.stock (id),
    CONSTRAINT fk_keeper FOREIGN KEY (keeper) REFERENCES hr.person (id) ON DELETE SET NULL,
    CONSTRAINT fk_auditor FOREIGN KEY (auditor) REFERENCES hr.person (id),
    CONSTRAINT fk_room FOREIGN KEY (room) REFERENCES hr.room (id) ON UPDATE SET NULL,
    CONSTRAINT fk_badge FOREIGN KEY (badge) REFERENCES hr.card (badge) ON DELETE SET DEFAULT ON UPDATE SET DEFAULT
  )`,
  'CREATE TABLE dbo.detail (id int PRIMARY KEY REFERENCES dbo.stock (id), ring int NULL)',
  'ALTER TABLE dbo.stock ADD detail int NULL CONSTRAINT fk_cycle REFERENCES dbo.detail (id)',
  'ALTER TABLE dbo.stock NOCHECK CONSTRAINT fk_parent',
];

const CODE = [
  'CREATE SCHEMA ops',
  'CREATE TABLE dbo.orders (id int PRIMARY KEY, total int, state int)',
  'CREATE TABLE dbo.audit_log (id int IDENTITY PRIMARY KEY, note nvarchar(100))',
  'CREATE TABLE dbo.ghost (id int)',
  'CREATE TABLE ops.orders (id int PRIMARY KEY)',
  'CREATE TYPE dbo.IdList AS TABLE (id int)',
  'CREATE SYNONYM dbo.log_alias FOR dbo.audit_log',
  'CREATE VIEW dbo.open_orders AS SELECT id, total FROM dbo.orders WHERE state = 0',
  'CREATE VIEW dbo.big_orders AS SELECT id FROM dbo.open_orders WHERE total > 100',
  'CREATE VIEW dbo.order_totals WITH SCHEMABINDING AS SELECT state, COUNT_BIG(*) AS n FROM dbo.orders GROUP BY state',
  'CREATE UNIQUE CLUSTERED INDEX ux_order_totals ON dbo.order_totals (state)',
  `CREATE PROCEDURE dbo.close_order
     @id int, @note nvarchar(100) = N'closed, by (hand)', @count AS int = -1 OUTPUT, @price decimal(10,2), @ids dbo.IdList READONLY
   AS
   -- UPDATE dbo.ghost SET id = 1
   /* DELETE FROM dbo.ghost /* nested */ SELECT * FROM dbo.ghost */
   DECLARE @local int = 0, @sql nvarchar(100) = N'SELECT * FROM dbo.ghost';
   UPDATE o SET o.state = 1 FROM dbo.orders AS o JOIN @ids i ON i.id = o.id;
   INSERT log_alias (note) VALUES (@note);
   EXEC (@sql);`,
  'CREATE PROCEDURE dbo.purge AS DELETE TOP (10) dbo.audit_log; EXEC dbo.close_order 1, DEFAULT, @price = 1;',
  'CREATE PROCEDURE ops.sweep AS DELETE o FROM orders o; SELECT * FROM audit_log;',
  'CREATE FUNCTION dbo.twice(@n int = 2) RETURNS bigint AS BEGIN RETURN @n * 2 END',
  'CREATE FUNCTION dbo.of_state(@state int) RETURNS TABLE AS RETURN SELECT id, dbo.twice(total) AS doubled FROM dbo.orders WHERE state = @state',
  `CREATE FUNCTION dbo.numbered() RETURNS @out TABLE (n int IDENTITY, label varchar(10) NOT NULL DEFAULT 'x') AS
   BEGIN INSERT INTO @out (label) SELECT note FROM dbo.audit_log; RETURN END`,
  'CREATE PROCEDURE dbo.hidden WITH ENCRYPTION AS SELECT * FROM dbo.orders',
  'CREATE TRIGGER dbo.tr_orders ON dbo.orders AFTER UPDATE, DELETE, INSERT AS INSERT dbo.audit_log (note) VALUES (1)',
  'CREATE TRIGGER dbo.tr_log ON dbo.audit_log INSTEAD OF DELETE AS RETURN',
  "EXEC sp_addextendedproperty 'MS_Description', N'Closes one', 'SCHEMA', 'dbo', 'PROCEDURE', 'close_order'",
  "EXEC sp_addextendedproperty 'MS_Description', N'Unpaid', 'SCHEMA', 'dbo', 'VIEW', 'open_orders'",
];

const NAMES = [
  'CREATE SCHEMA [Sales Area]',
  'CREATE TABLE [Sales Area].[Order.Line] ([select] int PRIMARY KEY, [a "quote"] int, [it\'s] int, [bra]]cket] int, [año] int, [UPPER] int)',
  `CREATE TABLE dbo.[Order.Line] (${LONGEST} int PRIMARY KEY)`,
  'CREATE TABLE dbo.other (id int PRIMARY KEY, line int REFERENCES [Sales Area].[Order.Line] ([select]))',
  'CREATE VIEW [Sales Area].[All lines] AS SELECT [select] FROM [Sales Area].[Order.Line]',
  'CREATE VIEW dbo.others AS SELECT id FROM dbo.other',
  'CREATE PROCEDURE [Sales Area].[add line] @n int AS INSERT INTO [Order.Line] ([select]) VALUES (@n)',
  'CREATE PROCEDURE dbo.touch AS UPDATE dbo.other SET line = NULL',
];

const LIMITED = [
  'CREATE TABLE dbo.seen (id int PRIMARY KEY, n int NOT NULL DEFAULT 1 CHECK (n > 0), d AS (n + 1))',
  'CREATE TABLE dbo.unseen (id int PRIMARY KEY)',
  'CREATE VIEW dbo.peek AS SELECT id FROM dbo.seen',
  "CREATE LOGIN reader WITH PASSWORD = 'Quiet-Lamp-42!'",
  'CREATE USER reader FOR LOGIN reader',
  'GRANT SELECT ON dbo.seen TO reader',
  'GRANT SELECT ON dbo.peek TO reader',
  'CREATE UNIQUE INDEX ux_live ON dbo.seen (n) WHERE id > 0',
  'ALTER TABLE dbo.seen ADD CONSTRAINT fk_unseen FOREIGN KEY (n) REFERENCES dbo.unseen (id)',
];

const ARCHIVE = ['CREATE TABLE dbo.old_orders (id int)'];

/** Ways of old databases: bound defaults, names with their database, changes through a CTE and a case-sensitive collation. */
const LEGACY = [
  'ALTER DATABASE CURRENT COLLATE Latin1_General_CS_AS',
  'CREATE TYPE dbo.Flag FROM char(1)',
  // Created first, as the table of the archive: both get the same object_id, as in a restored copy.
  'CREATE TABLE dbo.orders (id int PRIMARY KEY, qty int NOT NULL, made datetime NOT NULL, active dbo.Flag NOT NULL)',
  'CREATE DEFAULT dbo.zero AS 0',
  'CREATE DEFAULT dbo.[as] AS (getdate())',
  "CREATE DEFAULT dbo.no AS 'N';",
  "EXEC sp_bindefault 'dbo.zero', 'dbo.orders.qty'",
  "EXEC sp_bindefault 'dbo.as', 'dbo.orders.made'",
  "EXEC sp_bindefault 'dbo.no', 'dbo.Flag'",
  'CREATE TABLE dbo.Item (id int PRIMARY KEY)',
  'CREATE TABLE dbo.item (id int PRIMARY KEY)',
  'CREATE VIEW dbo.of_upper AS SELECT id FROM dbo.Item',
  'CREATE VIEW dbo.of_lower AS SELECT id FROM dbo.item',
  'CREATE VIEW dbo.dotted AS SELECT id FROM legacy..orders',
  'CREATE VIEW dbo.tight AS SELECT id FROM[dbo].[orders]',
  'CREATE SYNONYM dbo.history FOR archive.dbo.old_orders',
  'CREATE SYNONYM dbo.live FOR legacy.dbo.orders',
  'CREATE PROCEDURE dbo.read_history AS SELECT id FROM dbo.history; SELECT id FROM archive.dbo.old_orders; SELECT name FROM archive..orders',
  'CREATE PROCEDURE dbo.read_live AS SELECT id FROM dbo.live',
  `CREATE PROCEDURE dbo.dedupe AS
   WITH copies AS (SELECT id, ROW_NUMBER() OVER (PARTITION BY qty ORDER BY id) AS n FROM dbo.orders)
   DELETE FROM copies WHERE n > 1`,
];

const GRAPH = [
  'CREATE TABLE dbo.person (id int PRIMARY KEY) AS NODE',
  'CREATE TABLE dbo.likes (since date) AS EDGE',
  'CREATE UNIQUE INDEX ux_likes ON dbo.likes ($from_id, $to_id)',
  'CREATE INDEX ix_person ON dbo.person ($node_id) INCLUDE (id)',
];

const DATABASES: Readonly<Record<string, readonly string[]>> = {
  types: TYPES,
  shapes: SHAPES,
  relations: RELATIONS,
  code: CODE,
  names: NAMES,
  limited: LIMITED,
  archive: ARCHIVE,
  legacy: LEGACY,
  graph: GRAPH,
};

let engine: Engine;

beforeAll(async () => {
  engine = await START_ENGINE.sqlserver();
  for (const [database, batches] of Object.entries(DATABASES)) await engine.create(database, batches);
}, 300_000);
afterAll(() => engine?.stop());

interface Read {
  catalog: Catalog;
  warnings: string[];
}

const read = async (database: string, source: Omit<DbSource, 'url'> = {}): Promise<Read> =>
  introspectDatabase({ url: engine.url(database), full: true, ...source }, { timeoutMs: 60_000 });

const found = <T extends { name: string; schema?: string }>(list: readonly T[] | undefined, name: string): T => {
  const item = list?.find((entry) => entry.name === name || `${entry.schema}.${entry.name}` === name);
  if (!item) throw new Error(`${name} is missing from ${list?.map((entry) => entry.name).join(', ')}`);
  return item;
};
const names = (list: readonly { schema: string; name: string }[] | undefined): string[] => (list ?? []).map((entry) => `${entry.schema}.${entry.name}`);
const typesOf = (columns: readonly CatalogColumn[]): Record<string, string> => Object.fromEntries(columns.map((column) => [column.name, column.type]));
const usesOf = (item: Pick<CatalogRoutine, 'uses'>): string[] => item.uses.map((use) => `${use.access} ${use.schema}.${use.name}`).sort();
const byName = <T extends { name: string }>(list: readonly T[] | undefined): T[] => [...(list ?? [])].sort((a, b) => a.name.localeCompare(b.name));

describe('types of a real SQL Server', () => {
  it('writes each type as DDL does', async () => {
    const { catalog, warnings } = await read('types');
    expect(warnings).toEqual([]);
    expect(typesOf(found(catalog.tables, 'kinds').columns)).toEqual({
      c_char: 'char(3)',
      c_varchar: 'varchar(8000)',
      c_varchar_max: 'varchar(max)',
      c_nchar: 'nchar(10)',
      c_nvarchar: 'nvarchar(4000)',
      c_nvarchar_max: 'nvarchar(max)',
      c_binary: 'binary(16)',
      c_varbinary_max: 'varbinary(max)',
      c_decimal: 'decimal(38,10)',
      c_numeric: 'numeric(9,0)',
      c_money: 'money',
      c_bit: 'bit',
      c_tinyint: 'tinyint',
      c_bigint: 'bigint',
      c_float: 'float',
      c_float24: 'real',
      c_real: 'real',
      c_date: 'date',
      c_datetime: 'datetime',
      c_datetime2: 'datetime2(7)',
      c_datetime2_0: 'datetime2(0)',
      c_time: 'time(3)',
      c_offset: 'datetimeoffset(4)',
      c_small: 'smalldatetime',
      c_guid: 'uniqueidentifier',
      c_version: 'rowversion',
      c_sysname: 'sysname',
      c_variant: 'sql_variant',
      c_xml: 'xml',
      c_xml_typed: 'xml(DOCUMENT Docs)',
      c_geo: 'geography',
      c_geom: 'geometry',
      c_tree: 'hierarchyid',
      c_email: 'Email',
      c_money4: 'audit.Money4',
      c_text: 'text',
    });
  });
});

describe('columns, keys and indexes of a real SQL Server', () => {
  let shapes: Read;
  let item: CatalogTable;
  beforeAll(async () => {
    shapes = await read('shapes');
    item = found(shapes.catalog.tables, 'item');
  });

  it('leaves out history, tool and temporary tables', () => {
    expect(shapes.warnings).toEqual([]);
    expect(names(shapes.catalog.tables)).toEqual(['dbo.facts', 'dbo.history_of', 'dbo.item']);
  });

  it('reads identity, defaults, computed columns and comments', () => {
    const column = (name: string): CatalogColumn => found(item.columns, name);
    expect(column('id')).toEqual({ name: 'id', type: 'int', nullable: false, pk: 2, identity: true });
    expect(column('tenant').pk).toBe(1);
    expect(column('price')).toEqual({ name: 'price', type: 'decimal(10,2)', nullable: false, default: '-5.50', comment: 'Net price' });
    expect(column('label').default).toBe("N'it''s (new)'");
    expect(column('made').default).toBe('sysutcdatetime()');
    expect(column('total').generated).toEqual({ expression: '[price]*(2)', stored: false });
    expect(column('upper_code').generated).toEqual({ expression: 'upper([code])', stored: true });
    expect(item.comment).toBe('Things for sale');
  });

  it('reads checks without the parentheses around them', () => {
    expect(item.checks).toEqual([{ name: 'ck_item_price', expression: "[price]>(-100) AND ([label]<>')' OR [tenant]>(0))" }]);
  });

  it('counts as unique only what holds for every row', () => {
    expect(byName(item.uniques.map((unique) => ({ ...unique, name: unique.name ?? '' })))).toEqual([
      { name: 'uq_item_code', columns: ['code', 'tenant'] },
      { name: 'ux_item_slug', columns: ['slug'] },
      { name: 'ux_item_upper', columns: ['upper_code'] },
    ]);
  });

  it('reads indexes with order, included columns, filter and method, without those of constraints', () => {
    const cover = [{ column: 'label' }, { column: 'price', desc: true }, { column: 'tenant' }];
    expect(byName(item.indexes)).toEqual([
      { name: 'cs_item', unique: false, method: 'columnstore', parts: [{ column: 'price' }, { column: 'code' }] },
      { name: 'ix_item_cover', unique: false, parts: cover, include: ['slug', 'email'] },
      { name: 'ix_item_cover_again', unique: false, parts: cover },
      { name: 'ix_item_made', unique: false, method: 'clustered', parts: [{ column: 'made', desc: true }] },
      { name: 'ux_item_email', unique: true, parts: [{ column: 'email' }], where: '[deleted_at] IS NULL' },
      { name: 'ux_item_slug', unique: true, parts: [{ column: 'slug' }] },
      { name: 'ux_item_upper', unique: true, parts: [{ column: 'upper_code' }] },
    ]);
    expect(found(shapes.catalog.tables, 'facts').indexes).toEqual([{ name: 'cc_facts', unique: false, method: 'clustered columnstore', parts: [] }]);
  });
});

describe('relations of a real SQL Server', () => {
  it('keeps the order of each composite key, every action and the other schema', async () => {
    const { catalog, warnings } = await read('relations', { schemas: ['dbo', 'hr'] });
    expect(warnings).toEqual([]);
    const person = { refSchema: 'hr', refTable: 'person', refColumns: ['id'] };
    expect(byName(found(catalog.tables, 'stock').foreignKeys.map((fk) => ({ ...fk, name: fk.name ?? '' })))).toEqual([
      { name: 'fk_auditor', columns: ['auditor'], ...person },
      { name: 'fk_badge', columns: ['badge'], ...person, refTable: 'card', refColumns: ['badge'], onDelete: 'set default', onUpdate: 'set default' },
      { name: 'fk_cycle', columns: ['detail'], refSchema: 'dbo', refTable: 'detail', refColumns: ['id'] },
      { name: 'fk_depot', columns: ['num', 'country'], refSchema: 'dbo', refTable: 'depot', refColumns: ['num', 'country'], onDelete: 'cascade', onUpdate: 'cascade' },
      { name: 'fk_keeper', columns: ['keeper'], ...person, onDelete: 'set null' },
      { name: 'fk_parent', columns: ['parent'], refSchema: 'dbo', refTable: 'stock', refColumns: ['id'] },
      { name: 'fk_room', columns: ['room'], ...person, refTable: 'room', onUpdate: 'set null' },
    ]);
    expect(found(catalog.tables, 'depot').columns.map((column) => [column.name, column.pk])).toEqual([['country', 2], ['num', 1]]);
    expect(found(catalog.tables, 'card').uniques).toEqual([{ name: 'ux_badge', columns: ['badge'] }]);
  });

  it('draws a foreign key that is the primary key as one to one', async () => {
    const { diagram } = await introspectDatabase({ url: engine.url('relations') });
    const relations = diagram.spec.relations?.filter((relation) => relation.from === 'stock' && relation.to === 'detail');
    expect(relations?.map((relation) => [relation.fromCard, relation.toCard])).toEqual([['one', 'zero-one']]);
  });
});

describe('views, routines and triggers of a real SQL Server', () => {
  let code: Read;
  const routine = (name: string): CatalogRoutine => found(code.catalog.routines, name);
  beforeAll(async () => {
    code = await read('code', { schemas: ['dbo', 'ops'] });
  });

  it('says which module is encrypted, and reads nothing from it', () => {
    expect(code.warnings).toEqual([serverTexts().database.partUnread('routines', 'WITH ENCRYPTION (dbo.hidden)')]);
    expect(routine('hidden')).toEqual({ schema: 'dbo', name: 'hidden', kind: 'procedure', language: 'sql', parameters: [], uses: [] });
  });

  it('reads the parameters and which of them have a default', () => {
    expect(routine('close_order').parameters).toEqual([
      { name: '@id', type: 'int', mode: 'in' },
      { name: '@note', type: 'nvarchar(100)', mode: 'in', optional: true },
      { name: '@count', type: 'int', mode: 'inout', optional: true },
      { name: '@price', type: 'decimal(10,2)', mode: 'in' },
      { name: '@ids', type: 'IdList', mode: 'in' },
    ]);
    expect(routine('close_order').comment).toBe('Closes one');
    expect(routine('close_order').returns).toBeUndefined();
    expect(routine('purge').parameters).toEqual([]);
    expect(routine('twice').parameters).toEqual([{ name: '@n', type: 'int', mode: 'in', optional: true }]);
    expect(routine('of_state').parameters).toEqual([{ name: '@state', type: 'int', mode: 'in' }]);
  });

  it('tells scalar functions from those that return a table', () => {
    expect([routine('twice').kind, routine('twice').returns, routine('twice').returnsColumns]).toEqual(['function', 'bigint', undefined]);
    expect(routine('of_state').returns).toBe('table');
    expect(typesOf(routine('of_state').returnsColumns ?? [])).toEqual({ id: 'int', doubled: 'bigint' });
    expect(routine('numbered').returnsColumns).toEqual([
      { name: 'n', type: 'int', nullable: false, identity: true },
      { name: 'label', type: 'varchar(10)', nullable: false, default: "'x'" },
    ]);
  });

  it('finds what each one reads, writes and calls, past comments, strings, aliases and synonyms', () => {
    expect(usesOf(routine('close_order'))).toEqual(['write dbo.audit_log', 'write dbo.orders']);
    expect(usesOf(routine('purge'))).toEqual(['call dbo.close_order', 'write dbo.audit_log']);
    expect(usesOf(routine('ops.sweep'))).toEqual(['read dbo.audit_log', 'write ops.orders']);
    expect(usesOf(routine('twice'))).toEqual([]);
    expect(usesOf(routine('of_state'))).toEqual(['call dbo.twice', 'read dbo.orders']);
    expect(usesOf(routine('numbered'))).toEqual(['read dbo.audit_log']);
  });

  it('never keeps the body of a routine, view or trigger', () => {
    expect(JSON.stringify(code.catalog)).not.toMatch(/SELECT|closed, by/);
  });

  it('reads views over views and marks the indexed one', () => {
    expect(names(code.catalog.views)).toEqual(['dbo.big_orders', 'dbo.open_orders', 'dbo.order_totals']);
    expect(usesOf(found(code.catalog.views, 'big_orders'))).toEqual(['read dbo.open_orders']);
    expect(found(code.catalog.views, 'open_orders')).toEqual({
      schema: 'dbo',
      name: 'open_orders',
      comment: 'Unpaid',
      columns: [
        { name: 'id', type: 'int', nullable: false },
        { name: 'total', type: 'int', nullable: true },
      ],
      uses: [{ schema: 'dbo', name: 'orders', access: 'read' }],
    });
    const totals = found(code.catalog.views, 'order_totals');
    expect(totals.materialized).toBe(true);
    expect(totals.indexes).toEqual([{ name: 'ux_order_totals', unique: true, method: 'clustered', parts: [{ column: 'state' }] }]);
  });

  it('reads the events and timing of triggers', () => {
    expect(found(code.catalog.tables, 'dbo.orders').triggers).toEqual([{ name: 'tr_orders', timing: 'after', events: ['insert', 'update', 'delete'] }]);
    expect(found(code.catalog.tables, 'audit_log').triggers).toEqual([{ name: 'tr_log', timing: 'instead of', events: ['delete'] }]);
  });
});

describe('names and filters of a real SQL Server', () => {
  it('keeps odd and long names as they are', async () => {
    const { catalog, warnings } = await read('names', { schemas: ['dbo', 'Sales Area'] });
    expect(warnings).toEqual([]);
    expect(names(catalog.tables)).toEqual(['dbo.Order.Line', 'dbo.other', 'Sales Area.Order.Line']);
    expect(found(catalog.tables, 'Sales Area.Order.Line').columns.map((column) => column.name)).toEqual(['select', 'a "quote"', "it's", 'bra]cket', 'año', 'UPPER']);
    expect(found(catalog.tables, 'dbo.Order.Line').columns[0]?.name).toBe(LONGEST);
    expect(usesOf(found(catalog.routines, 'add line'))).toEqual(['write Sales Area.Order.Line']);
  });

  it('filters by schema, whatever its case', async () => {
    const { catalog } = await read('names', { schemas: ['sales area'] });
    expect(names(catalog.tables)).toEqual(['Sales Area.Order.Line']);
    expect(names(catalog.views)).toEqual(['Sales Area.All lines']);
    expect(names(catalog.routines)).toEqual(['Sales Area.add line']);
  });

  it('filters by schema and table together, keeping what touches the table', async () => {
    const { catalog } = await read('names', { schemas: ['dbo'], tables: ['OTHER'] });
    expect(names(catalog.tables)).toEqual(['dbo.other']);
    expect(names(catalog.views)).toEqual(['dbo.others']);
    expect(names(catalog.routines)).toEqual(['dbo.touch']);
    expect(catalog.tables[0]?.foreignKeys.map((fk) => fk.refSchema)).toEqual(['Sales Area']);
  });
});

describe('a legacy database on a real SQL Server', () => {
  let legacy: Read;
  const routine = (name: string): CatalogRoutine => found(legacy.catalog.routines, name);
  const view = (name: string): string[] => usesOf(found(legacy.catalog.views, name));
  beforeAll(async () => {
    legacy = await read('legacy');
  });

  it('reads defaults bound with sp_bindefault, to a column or to its type', () => {
    expect(legacy.warnings).toEqual([]);
    expect(found(legacy.catalog.tables, 'orders').columns.map((column) => [column.name, column.default])).toEqual([
      ['id', undefined],
      ['qty', '0'],
      ['made', 'getdate()'],
      ['active', "'N'"],
    ]);
  });

  it('tells apart tables whose names differ in case only', () => {
    expect(view('of_upper')).toEqual(['read dbo.Item']);
    expect(view('of_lower')).toEqual(['read dbo.item']);
  });

  it('follows db..name and brackets without a space', () => {
    expect(view('dotted')).toEqual(['read dbo.orders']);
    expect(view('tight')).toEqual(['read dbo.orders']);
  });

  it('takes nothing from another database, also through a synonym', () => {
    expect(usesOf(routine('read_history'))).toEqual([]);
    expect(usesOf(routine('read_live'))).toEqual(['read dbo.orders']);
  });

  it('writes the table behind the CTE a procedure deletes from', () => {
    expect(usesOf(routine('dedupe'))).toEqual(['read dbo.orders', 'write dbo.orders']);
  });
});

describe('graph tables of a real SQL Server', () => {
  it('names their pseudo columns as queries do, without the internal ones and their indexes', async () => {
    const { catalog, warnings } = await read('graph');
    expect(warnings).toEqual([]);
    const likes = found(catalog.tables, 'likes');
    expect(likes.columns.map((column) => column.name)).toEqual(['$edge_id', '$from_id', '$to_id', 'since']);
    expect(likes.indexes).toEqual([{ name: 'ux_likes', unique: true, parts: [{ column: '$from_id' }, { column: '$to_id' }] }]);
    expect(likes.uniques).toEqual([{ name: 'ux_likes', columns: ['$from_id', '$to_id'] }]);
    const person = found(catalog.tables, 'person');
    expect(person.columns.map((column) => column.name)).toEqual(['$node_id', 'id']);
    expect(person.indexes).toEqual([{ name: 'ix_person', unique: false, parts: [{ column: '$node_id' }], include: ['id'] }]);
    expect(person.uniques).toEqual([]);
  });
});

describe('a user with few permissions on a real SQL Server', () => {
  it('reads what it may and warns about the hidden definitions', async () => {
    const url = engine.url('limited').replace(/\/\/[^@]*@/, '//reader:Quiet-Lamp-42!@');
    const { catalog, warnings } = await introspectDatabase({ url, full: true }, { timeoutMs: 60_000 });
    expect(names(catalog.tables)).toEqual(['dbo.seen']);
    expect(found(catalog.tables, 'seen').columns).toEqual([
      { name: 'id', type: 'int', nullable: false, pk: 1 },
      { name: 'n', type: 'int', nullable: false },
      { name: 'd', type: 'int', nullable: true },
    ]);
    expect(names(catalog.views)).toEqual(['dbo.peek']);
    expect(catalog.views?.[0]?.uses).toEqual([]);
    expect(found(catalog.tables, 'seen').checks).toBeUndefined();
    // The condition of the filtered index is hidden, so nothing says it holds for every row.
    expect(found(catalog.tables, 'seen').indexes).toEqual([{ name: 'ux_live', unique: false, parts: [{ column: 'n' }] }]);
    expect(found(catalog.tables, 'seen').foreignKeys).toEqual([]);
    const hidden = (['checks', 'columns', 'indexes', 'views'] as const).map((part) => serverTexts().database.partUnread(part, 'VIEW DEFINITION'));
    expect([...warnings].sort()).toEqual([...hidden, convertTexts().database.hiddenTarget('dbo.seen', 'fk_unseen')].sort());
  });
});
