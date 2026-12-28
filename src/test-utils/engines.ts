import { connect, createServer, type AddressInfo, type Socket } from 'node:net';
import { MariaDbContainer } from '@testcontainers/mariadb';
import { MSSQLServerContainer } from '@testcontainers/mssqlserver';
import { MySqlContainer } from '@testcontainers/mysql';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { StartedTestContainer } from 'testcontainers';
import type { SqlDialect } from '../convert/to-sql/dialects.js';

export type ServerDialect = Exclude<SqlDialect, 'sqlite'>;

/** A database server in Docker. */
export interface Engine {
  host: string;
  port: number;
  password: string;
  /** The URL of `database`, through another port or with another password when given. */
  url(database: string, at?: { port?: number; password?: string }): string;
  /** Creates `database` and runs each batch of `sql` in it with the client that comes in the container. */
  create(database: string, sql: readonly string[]): Promise<void>;
  stop(): Promise<void>;
}

interface Account {
  scheme: string;
  user: string;
  password: string;
  port: number;
  /** Database to be in while creating another one. */
  home: string;
  /** Added to every URL, such as how to treat the certificate of a test server. */
  params?: string;
}

type Client = (sql: string, database: string) => { command: string[]; env?: Record<string, string> };

function engine(container: StartedTestContainer, { scheme, user, password, port, home, params = '' }: Account, client: Client): Engine {
  const run = async (sql: string, database: string): Promise<void> => {
    const { command, env } = client(sql, database);
    const { exitCode, output } = await container.exec(command, { ...(env && { env }) });
    if (exitCode !== 0) throw new Error(`${scheme}: ${output}\n${sql}`);
  };
  const host = container.getHost();
  return {
    host,
    port,
    password,
    url: (database, at = {}) => `${scheme}://${user}:${encodeURIComponent(at.password ?? password)}@${host}:${at.port ?? port}/${database}${params}`,
    create: async (database, sql) => {
      await run(`CREATE DATABASE ${database}`, home);
      for (const batch of sql) await run(batch, database);
    },
    stop: async () => void (await container.stop()),
  };
}

export const START_ENGINE: Readonly<Record<ServerDialect, () => Promise<Engine>>> = {
  postgres: async () => {
    const c = await new PostgreSqlContainer(process.env.OAK_TEST_POSTGRES ?? 'postgres:18.7-alpine').start();
    const account = { scheme: 'postgres', user: c.getUsername(), password: c.getPassword(), port: c.getPort(), home: c.getDatabase() };
    return engine(c, account, (sql, db) => ({ command: ['psql', '-v', 'ON_ERROR_STOP=1', '-U', c.getUsername(), '-d', db, '-c', sql] }));
  },
  mysql: async () => {
    const c = await new MySqlContainer('mysql:8.4').start();
    const account = { scheme: 'mysql', user: 'root', password: c.getRootPassword(), port: c.getPort(), home: c.getDatabase() };
    return engine(c, account, (sql, db) => ({ command: ['mysql', '-uroot', db, '-e', sql], env: { MYSQL_PWD: c.getRootPassword() } }));
  },
  mariadb: async () => {
    const c = await new MariaDbContainer('mariadb:10.11').start();
    const account = { scheme: 'mariadb', user: 'root', password: c.getRootPassword(), port: c.getPort(), home: c.getDatabase() };
    return engine(c, account, (sql, db) => ({ command: ['mariadb', '-uroot', db, '-e', sql], env: { MYSQL_PWD: c.getRootPassword() } }));
  },
  sqlserver: async () => {
    const c = await new MSSQLServerContainer('mcr.microsoft.com/mssql/server:2022-latest').acceptLicense().start();
    const account = { scheme: 'sqlserver', user: 'sa', password: c.getPassword(), port: c.getPort(), home: 'master', params: '?trustServerCertificate=true' };
    return engine(c, account, (sql, db) => ({ command: ['/opt/mssql-tools18/bin/sqlcmd', '-C', '-b', '-I', '-S', 'localhost', '-U', 'sa', '-d', db, '-Q', sql], env: { SQLCMDPASSWORD: c.getPassword() } }));
  },
};

export interface CuttingProxy {
  port: number;
  /** Connections made through it. */
  connections(): number;
  close(): Promise<void>;
}

/** A way to `engine` that resets connection `n` (from 1) as soon as `cut` says so, given the packets it sent. */
export async function cuttingProxy(engine: Engine, cut: (n: number, packets: number) => boolean): Promise<CuttingProxy> {
  let connections = 0;
  const open = new Set<Socket>();
  const server = createServer((client) => {
    const n = ++connections;
    let packets = 0;
    if (cut(n, packets)) return void client.resetAndDestroy();
    const db = connect(engine.port, engine.host);
    const both = [client, db];
    for (const socket of both) {
      open.add(socket);
      socket.on('error', () => undefined);
      socket.on('close', () => {
        open.delete(socket);
        for (const other of both) other.destroy();
      });
    }
    client.on('data', (data) => {
      if (cut(n, ++packets)) client.resetAndDestroy();
      else db.write(data);
    });
    db.on('data', (data) => client.write(data));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return {
    port: (server.address() as AddressInfo).port,
    connections: () => connections,
    close: () => {
      for (const socket of open) socket.destroy();
      return new Promise((done) => server.close(() => done()));
    },
  };
}
