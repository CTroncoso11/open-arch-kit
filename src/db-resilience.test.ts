import { describe, expect, it } from 'vitest';
import { introspectDatabase } from './db-introspect.js';
import { speakIn } from './i18n/request-lang.js';

const URL_PG = 'postgres://ana:s3cret@db.test/shop';
const URL_MYSQL = 'mysql://ana:s3cret@db.test/shop';

const coded = (code: string, message = code): Error => Object.assign(new Error(message), { code });
const never = <T>(): Promise<T> => new Promise<T>(() => undefined);

interface FakePg {
  clients: number;
  ended: number;
  listening: number;
  load: () => Promise<unknown>;
}

/** The `pg` module, with the outcome of each connection (by number, from 1) and of each query. */
function fakePg(connect: (n: number) => Promise<void>, query: (n: number) => Promise<unknown> = async () => ({ rows: [] })): FakePg {
  const seen: FakePg = { clients: 0, ended: 0, listening: 0, load: async () => ({ Client }) };
  class Client {
    private readonly n = ++seen.clients;
    connect(): Promise<void> {
      return connect(this.n);
    }
    query(): Promise<unknown> {
      return query(this.n);
    }
    on(): void {
      seen.listening++;
    }
    async end(): Promise<void> {
      seen.ended++;
    }
  }
  return seen;
}

const readEnglish: typeof introspectDatabase = (source, options) => speakIn('en', () => introspectDatabase(source, options));

