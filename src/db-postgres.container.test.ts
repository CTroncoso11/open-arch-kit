import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { introspectDatabase, type DbSource } from './db-introspect.js';
import type { Catalog, CatalogColumn, CatalogRoutine, CatalogTable, CatalogView } from './discover/db/catalog.js';
import { START_ENGINE, type Engine } from './test-utils/engines.js';

/** What a naive reader of a real PostgreSQL gets wrong. `npm run test:no-docker` leaves this file out. */

let engine: Engine;
beforeAll(async () => {
  engine = await START_ENGINE.postgres();
}, 180_000);
afterAll(() => engine?.stop());

type Read = Awaited<ReturnType<typeof introspectDatabase>>;

const read = (database: string, options: Omit<DbSource, 'url'> = {}): Promise<Read> => introspectDatabase({ url: engine.url(database), full: true, ...options });

async function build(database: string, batches: readonly string[], options: Omit<DbSource, 'url'> = {}): Promise<Read> {
  await engine.create(database, batches);
  return read(database, options);
}

function named<T extends { name: string }>(list: readonly T[] | undefined, name: string): T {
  const found = list?.find((entry) => entry.name === name);
  if (!found) throw new Error(`${name} is missing from ${list?.map((entry) => entry.name).join(', ')}`);
  return found;
}

const tableOf = (catalog: Catalog, name: string): CatalogTable => named(catalog.tables, name);
const viewOf = (catalog: Catalog, name: string): CatalogView => named(catalog.views, name);
const routineOf = (catalog: Catalog, name: string): CatalogRoutine => named(catalog.routines, name);
const columnOf = (catalog: Catalog, table: string, column: string): CatalogColumn => named(tableOf(catalog, table).columns, column);
const typesOf = (columns: readonly CatalogColumn[]): string[] => columns.map((column) => `${column.name}: ${column.type}`);
const usesOf = (of: CatalogView | CatalogRoutine): string[] => of.uses.map((use) => `${use.access} ${use.schema}.${use.name}`).sort();
const relationsOf = (result: Read): string[] =>
  (result.diagram.spec.relations ?? []).filter((r) => r.fromColumns).map((r) => `${r.from} > ${r.to} [${r.fromColumns?.join(',')} > ${r.toColumns?.join(',')}] ${r.toCard}`).sort();

describe('types', () => {
  let catalog: Catalog;
  beforeAll(async () => {
    ({ catalog } = await build('types', [
      `CREATE SCHEMA other;
       CREATE TYPE mood AS ENUM ('sad', 'it''s ok', 'happy');
       CREATE DOMAIN positive AS integer NOT NULL CHECK (VALUE > 0);
       CREATE DOMAIN feeling AS mood;
       CREATE TYPE pair AS (a integer, b text);
       CREATE TYPE span AS RANGE (subtype = float8);
       CREATE TYPE other.color AS ENUM ('red');
       CREATE TABLE sample (
         a numeric(10,0), b numeric(12,4), c numeric, d numeric(3,-2),
         e varchar(10485760), f varchar, g char(3), h "char", i text,
         j bit(8), k bit varying(16),
         l time(3), m timestamp(0) with time zone, n interval(2), o interval year to month, p time with time zone,
         q integer[], r varchar(10)[], s integer[][], t mood, u mood[], v positive, w feeling,
         x pair, y span, z other.color,
         aa json, ab jsonb, ac xml, ad point, ae polygon, af double precision, ag real, ah int8, ai int2, aj uuid, ak inet, al bytea
       )`,
    ]));
  });

  it('writes every type as it would be written in DDL', () => {
    expect(tableOf(catalog, 'sample').columns.map((c) => c.type)).toEqual([
      'numeric(10,0)', 'numeric(12,4)', 'numeric', 'numeric(3,-2)',
      'character varying(10485760)', 'character varying', 'character(3)', '"char"', 'text',
      'bit(8)', 'bit varying(16)',
      'time(3) without time zone', 'timestamp(0) with time zone', 'interval(2)', 'interval year to month', 'time with time zone',
      'integer[]', 'character varying(10)[]', 'integer[][]', 'mood', 'mood[]', 'positive', 'feeling',
      'pair', 'span', 'other.color',
      'json', 'jsonb', 'xml', 'point', 'polygon', 'double precision', 'real', 'bigint', 'smallint', 'uuid', 'inet', 'bytea',
    ]);
  });

  it('gives the values of enums, also through a domain and in another schema, but not of arrays of them', () => {
    const values = ['sad', "it's ok", 'happy'];
    expect(columnOf(catalog, 'sample', 't').values).toEqual(values);
    expect(columnOf(catalog, 'sample', 'w').values).toEqual(values);
    expect(columnOf(catalog, 'sample', 'z').values).toEqual(['red']);
    expect(columnOf(catalog, 'sample', 'u').values).toBeUndefined();
  });

  it('takes a column of a NOT NULL domain as not nullable', () => {
    expect(columnOf(catalog, 'sample', 'v').nullable).toBe(false);
    expect(columnOf(catalog, 'sample', 'a').nullable).toBe(true);
  });

  it('leaves out the functions that the engine makes for a range type', () => {
    expect(catalog.routines).toEqual([]);
  });
});

