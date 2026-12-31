import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { toSql } from './convert/to-sql/index.js';
import { introspectDatabase, maskUrl } from './db-introspect.js';
import type { QueryFn, QueryRow } from './discover/db/queries.js';
import { speakIn } from './i18n/request-lang.js';
import { erSpec, normalizeSpec } from './test-utils/er.js';

const tempDir = (): string => mkdtempSync(join(tmpdir(), 'oak-db-'));

const readEnglish: typeof introspectDatabase = (source, options) => speakIn('en', () => introspectDatabase(source, options));

describe('maskUrl', () => {
  it('hides passwords and keeps the rest of the URL intact', () => {
    expect(maskUrl('postgres://user:secret@db.host:5432/sales?sslmode=require')).toBe(
      'postgres://user:***@db.host:5432/sales?sslmode=require',
    );
    expect(maskUrl('mysql://root:p%40ss@localhost/shop')).toBe('mysql://root:***@localhost/shop');
    expect(maskUrl('sqlserver://sa:key@host/sales')).toBe('sqlserver://sa:***@host/sales');
    expect(maskUrl('sqlite:C:\\data\\app.db')).toBe('sqlite:C:\\data\\app.db');
    expect(maskUrl('/tmp/app.db')).toBe('/tmp/app.db');
  });

  it('leaves URLs without a password unchanged', () => {
    expect(maskUrl('postgresql://user@host:5432/db')).toBe('postgresql://user@host:5432/db');
    expect(maskUrl('sqlite:./app.db')).toBe('sqlite:./app.db');
  });

  it('hides passwords carried in query parameters', () => {
    expect(maskUrl('sqlserver://host/db?encrypt=true&password=secret')).toBe('sqlserver://host/db?encrypt=true&password=***');
    expect(maskUrl('postgres://user:key@host/db?passwd=other')).toBe('postgres://user:***@host/db?passwd=***');
  });
});

const pgColumns: QueryRow[] = [
  { schema_name: 'public', table_name: 'customers', column_name: 'id', column_type: 'uuid', is_nullable: 'NO' },
  { schema_name: 'public', table_name: 'customers', column_name: 'name', column_type: 'character varying(80)', is_nullable: 'NO' },
  { schema_name: 'public', table_name: 'customers', column_name: 'active', column_type: 'boolean', is_nullable: 'NO' },
  { schema_name: 'public', table_name: 'customers', column_name: 'email', column_type: 'character varying(120)', is_nullable: 'NO' },
  { schema_name: 'public', table_name: 'purchases', column_name: 'id', column_type: 'integer', is_nullable: 'NO' },
  { schema_name: 'public', table_name: 'purchases', column_name: 'customer_id', column_type: 'uuid', is_nullable: 'NO' },
  { schema_name: 'public', table_name: 'purchases', column_name: 'total', column_type: 'numeric(12,2)', is_nullable: 'NO' },
  { schema_name: 'public', table_name: 'purchases', column_name: 'note', column_type: 'character varying(200)', is_nullable: 'YES' },
  { schema_name: 'sales', table_name: 'invoices', column_name: 'id', column_type: 'integer', is_nullable: 'NO' },
];

const pgPks: QueryRow[] = [
  { schema_name: 'public', table_name: 'customers', constraint_name: 'pk_customers', column_name: 'id', position: 1 },
  { schema_name: 'public', table_name: 'purchases', constraint_name: 'pk_purchases', column_name: 'id', position: 1 },
  { schema_name: 'sales', table_name: 'invoices', constraint_name: 'pk_invoices', column_name: 'id', position: 1 },
];

const pgUniques: QueryRow[] = [
  { schema_name: 'public', table_name: 'customers', constraint_name: 'uq_customers_email', column_name: 'email', position: 1 },
];

const pgFks: QueryRow[] = [
  {
    schema_name: 'public',
    table_name: 'purchases',
    constraint_name: 'fk_purchases_customer',
    column_name: 'customer_id',
    position: 1,
    ref_schema: 'public',
    ref_table: 'customers',
    ref_column: 'id',
  },
];

const pgQuery: QueryFn = async (sql) => {
  if (sql.includes('AS column_type')) return pgColumns;
  if (sql.includes("con.contype = 'p'")) return pgPks;
  if (sql.includes('x.indisunique')) return pgUniques;
  if (sql.includes("con.contype = 'f'")) return pgFks;
  return [];
};

