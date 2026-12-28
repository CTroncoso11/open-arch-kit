import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { introspectDatabase, type DbSource } from './db-introspect.js';
import type { Catalog, CatalogColumn, CatalogRoutine, CatalogTable, CatalogView } from './discover/db/catalog.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';
import { START_ENGINE, type Engine } from './test-utils/engines.js';

/** What a naive reader of MySQL and MariaDB gets wrong, checked against real servers in Docker. */

type Server = 'mysql' | 'mariadb';

/** The client inside the container talks latin1 unless told otherwise. */
const utf8 = (batches: readonly string[]): string[] => batches.map((batch) => `SET NAMES utf8mb4;\n${batch}`);

const read = async (url: string, more: Omit<DbSource, 'url'> = { full: true }): Promise<Catalog> => (await introspectDatabase({ url, ...more })).catalog;

function one<T extends { name: string }>(items: readonly T[] | undefined, name: string): T {
  const found = items?.find((item) => item.name === name);
  if (!found) throw new Error(`${name} is missing among ${items?.map((item) => item.name).join(', ')}`);
  return found;
}

const table = (catalog: Catalog, name: string): CatalogTable => one(catalog.tables, name);
const column = (catalog: Catalog, tableName: string, name: string): CatalogColumn => one(table(catalog, tableName).columns, name);
const view = (catalog: Catalog, name: string): CatalogView => one(catalog.views, name);
const routine = (catalog: Catalog, name: string): CatalogRoutine => one(catalog.routines, name);
const uses = (object: CatalogView | CatalogRoutine): string[] => object.uses.map((use) => `${use.access} ${use.name}`).sort();

const TYPES = [
  `CREATE TABLE types (
    u int unsigned, z decimal(8,0), d decimal(12,4), bi bigint unsigned zerofill, tiny tinyint(1), b bit(5),
    f float, r double, c char(3), vc varchar(16000), tx mediumtext, bin binary(4), vb varbinary(20), bl longblob,
    dt datetime(3), ts timestamp(6) NULL, tm time(2), y year, js json, pt point, gm geometry,
    e enum('a','it''s','x,y','back\\\\slash',''), s set('r','w x','o''k')
  )`,
  `CREATE TABLE defaults (
    id int NOT NULL AUTO_INCREMENT PRIMARY KEY,
    neg int DEFAULT -5,
    money decimal(8,2) DEFAULT -1.50,
    word varchar(40) DEFAULT 'it''s a \\\\ sample',
    \`empty\` varchar(5) DEFAULT '',
    nothing varchar(5) DEFAULT NULL,
    text_null varchar(5) DEFAULT 'NULL',
    looks_like_call varchar(20) DEFAULT 'now()',
    flag bit(3) DEFAULT b'101',
    kind enum('one','two') DEFAULT 'two',
    day date DEFAULT '2020-02-29',
    born datetime DEFAULT '2020-01-02 03:04:05',
    made timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    touched timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    plus int DEFAULT (1 + 2),
    full_name varchar(90) GENERATED ALWAYS AS (concat(word, ' ', 'x')) VIRTUAL COMMENT 'joined',
    doubled int GENERATED ALWAYS AS (neg * 2) STORED
  ) COMMENT 'Defaults of all kinds'`,
];

