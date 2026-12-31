import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { defaultDataDir } from '../../src/brand.js';
import { isLoopback } from '../../src/http-guard.js';
import { WEB_DIR } from '../../src/root.js';
import { readPublicDocument, type ReadDocument } from './oauth/public-document.js';

export type Mode = 'local' | 'cloud';

export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
}

export interface NotionConfig {
  clientId: string;
  clientSecret: string;
  secretsKey: Buffer;
}

/** The project of PostHog that counts the use of the panel. The token is public: the browser sends it. */
export interface AnalyticsConfig {
  key: string;
  host: string;
}

const DEFAULT_POSTHOG_HOST = 'https://eu.i.posthog.com';

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

/** Fastify `trustProxy`: false, true, a hop count, or addresses/subnets ("loopback, 10.0.0.0/8"). */
export type TrustProxy = boolean | number | string;

export interface Limits {
  /** Largest WebSocket message. */
  maxMessageBytes: number;
  /** Largest document state; updates that would pass it are refused. */
  maxDocBytes: number;
  /** Sustained messages per second of one socket (bursts up to twice as many). */
  messagesPerSecond: number;
  /** Sustained bytes per second of one socket (bursts up to maxMessageBytes). */
  bytesPerSecond: number;
  /** Connections one document takes at once: each change goes to every one of them. */
  peersPerDoc: number;
  /** Places of a document that one person can take, with all their tabs and agents. */
  peersPerPerson: number;
  /** Live connections that one person can open. */
  joinsPerMinute: number;
  /** Memory for the changes of all the documents that wait for a database that is away. Past it, the editors are disconnected and keep their changes. */
  unstoredBytes: number;
  /** Documents one guest may own. */
  guestDocs: number;
  /** Versions that people saved: in one document, and the bytes of all of them in the documents of one account. */
  versionsPerDoc: number;
  versionBytes: number;
  guestVersionBytes: number;
  /** Requests per minute and IP. */
  guestLoginsPerMinute: number;
  docsPerMinute: number;
  /** By account. */
  versionsPerMinute: number;
  linkOpensPerMinute: number;
  linkViewsPerMinute: number;
  connectsPerMinute: number;
  /** A terminal asks every few seconds until the person says yes. */
  connectClaimsPerMinute: number;
  /** Terminals that wait for a yes, in all and by address; each one waits ten minutes. */
  connectRequests: number;
  connectRequestsPerIp: number;
  connectRequestsPerSite: number;
  connectionsPerMinute: number;
  /** Personal tokens that one account can have. The apps that it let in do not count. */
  tokensPerAccount: number;
  tokensPerMinute: number;
  /** Requests of the apps over MCP, by account and by address: the people of one app share a few addresses. */
  mcpPerMinute: number;
  mcpPerMinuteAndIp: number;
  appLoginsPerMinute: number;
  appRegistrationsPerMinute: number;
  appTokensPerMinute: number;
  /** Apps that registered themselves and that nobody let in yet, in all and by address; each one waits a day. */
  unusedApps: number;
  unusedAppsPerIp: number;
  /** The same for the /48 around an IPv6 address, which has 65,536 networks. */
  unusedAppsPerSite: number;
  /** Requests of apps that wait for the yes of a person, in all and by address; each one waits ten minutes. */
  appRequests: number;
  appRequestsPerIp: number;
  appRequestsPerSite: number;
  /** The text of all the versions of the packages of one account. */
  packageBytes: number;
  packageReadsPerMinute: number;
  packagePublishesPerMinute: number;
  packageReportsPerMinute: number;
  packageActionsPerMinute: number;
}