describe('columns', () => {
  let catalog: Catalog;
  beforeAll(async () => {
    ({ catalog } = await build('columns', [
      `CREATE SEQUENCE shared_numbers;
       CREATE TABLE item (
         id serial,
         big bigserial,
         always_id integer GENERATED ALWAYS AS IDENTITY,
         default_id integer GENERATED BY DEFAULT AS IDENTITY,
         shared integer NOT NULL DEFAULT nextval('shared_numbers'),
         negative integer DEFAULT -5,
         quoted text DEFAULT 'it''s',
         moment timestamptz DEFAULT now(),
         price numeric(10,2) NOT NULL,
         doubled numeric GENERATED ALWAYS AS (price * 2) STORED,
         tripled numeric GENERATED ALWAYS AS (price * 3) VIRTUAL,
         dropped integer,
         note text
       );
       ALTER TABLE item DROP COLUMN dropped;
       COMMENT ON TABLE item IS 'Things, with "quotes"';
       COMMENT ON COLUMN item.note IS 'two
lines'`,
    ]));
  });

  const rest = (name: string): Omit<CatalogColumn, 'name' | 'type' | 'nullable'> => {
    const { name: _name, type: _type, nullable: _nullable, ...other } = columnOf(catalog, 'item', name);
    return other;
  };

  it('tells numbered columns, serial or identity, from a default taken from a sequence of its own', () => {
    for (const name of ['id', 'big', 'always_id', 'default_id']) expect(rest(name)).toEqual({ identity: true });
    expect(columnOf(catalog, 'item', 'id').type).toBe('integer');
    expect(columnOf(catalog, 'item', 'big').type).toBe('bigint');
    expect(rest('shared')).toEqual({ default: "nextval('shared_numbers'::regclass)" });
  });

  it('keeps defaults as the engine writes them', () => {
    expect(rest('negative')).toEqual({ default: "'-5'::integer" });
    expect(rest('quoted')).toEqual({ default: "'it''s'::text" });
    expect(rest('moment')).toEqual({ default: 'now()' });
  });

  it('tells stored from virtual generated columns, which have no default', () => {
    expect(rest('doubled')).toEqual({ generated: { expression: 'price * 2::numeric', stored: true } });
    expect(rest('tripled')).toEqual({ generated: { expression: 'price * 3::numeric', stored: false } });
  });

  it('reads comments and leaves dropped columns out', () => {
    expect(tableOf(catalog, 'item').comment).toBe('Things, with "quotes"');
    expect(rest('note')).toEqual({ comment: 'two\nlines' });
    expect(tableOf(catalog, 'item').columns.map((c) => c.name)).not.toContain('dropped');
  });
});

