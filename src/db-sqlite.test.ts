import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';
import { speakIn } from './i18n/request-lang.js';
import { introspectDatabase, type DbSource } from './db-introspect.js';
import type { Catalog, CatalogTable, CatalogView } from './discover/db/catalog.js';

const folder = mkdtempSync(join(tmpdir(), 'oak-sqlite-'));
const open: DatabaseSync[] = [];
let files = 0;

afterAll(() => {
  for (const db of open) db.close();
  rmSync(folder, { recursive: true, force: true });
});

function fileWith(sql: string, keepOpen = false): string {
  const path = join(folder, `case${++files}.db`);
  // Not defensive: one case writes a broken virtual table straight into sqlite_master.
  const db = new DatabaseSync(path, { defensive: false });
  try {
    db.exec(sql);
  } finally {
    if (keepOpen) open.push(db);
    else db.close();
  }
  return path;
}

const read = (sql: string, source: Partial<DbSource> = {}) => introspectDatabase({ sqlitePath: fileWith(sql), full: true, ...source });

function found<T extends { name: string }>(list: readonly T[] | undefined, name: string): T {
  const item = list?.find((entry) => entry.name === name);
  if (!item) throw new Error(`missing ${name}`);
  return item;
}

const table = (catalog: Catalog, name: string): CatalogTable => found(catalog.tables, name);
const view = (catalog: Catalog, name: string): CatalogView => found(catalog.views, name);
const tableNames = (catalog: Catalog): string[] => catalog.tables.map((entry) => entry.name);
const relations = (result: Awaited<ReturnType<typeof read>>) =>
  (result.diagram.spec.relations ?? []).map((r) => `${r.from}(${r.fromColumns?.join()}) ${r.fromCard}-${r.toCard} ${r.to}(${r.toColumns?.join()})`).sort();

describe('SQLite columns', () => {
  it('keeps declared types as written, and none for a column without one', async () => {
    const { catalog } = await read(`
      CREATE TABLE t (a VARCHAR(40), b decimal(12, 2), c UNSIGNED BIG INT, d, e "my type", f DOUBLE PRECISION, g DATETIME(6))`);
    expect(table(catalog, 't').columns.map((c) => c.type)).toEqual(['VARCHAR(40)', 'decimal(12, 2)', 'UNSIGNED BIG INT', '', 'my type', 'DOUBLE PRECISION', 'DATETIME(6)']);
  });

  it('reads defaults with quotes, signs, expressions and comments around them', async () => {
    const { catalog } = await read(`
      CREATE TABLE t (
        a TEXT DEFAULT 'it''s, (not) a -- comment',
        b INT DEFAULT -5,
        c TEXT DEFAULT ('x' || 'y'), -- trailing
        d TEXT DEFAULT CURRENT_TIMESTAMP,
        e INT DEFAULT NULL,
        f BLOB DEFAULT x'00ff',
        g INT
      )`);
    expect(table(catalog, 't').columns.map((c) => c.default)).toEqual(["'it''s, (not) a -- comment'", '-5', "'x' || 'y'", 'CURRENT_TIMESTAMP', 'NULL', "x'00ff'", undefined]);
  });

  it('reads stored and virtual generated columns, which table_info leaves out', async () => {
    const { catalog } = await read(`
      CREATE TABLE t (
        price REAL,
        qty INT,
        total REAL GENERATED ALWAYS AS (round(price * qty, 2) /* cents, two */) STORED,
        label TEXT AS (CASE WHEN qty > 1 THEN 'many, )' ELSE 'one' END),
        "cast" TEXT DEFAULT (CAST(1 AS TEXT))
      )`);
    expect(table(catalog, 't').columns.map((c) => [c.name, c.type, c.generated])).toEqual([
      ['price', 'REAL', undefined],
      ['qty', 'INT', undefined],
      ['total', 'REAL', { expression: 'round(price * qty, 2)', stored: true }],
      ['label', 'TEXT', { expression: "CASE WHEN qty > 1 THEN 'many, )' ELSE 'one' END", stored: false }],
      ['cast', 'TEXT', undefined],
    ]);
  });

  it('tells the rowid alias from a primary key that only looks like it', async () => {
    const { catalog } = await read(`
      CREATE TABLE alias (id integer PRIMARY KEY, x INT);
      CREATE TABLE auto (id INTEGER PRIMARY KEY AUTOINCREMENT);
      CREATE TABLE table_level (id INTEGER, PRIMARY KEY (id DESC));
      CREATE TABLE short_int (id INT PRIMARY KEY);
      CREATE TABLE descending (id INTEGER PRIMARY KEY DESC);
      CREATE TABLE no_rowid (id INTEGER PRIMARY KEY) WITHOUT ROWID;
      CREATE TABLE text_key (code TEXT PRIMARY KEY);
      CREATE TABLE strict_key (code TEXT PRIMARY KEY, n INTEGER NOT NULL) STRICT`);
    const id = (name: string) => {
      const [column] = table(catalog, name).columns;
      return [column?.identity ?? false, column?.nullable, column?.pk];
    };
    expect(id('alias')).toEqual([true, false, 1]);
    expect(id('auto')).toEqual([true, false, 1]);
    expect(id('table_level')).toEqual([true, false, 1]);
    expect(id('short_int')).toEqual([false, true, 1]);
    expect(id('descending')).toEqual([false, true, 1]);
    expect(id('no_rowid')).toEqual([false, false, 1]);
    expect(id('text_key')).toEqual([false, true, 1]);
    expect(id('strict_key')).toEqual([false, false, 1]);
    expect(tableNames(catalog)).not.toContain('sqlite_sequence');
  });
});