export const DEFAULT_LIMITS: Limits = {
  maxMessageBytes: 4 * 1024 * 1024,
  maxDocBytes: 10 * 1024 * 1024,
  messagesPerSecond: 200,
  bytesPerSecond: 1024 * 1024,
  peersPerDoc: 200,
  peersPerPerson: 20,
  joinsPerMinute: 240,
  unstoredBytes: 64 * 1024 * 1024,
  guestDocs: 20,
  versionsPerDoc: 20,
  versionBytes: 200 * 1024 * 1024,
  guestVersionBytes: 20 * 1024 * 1024,
  guestLoginsPerMinute: 10,
  docsPerMinute: 30,
  versionsPerMinute: 20,
  linkOpensPerMinute: 30,
  linkViewsPerMinute: 120,
  connectsPerMinute: 30,
  connectClaimsPerMinute: 1200,
  connectRequests: 5000,
  connectRequestsPerIp: 100,
  connectRequestsPerSite: 500,
  connectionsPerMinute: 60,
  tokensPerAccount: 100,
  tokensPerMinute: 30,
  mcpPerMinute: 120,
  mcpPerMinuteAndIp: 1200,
  appLoginsPerMinute: 100,
  appRegistrationsPerMinute: 100,
  appTokensPerMinute: 600,
  unusedApps: 20_000,
  unusedAppsPerIp: 300,
  unusedAppsPerSite: 2000,
  appRequests: 5000,
  // A class or an office that connects at the same time, from one address.
  appRequestsPerIp: 150,
  appRequestsPerSite: 500,
  packageBytes: 100 * 1024 * 1024,
  /** Each card of a page of 24 reads its package to draw it. */
  packageReadsPerMinute: 600,
  packagePublishesPerMinute: 10,
  packageReportsPerMinute: 30,
  packageActionsPerMinute: 120,
};

/** The MCP server over the internet; it draws in processes of its own, away from the people who edit. */
export interface McpConfig {
  /** Requests that run at the same time. */
  workers: number;
  /** Longest time of one request before its process is ended. */
  timeoutMs: number;
  /** Longest wait for a free process. */
  waitMs: number;
  /** A process without work ends after this long. */
  idleMs: number;
  /** Most memory of each process, in MB; past it, the process is ended. */
  memoryMb: number;
}

const DEFAULT_MCP: McpConfig = { workers: 2, timeoutMs: 30_000, waitMs: 30_000, idleMs: 5 * 60_000, memoryMb: 768 };

export interface CloudOptions {
  mode: Mode;
  port?: number;
  host?: string;
  /** Folder of the PGlite database (`<dataDir>/db`); null keeps it in memory. Ignored with databaseUrl. */
  dataDir?: string | null;
  databaseUrl?: string;
  google?: GoogleConfig;
  notion?: NotionConfig;
  analytics?: AnalyticsConfig;
  /** Public origin (https://diagramas.example.com); used for OAuth redirects, share links, secure cookies and the Origin check. */
  publicUrl?: string;
  /** Built panel to serve; default: the root package's dist/web. */
  webDir?: string;
  autoVersionMs?: number;
  compactEvery?: number;
  /** How long a room stays in memory after its last peer leaves. */
  roomGraceMs?: number;
  /** Updates of a room are written together after this long (or after flushEvery of them). */
  flushMs?: number;
  flushEvery?: number;
  /** Changes that follow another within this long reach the other people together. */
  relayMs?: number;
  trustProxy?: TrustProxy;
  /** Header with the visitor's IP that a CDN in front writes ("cf-connecting-ip"); used only with trustProxy. */
  clientIpHeader?: string;
  limits?: Partial<Limits>;
  /** Nest logger levels; false silences it. */
  logger?: false | ('log' | 'error' | 'warn' | 'debug' | 'verbose')[];
  /** Only in cloud mode, where there are accounts; no workers, no MCP. */
  mcp?: Partial<McpConfig>;
  /** fetch used for Google and Notion; tests swap it. */
  fetch?: FetchFn;
  /** Reads the document with which an app says who it is; tests swap it. */
  readDocument?: ReadDocument;
  /** Reports from different old accounts that hide a package. */
  packageReportsToHide?: number;
  /** Account ids that may see and decide the list of reports. */
  reviewers?: readonly string[];
  /** Folder with the official `.oakpack` files; null turns seeding off. */
  packagesDir?: string | null;
}

