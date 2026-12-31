import { afterEach, describe, expect, it } from 'vitest';
import { introspectDatabase } from '../../db-introspect.js';
import { speakIn } from '../../i18n/request-lang.js';
import { databaseName, sourceLabel } from '../describe-db.js';
import { maskUrl, parseConnection } from './connection-url.js';

const VARIABLE = 'OAK_TEST_DATABASE_URL';

/** Each piece of a password that would tell something about it. */
const TELLTALE = /topsecret|tail9|hidden/i;

const FORMS: readonly string[] = [
  // The form of Prisma and JDBC.
  'sqlserver://dbhost;database=shop;user=sa;password=TopSecret9;encrypt=true',
  'sqlserver://dbhost:1433;database=shop;user=sa;password=TopSecret9',
  'SQLSERVER://dbhost;Database=shop;User=sa;PassWord=TopSecret9',
  'mssql://dbhost;user=sa;PWD=TopSecret9',
  'sqlserver://dbhost;user=sa;password={Top;Secret=9@hidden/tail9};database=shop',
  'sqlserver://dbhost;user=sa;password=TopSecret@tail9;database=shop',
  'sqlserver://dbhost:1433;user=sa;password=TopSecret@tail9',
  'sqlserver://dbhost\\SQLEXPRESS;user=sa;password=TopSecret9',
  'sqlserver://sa:TopSecret9@dbhost;database=shop',
  'sqlserver://dbhost/shop;user=sa;password=TopSecret9',
  'sqlserver://dbhost;user=sa; password = TopSecret9 ;database=shop',
  'jdbc:sqlserver://dbhost;user=sa;password=TopSecret9',
  // The same in an engine that does not take it.
  'postgres://dbhost;user=ana;password=TopSecret9',
  'postgres://dbhost;user=ana;password=TopSecret@tail9',
  'mysql://dbhost;user=ana;password=TopSecret9',
  'mariadb://dbhost:3306;user=ana;password=TopSecret9',
  // In the query.
  'postgres://dbhost/shop?user=ana&password=TopSecret9',
  'postgres://dbhost/shop?user=ana&PASSWORD=TopSecret9',
  'postgres://dbhost/shop?user=ana&%70assword=TopSecret9',
  'postgres://dbhost/shop?password=TopSecret#tail9',
  'postgres://dbhost/shop?password=TopSecret;tail9',
  'postgres://dbhost/shop?sslpassword=TopSecret9',
  'postgres://dbhost/shop?host=x;password=TopSecret9',
  'sqlserver://dbhost/shop?password=TopSecret9&encrypt=true',
  // Before the server name.
  'postgres://ana:TopSecret9@dbhost/shop',
  'postgres://:TopSecret9@dbhost/shop',
  'postgres://ana:TopSecret%40tail9@dbhost/shop',
  'postgres://ana:TopSecret@tail9@dbhost/shop',
  'postgres://ana%3ATopSecret9@dbhost/shop',
  'POSTGRES://ana:TopSecret9@DBHOST/shop',
  'mysql://ana:TopSecret 9@dbhost/shop',
  // Broken: the password was not encoded.
  'postgres://ana:TopSecret/tail9@dbhost/shop',
  'postgres://ana:TopSecret?tail9@dbhost/shop',
  'postgres://ana:TopSecret#tail9@dbhost/shop',
  'postgres://ana:a@topsecret/tail9@dbhost/shop',
  'mysql://ana:a@topsecret?tail9@dbhost/shop',
  'mysql://ana:a@topsecret#tail9@dbhost/shop',
  'sqlserver://ana:a@topsecret/tail9@dbhost/shop',
  'mysql://ana:12/topsecret@dbhost/shop',
  'postgres://ana:TopSecret9@dbhost:port/shop',
  'postgres://ana:TopSecret9@db host/shop',
  'postgres://ana:TopSecret9@dbhost%3Bpassword%3Dtail9/shop',
  // Not URLs.
  'ana:TopSecret9@dbhost/shop',
  'Server=dbhost;Database=shop;User Id=sa;Password=TopSecret9;',
  'Password=TopSecret9;Server=dbhost',
  'host=dbhost user=ana password=TopSecret9 dbname=shop',
  "host=dbhost password='Top Secret tail9' dbname=shop",
];

interface Seen {
  hosts: string[];
}