describe('SQLite keys and relations', () => {
  it('orders a composite primary key and a composite foreign key by their declarations', async () => {
    const result = await read(`
      CREATE TABLE parent (a INT NOT NULL, b INT NOT NULL, PRIMARY KEY (b, a));
      CREATE TABLE child (
        x INT NOT NULL, y INT NOT NULL, one INT REFERENCES Parent, two INT,
        CONSTRAINT "to parent" FOREIGN KEY (y, x) REFERENCES PARENT (A, B) ON DELETE CASCADE ON UPDATE SET NULL,
        FOREIGN KEY (x, y) REFERENCES parent
      )`);
    expect(table(result.catalog, 'parent').columns.map((c) => c.pk)).toEqual([2, 1]);
    expect(table(result.catalog, 'child').foreignKeys).toEqual([
      { columns: ['one'], refSchema: 'main', refTable: 'parent', refColumns: ['b'] },
      { name: 'to parent', columns: ['y', 'x'], refSchema: 'main', refTable: 'parent', refColumns: ['a', 'b'], onDelete: 'cascade', onUpdate: 'set null' },
      { columns: ['x', 'y'], refSchema: 'main', refTable: 'parent', refColumns: ['b', 'a'] },
    ]);
  });

  it('reads every action, a self reference, a cycle and a key that is also the primary key', async () => {
    const result = await read(`
      CREATE TABLE a (id INTEGER PRIMARY KEY, b_id INT REFERENCES b (id) ON DELETE RESTRICT, parent INT REFERENCES a ON DELETE SET DEFAULT);
      CREATE TABLE b (id INTEGER PRIMARY KEY, a_id INT NOT NULL REFERENCES a ON DELETE NO ACTION ON UPDATE CASCADE);
      CREATE TABLE profile (a_id INTEGER PRIMARY KEY REFERENCES a)`);
    const actions = (name: string) => table(result.catalog, name).foreignKeys.map((fk) => [fk.columns[0], fk.onDelete, fk.onUpdate]);
    expect(actions('a')).toEqual([
      ['b_id', 'restrict', undefined],
      ['parent', 'set default', undefined],
    ]);
    expect(actions('b')).toEqual([['a_id', undefined, 'cascade']]);
    expect(relations(result)).toEqual(['a(id) one-zero-one profile(a_id)', 'a(id) one-zero-many b(a_id)', 'a(id) zero-one-zero-many a(parent)', 'b(id) zero-one-zero-many a(b_id)'].sort());
  });

  it('marks unique only what a whole index over plain columns guarantees', async () => {
    const result = await read(`
      CREATE TABLE u (id INTEGER PRIMARY KEY, a TEXT, b TEXT, c TEXT, d TEXT, e TEXT, f TEXT, CONSTRAINT uq_ab UNIQUE (b, a), UNIQUE (f));
      CREATE UNIQUE INDEX plain_c ON u (c);
      CREATE UNIQUE INDEX partial_d ON u (d) WHERE d IS NOT NULL;
      CREATE UNIQUE INDEX mixed_e ON u (e, lower(a));
      CREATE TABLE by_c (c TEXT NOT NULL REFERENCES u (c));
      CREATE UNIQUE INDEX one_c ON by_c (c);
      CREATE TABLE by_d (d TEXT NOT NULL REFERENCES u (c));
      CREATE UNIQUE INDEX some_d ON by_d (d) WHERE d <> '';
      CREATE TABLE by_e (e TEXT REFERENCES u (c));
      CREATE UNIQUE INDEX set_e ON by_e (e) WHERE e IS NOT NULL`);
    expect(table(result.catalog, 'u').uniques).toEqual([{ name: 'plain_c', columns: ['c'] }, { name: 'uq_ab', columns: ['b', 'a'] }, { columns: ['f'] }]);
    expect(relations(result)).toEqual(['u(c) one-zero-many by_d(d)', 'u(c) one-zero-one by_c(c)', 'u(c) zero-one-zero-one by_e(e)']);
  });

  it('gives each of two foreign keys over the same column its own name', async () => {
    const { catalog } = await read(`
      CREATE TABLE p (id INTEGER PRIMARY KEY);
      CREATE TABLE c (x INT, CONSTRAINT soft FOREIGN KEY (x) REFERENCES p (id), CONSTRAINT hard FOREIGN KEY (x) REFERENCES p (id) ON DELETE CASCADE)`);
    expect(table(catalog, 'c').foreignKeys.map((fk) => [fk.name, fk.onDelete])).toEqual([['soft', undefined], ['hard', 'cascade']]);
  });

  it('takes a unique index on the rowid alias', async () => {
    const { catalog } = await read('CREATE TABLE t (id INTEGER PRIMARY KEY, n INT); CREATE UNIQUE INDEX again ON t (id, n)');
    expect(table(catalog, 't').uniques).toEqual([{ name: 'again', columns: ['id', 'n'] }]);
    expect(table(catalog, 't').indexes).toEqual([{ name: 'again', unique: true, parts: [{ column: 'id' }, { column: 'n' }] }]);
  });

  it('keeps a key to a missing table without inventing its columns', async () => {
    const result = await read('CREATE TABLE t (x INT REFERENCES gone, y INT REFERENCES gone (id))');
    expect(table(result.catalog, 't').foreignKeys).toEqual([
      { columns: ['x'], refSchema: 'main', refTable: 'gone', refColumns: [] },
      { columns: ['y'], refSchema: 'main', refTable: 'gone', refColumns: ['id'] },
    ]);
    expect(result.warnings).toHaveLength(2);
    expect(result.warnings[0]).toContain('main.gone');
  });
});