export interface CloudConfig {
  mode: Mode;
  google: GoogleConfig | undefined;
  notion: NotionConfig | undefined;
  analytics: AnalyticsConfig | undefined;
  publicUrl: string | undefined;
  webDir: string;
  autoVersionMs: number;
  compactEvery: number;
  roomGraceMs: number;
  flushMs: number;
  flushEvery: number;
  relayMs: number;
  trustProxy: TrustProxy;
  clientIpHeader: string | undefined;
  limits: Limits;
  mcp: McpConfig | undefined;
  fetch: FetchFn;
  readDocument: ReadDocument;
  packageReportsToHide: number;
  reviewers: Set<string>;
  packagesDir: string | null;
  /** Hash of the built panel, so an open old tab notices a new version. */
  build: string | null;
}

export const GUEST_DAYS = 7;
export const DEFAULT_PORT = 4900;
export const DAY_MS = 24 * 60 * 60 * 1000;

export const CONFIG = Symbol('CONFIG');


const DEFAULT_PACKAGE_REPORTS_TO_HIDE = 3;
export const DEFAULT_PACKAGES_DIR = resolve(import.meta.dirname, '../packages');

/** A short hash of the built panel, or null while the panel has not been built. */
function panelBuild(webDir: string): string | null {
  try {
    return createHash('sha256').update(readFileSync(join(webDir, 'index.html'))).digest('hex').slice(0, 16);
  } catch {
    return null;
  }
}

export function resolveConfig(opts: CloudOptions): CloudConfig {
  const publicUrl = opts.publicUrl?.replace(/\/+$/, '');
  if (opts.mode === 'cloud' && opts.google && !publicUrl && !isLoopback(opts.host ?? '127.0.0.1')) {
    throw new Error('Con Google en modo nube hay que definir PUBLIC_URL (el origen público, p. ej. https://diagramas.example.com).');
  }
  const mcp = { ...DEFAULT_MCP, ...opts.mcp };
  const webDir = opts.webDir === undefined ? WEB_DIR : resolve(opts.webDir);
  const packagesDir = opts.packagesDir === undefined ? DEFAULT_PACKAGES_DIR : opts.packagesDir === null ? null : resolve(opts.packagesDir);
  return {
    mode: opts.mode,
    google: opts.google,
    notion: opts.notion,
    analytics: opts.mode === 'cloud' ? opts.analytics : undefined,
    publicUrl,
    webDir,
    autoVersionMs: opts.autoVersionMs ?? 30 * 60 * 1000,
    compactEvery: opts.compactEvery ?? 200,
    roomGraceMs: opts.roomGraceMs ?? 30_000,
    flushMs: opts.flushMs ?? 250,
    flushEvery: opts.flushEvery ?? 50,
    relayMs: opts.relayMs ?? 50,
    trustProxy: opts.trustProxy ?? false,
    clientIpHeader: opts.clientIpHeader?.toLowerCase(),
    limits: { ...DEFAULT_LIMITS, ...opts.limits },
    mcp: opts.mode === 'cloud' && mcp.workers > 0 ? mcp : undefined,
    fetch: opts.fetch ?? ((input, init) => fetch(input, init)),
    readDocument: opts.readDocument ?? readPublicDocument,
    packageReportsToHide: opts.packageReportsToHide ?? DEFAULT_PACKAGE_REPORTS_TO_HIDE,
    reviewers: new Set(opts.reviewers ?? []),
    packagesDir,
    build: panelBuild(webDir),
  };
}

const optional = z
  .string()
  .optional()
  .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined));

const trustProxyOf = (v: string | undefined): TrustProxy => {
  if (v === undefined || v === 'false') return false;
  if (v === 'true') return true;
  return /^\d+$/.test(v) ? Number(v) : v;
};