describe('introspectDatabase with Postgres rows', () => {
  it('infers postgres from postgresql:// and maps columns, keys and relations', async () => {
    const result = await readEnglish(
      { url: 'postgresql://admin:Secret-PG@db.local:5432/sales' },
      { query: pgQuery },
    );
    expect(result.dialect).toBe('postgres');
    expect(result.warnings).toEqual([]);
    expect(result.diagram.source).toBe('database');
    const entities = result.diagram.spec.entities ?? [];
    expect(entities.map((entity) => entity.id)).toEqual(['customers', 'purchases']);
    expect(entities.find((entity) => entity.id === 'customers')?.columns).toEqual([
      { name: 'id', type: 'uuid', key: 'pk' },
      { name: 'name', type: 'character varying(80)' },
      { name: 'active', type: 'boolean' },
      { name: 'email', type: 'character varying(120)', key: 'uk' },
    ]);
    expect(entities.find((entity) => entity.id === 'purchases')?.columns).toEqual([
      { name: 'id', type: 'integer', key: 'pk' },
      { name: 'customer_id', type: 'uuid', key: 'fk' },
      { name: 'total', type: 'numeric(12,2)' },
      { name: 'note', type: 'character varying(200)', nullable: true },
    ]);
    expect(result.diagram.spec.relations).toEqual([
      {
        from: 'customers',
        to: 'purchases',
        fromCard: 'one',
        toCard: 'zero-many',
        fromColumns: ['id'],
        toColumns: ['customer_id'],
      },
    ]);
    expect(JSON.stringify(result)).not.toContain('Secret-PG');
  });

  it('filters by schemas and tables', async () => {
    const onlySales = await readEnglish(
      { url: 'postgres://admin:Secret-PG@db.local/sales', schemas: ['sales'] },
      { query: pgQuery },
    );
    expect(onlySales.diagram.spec.entities?.map((entity) => entity.id)).toEqual(['invoices']);

    const onlyPurchases = await readEnglish(
      { url: 'postgres://admin:Secret-PG@db.local/sales', tables: ['purchases'] },
      { query: pgQuery },
    );
    expect(onlyPurchases.diagram.spec.entities?.map((entity) => entity.id)).toEqual(['purchases']);
    expect(onlyPurchases.diagram.spec.relations).toEqual([]);
  });
});

const mysqlColumns: QueryRow[] = [
  { schema_name: 'shop', table_name: 'customers', column_name: 'id', column_type: 'int', is_nullable: 'NO' },
  { schema_name: 'shop', table_name: 'customers', column_name: 'name', column_type: 'varchar(40)', is_nullable: 'NO' },
  { schema_name: 'shop', table_name: 'purchases', column_name: 'id', column_type: 'int', is_nullable: 'NO' },
  { schema_name: 'shop', table_name: 'purchases', column_name: 'customer_id', column_type: 'int', is_nullable: 'NO' },
  { schema_name: 'shop', table_name: 'purchases', column_name: 'total', column_type: 'decimal(12,2)', is_nullable: 'NO' },
  { schema_name: 'shop', table_name: 'purchases', column_name: 'note', column_type: 'varchar(100)', is_nullable: 'YES' },
  { schema_name: 'other', table_name: 'customers', column_name: 'id', column_type: 'int', is_nullable: 'NO' },
];

const mysqlPks: QueryRow[] = [
  { schema_name: 'shop', table_name: 'customers', constraint_name: 'PRIMARY', column_name: 'id', position: 1 },
  { schema_name: 'shop', table_name: 'purchases', constraint_name: 'PRIMARY', column_name: 'id', position: 1 },
];

const mysqlUniques: QueryRow[] = [
  { schema_name: 'shop', table_name: 'customers', constraint_name: 'uq_customers_name', column_name: 'name', position: 1 },
];

const mysqlFks: QueryRow[] = [
  {
    schema_name: 'shop',
    table_name: 'purchases',
    constraint_name: 'fk_purchases_customer',
    column_name: 'customer_id',
    position: 1,
    ref_schema: 'shop',
    ref_table: 'customers',
    ref_column: 'id',
  },
];

