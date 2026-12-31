import type { SqlDialect } from '../../convert/to-sql/dialects.js';

/**
 * Connection URLs: what they say, and how to write them without their password. People paste them with a password that
 * is not encoded, and `new URL` then takes a part of it for the server name, which would go to the DNS in plain text.
 * So an address is only trusted when nothing in it can be a piece of a password.
 */

export function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

const SECRET_KEY = /pass|pwd|secret|token|credential/i;
const isSecretKey = (key: string): boolean => SECRET_KEY.test(safeDecode(key));

/**
 * `key=value` in a query, in the form of JDBC or in a list of words. `;` may be a letter of a password in a query and
 * `&` one in the form of JDBC, where braces protect any letter, so what ends a value depends on how it starts.
 */
const PARAMETER = /([?&][^=?&;#\s]{1,200}=)([^&]*)|(;\s*[^=?&;#\s]{1,200}\s*=\s*)(\{(?:[^}]|\}\})*\}|[^;]*)|((?:^|\s)[^=?&;#\s]{1,200}\s*=\s*)('(?:[^'\\]|\\.)*'|[^\s;&]*)/g;

/** The text without the values of its secret parameters, which go to `found`. In a path, a folder before the `=` says that it is of the name of a file. */
function maskParameters(text: string, found: (secret: string) => void = () => undefined, isPath = false): string {
  return text.replace(PARAMETER, (_whole, ...groups: (string | undefined)[]) => {
    const at = [0, 2, 4].find((i) => groups[i] !== undefined) ?? 0;
    const [head = '', value = ''] = [groups[at], groups[at + 1]];
    if (isPath && at === 4 && /[\\/]/.test(head)) return `${head}${maskParameters(`/${value}`, found, true).slice(1)}`;
    // What was taken as one value may hold parameters written after another sign.
    if (value === '' || !isSecretKey(head.replace(/=\s*$/, ''))) return `${head}${maskParameters(value, found, isPath)}`;
    found(value);
    return `${head}***`;
  });
}

/** Parameters whose value may hold an `@` that nobody encoded; in any other place it belongs to a password. */
const MAY_HOLD_AT = /^(?:user(?:name)?|uid|application_?name|app|options|[^=]*(?:pass|pwd|secret|token)[^=]*)=/i;

/** `scheme://`, what comes before the `@` of the server name, and whether another `@` says that this is not to be trusted. */
interface Head {
  scheme: string;
  userinfo?: string;
  rest: string;
  misplaced: boolean;
}

function headOf(url: string): Head | undefined {
  const match = /^([A-Za-z][A-Za-z0-9+.:-]*:\/\/)([^]*)$/.exec(url);
  if (!match) return undefined;
  const [, scheme = '', all = ''] = match;
  const authority = /^[^/?#]*/.exec(all)?.[0] ?? '';
  const [path = '', ...query] = all.slice(authority.length).split('?');
  const misplaced = path.includes('@') || query.join('?').split('&').some((part) => part.includes('@') && !MAY_HOLD_AT.test(part));
  const at = (misplaced ? all : authority).lastIndexOf('@');
  return { scheme, ...(at >= 0 && { userinfo: all.slice(0, at) }), rest: all.slice(at + 1), misplaced };
}

/** Where the password starts in the userinfo; the `:` before it may be encoded. */
function passwordAt(userinfo: string): number {
  const colon = /:|%3a/i.exec(userinfo);
  return colon ? colon.index + colon[0].length : -1;
}

/** `user:password@server`, without a scheme. One letter before the `:` is a disk of Windows. */
const USER_AND_PASSWORD = /^([^/\\\s:@]{2,}:)\S*@/;

/** The URL, or any text, without its passwords. Of a URL that cannot be read only the scheme is left. */
export function maskUrl(url: string): string {
  const file = /^(?:sqlite|file):/i.test(url.trim());
  const head = file ? undefined : headOf(url);
  if (!head) return maskParameters(file ? url : url.replace(USER_AND_PASSWORD, '$1***@'));
  if (!parseConnection(url, true)) return `${head.scheme}***`;
  const at = SERVER_PROPERTIES.test(url.trim()) ? (SERVER_PROPERTIES.exec(url.trim())?.[1] ?? '').length - 1 : (head.userinfo?.length ?? -1);
  const all = url.slice(url.indexOf('://') + 3);
  if (at < 0) return `${head.scheme}${maskParameters(all)}`;
  const userinfo = all.slice(0, at);
  const password = passwordAt(userinfo);
  return `${head.scheme}${password < 0 ? userinfo : `${userinfo.slice(0, password)}***`}@${maskParameters(all.slice(at + 1))}`;
}

/** The path of a SQLite file without what a connection URL, given in its place, would have of a password. */
export const maskPath = (path: string): string =>
  path.includes('://') ? maskUrl(path) : maskParameters(path.replace(USER_AND_PASSWORD, '$1***@'), undefined, true);

/** Every way the passwords of `input` may be written in an error, the longest first. */
export function secretsFrom(input: string): string[] {
  const found = new Set<string>();
  const add = (value: string | undefined): void => {
    if (!value) return;
    for (const written of [value, safeDecode(value), safeDecode(value.replaceAll('+', ' '))]) {
      if (written === '') continue;
      found.add(written);
      found.add(encodeURIComponent(written));
      found.add(encodeURI(written));
    }
  };
  maskParameters(input, (value) => {
    add(value.trim());
    if (/^[{'][^]*[}']$/.test(value.trim())) add(value.trim().slice(1, -1).replaceAll('}}', '}'));
    // A password that was not encoded may end before the URL thinks it does.
    add(value.split(/[;#]/)[0]);
  });
  const userinfo = headOf(input)?.userinfo ?? /^([^/\s]*)@/.exec(input)?.[1];
  if (userinfo !== undefined) {
    const at = passwordAt(userinfo);
    if (at >= 0) add(userinfo.slice(at));
  }
  try {
    const parsed = new URL(input);
    add(parsed.password);
    for (const [key, value] of parsed.searchParams) if (isSecretKey(key)) add(value);
  } catch {
    // The text was already searched as it is.
  }
  return [...found].sort((a, b) => b.length - a.length);
}

export interface ConnectionParts {
  host: string;
  port?: number;
  /** A named instance of SQL Server, which its browser service turns into a port. */
  instance?: string;
  database: string;
  user: string;
  password: string;
  search: URLSearchParams;
}

/** The form of JDBC and Prisma for SQL Server: `sqlserver://host:1433;database=shop;user=sa;password=...`. */
const SERVER_PROPERTIES = /^[A-Za-z][A-Za-z0-9+.-]*:\/\/((?:[^@;/?#]*@)?)(\[[^\]]*\]|[^:;@/?#\\\s]+)(?:\\([^:;@/?#\s]+))?(?::(\d+))?(?:\/([^;?#]*))?;(?=\s*$|[\w\s]+=)([^]*)$/;

/** Blanks stay in both groups: to leave them out here would go back over each row of them. */
const PROPERTY = /(?:^|;)([^=;]+)=(\s*\{(?:[^}]|\}\})*\}(?=\s*(?:;|$))|[^;]*)/g;

function serverProperties(match: RegExpExecArray): ConnectionParts {
  const [, userinfo = '', host = '', instance, port, database = '', text = ''] = match;
  const properties = new Map<string, string>();
  for (const [, key = '', written = ''] of text.matchAll(PROPERTY)) {
    const value = written.trim();
    const plain = value.startsWith('{') && value.endsWith('}') ? value.slice(1, -1).replaceAll('}}', '}') : value;
    properties.set(key.replaceAll(/\s/g, '').toLowerCase(), plain);
  }
  const first = (...keys: string[]): string | undefined => keys.map((key) => properties.get(key)).find((value) => value !== undefined);
  const [user = '', ...password] = userinfo.slice(0, -1).split(':');
  const search = new URLSearchParams();
  const encrypt = first('encrypt');
  const trust = first('trustservercertificate');
  if (encrypt !== undefined) search.set('encrypt', encrypt.toLowerCase());
  if (trust !== undefined) search.set('trustServerCertificate', trust);
  const named = instance ?? first('instancename', 'instance');
  const number = Number(port ?? first('port', 'portnumber') ?? '');
  return {
    host: host.replace(/^\[|\]$/g, ''),
    ...(Number.isInteger(number) && number > 0 && { port: number }),
    ...(named !== undefined && { instance: named }),
    database: first('database', 'databasename', 'initialcatalog') ?? safeDecode(database),
    user: first('user', 'username', 'uid', 'userid') ?? safeDecode(user),
    password: first('password', 'pwd') ?? safeDecode(password.join(':')),
    search,
  };
}

/** Letters no server name has. A host that is the folder of a socket, for PostgreSQL, has `/`. */
const NOT_A_HOST = /[;=\s@?#&:{}"'<>|\\%]/;
const isHost = (host: string): boolean => /^[\da-f:.]+$/i.test(host) || !NOT_A_HOST.test(safeDecode(host));

/** What a URL says, or undefined when it cannot be read without a doubt. */
export function parseConnection(url: string, sqlServer = false): ConnectionParts | undefined {
  const input = url.trim();
  const properties = SERVER_PROPERTIES.exec(input);
  if (properties) return sqlServer ? serverProperties(properties) : undefined;
  if (headOf(input)?.misplaced !== false || /:.*:\/\//.test(input.slice(0, input.indexOf('://') + 3))) return undefined;
  let parsed: URL;
  let socket = false;
  try {
    parsed = new URL(input);
  } catch {
    // PostgreSQL takes a URL with a user and no server name, when the query says where its socket is.
    if (!input.includes('@/')) return undefined;
    try {
      parsed = new URL(input.replace('@/', '@localhost/'));
      socket = true;
    } catch {
      return undefined;
    }
  }
  const host = socket ? '' : parsed.hostname.replace(/^\[|\]$/g, '');
  if (![host, ...parsed.searchParams.getAll('host')].every(isHost)) return undefined;
  return {
    host,
    ...(parsed.port !== '' && { port: Number(parsed.port) }),
    database: safeDecode(parsed.pathname.replace(/^\//, '')),
    user: safeDecode(parsed.username),
    password: safeDecode(parsed.password),
    search: parsed.searchParams,
  };
}

/** The path of a SQLite file, from the path itself or from a URL, whose query is for other programs. */
export function sqlitePathFrom(input: string): string {
  const trimmed = input.trim();
  const url = /^(?:sqlite|file):(?:\/\/)?([^?]*)/i.exec(trimmed)?.[1];
  if (url === undefined) return trimmed;
  return safeDecode(/^\/[A-Za-z]:\//.test(url) ? url.slice(1) : url);
}

/** The engine a URL or the path of a file is for; only the scheme when no engine has it. */
export function inferDialect(value: string): { dialect?: SqlDialect; scheme?: string } {
  if (value === '') return {};
  if (/^[A-Za-z]:[\\/]/.test(value)) return { dialect: 'sqlite' };
  const match = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(value);
  if (!match) return { dialect: 'sqlite' };
  const scheme = (match[1] ?? '').toLowerCase();
  switch (scheme) {
    case 'postgres':
    case 'postgresql':
      return { dialect: 'postgres', scheme };
    case 'mysql':
      return { dialect: 'mysql', scheme };
    case 'mariadb':
      return { dialect: 'mariadb', scheme };
    case 'mssql':
    case 'sqlserver':
      return { dialect: 'sqlserver', scheme };
    case 'sqlite':
    case 'file':
      return { dialect: 'sqlite', scheme };
    default:
      return { scheme };
  }
}