const EnvSchema = z.object({
  OAK_MODE: z.enum(['local', 'cloud'], { message: 'OAK_MODE debe ser local o cloud.' }).default('local'),
  PORT: z.coerce.number().int().min(0).max(65535).default(DEFAULT_PORT),
  HOST: optional,
  OAK_DATA_DIR: optional,
  DATABASE_URL: optional,
  GOOGLE_CLIENT_ID: optional,
  GOOGLE_CLIENT_SECRET: optional,
  NOTION_CLIENT_ID: optional,
  NOTION_CLIENT_SECRET: optional,
  SECRETS_KEY: optional,
  PUBLIC_URL: optional,
  OAK_WEB_DIR: optional,
  OAK_PACKAGES_DIR: optional,
  OAK_REVIEWERS: optional,
  POSTHOG_KEY: optional,
  POSTHOG_HOST: optional,
  PACKAGE_REPORTS_TO_HIDE: z.coerce.number().int().min(1).optional(),
  TRUST_PROXY: optional,
  CLIENT_IP_HEADER: optional,
  MCP_WORKERS: z.coerce.number().int().min(0).max(16).default(0),
  MCP_WORKER_MEMORY_MB: z.coerce.number().int().min(256).default(DEFAULT_MCP.memoryMb),
  MAX_PEOPLE_PER_DOC: z.coerce.number().int().min(1).default(DEFAULT_LIMITS.peersPerDoc),
});

function decodeSecretsKey(value: string): Buffer {
  const validText = /^[A-Za-z0-9+/\-_]+={0,2}$/.test(value);
  const key = Buffer.from(value, 'base64');
  if (!validText || key.length !== 32) throw new Error('SECRETS_KEY debe ser de 32 bytes en base64.');
  return key;
}

function notionFromEnv({ NOTION_CLIENT_ID, NOTION_CLIENT_SECRET, SECRETS_KEY }: z.infer<typeof EnvSchema>): NotionConfig | undefined {
  if (NOTION_CLIENT_ID && NOTION_CLIENT_SECRET && SECRETS_KEY) {
    return { clientId: NOTION_CLIENT_ID, clientSecret: NOTION_CLIENT_SECRET, secretsKey: decodeSecretsKey(SECRETS_KEY) };
  }
  const variables = Object.entries({ NOTION_CLIENT_ID, NOTION_CLIENT_SECRET, SECRETS_KEY });
  const missing = variables.filter(([, value]) => !value).map(([name]) => name);
  if (missing.length === variables.length) return undefined;
  throw new Error(`Faltan variables de Notion: ${missing.join(', ')}.`);
}

export function optionsFromEnv(env: NodeJS.ProcessEnv): CloudOptions {
  const e = EnvSchema.parse(env);
  const google = e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET ? { clientId: e.GOOGLE_CLIENT_ID, clientSecret: e.GOOGLE_CLIENT_SECRET } : undefined;
  const notion = notionFromEnv(e);
  return {
    mode: e.OAK_MODE,
    port: e.PORT,
    host: e.HOST ?? (e.OAK_MODE === 'cloud' ? '0.0.0.0' : '127.0.0.1'),
    dataDir: e.OAK_DATA_DIR ? resolve(e.OAK_DATA_DIR) : defaultDataDir(),
    ...(e.DATABASE_URL ? { databaseUrl: e.DATABASE_URL } : {}),
    ...(google ? { google } : {}),
    ...(notion ? { notion } : {}),
    ...(e.POSTHOG_KEY ? { analytics: { key: e.POSTHOG_KEY, host: (e.POSTHOG_HOST ?? DEFAULT_POSTHOG_HOST).replace(/\/+$/, '') } } : {}),
    ...(e.PUBLIC_URL ? { publicUrl: e.PUBLIC_URL } : {}),
    ...(e.OAK_WEB_DIR ? { webDir: resolve(e.OAK_WEB_DIR) } : {}),
    ...(e.OAK_PACKAGES_DIR ? { packagesDir: resolve(e.OAK_PACKAGES_DIR) } : {}),
    ...(e.OAK_REVIEWERS ? { reviewers: e.OAK_REVIEWERS.split(',').map((id) => id.trim()).filter((id) => id.length > 0) } : {}),
    ...(e.PACKAGE_REPORTS_TO_HIDE !== undefined ? { packageReportsToHide: e.PACKAGE_REPORTS_TO_HIDE } : {}),
    trustProxy: trustProxyOf(e.TRUST_PROXY),
    ...(e.CLIENT_IP_HEADER ? { clientIpHeader: e.CLIENT_IP_HEADER } : {}),
    limits: { peersPerDoc: e.MAX_PEOPLE_PER_DOC },
    mcp: { workers: e.MCP_WORKERS, memoryMb: e.MCP_WORKER_MEMORY_MB },
    logger: ['error', 'warn'],
  };
}