const mysqlQuery: QueryFn = async (sql) => {
  if (sql.includes('SELECT DATABASE() AS db')) return [{ db: 'shop' }];
  if (sql.includes("k.CONSTRAINT_NAME = 'PRIMARY'")) return mysqlPks;
  if (sql.includes("k.CONSTRAINT_NAME <> 'PRIMARY'")) return mysqlUniques;
  if (sql.includes('k.REFERENCED_TABLE_NAME IS NOT NULL')) return mysqlFks;
  if (sql.includes('information_schema.COLUMNS')) return mysqlColumns;
  return [];
};

describe('introspectDatabase with MySQL rows', () => {
  it('uses the current database as the default schema and maps MySQL types', async () => {
    const result = await readEnglish(
      { url: 'mysql://root:Secret-MySQL@localhost:3306/shop' },
      { query: mysqlQuery },
    );
    expect(result.dialect).toBe('mysql');
    const entities = result.diagram.spec.entities ?? [];
    expect(entities.map((entity) => entity.id)).toEqual(['customers', 'purchases']);
    expect(entities.find((entity) => entity.id === 'customers')?.columns).toEqual([
      { name: 'id', type: 'int', key: 'pk' },
      { name: 'name', type: 'varchar(40)', key: 'uk' },
    ]);
    expect(entities.find((entity) => entity.id === 'purchases')?.columns).toEqual([
      { name: 'id', type: 'int', key: 'pk' },
      { name: 'customer_id', type: 'int', key: 'fk' },
      { name: 'total', type: 'decimal(12,2)' },
      { name: 'note', type: 'varchar(100)', nullable: true },
    ]);
    expect(result.diagram.spec.relations).toEqual([
      {
        from: 'customers',
        to: 'purchases',
        fromCard: 'one',
        toCard: 'zero-many',
        fromColumns: ['id'],
        toColumns: ['customer_id'],
      },
    ]);
    expect(JSON.stringify(result)).not.toContain('Secret-MySQL');
  });

  it('infers mariadb and lets the schema filter override the current database', async () => {
    const mariadb = await readEnglish(
      { url: 'mariadb://root:Secret-Maria@localhost/shop' },
      { query: mysqlQuery },
    );
    expect(mariadb.dialect).toBe('mariadb');
    const other = await readEnglish(
      { url: 'mysql://root:Secret-Maria@localhost/shop', schemas: ['other'] },
      { query: mysqlQuery },
    );
    expect(other.diagram.spec.entities?.map((entity) => entity.id)).toEqual(['customers']);
  });
});

const sqlServerColumns: QueryRow[] = [
  { schema_name: 'dbo', table_name: 'Customer', column_name: 'id', type_name: 'int', max_length: 4, is_nullable: false },
  { schema_name: 'dbo', table_name: 'Customer', column_name: 'name', type_name: 'nvarchar', max_length: 200, is_nullable: false },
  { schema_name: 'dbo', table_name: 'Customer', column_name: 'code', type_name: 'varchar', max_length: 20, is_nullable: false },
  { schema_name: 'dbo', table_name: 'Customer', column_name: 'balance', type_name: 'decimal', numeric_precision: 12, numeric_scale: 2, is_nullable: false },
  { schema_name: 'dbo', table_name: 'Customer', column_name: 'created', type_name: 'datetime2', numeric_scale: 7, is_nullable: false },
  { schema_name: 'dbo', table_name: 'Customer', column_name: 'notes', type_name: 'nvarchar', max_length: -1, is_nullable: true },
  { schema_name: 'dbo', table_name: 'Purchase', column_name: 'id', type_name: 'int', max_length: 4, is_nullable: false },
  { schema_name: 'dbo', table_name: 'Purchase', column_name: 'customer_id', type_name: 'int', max_length: 4, is_nullable: false },
  { schema_name: 'dbo', table_name: 'Purchase', column_name: 'date', type_name: 'datetime2', numeric_scale: 3, is_nullable: false },
];

const sqlServerPks: QueryRow[] = [
  { schema_name: 'dbo', table_name: 'Customer', constraint_name: 'PK_Customer', column_name: 'id', position: 1 },
  { schema_name: 'dbo', table_name: 'Purchase', constraint_name: 'PK_Purchase', column_name: 'id', position: 1 },
];

const sqlServerUniques: QueryRow[] = [
  { schema_name: 'dbo', table_name: 'Customer', constraint_name: 'UQ_Customer_code', column_name: 'code', position: 1 },
];