describe('SQLite indexes, checks and triggers', () => {
  it('reads the order, direction, expressions and condition of each index', async () => {
    const { catalog } = await read(`
      CREATE TABLE "order items" (a TEXT, "b c" TEXT, d INT, UNIQUE (d), PRIMARY KEY (a));
      CREATE INDEX "odd""name" ON "order items" (d DESC, lower("b c") || ', )' ASC, a COLLATE nocase DESC, coalesce(d, 0) DESC)
        WHERE a <> 'where (' AND d > 0;
      CREATE INDEX twin1 ON "order items" ("b c", a);
      CREATE INDEX [twin2] ON [order items] ([b c], a)`);
    const parts = [{ column: 'b c' }, { column: 'a' }];
    expect(table(catalog, 'order items').indexes).toEqual([
      {
        name: 'odd"name',
        unique: false,
        parts: [{ column: 'd', desc: true }, { expression: `lower("b c") || ', )'` }, { column: 'a', desc: true }, { expression: 'coalesce(d, 0)', desc: true }],
        where: "a <> 'where (' AND d > 0",
      },
      { name: 'twin1', unique: false, parts },
      { name: 'twin2', unique: false, parts },
    ]);
  });

  it('reads named and unnamed checks of columns and of the table', async () => {
    const { catalog } = await read(`
      CREATE TABLE t (
        "check" INT CHECK ("check" > 0),
        b TEXT CONSTRAINT b_len NOT NULL CHECK (length(b) IN (1, 2)) CONSTRAINT b_set CHECK (b <> ')'),
        CONSTRAINT both CHECK (
          "check" < 10 -- at most
          OR b = 'check (x)'
        ),
        CHECK ("check" <> 3)
      )`);
    expect(table(catalog, 't').checks).toEqual([
      { expression: '"check" > 0' },
      { expression: 'length(b) IN (1, 2)' },
      { name: 'b_set', expression: "b <> ')'" },
      { name: 'both', expression: `"check" < 10 OR b = 'check (x)'` },
      { expression: '"check" <> 3' },
    ]);
  });

  it('reads when each trigger runs and never keeps its body', async () => {
    const { catalog } = await read(`
      CREATE TABLE Items (a INT);
      CREATE TRIGGER t1 AFTER UPDATE OF a ON items BEGIN SELECT 'secret-token'; END;
      CREATE TRIGGER IF NOT EXISTS "t2 before" INSERT ON items BEGIN SELECT 1; END;
      CREATE TRIGGER main.t3 BEFORE DELETE ON items WHEN old.a > 0 BEGIN SELECT 1; END`);
    expect(table(catalog, 'Items').triggers).toEqual([
      { name: 't1', timing: 'after', events: ['update'] },
      { name: 't2 before', timing: 'before', events: ['insert'] },
      { name: 't3', timing: 'before', events: ['delete'] },
    ]);
    expect(JSON.stringify(catalog)).not.toContain('secret-token');
  });
});

