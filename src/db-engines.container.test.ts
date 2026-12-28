import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toSql } from './convert/to-sql/index.js';
import { introspectDatabase } from './db-introspect.js';
import { START_ENGINE, cuttingProxy, type Engine, type ServerDialect } from './test-utils/engines.js';
import { erSpec, normalizeSpec } from './test-utils/er.js';

/** Reads diagrams from real servers in Docker (Testcontainers). `npm run test:no-docker` leaves this file out. */

const SHOP = erSpec({
  type: 'er',
  title: 'Shop',
  entities: [
    {
      id: 'customer',
      columns: [
        { name: 'id', type: 'varchar(36)', key: 'pk' },
        { name: 'name', type: 'varchar(80)' },
        { name: 'notes', type: 'text', nullable: true },
      ],
    },
    {
      id: 'purchase',
      columns: [
        { name: 'id', type: 'integer', key: 'pk' },
        { name: 'customer_id', type: 'varchar(36)', key: 'fk' },
        { name: 'total', type: 'numeric(12,2)' },
      ],
    },
    {
      id: 'payment',
      columns: [
        { name: 'purchase_id', type: 'integer', key: 'pk' },
        { name: 'reference', type: 'varchar(40)', key: 'uk' },
      ],
    },
    { id: 'tag', columns: [{ name: 'id', type: 'integer', key: 'pk' }] },
    { id: 'book', columns: [{ name: 'id', type: 'integer', key: 'pk' }] },
  ],
  relations: [
    { from: 'customer', to: 'purchase', fromCard: 'one', toCard: 'zero-many' },
    { from: 'purchase', to: 'payment', fromCard: 'one', toCard: 'zero-one', identifying: true },
    { from: 'book', to: 'tag', fromCard: 'zero-many', toCard: 'many' },
  ],
});

/** What a hand-made database has and the exporter does not write: a key of two columns, a self reference and a view. */
const DEPOT = [
  'CREATE TABLE depot (country CHAR(2) NOT NULL, code INT NOT NULL, name VARCHAR(40) NOT NULL UNIQUE, PRIMARY KEY (country, code))',
  `CREATE TABLE stock (
    id INT NOT NULL PRIMARY KEY, country CHAR(2) NOT NULL, code INT NOT NULL, origin_id INT NULL, price DECIMAL(12,2) NOT NULL,
    FOREIGN KEY (country, code) REFERENCES depot (country, code),
    FOREIGN KEY (origin_id) REFERENCES stock (id)
  )`,
  'CREATE VIEW summary AS SELECT id FROM stock',
];

/** How each engine names the types of `id`, `name` and `notes` of customer, and `id` and `total` of purchase. */
const TYPES: Readonly<Record<ServerDialect, readonly string[]>> = {
  postgres: ['character varying(36)', 'character varying(80)', 'text', 'integer', 'numeric(12,2)'],
  mysql: ['varchar(36)', 'varchar(80)', 'text', 'int', 'decimal(12,2)'],
  mariadb: ['varchar(36)', 'varchar(80)', 'text', 'int(11)', 'decimal(12,2)'],
  sqlserver: ['varchar(36)', 'varchar(80)', 'nvarchar(max)', 'int', 'numeric(12,2)'],
};

const withoutTypes = (spec: Parameters<typeof normalizeSpec>[0]): ReturnType<typeof normalizeSpec> => {
  const { entities, relations } = normalizeSpec(spec);
  return { entities: entities.map((e) => ({ ...e, columns: e.columns.map(({ type: _type, ...column }) => column) })), relations };
};

const DIALECTS = ['postgres', 'mysql', 'mariadb', 'sqlserver'] as const;
const started = new Map<ServerDialect, PromiseSettledResult<Engine>>();
const running = (dialect: ServerDialect): Engine => {
  const result = started.get(dialect);
  if (result?.status === 'fulfilled') return result.value;
  throw new Error(`Could not start ${dialect} with Docker (${String(result?.reason)}). Open Docker Desktop, or use: npm run test:no-docker`);
};