/** The four drivers, over a server that is never there: each repeats all it was given, as a bad driver would. */
function drivers(seen: Seen): (specifier: string) => Promise<unknown> {
  const refuse = (host: string, config: unknown): never => {
    seen.hosts.push(host);
    throw new Error(`Failed to connect to ${host}: ${JSON.stringify(config)} ${JSON.stringify(config).toLowerCase()}`);
  };
  class Client {
    constructor(private readonly config: { connectionString: string }) {}
    async connect(): Promise<void> {
      refuse(new URL(this.config.connectionString).hostname, this.config);
    }
    async end(): Promise<void> {}
  }
  class ConnectionPool {
    constructor(private readonly config: { server: string }) {}
    async connect(): Promise<void> {
      refuse(this.config.server, this.config);
    }
    async close(): Promise<void> {}
  }
  class DatabaseSync {
    constructor(path: string) {
      throw new Error(`unable to open ${path}`);
    }
  }
  return async () => ({ Client, ConnectionPool, DatabaseSync, createConnection: async (config: { host: string }) => refuse(config.host, config) });
}

const failure = (work: Promise<unknown>): Promise<string> =>
  work.then(
    () => 'it did not fail',
    (error: unknown) => (error instanceof Error ? `${error.message} ${error.stack ?? ''} ${JSON.stringify(error)}` : String(error)),
  );

afterEach(() => void delete process.env[VARIABLE]);

describe('a connection URL never shows its password', () => {
  it.each(FORMS)('%s', async (url) => {
    for (const lang of ['es', 'en'] as const) {
      await speakIn(lang, async () => {
        const seen: Seen = { hosts: [] };
        const loadModule = drivers(seen);
        process.env[VARIABLE] = url;
        for (const source of [{ url }, { urlEnv: VARIABLE }, { url, dialect: 'postgres' }, { url, dialect: 'mysql' }, { url, dialect: 'sqlserver' }, { sqlitePath: url }] as const) {
          const said = await failure(introspectDatabase(source, { loadModule }));
          expect(said).not.toMatch(TELLTALE);
          expect(said).not.toContain('it did not fail');
          expect(sourceLabel(source)).not.toMatch(TELLTALE);
          expect(databaseName(source)).not.toMatch('sqlitePath' in source ? /topsecret9/i : TELLTALE);
        }
        expect(await failure(introspectDatabase({ urlEnv: url }, { loadModule }))).not.toMatch(TELLTALE);
        expect(maskUrl(url)).not.toMatch(TELLTALE);
        // What the driver gets as a server name goes to the DNS.
        for (const host of seen.hosts) expect(host).not.toMatch(TELLTALE);
      });
    }
  });
});

describe('parseConnection', () => {
  it('reads the form of Prisma and JDBC for SQL Server', () => {
    const parts = parseConnection('sqlserver://db.test:1434;database=shop;user=sa;password={a;b}}c};encrypt=false;trustServerCertificate=true', true);
    expect(parts).toMatchObject({ host: 'db.test', port: 1434, database: 'shop', user: 'sa', password: 'a;b}c' });
    expect(parts?.search.get('encrypt')).toBe('false');
    expect(parts?.search.get('trustServerCertificate')).toBe('true');
    expect(parseConnection('sqlserver://db\\EXPRESS;databaseName=shop;userName=sa;password=x', true)).toMatchObject({ host: 'db', instance: 'EXPRESS', database: 'shop', user: 'sa' });
    expect(parseConnection('postgres://db.test;database=shop')).toBeUndefined();
  });

  it.each([
    ['postgres://ana:p%40ss@db.test:5433/shop', { host: 'db.test', port: 5433, user: 'ana', password: 'p@ss', database: 'shop' }],
    ['mysql://ana:p;w=x@db.test/shop', { host: 'db.test', password: 'p;w=x' }],
    ['sqlserver://sa:p;w=x@db.test/shop', { host: 'db.test', password: 'p;w=x' }],
    ['postgres://ana:x@[::1]/shop', { host: '::1' }],
    ['postgres://ana:x@/shop?host=/var/run/postgresql', { host: '', user: 'ana', database: 'shop' }],
    ['postgres://ana:x@%2Fvar%2Frun%2Fpostgresql/shop', { host: '%2Fvar%2Frun%2Fpostgresql' }],
    ['postgres://db.test/shop?user=ana@corp.test', { host: 'db.test' }],
    ['postgres://my_db-1/shop', { host: 'my_db-1' }],
  ])('still reads %s', (url, expected) => {
    expect(parseConnection(url, true)).toMatchObject(expected);
  });

  it('answers at once to properties that never end', () => {
    for (const text of [`sqlserver://dbhost;a=b;${' '.repeat(50_000)}x`, `sqlserver://dbhost;${' '.repeat(50_000)}!`, `sqlserver://dbhost;a=${'}'.repeat(50_000)}`, `sqlserver://dbhost;a={${'}'.repeat(50_001)}x`]) {
      const start = performance.now();
      parseConnection(text, true);
      maskUrl(text);
      expect(performance.now() - start).toBeLessThan(1000);
    }
  });
});