describe('introspectDatabase when the database fails', () => {
  it('connects again after a refused connection, closing each try', async () => {
    const pg = fakePg(async (n) => {
      if (n < 3) throw coded('ECONNREFUSED');
    });
    expect((await readEnglish({ url: URL_PG }, { loadModule: pg.load })).dialect).toBe('postgres');
    expect(pg).toMatchObject({ clients: 3, ended: 3, listening: 3 });
  });

  it('reads from the start when the connection is lost halfway', async () => {
    const pg = fakePg(
      async () => undefined,
      async (n) => {
        if (n === 1) throw coded('ECONNRESET');
        return { rows: [] };
      },
    );
    await readEnglish({ url: URL_PG }, { loadModule: pg.load });
    expect(pg).toMatchObject({ clients: 2, ended: 2 });
  });

  it('does not insist with a wrong password, nor show it', async () => {
    const pg = fakePg(async () => {
      throw coded('28P01', 'password "s3cret" rejected');
    });
    await expect(readEnglish({ url: URL_PG }, { loadModule: pg.load })).rejects.toThrow('password "***" rejected');
    expect(pg).toMatchObject({ clients: 1, ended: 1 });
  });

  it.each([
    ['postgres', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'self-signed certificate', 'sslmode=no-verify'],
    ['mysql', 'HANDSHAKE_SSL_ERROR', 'self-signed certificate in certificate chain', 'ssl-mode=required'],
    ['sqlserver', 'ESOCKET', 'Failed to connect to db.test:1433 - self-signed certificate', 'trustServerCertificate=true'],
  ])('does not insist when the certificate of %s is not trusted, and says what to do', async (engine, code, reason, option) => {
    let tries = 0;
    const refuse = async (): Promise<never> => {
      tries++;
      throw Object.assign(new Error(reason), { code }, engine === 'sqlserver' && { originalError: Object.assign(new Error(reason), { code, cause: coded('DEPTH_ZERO_SELF_SIGNED_CERT') }) });
    };
    class Refused {
      connect = refuse;
      async end(): Promise<void> {}
      async close(): Promise<void> {}
    }
    const loadModule = async (): Promise<unknown> => ({ Client: Refused, ConnectionPool: Refused, createConnection: refuse });
    const failure = await readEnglish({ url: `${engine}://ana:s3cret@db.test/shop` }, { loadModule }).then(String, String);
    expect(tries).toBe(1);
    expect(failure).toContain(reason);
    expect(failure).toContain(`add ${option} to the URL`);
  });

  it('puts a limit to the locks of SQL Server in the batch of each query, and says who holds the catalog', async () => {
    const asked: string[] = [];
    class ConnectionPool {
      async connect(): Promise<void> {}
      request(): object {
        return {
          query: async (sql: string) => {
            asked.push(sql);
            if (asked.length > 1) throw Object.assign(new Error('Lock request time out period exceeded.'), { number: 1222, code: 'EREQUEST' });
            return { recordset: [{ db: 'dbo' }] };
          },
        };
      }
      async close(): Promise<void> {}
    }
    const read = readEnglish({ url: 'sqlserver://ana:s3cret@db.test/shop' }, { loadModule: async () => ({ ConnectionPool }), timeoutMs: 6000 });
    await expect(read).rejects.toThrow('Another session is changing this database');
    expect(asked).toHaveLength(2);
    expect(asked.every((sql) => sql.startsWith('SET LOCK_TIMEOUT 2000;\n'))).toBe(true);
  });

  it('gives up after three more tries with the reason of the last one', async () => {
    const pg = fakePg(async (n) => {
      throw coded('ECONNREFUSED', `try ${n}`);
    });
    await expect(readEnglish({ url: URL_PG }, { loadModule: pg.load })).rejects.toThrow('try 4');
    expect(pg).toMatchObject({ clients: 4, ended: 4 });
  });

  it('stops at the time limit and closes the connection that never opened', async () => {
    const pg = fakePg(() => never());
    await expect(readEnglish({ url: URL_PG }, { loadModule: pg.load, timeoutMs: 40 })).rejects.toThrow('Timed out');
    expect(pg).toMatchObject({ clients: 1, ended: 1 });
  });

  it('closes a MySQL connection that opens after the time limit', async () => {
    let ended = 0;
    let open: (connection: object) => void = () => undefined;
    const createConnection = (): Promise<object> => new Promise((done) => (open = done));
    await expect(readEnglish({ url: URL_MYSQL }, { loadModule: async () => ({ createConnection }), timeoutMs: 40 })).rejects.toThrow('Timed out');
    open({ query: async () => [], end: async () => void ended++ });
    await expect.poll(() => ended).toBe(1);
  });

  it('asks for nothing more once the time is up', async () => {
    let queries = 0;
    const query = async (): Promise<[]> => {
      queries++;
      await new Promise((done) => setTimeout(done, 60));
      return [];
    };
    await expect(readEnglish({ url: URL_PG }, { query, timeoutMs: 20 })).rejects.toThrow('Timed out');
    const atLimit = queries;
    await new Promise((done) => setTimeout(done, 120));
    expect(queries).toBe(atLimit);
  });

  it('answers each request in its own language when several run at once', async () => {
    const fail = (): Promise<string> =>
      introspectDatabase({ url: URL_PG }, { query: () => never(), timeoutMs: 30 }).then(
        () => 'ok',
        (e: unknown) => String(e),
      );
    const langs = Array.from({ length: 20 }, (_, i): 'es' | 'en' => (i % 2 === 0 ? 'es' : 'en'));
    const said = await Promise.all(langs.map((lang) => speakIn(lang, fail)));
    expect(new Set(said).size).toBe(2);
    expect(said.map((text) => (text.includes('Tiempo de espera') ? 'es' : 'en'))).toEqual(langs);
  });
});

/**
 * One server session that a pooler lends to one client after another, with the rules of PostgreSQL that matter here:
 * a SET outlives the client, a message with several statements stops at the first that fails, and a transaction with a
 * failure refuses all but its end.
 */
class SharedSession {
  readonly messages: string[] = [];
  readOnly = false;
  transaction: 'none' | 'open' | 'failed' = 'none';
  constructor(private readonly refuses: (sql: string) => boolean = () => false) {}

  async query(message: string): Promise<unknown> {
    this.messages.push(message);
    const results = message.split(/;(?=BEGIN|ROLLBACK|COMMIT|\n|\s*(?:SELECT|WITH)\b)|\n;/).map((sql) => this.run(sql.trim()));
    return results.length === 1 ? results[0] : results;
  }