const KEYS = [
  'CREATE TABLE parent (a int NOT NULL, b int NOT NULL, code varchar(10) NOT NULL, PRIMARY KEY (b, a), CONSTRAINT uq_code UNIQUE (code))',
  `CREATE TABLE child (
    id int PRIMARY KEY, x int NULL, y int NULL, code varchar(10) NOT NULL, first_id int NULL, second_id int NULL,
    CONSTRAINT fk_pair FOREIGN KEY (y, x) REFERENCES parent (b, a) ON DELETE CASCADE ON UPDATE SET NULL,
    CONSTRAINT fk_code FOREIGN KEY (code) REFERENCES parent (code) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_first FOREIGN KEY (first_id) REFERENCES child (id) ON DELETE SET NULL ON UPDATE NO ACTION,
    CONSTRAINT fk_second FOREIGN KEY (second_id) REFERENCES child (id)
  )`,
  `CREATE TABLE indexed (
    a int, b int, c varchar(100), d int, e int, f int, g text, h point NOT NULL, i int,
    UNIQUE KEY plain_pair (a, b),
    KEY ordered (b DESC, a),
    KEY prefixed (c(7)),
    FULLTEXT KEY words (g),
    SPATIAL KEY place (h),
    KEY twin_one (d), KEY twin_two (d),
    UNIQUE KEY short_unique (c(12))
  )`,
  'CREATE UNIQUE INDEX later_unique ON indexed (e)',
  // The foreign key and the unique constraint share a name.
  'CREATE TABLE shared_name (id int PRIMARY KEY, ref int, own int, KEY (ref), UNIQUE KEY dup (own), CONSTRAINT dup FOREIGN KEY (ref) REFERENCES shared_name (id))',
  // A foreign key that is also the primary key.
  'CREATE TABLE extension (id int PRIMARY KEY, FOREIGN KEY (id) REFERENCES child (id))',
  'CREATE TABLE checked (low int, high int, CONSTRAINT ordered_range CHECK (low < high), CONSTRAINT not_quote CHECK (low <> \'\'\'\'))',
  'CREATE TRIGGER fill_low BEFORE INSERT ON checked FOR EACH ROW SET NEW.low = coalesce(NEW.low, 0)',
  'CREATE TRIGGER after_change AFTER DELETE ON checked FOR EACH ROW SET @gone = OLD.low',
];

/** Only MySQL has indexes on expressions. */
const FUNCTIONAL = [
  'CREATE TABLE functional (a int, b varchar(20), UNIQUE KEY mixed (a, (lower(b))), UNIQUE KEY only_expression ((a + 1)), KEY named ((concat(b, \'x\'))))',
];

const RELATIONS = [
  'CREATE TABLE person (id int PRIMARY KEY, badge_id int NULL)',
  'CREATE TABLE badge (id int PRIMARY KEY, owner_id int NOT NULL, FOREIGN KEY (owner_id) REFERENCES person (id))',
  'ALTER TABLE person ADD FOREIGN KEY (badge_id) REFERENCES badge (id)',
  'CREATE TABLE passport (id int PRIMARY KEY, person_id int NOT NULL, FOREIGN KEY (person_id) REFERENCES person (id))',
  'CREATE UNIQUE INDEX one_passport ON passport (person_id)',
  'CREATE TABLE loose (a int, b int)',
];

/** A unique index on an expression says nothing about the column next to it. */
const VISIT = 'CREATE TABLE visit (id int PRIMARY KEY, person_id int NOT NULL, FOREIGN KEY (person_id) REFERENCES person (id), UNIQUE KEY one_a_day (person_id, (id + 1)))';

const ODD_ROUTINES = [
  'CREATE TABLE kept (id int PRIMARY KEY, v int)',
  'CREATE TABLE dropped (id int PRIMARY KEY)',
  'CREATE TABLE named (id int PRIMARY KEY)',
  `DELIMITER $$
CREATE PROCEDURE cleanup() DELETE k FROM kept k JOIN dropped d ON d.id = k.id $$
SET SESSION sql_mode = 'ANSI_QUOTES' $$
CREATE PROCEDURE ansi() UPDATE "kept" SET v = 1 $$`,
];

const MARIADB_ONLY = [
  'CREATE TABLE history (id int PRIMARY KEY, note text COMPRESSED) WITH SYSTEM VERSIONING',
  'CREATE SEQUENCE counter',
];

const MYSQL_ONLY = ['CREATE TABLE places (id int PRIMARY KEY, at point NOT NULL SRID 4326, secret int INVISIBLE)'];

/** Names, literals and enum values outside plain ASCII: MySQL garbles some of them in information_schema. */
const ACCENTS = [
  `CREATE TABLE \`año\` (
    \`ñandú\` int PRIMARY KEY, \`Ñ\` varchar(10) NOT NULL, g varchar(30) AS (concat(\`Ñ\`, 'é€')) STORED,
    d varchar(30) DEFAULT (concat('ñ', '€')), e enum('a\\nb','c\\\\d','g\\0h','ü'),
    CONSTRAINT \`chk_ñ\` CHECK (\`Ñ\` <> 'ñ€')
  )`,
];