describe('SQLite views and virtual tables', () => {
  const sql = `
    CREATE TABLE orders (id INTEGER PRIMARY KEY, total REAL);
    CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT);
    CREATE VIEW big ("order id", total) AS
      WITH customers AS (SELECT 1 AS id) SELECT o.id, o.total /* FROM customers */ FROM Orders o, customers WHERE o.total > 100;
    CREATE VIEW bigger AS SELECT * FROM big WHERE total > (SELECT max(total) FROM [orders]) AND 'FROM customers' <> '';
    CREATE VIRTUAL TABLE notes USING fts5(title, body);
    CREATE VIRTUAL TABLE area USING rtree(id, low, high)`;

  it('reads a bracket right after a word as a quoted name, as SQLite does', async () => {
    const { catalog } = await read('CREATE TABLE orders (id INT); CREATE VIEW tight AS SELECT id FROM[orders]');
    expect(view(catalog, 'tight').uses).toEqual([{ schema: 'main', name: 'orders', access: 'read' }]);
  });

  it('reads view columns and what each view uses, also views over views', async () => {
    const { catalog } = await read(sql);
    expect(view(catalog, 'big').columns).toEqual([
      { name: 'order id', type: 'INTEGER', nullable: true },
      { name: 'total', type: 'REAL', nullable: true },
    ]);
    expect(view(catalog, 'big').uses).toEqual([{ schema: 'main', name: 'orders', access: 'read' }]);
    expect(view(catalog, 'bigger').uses).toEqual([
      { schema: 'main', name: 'big', access: 'read' },
      { schema: 'main', name: 'orders', access: 'read' },
    ]);
    expect(catalog.routines).toEqual([]);
  });

  it('leaves out the shadow tables and hidden columns of virtual tables', async () => {
    const { catalog, warnings } = await read(sql);
    expect(tableNames(catalog)).toEqual(['area', 'customers', 'notes', 'orders']);
    expect(table(catalog, 'notes').columns.map((c) => c.name)).toEqual(['title', 'body']);
    expect(table(catalog, 'area').columns.map((c) => c.name)).toEqual(['id', 'low', 'high']);
    expect(warnings).toEqual([]);
  });

  it('keeps the views that touch the filtered tables', async () => {
    const source = { tables: ['ORDERS'] };
    const { catalog } = await read(sql, source);
    expect(tableNames(catalog)).toEqual(['orders']);
    expect(catalog.views?.map((v) => v.name)).toEqual(['big', 'bigger']);
    expect((await read(sql, { tables: ['customers'] })).catalog.views).toEqual([]);
    const other = await read(sql, { schemas: ['temp'], tables: ['orders'] });
    expect([other.catalog.tables, other.catalog.views]).toEqual([[], []]);
  });

  it('warns about a view or a virtual table it cannot open, and reads the rest', async () => {
    const { catalog, warnings } = await read(`
      CREATE TABLE gone (a INT);
      CREATE TABLE kept (a INT);
      CREATE INDEX kept_a ON kept (a);
      CREATE VIEW broken AS SELECT * FROM gone;
      CREATE VIEW fine AS SELECT a FROM kept;
      DROP TABLE gone;
      PRAGMA writable_schema = ON;
      INSERT INTO sqlite_master VALUES ('table', 'alien', 'alien', 0, 'CREATE VIRTUAL TABLE alien USING no_such_module(x)')`);
    expect(tableNames(catalog)).toEqual(['kept']);
    expect(table(catalog, 'kept').indexes?.map((index) => index.name)).toEqual(['kept_a']);
    // One view that cannot be opened must not cost the others the names of their columns.
    expect(catalog.views?.map((v) => [v.name, v.columns.map((c) => c.name)])).toEqual([['broken', []], ['fine', ['a']]]);
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('no_such_module');
    expect(warnings[1]).toContain('gone');
  });
});