describe('keys and indexes', () => {
  let result: Read;
  beforeAll(async () => {
    result = await build('keys', [
      `CREATE TABLE parent (
         b integer, a integer, code text, email text, nick text, tag text, label text, x integer, y integer, during int4range,
         CONSTRAINT parent_pk PRIMARY KEY (a, b),
         CONSTRAINT parent_code_key UNIQUE (code) DEFERRABLE INITIALLY DEFERRED,
         CONSTRAINT parent_x_y_key UNIQUE NULLS NOT DISTINCT (y, x),
         CONSTRAINT parent_during_excl EXCLUDE USING gist (during WITH &&) WHERE (x > 0)
       );
       CREATE UNIQUE INDEX parent_email_uq ON parent (email);
       CREATE UNIQUE INDEX parent_nick_partial ON parent (nick) WHERE x > 0;
       CREATE UNIQUE INDEX parent_tag_lower ON parent (lower(tag));
       CREATE UNIQUE INDEX parent_label_cover ON parent (label) INCLUDE (x, y);
       CREATE INDEX parent_mixed ON parent (y DESC, lower(tag), a) WHERE nick IS NOT NULL;
       CREATE INDEX parent_hash ON parent USING hash (tag);
       CREATE INDEX parent_tag_1 ON parent (tag);
       CREATE INDEX parent_tag_2 ON parent (tag);
       CREATE TABLE by_email (id integer PRIMARY KEY, email text REFERENCES parent (email));
       CREATE UNIQUE INDEX by_email_uq ON by_email (email);
       CREATE TABLE by_nick (id integer PRIMARY KEY, nick text);
       CREATE UNIQUE INDEX by_nick_partial ON by_nick (nick) WHERE id > 0;
       CREATE TABLE bare (n integer)`,
    ]);
  });

  it('keeps the order of a composite primary key, not that of the columns', () => {
    expect(tableOf(result.catalog, 'parent').columns.filter((c) => c.pk).map((c) => `${c.name} ${c.pk}`)).toEqual(['b 2', 'a 1']);
  });

  it('counts constraints and plain unique indexes as unique, never partial or expression ones', () => {
    expect(tableOf(result.catalog, 'parent').uniques).toEqual([
      { name: 'parent_code_key', columns: ['code'] },
      { name: 'parent_email_uq', columns: ['email'] },
      { name: 'parent_label_cover', columns: ['label'] },
      { name: 'parent_x_y_key', columns: ['y', 'x'] },
    ]);
    expect(tableOf(result.catalog, 'by_nick').uniques).toEqual([]);
    const columns = result.diagram.spec.entities?.find((e) => e.id === 'parent')?.columns ?? [];
    expect(columns.filter((c) => c.key === 'uk').map((c) => c.name)).toEqual(['code', 'email', 'label']);
  });

  it('gives the indexes behind no key, with their exact parts', () => {
    expect(tableOf(result.catalog, 'parent').indexes).toEqual([
      { name: 'parent_during_excl', unique: false, parts: [{ column: 'during' }], where: 'x > 0', method: 'gist' },
      { name: 'parent_email_uq', unique: true, parts: [{ column: 'email' }] },
      { name: 'parent_hash', unique: false, parts: [{ column: 'tag' }], method: 'hash' },
      { name: 'parent_label_cover', unique: true, parts: [{ column: 'label' }], include: ['x', 'y'] },
      { name: 'parent_mixed', unique: false, parts: [{ column: 'y', desc: true }, { expression: 'lower(tag)' }, { column: 'a' }], where: 'nick IS NOT NULL' },
      { name: 'parent_nick_partial', unique: true, parts: [{ column: 'nick' }], where: 'x > 0' },
      { name: 'parent_tag_1', unique: false, parts: [{ column: 'tag' }] },
      { name: 'parent_tag_2', unique: false, parts: [{ column: 'tag' }] },
      { name: 'parent_tag_lower', unique: true, parts: [{ expression: 'lower(tag)' }] },
    ]);
  });

  it('makes a relation one-to-one only through a whole unique index', () => {
    expect(relationsOf(result)).toEqual(['parent > by_email [email > email] zero-one']);
  });

  it('reads a table with no key at all', () => {
    expect(tableOf(result.catalog, 'bare')).toEqual({ schema: 'public', name: 'bare', columns: [{ name: 'n', type: 'integer', nullable: true }], uniques: [], foreignKeys: [] });
  });
});

describe('relations', () => {
  let result: Read;
  beforeAll(async () => {
    result = await build(
      'relations',
      [
        `CREATE SCHEMA crm;
         CREATE TABLE crm.person (id integer PRIMARY KEY, doc text UNIQUE);
         CREATE TABLE office (country text, code integer, PRIMARY KEY (country, code));
         CREATE TABLE staff (
           id integer PRIMARY KEY,
           office_code integer, office_country text,
           boss_id integer REFERENCES staff (id) ON DELETE SET NULL,
           created_by integer REFERENCES crm.person (id) ON DELETE CASCADE ON UPDATE RESTRICT,
           updated_by integer REFERENCES crm.person (id) ON DELETE RESTRICT ON UPDATE CASCADE,
           doc text REFERENCES crm.person (doc) ON DELETE SET DEFAULT ON UPDATE SET NULL,
           plain integer REFERENCES crm.person (id) ON UPDATE SET DEFAULT,
           CONSTRAINT staff_office FOREIGN KEY (office_code, office_country) REFERENCES office (code, country)
         );
         ALTER TABLE office ADD UNIQUE (code, country);
         CREATE TABLE badge (staff_id integer PRIMARY KEY REFERENCES staff (id));
         CREATE TABLE hen (id integer PRIMARY KEY, egg_id integer);
         CREATE TABLE egg (id integer PRIMARY KEY, hen_id integer REFERENCES hen);
         ALTER TABLE hen ADD FOREIGN KEY (egg_id) REFERENCES egg`,
      ],
      { schemas: ['public', 'crm'] },
    );
  });

  it('reads a composite foreign key column by column, in the order it was declared', () => {
    expect(named(tableOf(result.catalog, 'staff').foreignKeys.map((fk) => ({ ...fk, name: fk.name ?? '' })), 'staff_office')).toEqual({
      name: 'staff_office',
      columns: ['office_code', 'office_country'],
      refSchema: 'public',
      refTable: 'office',
      refColumns: ['code', 'country'],
    });
  });

  it('gives every ON DELETE and ON UPDATE action, and none for the default', () => {
    const actions = tableOf(result.catalog, 'staff').foreignKeys.map((fk) => `${fk.columns.join(',')} -> ${fk.refSchema}.${fk.refTable}(${fk.refColumns.join(',')}) ${fk.onDelete ?? '-'}/${fk.onUpdate ?? '-'}`);
    expect(actions.sort()).toEqual([
      'boss_id -> public.staff(id) set null/-',
      'created_by -> crm.person(id) cascade/restrict',
      'doc -> crm.person(doc) set default/set null',
      'office_code,office_country -> public.office(code,country) -/-',
      'plain -> crm.person(id) -/set default',
      'updated_by -> crm.person(id) restrict/cascade',
    ]);
  });

  it('draws self references, cycles, double and cross-schema keys, and a key that is also the primary key', () => {
    const lines = relationsOf(result).map((line) => line.replace(/ \S+$/, ''));
    expect(lines).toEqual([
      'crm.person > public.staff [doc > doc]',
      'crm.person > public.staff [id > created_by]',
      'crm.person > public.staff [id > plain]',
      'crm.person > public.staff [id > updated_by]',
      'public.egg > public.hen [id > egg_id]',
      'public.hen > public.egg [id > hen_id]',
      'public.office > public.staff [code,country > office_code,office_country]',
      'public.staff > public.badge [id > staff_id]',
      'public.staff > public.staff [id > boss_id]',
    ]);
    expect(relationsOf(result)).toContain('public.staff > public.badge [id > staff_id] zero-one');
  });
});