  private run(sql: string): { rows: [] } {
    if (/^(?:ROLLBACK|COMMIT)/.test(sql)) this.transaction = 'none';
    else if (this.transaction === 'failed') throw coded('25P02', 'current transaction is aborted');
    else if (/^BEGIN/.test(sql)) this.transaction = 'open';
    else if (/^SET (?!LOCAL)/.test(sql)) this.readOnly = true;
    else if (this.refuses(sql)) {
      if (this.transaction === 'open') this.transaction = 'failed';
      throw coded('42501', 'permission denied');
    }
    return { rows: [] };
  }
}

describe('PostgreSQL behind a pooler that shares sessions', () => {
  const lend = (session: SharedSession) => async (): Promise<unknown> => ({
    Client: class {
      connect = async (): Promise<void> => undefined;
      query = (sql: string): Promise<unknown> => session.query(sql);
      end = async (): Promise<void> => undefined;
    },
  });

  it('leaves the session as it was, also when a part cannot be read', async () => {
    const session = new SharedSession((sql) => sql.includes('pg_trigger'));
    const { warnings } = await readEnglish({ url: URL_PG, full: true }, { loadModule: lend(session) });
    expect(warnings).toEqual([expect.stringContaining('permission denied')]);
    expect(session).toMatchObject({ readOnly: false, transaction: 'none' });
  });

  it('reads nothing outside a read-only transaction, and none lasts longer than its message', async () => {
    const session = new SharedSession();
    await readEnglish({ url: URL_PG, full: true }, { loadModule: lend(session) });
    expect(session.messages.length).toBeGreaterThan(5);
    for (const message of session.messages) expect(message).toMatch(/^BEGIN TRANSACTION READ ONLY;[^]*;ROLLBACK$/);
  });
});

describe('a driver that does not load', () => {
  it('is only missing when it is the package itself that is not there', async () => {
    const said = (loadModule: () => Promise<unknown>): Promise<string> => readEnglish({ url: URL_PG }, { loadModule }).then(() => '', String);
    const missing = (name: string): Error => coded('ERR_MODULE_NOT_FOUND', `Cannot find package '${name}' imported from /app/index.js`);
    expect(await said(() => Promise.reject(missing('pg')))).toContain('install pg');
    expect(await said(() => Promise.reject(missing('pg-types')))).toContain("could not be loaded: Cannot find package 'pg-types'");
    expect(await said(() => Promise.reject(new SyntaxError('Unexpected token')))).toContain('The pg driver is installed, but it could not be loaded: Unexpected token');
  });
});

describe('the password of MySQL', () => {
  /** The security settings the driver receives for `url`. */
  async function settings(url: string): Promise<Record<string, unknown>> {
    let seen: Record<string, unknown> = {};
    const createConnection = async (config: Record<string, unknown>): Promise<object> => {
      seen = config;
      return { query: async () => [], end: async () => undefined };
    };
    await readEnglish({ url }, { loadModule: async () => ({ createConnection }) });
    return Object.fromEntries(Object.entries(seen).filter(([key]) => key === 'ssl' || key === 'allowPublicKeyRetrieval'));
  }

  it.each([
    ['mysql://a:b@localhost/t', { allowPublicKeyRetrieval: true }],
    ['mysql://a:b@[::1]/t', { allowPublicKeyRetrieval: true }],
    ['mysql://a:b@db.test/t', {}],
    ['mysql://a:b@db.test/t?ssl-mode=DISABLED', {}],
    ['mysql://a:b@db.test/t?ssl-mode=REQUIRED', { ssl: { rejectUnauthorized: false } }],
    ['mysql://a:b@db.test/t?ssl-mode=VERIFY_IDENTITY', { ssl: { rejectUnauthorized: true } }],
    ['mysql://a:b@db.test/t?sslmode=verify-full', { ssl: { rejectUnauthorized: true } }],
  ])('goes to %s with %j', async (url, expected) => {
    expect(await settings(url)).toEqual(expected);
  });

  it('says what to add to the URL when the server asks for encryption', async () => {
    const createConnection = async (): Promise<never> => {
      throw coded('PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED');
    };
    await expect(readEnglish({ url: URL_MYSQL }, { loadModule: async () => ({ createConnection }) })).rejects.toThrow('ssl-mode=VERIFY_IDENTITY');
  });
});