/** Only MySQL has indexes on expressions. */
const ACCENTS_INDEX = "CREATE INDEX fx ON `año` ((concat(`Ñ`, 'ñ')))";

/** How applications and old databases write their routines. */
const HABITS = [
  'CREATE TABLE orders (id int PRIMARY KEY, total int, status int)',
  'CREATE TABLE audit (id int PRIMARY KEY, what int)',
  'CREATE TABLE totals (id int PRIMARY KEY, v int)',
  'CREATE TABLE `Twin` (id int PRIMARY KEY)',
  'CREATE TABLE twin (id int PRIMARY KEY)',
  `DELIMITER $$
CREATE FUNCTION status() RETURNS int DETERMINISTIC RETURN 1 $$
CREATE FUNCTION calcTax(x int) RETURNS int DETERMINISTIC RETURN x $$
CREATE PROCEDURE totals() SELECT 1 $$
CREATE PROCEDURE add_total() INSERT INTO totals (id, v) VALUES (1, 2) $$
CREATE PROCEDURE by_status(IN s int) SELECT id FROM orders WHERE s = status $$
CREATE PROCEDURE comma_update() UPDATE orders o, audit a SET o.total = a.what WHERE a.id = o.id $$
CREATE PROCEDURE join_update() UPDATE orders o JOIN audit a ON a.id = o.id SET a.what = o.total $$
CREATE PROCEDURE both_update() BEGIN UPDATE orders o LEFT JOIN audit a ON a.id = o.id SET a.what = if(o.id > 0, 1, 2), o.total = 1; END $$
CREATE PROCEDURE upper_twin() SELECT id FROM Twin $$
CREATE PROCEDURE lower_twin() SELECT id FROM twin $$`,
  'CREATE VIEW taxed AS SELECT CALCTAX(total) AS t FROM orders',
];

/** MariaDB adds the hidden end of each row version to the unique keys. */
const VERSIONED = [
  `CREATE TABLE person (id int PRIMARY KEY, mail varchar(50) NOT NULL, UNIQUE KEY one_mail (mail), UNIQUE KEY short_mail (mail(5) DESC)) WITH SYSTEM VERSIONING`,
  'CREATE TABLE badge (id int PRIMARY KEY, mail varchar(50) NOT NULL UNIQUE, FOREIGN KEY (mail) REFERENCES person (mail))',
];

/** `other` is filled in with the name of the second database. */
const names = (other: string): string[] => [
  'CREATE TABLE `order` (`select` int PRIMARY KEY, `two words` int, `dot.ted` int, `tick``ed` int, `año` varchar(5), `Mixed` int)',
  'CREATE TABLE Twin (id int PRIMARY KEY, A int UNIQUE)',
  'CREATE TABLE twin (other_id int PRIMARY KEY, b int UNIQUE)',
  `CREATE TABLE ${'t'.repeat(64)} (${'c'.repeat(64)} int PRIMARY KEY)`,
  `CREATE DATABASE ${other}`,
  `CREATE TABLE ${other}.\`order\` (id int PRIMARY KEY, local_id int, FOREIGN KEY (local_id) REFERENCES names.\`order\` (\`select\`))`,
  `CREATE TABLE crossing (id int PRIMARY KEY, far int, FOREIGN KEY (far) REFERENCES ${other}.\`order\` (id))`,
  `CREATE VIEW ${other}.far_view AS SELECT id FROM ${other}.\`order\``,
];