describe('SQLite names and files', () => {
  it('reads foreign keys past the table filter, and names in every quoting', async () => {
    const long = 'n'.repeat(200);
    const { catalog } = await read(
      `CREATE TABLE "Ñandú.data" ("select" TEXT PRIMARY KEY);
       CREATE TABLE "ñandú.data" (other INT);
       CREATE TABLE \`say "hi"\` ([a b] TEXT REFERENCES "Ñandú.data", '${long}' INT CHECK ([a b] <> ''), UNIQUE ('${long}'))`,
      { tables: ['say "hi"'] },
    );
    const only = table(catalog, 'say "hi"');
    expect(only.foreignKeys).toEqual([{ columns: ['a b'], refSchema: 'main', refTable: 'Ñandú.data', refColumns: ['select'] }]);
    expect(only.uniques).toEqual([{ columns: [long] }]);
    expect(only.checks).toEqual([{ expression: "[a b] <> ''" }]);
  });

  it('reads a WAL database that another connection still writes', async () => {
    const path = fileWith('PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0; CREATE TABLE pending (id INTEGER PRIMARY KEY)', true);
    const { catalog, warnings } = await introspectDatabase({ sqlitePath: path, full: true });
    expect(tableNames(catalog)).toEqual(['pending']);
    expect(warnings).toEqual([]);
  });

  it('waits for a program that writes for a moment', async () => {
    const path = fileWith('CREATE TABLE t (id INTEGER PRIMARY KEY)');
    const script = `const db = new (require('node:sqlite').DatabaseSync)(process.argv[1]); db.exec('BEGIN EXCLUSIVE'); console.log('locked'); setTimeout(() => { db.exec('COMMIT'); db.close(); }, 400);`;
    const writer = spawn(process.execPath, ['-e', script, path], { stdio: ['ignore', 'pipe', 'ignore'] });
    const ended = once(writer, 'exit');
    await once(writer.stdout, 'data');
    expect(tableNames((await introspectDatabase({ sqlitePath: path })).catalog)).toEqual(['t']);
    await ended;
  });

  it.each([
    ['file:', '?connection_limit=1'],
    ['sqlite://', '?mode=ro'],
    ['sqlite:', ''],
  ])('takes a %s URL with the query "%s" that other programs read', async (scheme, query) => {
    const path = fileWith('CREATE TABLE t (id INTEGER PRIMARY KEY)');
    expect(tableNames((await introspectDatabase({ url: `${scheme}${path}${query}` })).catalog)).toEqual(['t']);
  });

  it('names the file it cannot read', async () => {
    const path = join(folder, 'missing.db');
    await expect(introspectDatabase({ sqlitePath: path })).rejects.toThrow(`${path}: unable to open database file`);
  });

  it.skipIf(process.getuid?.() === 0)('says what to do with a WAL file in a folder it may not write', async () => {
    const closed = join(folder, 'closed');
    mkdirSync(closed);
    const path = join(closed, 'wal.db');
    copyFileSync(fileWith('PRAGMA journal_mode = WAL; CREATE TABLE t (id INTEGER PRIMARY KEY)'), path);
    chmodSync(closed, 0o555);
    try {
      await expect(speakIn('en', () => introspectDatabase({ sqlitePath: path }))).rejects.toThrow(/wal\.db: attempt to write a readonly database\. The database uses WAL/);
    } finally {
      chmodSync(closed, 0o755);
    }
  });
});