describe('partitions, inheritance, extensions and temporary tables', () => {
  let result: Read;
  beforeAll(async () => {
    await engine.create('hidden', [
      `CREATE EXTENSION pg_stat_statements;
       CREATE EXTENSION hstore;
       CREATE TABLE extension_table (id integer);
       ALTER EXTENSION hstore ADD TABLE extension_table;
       CREATE TABLE event (id integer, day date, PRIMARY KEY (id, day)) PARTITION BY RANGE (day);
       CREATE TABLE event_2026 PARTITION OF event FOR VALUES FROM ('2026-01-01') TO ('2027-01-01') PARTITION BY RANGE (day);
       CREATE TABLE event_2026_01 PARTITION OF event_2026 FOR VALUES FROM ('2026-01-01') TO ('2026-02-01');
       CREATE INDEX event_day ON event (day);
       CREATE TABLE note (id integer PRIMARY KEY, event_id integer, day date, FOREIGN KEY (event_id, day) REFERENCES event);
       CREATE VIEW january AS SELECT id FROM event_2026_01;
       CREATE TABLE base (id integer);
       CREATE TABLE child (extra integer) INHERITS (base);
       CREATE UNLOGGED TABLE scratch (id integer)`,
    ]);
    const specifier = 'pg';
    const driver: unknown = await import(specifier);
    if (!hasClient(driver)) throw new Error('pg has no Client');
    const session = new driver.default.Client({ connectionString: engine.url('hidden') });
    await session.connect();
    try {
      await session.query('CREATE TEMPORARY TABLE ghost (id integer PRIMARY KEY)');
      result = await read('hidden');
    } finally {
      await session.end();
    }
  });

  it('shows a partitioned table once, and neither extension nor temporary objects', () => {
    expect(result.catalog.tables.map((t) => t.name)).toEqual(['base', 'child', 'event', 'note', 'scratch']);
    expect(result.catalog.views?.map((v) => v.name)).toEqual(['january']);
    expect(result.catalog.routines).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it('keeps one foreign key to a partitioned table, and one index on it', () => {
    expect(tableOf(result.catalog, 'note').foreignKeys).toEqual([{ name: 'note_event_id_day_fkey', columns: ['event_id', 'day'], refSchema: 'public', refTable: 'event', refColumns: ['id', 'day'] }]);
    expect(tableOf(result.catalog, 'event').indexes).toEqual([{ name: 'event_day', unique: false, parts: [{ column: 'day' }] }]);
  });

  it('says that a view on a partition reads the partitioned table', () => {
    expect(usesOf(viewOf(result.catalog, 'january'))).toEqual(['read public.event']);
  });

  it('keeps a child by inheritance as a table with the columns of its parent', () => {
    expect(typesOf(tableOf(result.catalog, 'child').columns)).toEqual(['id: integer', 'extra: integer']);
  });
});

interface Session {
  connect(): Promise<void>;
  query(sql: string): Promise<unknown>;
  end(): Promise<void>;
}

interface Driver {
  default: { Client: new (config: { connectionString: string }) => Session };
}

function hasClient(value: unknown): value is Driver {
  if (typeof value !== 'object' || value === null || !('default' in value)) return false;
  const main = value.default;
  return typeof main === 'object' && main !== null && 'Client' in main && typeof main.Client === 'function';
}

describe('routines', () => {
  let catalog: Catalog;
  beforeAll(async () => {
    ({ catalog } = await build(
      'routines',
      [
        `CREATE SCHEMA audit;
         CREATE TABLE orders (id integer PRIMARY KEY, total numeric);
         CREATE TABLE "Orders" (id integer);
         CREATE TABLE customers (id integer);
         CREATE TABLE secrets (id integer);
         CREATE TABLE audit.log (id integer);
         CREATE TABLE audit.orders (id integer)`,
        `CREATE PROCEDURE settle(IN order_id integer, OUT done boolean, INOUT tries integer DEFAULT 3)
         LANGUAGE plpgsql AS $body$
         -- DELETE FROM secrets
         BEGIN
           /* UPDATE secrets SET id = 1 */
           RAISE NOTICE 'from secrets';
           RAISE NOTICE $$from secrets$$;
           RAISE NOTICE E'it\\'s from secrets';
           EXECUTE $sql$DELETE FROM secrets$sql$;
           UPDATE orders SET total = 0 WHERE id = order_id;
           INSERT INTO audit.log SELECT id FROM customers;
           PERFORM order_total(order_id);
         END
         $body$;
         COMMENT ON PROCEDURE settle IS 'Closes an order';
         CREATE FUNCTION order_total(integer) RETURNS numeric LANGUAGE sql AS 'SELECT total FROM orders WHERE id = $1';
         CREATE FUNCTION order_total(label text, VARIADIC rest integer[] DEFAULT '{}') RETURNS SETOF integer LANGUAGE sql AS 'SELECT id FROM "Orders"';
         CREATE FUNCTION summary(since date DEFAULT '2026-01-01', note text DEFAULT 'a, b') RETURNS TABLE (id integer, "Total Sum" numeric(12,2))
           LANGUAGE sql AS 'SELECT id, total FROM orders';
         CREATE FUNCTION nothing() RETURNS void LANGUAGE plpgsql AS 'BEGIN END';
         CREATE FUNCTION atomic_read() RETURNS bigint LANGUAGE sql
           BEGIN ATOMIC SELECT count(*) FROM orders o JOIN customers c ON c.id = o.id JOIN audit.log l ON l.id = c.id; END;
         CREATE PROCEDURE atomic_write() LANGUAGE sql BEGIN ATOMIC INSERT INTO audit.log SELECT id FROM orders; END;
         CREATE FUNCTION atomic_call(n integer) RETURNS numeric LANGUAGE sql RETURN order_total(n);
         CREATE FUNCTION audit.local() RETURNS bigint LANGUAGE sql SET search_path = audit AS 'SELECT count(*) FROM orders';
         CREATE FUNCTION native(double precision) RETURNS double precision LANGUAGE internal AS 'dsqrt'`,
      ],
      { schemas: ['public', 'audit'] },
    ));
  });

  it('reads parameters with their modes, types and defaults', () => {
    const { uses: _uses, ...settle } = routineOf(catalog, 'settle');
    expect(settle).toEqual({
      schema: 'public',
      name: 'settle',
      kind: 'procedure',
      language: 'plpgsql',
      parameters: [
        { name: 'order_id', type: 'integer', mode: 'in' },
        { name: 'done', type: 'boolean', mode: 'out' },
        { name: 'tries', type: 'integer', mode: 'inout', optional: true },
      ],
      comment: 'Closes an order',
    });
  });

  it('keeps overloads apart, with unnamed and variadic parameters', () => {
    const overloads = catalog.routines?.filter((r) => r.name === 'order_total').map((r) => ({ parameters: r.parameters, returns: r.returns, uses: usesOf(r) }));
    expect(overloads).toEqual([
      { parameters: [{ type: 'integer', mode: 'in' }], returns: 'numeric', uses: ['read public.orders'] },
      {
        parameters: [
          { name: 'label', type: 'text', mode: 'in' },
          { name: 'rest', type: 'integer[]', mode: 'variadic', optional: true },
        ],
        returns: 'SETOF integer',
        uses: ['read public.Orders'],
      },
    ]);
  });

  it('gives the columns of a returned table apart from the parameters', () => {
    const summary = routineOf(catalog, 'summary');
    expect(summary.parameters).toEqual([
      { name: 'since', type: 'date', mode: 'in', optional: true },
      { name: 'note', type: 'text', mode: 'in', optional: true },
    ]);
    expect(summary.returns).toBe('TABLE(id integer, "Total Sum" numeric)');
    expect(typesOf(summary.returnsColumns ?? [])).toEqual(['id: integer', 'Total Sum: numeric']);
    expect(routineOf(catalog, 'nothing')).toMatchObject({ parameters: [], returns: 'void', uses: [] });
  });

  it('finds what a body reads, writes and calls, but not in comments, strings or dynamic SQL', () => {
    expect(usesOf(routineOf(catalog, 'settle'))).toEqual(['call public.order_total', 'read public.customers', 'write audit.log', 'write public.orders']);
  });

  it('reads SQL-standard bodies, which have no source text', () => {
    expect(usesOf(routineOf(catalog, 'atomic_read'))).toEqual(['read audit.log', 'read public.customers', 'read public.orders']);
    expect(usesOf(routineOf(catalog, 'atomic_write'))).toEqual(['read public.orders', 'write audit.log']);
    expect(usesOf(routineOf(catalog, 'atomic_call'))).toEqual(['call public.order_total']);
  });

  it('looks up unqualified names in the search path of the routine', () => {
    expect(usesOf(routineOf(catalog, 'local'))).toEqual(['read audit.orders']);
  });

  it('says nothing about a body it cannot read, and never keeps a body', () => {
    expect(routineOf(catalog, 'native')).toMatchObject({ language: 'internal', uses: [] });
    expect(JSON.stringify(catalog)).not.toContain('secrets$');
    expect(JSON.stringify(catalog)).not.toContain('RAISE');
  });
});

describe('views, checks and triggers', () => {
  let catalog: Catalog;
  beforeAll(async () => {
    ({ catalog } = await build('views', [
      `CREATE TYPE state AS ENUM ('open', 'done');
       CREATE TABLE task (id integer PRIMARY KEY, state state, hours integer CONSTRAINT hours_positive CHECK (hours > 0), starts date, ends date,
         CONSTRAINT dates_in_order CHECK (starts <= ends));
       CREATE TABLE owner (id integer PRIMARY KEY);
       CREATE FUNCTION double(n integer) RETURNS integer LANGUAGE sql AS 'SELECT n * 2';
       CREATE VIEW open_task AS SELECT t.id, double(t.hours) AS twice, t.state FROM task t JOIN owner o ON o.id = t.id;
       CREATE VIEW over_view AS SELECT id FROM open_task WHERE id IN (SELECT id FROM owner);
       CREATE MATERIALIZED VIEW totals AS SELECT state, sum(hours) AS hours FROM task GROUP BY state;
       CREATE UNIQUE INDEX totals_state ON totals (state);
       COMMENT ON MATERIALIZED VIEW totals IS 'Hours by state';
       CREATE FUNCTION touch() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN INSERT INTO owner VALUES (NEW.id); RETURN NEW; END';
       CREATE TRIGGER task_before BEFORE UPDATE OR INSERT ON task FOR EACH ROW EXECUTE FUNCTION touch();
       CREATE TRIGGER task_after AFTER DELETE OR TRUNCATE ON task EXECUTE FUNCTION touch()`,
    ]));
  });

  it('knows what each view uses, also through other views and functions', () => {
    expect(usesOf(viewOf(catalog, 'open_task'))).toEqual(['call public.double', 'read public.owner', 'read public.task']);
    expect(usesOf(viewOf(catalog, 'over_view'))).toEqual(['read public.open_task', 'read public.owner']);
  });

  it('reads the columns, index and comment of a materialized view', () => {
    expect(viewOf(catalog, 'totals')).toEqual({
      schema: 'public',
      name: 'totals',
      materialized: true,
      columns: [
        { name: 'state', type: 'state', nullable: true, values: ['open', 'done'] },
        { name: 'hours', type: 'bigint', nullable: true },
      ],
      indexes: [{ name: 'totals_state', unique: true, parts: [{ column: 'state' }] }],
      uses: [{ schema: 'public', name: 'task', access: 'read' }],
      comment: 'Hours by state',
    });
  });

  it('reads checks and not the NOT NULL constraints', () => {
    expect(tableOf(catalog, 'task').checks).toEqual([
      { name: 'dates_in_order', expression: 'starts <= ends' },
      { name: 'hours_positive', expression: 'hours > 0' },
    ]);
    expect(tableOf(catalog, 'owner').checks).toBeUndefined();
  });

  it('reads when each trigger fires and what it runs', () => {
    const routine = { schema: 'public', name: 'touch' };
    expect(tableOf(catalog, 'task').triggers).toEqual([
      { name: 'task_after', timing: 'after', events: ['delete', 'truncate'], routine },
      { name: 'task_before', timing: 'before', events: ['insert', 'update'], routine },
    ]);
    expect(routineOf(catalog, 'touch')).toMatchObject({ returns: 'trigger', parameters: [], uses: [{ schema: 'public', name: 'owner', access: 'write' }] });
  });
});

describe('names', () => {
  const longest = 'n'.repeat(63);
  let result: Read;
  beforeAll(async () => {
    result = await build(
      'names',
      [
        `CREATE SCHEMA "Sales Dept";
         CREATE TABLE "Sales Dept"."order.items" ("item id" integer PRIMARY KEY, "a""b" text, "select" text, "año" integer, "UPPER" integer);
         CREATE TABLE "order.items" (id integer PRIMARY KEY);
         CREATE TABLE ${longest} (${longest} integer PRIMARY KEY REFERENCES "Sales Dept"."order.items");
         CREATE VIEW "Sales Dept"."Ünï view" AS SELECT "item id" FROM "Sales Dept"."order.items"`,
      ],
      { schemas: ['public', 'Sales Dept'] },
    );
  });

  it('keeps spaces, quotes, dots, case, reserved words, non-ASCII and the longest names', () => {
    expect(result.catalog.tables.map((t) => `${t.schema}|${t.name}|${t.columns.map((c) => c.name).join('|')}`)).toEqual([
      `public|${longest}|${longest}`,
      'public|order.items|id',
      'Sales Dept|order.items|item id|a"b|select|año|UPPER',
    ]);
    expect(usesOf(viewOf(result.catalog, 'Ünï view'))).toEqual(['read Sales Dept.order.items']);
    expect(relationsOf(result)).toEqual([`Sales_Dept.order.items > public.${longest} [item id > ${longest}] zero-one`]);
  });

  it('applies schema and table filters together', async () => {
    const { catalog } = await read('names', { schemas: ['Sales Dept'], tables: ['order.items'] });
    expect(catalog.tables.map((t) => `${t.schema}|${t.name}`)).toEqual(['Sales Dept|order.items']);
    expect(catalog.views?.map((v) => v.name)).toEqual(['Ünï view']);
    expect(catalog.routines).toEqual([]);
  });

  it('matches schema names with their case', async () => {
    expect((await read('names', { schemas: ['sales dept'] })).catalog.tables).toEqual([]);
  });
});

describe('what old databases have', () => {
  let result: Read;
  beforeAll(async () => {
    result = await build('oddities', [
      `CREATE SEQUENCE invoice_numbers;
       CREATE TABLE invoice (id serial PRIMARY KEY, code text NOT NULL DEFAULT ('INV-' || nextval('invoice_numbers')));
       ALTER SEQUENCE invoice_numbers OWNED BY invoice.code;
       CREATE TABLE marker ();
       CREATE EXTENSION file_fdw;
       CREATE SERVER files FOREIGN DATA WRAPPER file_fdw;
       CREATE FOREIGN TABLE imported (id integer NOT NULL) SERVER files OPTIONS (filename '/dev/null');
       COMMENT ON FOREIGN TABLE imported IS 'From a file';
       CREATE VIEW imported_ids AS SELECT id FROM imported;
       CREATE FUNCTION count_imported() RETURNS bigint LANGUAGE sql AS 'SELECT count(*) FROM imported';
       CREATE TABLE ledger (day date) PARTITION BY RANGE (day);
       CREATE TABLE ledger_2026 PARTITION OF ledger FOR VALUES FROM ('2026-01-01') TO ('2027-01-01');
       CREATE UNIQUE INDEX ledger_unattached ON ONLY ledger (day);
       CREATE DOMAIN required AS integer NOT NULL;
       CREATE DOMAIN wrapped AS required;
       CREATE TYPE answer AS ENUM ('yes', 'no');
       CREATE DOMAIN reply AS answer;
       CREATE DOMAIN final_reply AS reply;
       CREATE TABLE nested (a wrapped, b final_reply)`,
    ]);
  });

  it('keeps a default that only takes part of its text from a sequence of its own', () => {
    const { identity, default: fallback } = columnOf(result.catalog, 'invoice', 'code');
    expect(identity).toBeUndefined();
    expect(fallback).toBe("'INV-'::text || nextval('invoice_numbers'::regclass)");
  });

  it('keeps a table with no columns', () => {
    expect(tableOf(result.catalog, 'marker').columns).toEqual([]);
    expect(result.diagram.spec.entities?.map((e) => e.id)).toContain('marker');
  });

  it('reads a foreign table as a table that views and routines use', () => {
    expect(tableOf(result.catalog, 'imported')).toMatchObject({ comment: 'From a file', columns: [{ name: 'id', type: 'integer', nullable: false }] });
    expect(usesOf(viewOf(result.catalog, 'imported_ids'))).toEqual(['read public.imported']);
    expect(usesOf(routineOf(result.catalog, 'count_imported'))).toEqual(['read public.imported']);
  });

  it('leaves out an index that is not valid, as it does not hold for the rows', () => {
    expect(tableOf(result.catalog, 'ledger').indexes).toBeUndefined();
  });

  it('follows a domain over a domain down to its NOT NULL and its enum values', () => {
    expect(columnOf(result.catalog, 'nested', 'a').nullable).toBe(false);
    expect(columnOf(result.catalog, 'nested', 'b')).toMatchObject({ type: 'final_reply', nullable: true, values: ['yes', 'no'] });
  });
});

describe('names that routine bodies only seem to use', () => {
  let catalog: Catalog;
  beforeAll(async () => {
    ({ catalog } = await build(
      'bodies',
      [
        `CREATE SCHEMA audit;
         CREATE SCHEMA app;
         CREATE TABLE orders (id integer);
         CREATE TABLE customers (id integer, name text);
         CREATE TABLE customer (id integer);
         CREATE TABLE message (id integer);
         CREATE TABLE audit.orders (id integer);
         CREATE TABLE app.invoice (id integer)`,
        `CREATE FUNCTION customers(n integer) RETURNS integer LANGUAGE sql AS 'SELECT n';
         CREATE FUNCTION add_customer() RETURNS void LANGUAGE sql AS 'INSERT INTO customers (name) VALUES (NULL)';
         CREATE FUNCTION count_into() RETURNS void LANGUAGE plpgsql AS 'DECLARE customer bigint; BEGIN SELECT count(*) INTO customer FROM customers; END';
         CREATE FUNCTION refuse() RETURNS void LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION USING errcode = 'P0001', message = 'no'; END $$;
         CREATE FUNCTION through_cte() RETURNS bigint LANGUAGE plpgsql AS $$ DECLARE r bigint; BEGIN
           WITH customer AS (SELECT o.id FROM (orders o JOIN customers c ON c.id = o.id)) SELECT count(*) INTO r FROM customer; RETURN r; END $$;
         CREATE FUNCTION second_in_path() RETURNS bigint LANGUAGE sql SET search_path = audit, public AS 'SELECT count(*) FROM customers JOIN orders USING (id)';
         CREATE FUNCTION written_out() RETURNS bigint LANGUAGE sql SET search_path = audit BEGIN ATOMIC SELECT count(*) FROM public.orders; END;
         CREATE FUNCTION no_path() RETURNS bigint LANGUAGE plpgsql SET search_path = '' AS 'DECLARE r bigint; BEGIN SELECT count(*) INTO r FROM orders; RETURN r; END';
         ALTER DATABASE bodies SET search_path = app, public`,
        `CREATE FUNCTION invoices() RETURNS bigint LANGUAGE sql BEGIN ATOMIC SELECT count(*) FROM invoice; END;
         CREATE FUNCTION invoices_text() RETURNS bigint LANGUAGE sql AS 'SELECT count(*) FROM invoice'`,
      ],
      { schemas: ['public', 'app'] },
    ));
  });

  const uses = (name: string): string[] => usesOf(routineOf(catalog, name));

  it('does not take the column list of an INSERT for a call to a function named like the table', () => {
    expect(uses('add_customer')).toEqual(['write public.customers']);
  });

  it('does not take a variable of SELECT INTO or an option of RAISE for a table', () => {
    expect(uses('count_into')).toEqual(['read public.customers']);
    expect(uses('refuse')).toEqual([]);
  });

  it('keeps a common table expression apart from a table of its name, after joins in parentheses', () => {
    expect(uses('through_cte')).toEqual(['read public.customers', 'read public.orders']);
  });

  it('looks up unqualified names along the whole search path of the routine, and nowhere when it is empty', () => {
    expect(uses('second_in_path')).toEqual(['read audit.orders', 'read public.customers']);
    expect(uses('no_path')).toEqual([]);
  });

  it('reads the names the engine writes out by the search path of the session, not of the routine', () => {
    expect(uses('written_out')).toEqual(['read public.orders']);
    expect(uses('invoices')).toEqual(['read app.invoice']);
    expect(uses('invoices_text')).toEqual(['read app.invoice']);
  });
});

describe('a user with few permissions', () => {
  const asLimited = (database: string): Promise<Read> => {
    const url = new URL(engine.url(database));
    url.username = 'limited';
    url.password = 'limited';
    return introspectDatabase({ url: url.href, full: true, schemas: ['private'] });
  };
  const objects = `CREATE SCHEMA private;
    CREATE TABLE private.account (id integer PRIMARY KEY, owner text DEFAULT 'me');
    CREATE VIEW private.accounts AS SELECT id FROM private.account;
    CREATE FUNCTION private.audit() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RETURN NEW; END';
    CREATE TRIGGER account_audit AFTER INSERT ON private.account FOR EACH ROW EXECUTE FUNCTION private.audit()`;

  beforeAll(async () => {
    await engine.create('limited', ["CREATE ROLE limited LOGIN PASSWORD 'limited'", objects]);
    await engine.create('locked', [objects, 'REVOKE SELECT ON pg_catalog.pg_proc FROM PUBLIC']);
  });

  it('reads the whole structure without any right on the objects', async () => {
    const { catalog, warnings } = await asLimited('limited');
    expect(warnings).toEqual([]);
    expect(columnOf(catalog, 'account', 'owner').default).toBe("'me'::text");
    expect(catalog.views?.map((v) => `${v.name}: ${typesOf(v.columns).join()} ${usesOf(v).join()}`)).toEqual(['accounts: id: integer read private.account']);
    expect(catalog.routines?.map((r) => r.name)).toEqual(['audit']);
  });

  it('turns each part that the server refuses into a warning and reads the rest', async () => {
    const { catalog, warnings } = await asLimited('locked');
    expect(warnings).toHaveLength(3);
    for (const warning of warnings) expect(warning).toContain('pg_proc');
    expect(columnOf(catalog, 'account', 'owner').default).toBe("'me'::text");
    expect(tableOf(catalog, 'account').triggers).toBeUndefined();
    expect(catalog.views?.map((v) => v.name)).toEqual(['accounts']);
    expect(catalog.routines).toEqual([]);
  });
});