const ROUTINES = [
  'CREATE TABLE orders (id int PRIMARY KEY, total decimal(10,2), note varchar(20) COMMENT \'free text\')',
  'CREATE TABLE audit (id int AUTO_INCREMENT PRIMARY KEY, what varchar(50))',
  'CREATE TABLE secrets (id int PRIMARY KEY)',
  'CREATE TABLE totals (id int PRIMARY KEY, v int)',
  'CREATE VIEW big_orders AS SELECT o.id, o.note FROM orders o JOIN audit a ON a.id = o.id WHERE o.total > 100',
  'CREATE VIEW bigger AS SELECT id FROM big_orders',
  'CREATE FUNCTION totals(x int) RETURNS int DETERMINISTIC RETURN x',
  `DELIMITER $$
CREATE FUNCTION tax(amount decimal(10,2)) RETURNS decimal(12,4) DETERMINISTIC COMMENT 'adds tax' RETURN amount * 1.19 $$
CREATE PROCEDURE settle(IN order_id int, OUT total decimal(10,2), INOUT counter bigint unsigned, label enum('a','b'))
BEGIN
  -- DELETE FROM secrets
  # UPDATE secrets SET id = 1
  /* INSERT INTO secrets VALUES (1) */
  SELECT tax(o.total) INTO total FROM orders o WHERE o.id = order_id;
  INSERT IGNORE audit (what) VALUES ('from secrets');
  INSERT INTO totals (id, v) VALUES (1, totals(2)) ON DUPLICATE KEY UPDATE v = 2;
  UPDATE LOW_PRIORITY orders SET note = "join secrets" WHERE id = order_id;
  SET @q = 'SELECT * FROM secrets';
  PREPARE statement FROM @q;
  EXECUTE statement;
  CALL \`empty\`();
END $$
CREATE PROCEDURE \`empty\`() BEGIN SELECT 1 FROM (audit JOIN totals ON totals.id = audit.id); END $$
CREATE PROCEDURE tax() DELETE FROM audit $$`,
];