// All at once: the slowest one sets the time.
beforeAll(async () => {
  await Promise.all(
    DIALECTS.map(async (dialect) => {
      const [result] = await Promise.allSettled([START_ENGINE[dialect]()]);
      started.set(dialect, result);
    }),
  );
}, 180_000);
afterAll(() => Promise.all([...started.values()].map((s) => (s.status === 'fulfilled' ? s.value.stop() : undefined))));

describe.each(DIALECTS)('a real %s', (dialect) => {
  beforeAll(async () => {
    await running(dialect).create('shop', [toSql(SHOP, dialect).text]);
    await running(dialect).create('depot_db', DEPOT);
  });

  it('gives back the diagram whose SQL built the database', async () => {
    const { diagram, dialect: read, warnings } = await introspectDatabase({ url: running(dialect).url('shop') });
    expect(read).toBe(dialect);
    expect(withoutTypes(diagram.spec)).toEqual(withoutTypes(SHOP));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('book_tag');
    const typeOf = (table: string, column: string): string | undefined => diagram.spec.entities?.find((e) => e.id === table)?.columns?.find((c) => c.name === column)?.type;
    expect([typeOf('customer', 'id'), typeOf('customer', 'name'), typeOf('customer', 'notes'), typeOf('purchase', 'id'), typeOf('purchase', 'total')]).toEqual(TYPES[dialect]);
  });

  it('reads keys of two columns, self references and unique columns, and leaves views out', async () => {
    const { diagram } = await introspectDatabase({ url: running(dialect).url('depot_db') });
    const { entities, relations } = normalizeSpec(diagram.spec);
    expect(entities.map((e) => e.id)).toEqual(['depot', 'stock']);
    expect(entities.map((e) => e.columns.map((c) => `${c.name}${c.key ? ` ${c.key}` : ''}${c.nullable ? ' null' : ''}`))).toEqual([
      ['country pk', 'code pk', 'name uk'],
      ['id pk', 'country fk', 'code fk', 'origin_id fk null', 'price'],
    ]);
    expect(relations.map((r) => `${r.from} > ${r.to}`)).toEqual(['depot > stock', 'stock > stock']);
    expect(diagram.spec.relations?.find((r) => r.from === 'depot')).toMatchObject({ fromColumns: ['country', 'code'], toColumns: ['country', 'code'] });
  });

  it('reads again when the connection breaks at the start and halfway', async () => {
    const proxy = await cuttingProxy(running(dialect), (n, packets) => n === 1 || (n === 2 && packets >= 5));
    try {
      const { diagram } = await introspectDatabase({ url: running(dialect).url('shop', { port: proxy.port }) });
      expect(withoutTypes(diagram.spec)).toEqual(withoutTypes(SHOP));
      // The SQL Server driver opens a connection to try the settings and then another one to work.
      expect(proxy.connections()).toBe(dialect === 'sqlserver' ? 4 : 3);
    } finally {
      await proxy.close();
    }
  });

  it('tries a wrong password once and never shows it', async () => {
    const proxy = await cuttingProxy(running(dialect), () => false);
    const password = 'Wrong-Password-123';
    try {
      const error: unknown = await introspectDatabase({ url: running(dialect).url('shop', { port: proxy.port, password }) }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(Error);
      expect(String(error)).not.toContain(password);
      expect(proxy.connections()).toBe(1);
    } finally {
      await proxy.close();
    }
  });
});

describe('a real mysql over TLS', () => {
  it('reads with the certificate of the server, and rejects it when asked to check it', async () => {
    await running('mysql').create('encrypted', DEPOT);
    const url = running('mysql').url('encrypted');
    expect((await introspectDatabase({ url: `${url}?ssl-mode=REQUIRED` })).diagram.spec.entities).toHaveLength(2);
    await expect(introspectDatabase({ url: `${url}?ssl-mode=VERIFY_IDENTITY` })).rejects.toThrow(/certificate/i);
  });
});