const sqlServerFks: QueryRow[] = [
  {
    schema_name: 'dbo',
    table_name: 'Purchase',
    constraint_name: 'FK_Purchase_Customer',
    column_name: 'customer_id',
    position: 1,
    ref_schema: 'dbo',
    ref_table: 'Customer',
    ref_column: 'id',
  },
];

const sqlServerQuery: QueryFn = async (sql) => {
  if (sql.includes('sys.types')) return sqlServerColumns;
  if (sql.includes("kc.type = 'PK'")) return sqlServerPks;
  if (sql.includes("kc.type = 'UQ'")) return sqlServerUniques;
  if (sql.includes('sys.foreign_key_columns')) return sqlServerFks;
  return [];
};

describe('introspectDatabase with SQL Server rows', () => {
  it('infers sqlserver from mssql:// and maps sys.* types and constraints', async () => {
    const result = await readEnglish(
      { url: 'mssql://sa:Secret-Sql@localhost:1433/sales?encrypt=false&trustServerCertificate=true' },
      { query: sqlServerQuery },
    );
    expect(result.dialect).toBe('sqlserver');
    const entities = result.diagram.spec.entities ?? [];
    expect(entities.map((entity) => entity.id)).toEqual(['Customer', 'Purchase']);
    expect(entities.find((entity) => entity.id === 'Customer')?.columns).toEqual([
      { name: 'id', type: 'int', key: 'pk' },
      { name: 'name', type: 'nvarchar(100)' },
      { name: 'code', type: 'varchar(20)', key: 'uk' },
      { name: 'balance', type: 'decimal(12,2)' },
      { name: 'created', type: 'datetime2(7)' },
      { name: 'notes', type: 'nvarchar(max)', nullable: true },
    ]);
    expect(entities.find((entity) => entity.id === 'Purchase')?.columns).toEqual([
      { name: 'id', type: 'int', key: 'pk' },
      { name: 'customer_id', type: 'int', key: 'fk' },
      { name: 'date', type: 'datetime2(3)' },
    ]);
    expect(result.diagram.spec.relations).toEqual([
      {
        from: 'Customer',
        to: 'Purchase',
        fromCard: 'one',
        toCard: 'zero-many',
        fromColumns: ['id'],
        toColumns: ['customer_id'],
      },
    ]);
    expect(JSON.stringify(result)).not.toContain('Secret-Sql');
  });
});