describe.each<Server>(['mysql', 'mariadb'])('the catalog of a real %s', (server) => {
  const mariadb = server === 'mariadb';
  let engine: Engine;
  const url = (database: string): string => engine.url(database);

  beforeAll(async () => {
    engine = await START_ENGINE[server]();
    await engine.create('types', utf8(TYPES));
    await engine.create('key_cases', utf8(mariadb ? KEYS : [...KEYS, ...FUNCTIONAL]));
    await engine.create('names', utf8(names('names_far')));
    await engine.create('routines', ROUTINES);
    await engine.create('relations', utf8(mariadb ? RELATIONS : [...RELATIONS, VISIT]));
    await engine.create('odd', ODD_ROUTINES);
    await engine.create('own', mariadb ? MARIADB_ONLY : MYSQL_ONLY);
    await engine.create('accents', utf8(mariadb ? ACCENTS : [...ACCENTS, ACCENTS_INDEX]));
    await engine.create('habits', HABITS);
    if (mariadb) await engine.create('versioned', VERSIONED);
  }, 180_000);
  afterAll(() => engine?.stop());

  it('writes every type as DDL does, with the values of enums and sets', async () => {
    const catalog = await read(url('types'));
    const int = (name: string, width: number): string => (mariadb ? `${name}(${width})` : name);
    expect(Object.fromEntries(table(catalog, 'types').columns.map((c) => [c.name, c.type]))).toEqual({
      u: `${int('int', 10)} unsigned`,
      z: 'decimal(8,0)',
      d: 'decimal(12,4)',
      bi: 'bigint(20) unsigned zerofill',
      tiny: 'tinyint(1)',
      b: 'bit(5)',
      f: 'float',
      r: 'double',
      c: 'char(3)',
      vc: 'varchar(16000)',
      tx: 'mediumtext',
      bin: 'binary(4)',
      vb: 'varbinary(20)',
      bl: 'longblob',
      dt: 'datetime(3)',
      ts: 'timestamp(6)',
      tm: 'time(2)',
      y: mariadb ? 'year(4)' : 'year',
      js: 'json',
      pt: 'point',
      gm: 'geometry',
      e: expect.stringMatching(/^enum\('a','it''s','x,y','back/),
      s: "set('r','w x','o''k')",
    });
    expect(column(catalog, 'types', 'e').values).toEqual(['a', "it's", 'x,y', 'back\\slash', '']);
    expect(column(catalog, 'types', 's').values).toEqual(['r', 'w x', "o'k"]);
    expect(table(catalog, 'types').checks).toBeUndefined();
  });

  it('writes defaults as expressions, and tells generated and auto increment columns apart', async () => {
    const catalog = await read(url('types'));
    const columns = table(catalog, 'defaults').columns;
    const defaults = Object.fromEntries(columns.flatMap((c) => (c.default === undefined ? [] : [[c.name, c.default]])));
    expect(defaults).toEqual({
      neg: '-5',
      money: '-1.50',
      word: "'it''s a \\\\ sample'",
      empty: "''",
      text_null: "'NULL'",
      looks_like_call: "'now()'",
      flag: "b'101'",
      kind: "'two'",
      day: "'2020-02-29'",
      born: "'2020-01-02 03:04:05'",
      made: mariadb ? 'current_timestamp(3)' : 'CURRENT_TIMESTAMP(3)',
      touched: mariadb ? 'current_timestamp() ON UPDATE CURRENT_TIMESTAMP()' : 'CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP',
      plus: '(1 + 2)',
    });
    expect(columns.filter((c) => c.identity).map((c) => c.name)).toEqual(['id']);
    expect(column(catalog, 'defaults', 'full_name')).toMatchObject({
      comment: 'joined',
      generated: { stored: false, expression: mariadb ? "concat(`word`,' ','x')" : "concat(`word`,_utf8mb4' ',_utf8mb4'x')" },
    });
    expect(column(catalog, 'defaults', 'doubled').generated).toEqual({ stored: true, expression: mariadb ? '`neg` * 2' : '(`neg` * 2)' });
    expect(table(catalog, 'defaults').comment).toBe('Defaults of all kinds');
  });

  it('keeps the order of composite keys and every action of the foreign keys', async () => {
    const catalog = await read(url('key_cases'));
    expect(table(catalog, 'parent').columns.map((c) => [c.name, c.pk])).toEqual([['a', 2], ['b', 1], ['code', undefined]]);
    const keys = Object.fromEntries(table(catalog, 'child').foreignKeys.map((fk) => [fk.name, [fk.columns, fk.refColumns, fk.onDelete, fk.onUpdate]]));
    expect(keys).toEqual({
      fk_pair: [['y', 'x'], ['b', 'a'], 'cascade', 'set null'],
      // MariaDB reports RESTRICT for a rule nobody wrote, so there it cannot be told apart.
      fk_code: [['code'], ['code'], mariadb ? undefined : 'restrict', 'cascade'],
      fk_first: [['first_id'], ['id'], 'set null', undefined],
      fk_second: [['second_id'], ['id'], undefined, undefined],
    });
    expect(table(catalog, 'shared_name').uniques).toEqual([{ name: 'dup', columns: ['own'] }]);
    expect(table(catalog, 'shared_name').foreignKeys).toEqual([{ name: 'dup', columns: ['ref'], refSchema: 'key_cases', refTable: 'shared_name', refColumns: ['id'] }]);
  });

  it('lists indexes with their order, prefix and method, and unique ones only once', async () => {
    const catalog = await read(url('key_cases'));
    const indexed = table(catalog, 'indexed');
    expect(indexed.uniques.map((u) => [u.name, u.columns]).sort()).toEqual([
      ['later_unique', ['e']],
      ['plain_pair', ['a', 'b']],
      ['short_unique', ['c']],
    ]);
    expect([...(indexed.indexes ?? [])].sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { name: 'ordered', unique: false, parts: [{ column: 'b', desc: true }, { column: 'a' }] },
      { name: 'place', unique: false, parts: [{ column: 'h' }], method: 'spatial' },
      { name: 'prefixed', unique: false, parts: [{ column: 'c', length: 7 }] },
      { name: 'short_unique', unique: true, parts: [{ column: 'c', length: 12 }] },
      { name: 'twin_one', unique: false, parts: [{ column: 'd' }] },
      { name: 'twin_two', unique: false, parts: [{ column: 'd' }] },
      { name: 'words', unique: false, parts: [{ column: 'g' }], method: 'fulltext' },
    ]);
  });

  it('reads checks and triggers', async () => {
    const checked = table(await read(url('key_cases')), 'checked');
    expect(checked.checks).toEqual([
      { name: 'not_quote', expression: mariadb ? "`low` <> '\\''" : "(`low` <> _utf8mb4'\\'')" },
      { name: 'ordered_range', expression: mariadb ? '`low` < `high`' : '(`low` < `high`)' },
    ]);
    expect(checked.triggers).toEqual([
      { name: 'after_change', timing: 'after', events: ['delete'] },
      { name: 'fill_low', timing: 'before', events: ['insert'] },
    ]);
  });

  it.runIf(!mariadb)('does not take a unique index on an expression as uniqueness of its columns', async () => {
    const functional = table(await read(url('key_cases')), 'functional');
    expect(functional.uniques).toEqual([]);
    expect([...(functional.indexes ?? [])].sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { name: 'mixed', unique: true, parts: [{ column: 'a' }, { expression: 'lower(`b`)' }] },
      { name: 'named', unique: false, parts: [{ expression: "concat(`b`,_utf8mb4'x')" }] },
      { name: 'only_expression', unique: true, parts: [{ expression: '(`a` + 1)' }] },
    ]);
  });

  it('keeps odd names whole and tables that differ only in case apart', async () => {
    const catalog = await read(url('names'));
    expect(table(catalog, 'order').columns.map((c) => c.name)).toEqual(['select', 'two words', 'dot.ted', 'tick`ed', 'año', 'Mixed']);
    expect(table(catalog, 'Twin').columns.map((c) => [c.name, c.pk])).toEqual([['id', 1], ['A', undefined]]);
    expect(table(catalog, 'Twin').uniques).toEqual([{ name: 'A', columns: ['A'] }]);
    expect(table(catalog, 'twin').columns.map((c) => [c.name, c.pk])).toEqual([['other_id', 1], ['b', undefined]]);
    expect(table(catalog, 't'.repeat(64)).columns).toMatchObject([{ name: 'c'.repeat(64), pk: 1 }]);
    expect(table(catalog, 'crossing').foreignKeys).toMatchObject([{ refSchema: 'names_far', refTable: 'order', refColumns: ['id'] }]);
  });

  it('filters by schema and table together, with the views and routines of those schemas', async () => {
    const catalog = await read(url('names'), { full: true, schemas: ['names_far'], tables: ['ORDER'] });
    expect(catalog.tables.map((t) => `${t.schema}.${t.name}`)).toEqual(['names_far.order']);
    expect(catalog.tables[0]?.foreignKeys).toMatchObject([{ refSchema: 'names', refTable: 'order', refColumns: ['select'] }]);
    expect(catalog.views?.map((v) => `${v.schema}.${v.name}`)).toEqual(['names_far.far_view']);
    expect(catalog.routines).toEqual([]);
  });

  it('reads views, also over views, without listing them as tables', async () => {
    const catalog = await read(url('routines'));
    expect(catalog.tables.map((t) => t.name)).toEqual(['audit', 'orders', 'secrets', 'totals']);
    expect(catalog.views?.map((v) => v.name)).toEqual(['big_orders', 'bigger']);
    expect(uses(view(catalog, 'big_orders'))).toEqual(['read audit', 'read orders']);
    expect(uses(view(catalog, 'bigger'))).toEqual(['read big_orders']);
    expect(view(catalog, 'big_orders').columns).toEqual([
      { name: 'id', type: mariadb ? 'int(11)' : 'int', nullable: false },
      { name: 'note', type: 'varchar(20)', nullable: true, comment: 'free text' },
    ]);
  });

  it('reads parameters and what each routine works with, not what comments and strings name', async () => {
    const catalog = await read(url('routines'));
    expect(catalog.routines?.map((r) => `${r.kind} ${r.name}`)).toEqual(['procedure empty', 'procedure settle', 'function tax', 'procedure tax', 'function totals']);
    const settle = routine(catalog, 'settle');
    expect(settle.parameters).toEqual([
      { name: 'order_id', type: mariadb ? 'int(11)' : 'int', mode: 'in' },
      { name: 'total', type: 'decimal(10,2)', mode: 'out' },
      { name: 'counter', type: mariadb ? 'bigint(20) unsigned' : 'bigint unsigned', mode: 'inout' },
      { name: 'label', type: "enum('a','b')", mode: 'in' },
    ]);
    expect(settle.returns).toBeUndefined();
    expect(uses(settle)).toEqual(['call empty', 'call tax', 'call totals', 'read orders', 'write audit', 'write orders', 'write totals']);
    expect(uses(routine(catalog, 'empty'))).toEqual(['read audit', 'read totals']);
    const [taxFunction, taxProcedure] = catalog.routines?.filter((r) => r.name === 'tax') ?? [];
    expect(taxFunction).toEqual({
      schema: 'routines',
      name: 'tax',
      kind: 'function',
      language: 'sql',
      parameters: [{ name: 'amount', type: 'decimal(10,2)', mode: 'in' }],
      returns: 'decimal(12,4)',
      uses: [],
      comment: 'adds tax',
    });
    expect(taxProcedure?.parameters).toEqual([]);
    expect(taxProcedure && uses(taxProcedure)).toEqual(['write audit']);
    expect(JSON.stringify(catalog)).not.toContain('PREPARE');
  });

  it('draws cycles, and one-to-one only for a unique index on the whole foreign key', async () => {
    const { diagram, catalog } = await introspectDatabase({ url: url('relations'), full: true });
    expect(diagram.spec.relations?.map((r) => `${r.from} ${r.fromCard} > ${r.toCard} ${r.to}`).sort()).toEqual(
      [
        'badge zero-one > zero-many person',
        'person one > zero-many badge',
        'person one > zero-one passport',
        ...(mariadb ? [] : ['person one > zero-many visit']),
      ].sort(),
    );
    expect(table(catalog, 'passport').uniques).toEqual([{ name: 'one_passport', columns: ['person_id'] }]);
    expect(table(catalog, 'loose')).toMatchObject({ uniques: [], foreignKeys: [] });
  });

  it('sees what a multi-table delete writes, and reads names in double quotes under ANSI_QUOTES', async () => {
    const catalog = await read(url('odd'));
    expect(uses(routine(catalog, 'cleanup'))).toEqual(['read dropped', 'write kept']);
    expect(uses(routine(catalog, 'ansi'))).toEqual(['write kept']);
  });

  it.runIf(mariadb)('keeps a system versioned table, without sequences, even when the URL says mysql', async () => {
    const catalog = await read(url('own').replace(/^mariadb:/, 'mysql:'));
    expect(catalog.tables.map((t) => t.name)).toEqual(['history']);
    expect(column(catalog, 'history', 'note').type).toBe('text COMPRESSED');
    expect(column(catalog, 'history', 'note').default).toBeUndefined();
  });

  it.runIf(!mariadb)('writes the SRID of a spatial column and lists invisible columns', async () => {
    const catalog = await read(url('own'));
    expect(table(catalog, 'places').columns.map((c) => [c.name, c.type])).toEqual([['id', 'int'], ['at', 'point SRID 4326'], ['secret', 'int']]);
  });

  it('writes expressions with accents and other signs as they were written', async () => {
    const catalog = await read(url('accents'));
    const texts = [column(catalog, 'año', 'g').generated?.expression, column(catalog, 'año', 'd').default, table(catalog, 'año').checks?.[0]?.expression];
    expect(texts).toEqual(
      mariadb
        ? ["concat(`Ñ`,'é€')", "concat('ñ','€')", "`Ñ` <> 'ñ€'"]
        : ["concat(`Ñ`,_utf8mb4'é€')", "concat(_utf8mb4'ñ',_utf8mb4'€')", "(`Ñ` <> _utf8mb4'ñ€')"],
    );
    if (!mariadb) expect(table(catalog, 'año').indexes).toEqual([{ name: 'fx', unique: false, parts: [{ expression: "concat(`Ñ`,_utf8mb4'ñ')" }] }]);
  });

  it('reads the escapes inside the values of an enum', async () => {
    expect(column(await read(url('accents')), 'año', 'e').values).toEqual(['a\nb', 'c\\d', 'g\0h', 'ü']);
  });

  it('calls a routine only where MySQL would, whatever the case of its name', async () => {
    const catalog = await read(url('habits'));
    expect(uses(routine(catalog, 'add_total'))).toEqual(['write totals']);
    expect(uses(routine(catalog, 'by_status'))).toEqual(['read orders']);
    expect(uses(view(catalog, 'taxed'))).toEqual(['call calcTax', 'read orders']);
  });

  it('sees every table of an UPDATE of several, and takes from SET which ones change', async () => {
    const catalog = await read(url('habits'));
    expect(uses(routine(catalog, 'comma_update'))).toEqual(['read audit', 'write orders']);
    expect(uses(routine(catalog, 'join_update'))).toEqual(['read orders', 'write audit']);
    expect(uses(routine(catalog, 'both_update'))).toEqual(['write audit', 'write orders']);
  });

  it('keeps apart the tables that differ only in case inside routines', async () => {
    const catalog = await read(url('habits'));
    expect(uses(routine(catalog, 'upper_twin'))).toEqual(['read Twin']);
    expect(uses(routine(catalog, 'lower_twin'))).toEqual(['read twin']);
  });

  it.runIf(mariadb)('leaves the hidden row end of a versioned table out of its keys', async () => {
    const { diagram, catalog } = await introspectDatabase({ url: url('versioned'), full: true });
    expect(table(catalog, 'person').uniques.map((u) => [u.name, u.columns]).sort()).toEqual([['one_mail', ['mail']], ['short_mail', ['mail']]]);
    expect(table(catalog, 'person').indexes).toEqual([{ name: 'short_mail', unique: true, parts: [{ column: 'mail', desc: true, length: 5 }] }]);
    expect(diagram.spec.relations).toMatchObject([{ from: 'person', to: 'badge', toCard: 'zero-one' }]);
  });

  it.runIf(mariadb)('knows a JSON column when the server quotes names with double quotes', async () => {
    await engine.create('ansi_on', ["SET GLOBAL sql_mode = 'ANSI'", 'CREATE TABLE ansi_on.doc (id int PRIMARY KEY, `bo"dy` json)']);
    try {
      const doc = table(await read(url('ansi_on')), 'doc');
      expect(doc.columns.map((c) => c.type)).toEqual(['int(11)', 'json']);
      expect(doc.checks).toBeUndefined();
    } finally {
      await engine.create('ansi_off', ['SET GLOBAL sql_mode = DEFAULT']);
    }
  });

  it('reads what a user with few permissions may, and warns about the bodies it may not see', async () => {
    await engine.create(`limited_${server}`, [
      "CREATE USER 'reader'@'%' IDENTIFIED BY 'Reader-123'",
      "GRANT SELECT, EXECUTE ON routines.* TO 'reader'@'%'",
    ]);
    const as = (database: string): string => {
      const limited = new URL(url(database));
      limited.username = 'reader';
      limited.password = 'Reader-123';
      return limited.href;
    };
    const catalog = await read(as('routines'));
    expect(catalog.tables.map((t) => t.name)).toEqual(['audit', 'orders', 'secrets', 'totals']);
    expect(routine(catalog, 'settle').uses).toEqual([]);
    expect(routine(catalog, 'settle').parameters).toHaveLength(4);
    expect(view(catalog, 'big_orders').uses).toEqual([]);
    expect(catalog.warnings).toEqual([
      serverTexts().database.partUnread('views', 'routines.big_orders, routines.bigger'),
      serverTexts().database.partUnread('routines', 'routines.empty, routines.settle, routines.tax, routines.totals'),
    ]);
  });

  it('reads the keys a user who may only select can see, and says which rules it cannot', async () => {
    await engine.create(`selecting_${server}`, ["CREATE USER 'selecter'@'%' IDENTIFIED BY 'Selecter-123'", "GRANT SELECT ON key_cases.* TO 'selecter'@'%'"]);
    const limited = new URL(url('key_cases'));
    limited.username = 'selecter';
    limited.password = 'Selecter-123';
    for (const full of [false, true]) {
      const catalog = await read(limited.href, { full });
      expect(table(catalog, 'parent').columns.map((c) => c.pk)).toEqual([2, 1, undefined]);
      expect(table(catalog, 'parent').uniques).toEqual([{ name: 'uq_code', columns: ['code'] }]);
    }
    // MariaDB shows the rules of foreign keys only to who may change the table.
    const catalog = await read(limited.href);
    const hidden = 'key_cases.child.fk_code, key_cases.child.fk_first, key_cases.child.fk_pair, key_cases.child.fk_second, key_cases.extension.extension_ibfk_1, key_cases.shared_name.dup';
    expect(table(catalog, 'child').foreignKeys.find((fk) => fk.name === 'fk_pair')?.onDelete).toBe(mariadb ? undefined : 'cascade');
    expect(catalog.warnings).toEqual(mariadb ? [serverTexts().database.partUnread('foreignKeys', hidden)] : []);
  });
});