describe('introspectDatabase errors and warnings', () => {
  it.each([
    ['postgres://user:Secret-driver@host/db', 'PostgreSQL', 'pg'],
    ['mysql://user:Secret-driver@host/db', 'MySQL', 'mysql2'],
    ['mariadb://user:Secret-driver@host/db', 'MariaDB', 'mysql2'],
    ['sqlserver://user:Secret-driver@host/db', 'SQL Server', 'mssql'],
  ] as const)('reports a missing driver without the password for %s', async (url, label, pkg) => {
    let message = '';
    try {
      await readEnglish(
        { url },
        {
          loadModule: async () => {
            throw new Error(`Cannot find module '${pkg}'`);
          },
        },
      );
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toBe(`The ${label} driver is missing: install ${pkg} (npm i ${pkg}).`);
    expect(message).not.toContain('Secret-driver');
  });

  it('sanitizes driver errors so neither the URL nor the password leaks', async () => {
    const failing: QueryFn = async () => {
      throw new Error('could not connect to postgres://user:Secret-Err@host:5432/db (key Secret-Err)');
    };
    let message = '';
    try {
      await readEnglish({ url: 'postgres://user:Secret-Err@host:5432/db' }, { query: failing });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('user:***@host:5432/db');
    expect(message).not.toContain('Secret-Err');
  });

  it('sanitizes passwords passed as query parameters', async () => {
    const url = 'postgres://host:5432/db?password=Secret-Query';
    const failing: QueryFn = async () => {
      throw new Error(`failed with ${url} (key Secret-Query)`);
    };
    let message = '';
    try {
      await readEnglish({ url }, { query: failing });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('password=***');
    expect(message).not.toContain('Secret-Query');
  });

  it('never includes the password in warnings', async () => {
    const joinColumns: QueryRow[] = [
      { schema_name: 'public', table_name: 'purchase', column_name: 'id', column_type: 'uuid', is_nullable: 'NO' },
      { schema_name: 'public', table_name: 'tag', column_name: 'id', column_type: 'uuid', is_nullable: 'NO' },
      { schema_name: 'public', table_name: 'purchase_tag', column_name: 'purchase_id', column_type: 'uuid', is_nullable: 'NO' },
      { schema_name: 'public', table_name: 'purchase_tag', column_name: 'tag_id', column_type: 'uuid', is_nullable: 'NO' },
    ];
    const joinPks: QueryRow[] = [
      { schema_name: 'public', table_name: 'purchase', constraint_name: 'pk_purchase', column_name: 'id', position: 1 },
      { schema_name: 'public', table_name: 'tag', constraint_name: 'pk_tag', column_name: 'id', position: 1 },
      { schema_name: 'public', table_name: 'purchase_tag', constraint_name: 'pk_purchase_tag', column_name: 'purchase_id', position: 1 },
      { schema_name: 'public', table_name: 'purchase_tag', constraint_name: 'pk_purchase_tag', column_name: 'tag_id', position: 2 },
    ];
    const joinFks: QueryRow[] = [
      {
        schema_name: 'public',
        table_name: 'purchase_tag',
        constraint_name: 'fk_pt_purchase',
        column_name: 'purchase_id',
        position: 1,
        ref_schema: 'public',
        ref_table: 'purchase',
        ref_column: 'id',
      },
      {
        schema_name: 'public',
        table_name: 'purchase_tag',
        constraint_name: 'fk_pt_tag',
        column_name: 'tag_id',
        position: 1,
        ref_schema: 'public',
        ref_table: 'tag',
        ref_column: 'id',
      },
    ];
    const joinQuery: QueryFn = async (sql) => {
      if (sql.includes('AS column_type')) return joinColumns;
      if (sql.includes("con.contype = 'p'")) return joinPks;
      if (sql.includes("con.contype = 'f'")) return joinFks;
      return [];
    };
    const result = await readEnglish(
      { url: 'postgres://user:Secret-Warn@host/db' },
      { query: joinQuery },
    );
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('purchase_tag');
    expect(result.warnings.join(' ')).not.toContain('Secret-Warn');
    expect(JSON.stringify(result)).not.toContain('Secret-Warn');
  });

  it('hides the password in texts of the database, before a long note is cut, and leaves names alone', async () => {
    const password = 'orders';
    const query: QueryFn = async (sql) => {
      if (sql.includes('AS expression') && sql.includes('AS serial')) {
        return [
          {
            schema_name: 'public',
            table_name: 'orders',
            column_name: 'dsn',
            column_type: 'text',
            is_nullable: 'NO',
            expression: `'host=a-rather-long-host-name.example.com user=app pass=${password}'::text`,
            comment: `connects with ${password}`,
          },
        ];
      }
      if (sql.includes('AS column_type')) return [{ schema_name: 'public', table_name: 'orders', column_name: 'dsn', column_type: 'text', is_nullable: 'NO' }];
      return [];
    };
    const { catalog, diagram } = await readEnglish({ url: `postgres://app:${password}@host/db`, full: true }, { query });
    expect(catalog.tables[0]).toMatchObject({ name: 'orders', columns: [{ comment: 'connects with ***' }] });
    expect(catalog.tables[0]?.columns[0]?.default).toContain('pass=***');
    expect(diagram.spec.entities[0]?.id).toBe('orders');
    expect(diagram.spec.entities[0]?.columns?.[0]?.note).not.toMatch(/pass=o/);
  });

  it('leaves alone the words that only hold a password of letters or a short one', async () => {
    const commentWith = async (password: string, comment: string): Promise<string | undefined> => {
      const row = { schema_name: 'public', table_name: 'users', column_name: 'name', column_type: 'text', is_nullable: 'NO' };
      const query: QueryFn = async (sql) => {
        if (sql.includes('AS expression') && sql.includes('AS serial')) return [{ ...row, comment }];
        return sql.includes('AS column_type') ? [row] : [];
      };
      const { catalog } = await readEnglish({ url: `postgres://app:${password}@host/db`, full: true }, { query });
      return catalog.tables[0]?.columns[0]?.comment;
    };
    expect(await commentWith('app', 'happy apps, snapped by app_user with pass=app; app')).toBe('happy apps, snapped by app_user with pass=***; ***');
    expect(await commentWith('superuser', 'the superusers, not superuser')).toBe('the superusers, not ***');
    expect(await commentWith('a.b1', 'a.b1 is not a.b12 nor axb1')).toBe('*** is not a.b12 nor axb1');
    // One that no word holds by chance goes from any place.
    expect(await commentWith('kP93xQ71', 'prekP93xQ71post')).toBe('pre***post');
    expect(await commentWith('correcthorsebattery', 'mycorrecthorsebatterykey')).toBe('my***key');
    const long = 'app'.repeat(16_666);
    const started = performance.now();
    expect(await commentWith('app', long)).toBe(long);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('times out a hanging query without exposing the password', async () => {
    const hanging: QueryFn = () => new Promise(() => undefined);
    let message = '';
    try {
      await readEnglish(
        { url: 'postgres://user:Secret-Time@host/db' },
        { query: hanging, timeoutMs: 20 },
      );
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('Timed out');
    expect(message).not.toContain('Secret-Time');
  });
});

describe('introspectDatabase with a real SQLite file', () => {
  it('reads primary, foreign, unique, nullable and composite keys from PRAGMAs', async () => {
    const dir = tempDir();
    const path = join(dir, 'keys.db');
    try {
      const db = new DatabaseSync(path);
      try {
        db.exec(`
          PRAGMA foreign_keys = ON;
          CREATE TABLE suppliers (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            code TEXT NOT NULL UNIQUE
          );
          CREATE TABLE categories (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL
          );
          CREATE TABLE products (
            id INTEGER PRIMARY KEY,
            supplier_id INTEGER NOT NULL,
            category_id INTEGER,
            sku TEXT NOT NULL,
            note TEXT,
            UNIQUE (supplier_id, sku),
            FOREIGN KEY (supplier_id) REFERENCES suppliers (id),
            FOREIGN KEY (category_id) REFERENCES categories (id)
          );
          CREATE TABLE composites (
            a INTEGER NOT NULL,
            b INTEGER NOT NULL,
            PRIMARY KEY (a, b)
          );
          CREATE TABLE lines (
            id INTEGER PRIMARY KEY,
            product_id INTEGER NOT NULL,
            ca INTEGER NOT NULL,
            cb INTEGER NOT NULL,
            FOREIGN KEY (product_id) REFERENCES products (id),
            FOREIGN KEY (ca, cb) REFERENCES composites (a, b)
          );
          CREATE TABLE detail_pairs (
            ca INTEGER NOT NULL,
            cb INTEGER NOT NULL,
            PRIMARY KEY (ca, cb),
            FOREIGN KEY (ca, cb) REFERENCES composites (a, b)
          );
        `);
      } finally {
        db.close();
      }

      const result = await readEnglish({ sqlitePath: path });
      expect(result.dialect).toBe('sqlite');
      expect(result.warnings).toEqual([]);
      const entities = result.diagram.spec.entities ?? [];
      expect(entities.map((entity) => entity.id)).toEqual([
        'categories',
        'composites',
        'detail_pairs',
        'lines',
        'products',
        'suppliers',
      ]);
      expect(entities.find((entity) => entity.id === 'suppliers')?.columns).toEqual([
        { name: 'id', type: 'INTEGER', key: 'pk' },
        { name: 'name', type: 'TEXT' },
        { name: 'code', type: 'TEXT', key: 'uk' },
      ]);
      expect(entities.find((entity) => entity.id === 'products')?.columns).toEqual([
        { name: 'id', type: 'INTEGER', key: 'pk' },
        { name: 'supplier_id', type: 'INTEGER', key: 'fk' },
        { name: 'category_id', type: 'INTEGER', key: 'fk', nullable: true },
        { name: 'sku', type: 'TEXT' },
        { name: 'note', type: 'TEXT', nullable: true },
      ]);
      expect(entities.find((entity) => entity.id === 'lines')?.columns).toEqual([
        { name: 'id', type: 'INTEGER', key: 'pk' },
        { name: 'product_id', type: 'INTEGER', key: 'fk' },
        { name: 'ca', type: 'INTEGER', key: 'fk' },
        { name: 'cb', type: 'INTEGER', key: 'fk' },
      ]);
      expect(result.diagram.spec.relations).toEqual(
        expect.arrayContaining([
          {
            from: 'categories',
            to: 'products',
            fromCard: 'zero-one',
            toCard: 'zero-many',
            fromColumns: ['id'],
            toColumns: ['category_id'],
          },
          {
            from: 'composites',
            to: 'detail_pairs',
            fromCard: 'one',
            toCard: 'zero-one',
            identifying: true,
            fromColumns: ['a', 'b'],
            toColumns: ['ca', 'cb'],
          },
          {
            from: 'composites',
            to: 'lines',
            fromCard: 'one',
            toCard: 'zero-many',
            fromColumns: ['a', 'b'],
            toColumns: ['ca', 'cb'],
          },
          {
            from: 'products',
            to: 'lines',
            fromCard: 'one',
            toCard: 'zero-many',
            fromColumns: ['id'],
            toColumns: ['product_id'],
          },
          {
            from: 'suppliers',
            to: 'products',
            fromCard: 'one',
            toCard: 'zero-many',
            fromColumns: ['id'],
            toColumns: ['supplier_id'],
          },
        ]),
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('infers sqlite from a sqlite: URL and a plain file path', async () => {
    const dir = tempDir();
    const path = join(dir, 'url.db');
    try {
      const db = new DatabaseSync(path);
      try {
        db.exec('CREATE TABLE things (id INTEGER PRIMARY KEY, name TEXT)');
      } finally {
        db.close();
      }
      const byUrl = await readEnglish({ url: `sqlite:${path}` });
      expect(byUrl.dialect).toBe('sqlite');
      expect(byUrl.diagram.spec.entities?.map((entity) => entity.id)).toEqual(['things']);
      const byPath = await readEnglish({ url: path });
      expect(byPath.dialect).toBe('sqlite');
      expect(byPath.diagram.spec.entities?.map((entity) => entity.id)).toEqual(['things']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('introspectDatabase SQLite roundtrip from toSql', () => {
  it('returns the same entities, columns and relations as the ER fixture', async () => {
    const fixture = erSpec({
      type: 'er',
      title: 'Shop',
      entities: [
        {
          id: 'CUSTOMER',
          columns: [
            { name: 'id', type: 'TEXT', key: 'pk' },
            { name: 'name', type: 'TEXT' },
            { name: 'notes', type: 'TEXT', nullable: true },
          ],
        },
        {
          id: 'PURCHASE',
          columns: [
            { name: 'id', type: 'INTEGER', key: 'pk' },
            { name: 'customer_id', type: 'TEXT', key: 'fk' },
            { name: 'total', type: 'numeric(12,2)' },
          ],
        },
        {
          id: 'PAYMENT',
          columns: [
            { name: 'purchase_id', type: 'INTEGER', key: 'pk' },
            { name: 'reference', type: 'varchar(40)', key: 'uk' },
            { name: 'data', type: 'TEXT' },
          ],
        },
        {
          id: 'TAG',
          columns: [
            { name: 'id', type: 'INTEGER', key: 'pk' },
            { name: 'name', type: 'TEXT' },
          ],
        },
        {
          id: 'BOOK',
          columns: [
            { name: 'id', type: 'INTEGER', key: 'pk' },
            { name: 'title', type: 'TEXT' },
          ],
        },
      ],
      relations: [
        { from: 'CUSTOMER', to: 'PURCHASE', fromCard: 'one', toCard: 'zero-many' },
        { from: 'PURCHASE', to: 'PAYMENT', fromCard: 'one', toCard: 'zero-one', identifying: true },
        { from: 'BOOK', to: 'TAG', fromCard: 'zero-many', toCard: 'many' },
      ],
    });
    const sql = toSql(fixture, 'sqlite');
    expect(sql.losses).toEqual([]);

    const dir = tempDir();
    const path = join(dir, 'roundtrip.db');
    try {
      const db = new DatabaseSync(path);
      try {
        db.exec(sql.text);
      } finally {
        db.close();
      }
      const result = await readEnglish({ sqlitePath: path });
      expect(result.dialect).toBe('sqlite');
      expect(result.diagram.spec.entities?.map((entity) => entity.id)).not.toContain('BOOK_TAG');
      expect(result.warnings).toHaveLength(1);
      expect(result.warnings[0]).toContain('BOOK_TAG');
      expect(normalizeSpec(result.diagram.spec)).toEqual(normalizeSpec(fixture));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
