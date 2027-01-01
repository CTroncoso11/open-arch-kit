/**
 * Client of the open-arch-kit collaborative server (cloud/): REST for documents and a y-websocket room client
 * (y-protocols sync = 0, awareness = 1) so the MCP and the connector (src/link) join `/sync/<docId>` as participants.
 */
import * as Deferred from 'effect/Deferred';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Schedule from 'effect/Schedule';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import WebSocket from 'ws';
import * as authProtocol from 'y-protocols/auth';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import { z } from 'zod';
import { agentName, AGENT_COLOR, AGENT_ID } from './agent-identity.js';
import { CLOUD_BASE, CloudDocRowSchema, ConnectorLinkSchema, DocRoleSchema, IdSchema, InviteSchema, MemberSchema, SavedVersionSchema, TeamSchema, VersionContentSchema, VersionSchema, cloudPaths, type CloudDocRow, type Invite, type Member, type SavedVersion, type Team, type Version } from './cloud-api.js';
import { askedWaitMs, attempt, backoff, isTransient, neverSent, outsideFailure, OutsideFailure, reasonOf } from './effects.js';
import { cloudClientTexts } from './i18n/cloud-client.js';
import { LANG_COOKIE, uiLang } from 'oak-format/engine/i18n/lang.js';
import { bytesOf } from './sync/socket-bytes.js';
import type { DocFormat, JsonObject } from './sync/json-yjs.js';
import { CLOSE, MESSAGE_AUTH, MESSAGE_AWARENESS, MESSAGE_QUERY_AWARENESS, MESSAGE_STORED, MESSAGE_SYNC, SESSION_COOKIE } from './sync/protocol.js';

const SYNC_TIMEOUT_MS = 10_000;
const REQUEST_TIMEOUT_MS = 30_000;
/** Answers of a proxy or a server that is restarting. */
const UNAVAILABLE = new Set([502, 503, 504]);
/** WebSocket close codes of a server that goes away or a connection that breaks (not of one that refuses). */
const SOCKET_LOST = new Set<number>([CLOSE.away, CLOSE.broken, CLOSE.restart, CLOSE.full]);
/** Longest name the server takes in POST /api/cloud/auth/local. */
export const MAX_NAME = 80;

export interface AwarenessUser {
  id: string;
  name: string;
  color: string;
}

/** The agent as other people see it in the room. */
export const AGENT_USER: AwarenessUser = {
  id: AGENT_ID,
  get name(): string {
    return agentName(process.env.OAK_AGENT_NAME);
  },
  color: AGENT_COLOR,
};

/** A connection that delivers whole binary messages. */
interface SyncSocket {
  send(data: Uint8Array): void;
  close(): void;
}

export interface SocketHandlers {
  open(): void;
  message(data: Uint8Array): void;
  /** With the WebSocket close code, when there is one. */
  close(code?: number): void;
  error(err: Error): void;
}

export type SocketFactory = (url: string, headers: Record<string, string>, on: SocketHandlers) => SyncSocket;

export { bytesOf };

/** A URL fit for messages and logs: without the `token` a browser would put in the query. */
function shownUrl(url: string): string {
  const parsed = new URL(url);
  parsed.searchParams.delete('token');
  return parsed.toString();
}

/** Opens a socket with the ws package (it sends the auth headers, which browsers cannot). */
const nodeSocket: SocketFactory = (url, headers, on) => {
  const ws = new WebSocket(url, { headers });
  ws.on('open', () => on.open());
  ws.on('message', (data) => on.message(bytesOf(data)));
  ws.on('close', (code) => on.close(code));
  ws.on('error', (err) => {
    const status = /^Unexpected server response: (\d+)$/.exec(err.message)?.[1];
    const transient = isTransient(err) || (status !== undefined && UNAVAILABLE.has(Number(status)));
    on.error(new OutsideFailure({ message: cloudClientTexts().cannotConnect(shownUrl(url), reasonOf(err)), transient, cause: err }));
  });
  return { send: (data) => ws.send(data), close: () => ws.close() };
};

/** Credentials for the server: a personal token (cloud) or the session cookie (local). */
interface CloudAuth {
  token?: string;
  cookie?: string;
}

function authHeaders(auth: CloudAuth): Record<string, string> {
  const headers: Record<string, string> = {};
  if (auth.token) headers.authorization = `Bearer ${auth.token}`;
  if (auth.cookie) headers.cookie = auth.cookie;
  return headers;
}

/** With the cookie of the editor that says the language: the server gives its reasons in it, and in Spanish without one. */
function restHeaders(auth: CloudAuth = {}): Record<string, string> {
  const lang = uiLang();
  const cookies = [...(auth.cookie ? [auth.cookie] : []), ...(lang === 'es' ? [] : [`${LANG_COOKIE}=${lang}`])];
  return authHeaders({ ...auth, ...(cookies.length > 0 ? { cookie: cookies.join('; ') } : {}) });
}

export const withSlash = (url: string): string => (url.endsWith('/') ? url : `${url}/`);

/** The WebSocket URL of a document room. The token goes in the Authorization header, never in the URL (proxy logs keep URLs). */
function roomUrl(serverUrl: string, id: string): string {
  const url = new URL(`sync/${encodeURIComponent(id)}`, withSlash(serverUrl));
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.toString();
}

interface ConnectOptions {
  /** Shown to the other participants while connected; without it the connection has no presence. */
  user?: AwarenessUser;
  socket?: SocketFactory;
  timeoutMs?: number;
}

export interface DocConnection {
  doc: Y.Doc;
  awareness: awarenessProtocol.Awareness;
  /** Resolves once the server sent the document. */
  synced: Promise<void>;
  /** Resolves once the server has every change sent so far (a sync round trip) and does not say that its database is away. */
  flush(): Promise<void>;
  /** Leaves the room (removing this client's presence) and closes the socket. */
  close(): void;
}

const message = (type: number, write: (enc: encoding.Encoder) => void): Uint8Array => {
  const enc = encoding.createEncoder();
  encoding.writeVarUint(enc, type);
  write(enc);
  return encoding.toUint8Array(enc);
};

interface AwarenessChange {
  added: number[];
  updated: number[];
  removed: number[];
}

/** Joins the y-websocket room of document `id` on `serverUrl`. */
export function connectDoc(serverUrl: string, id: string, auth: CloudAuth, options: ConnectOptions = {}): DocConnection {
  const doc = new Y.Doc();
  const awareness = new awarenessProtocol.Awareness(doc);
  awareness.setLocalState(options.user ? { user: { ...options.user } } : null);
  const timeoutMs = options.timeoutMs ?? SYNC_TIMEOUT_MS;
  const remote = { id };
  const waiting = new Set<Deferred.Deferred<void, OutsideFailure>>();
  /** Flushes that wait for the database of the server to take what the server has. */
  const unstored = new Set<Deferred.Deferred<void, OutsideFailure>>();
  let stored = true;
  let socket: SyncSocket | undefined;
  let open = false;
  let closed = false;
  let failure: OutsideFailure | undefined;

  const send = (data: Uint8Array): void => {
    if (open && !closed) socket?.send(data);
  };
  const settle = (outcome: Effect.Effect<void, OutsideFailure>, answers = waiting): void => {
    for (const answer of answers) Deferred.doneUnsafe(answer, outcome);
    answers.clear();
  };
  const fail = (err: Error): void => {
    failure ??= outsideFailure(err);
    settle(Effect.fail(failure));
    settle(Effect.fail(failure), unstored);
  };
  /** The next time the server answers with its state. It listens from this moment on. */
  const answered = (late: (id: string, seconds: number) => string, answers = waiting): Promise<void> => {
    if (failure) return Promise.reject(failure);
    const answer = Deferred.makeUnsafe<void, OutsideFailure>();
    answers.add(answer);
    return Effect.runPromise(
      Deferred.await(answer).pipe(
        Effect.timeoutOrElse({
          duration: timeoutMs,
          orElse: () => {
            fail(new Error(late(id, timeoutMs / 1000)));
            return Deferred.await(answer);
          },
        }),
      ),
    );
  };
  const synced = answered(cloudClientTexts().notSent);
  synced.catch(() => undefined);

  const syncStep1 = (): Uint8Array => message(MESSAGE_SYNC, (enc) => syncProtocol.writeSyncStep1(enc, doc));
  const awarenessOf = (clients: number[]): Uint8Array =>
    message(MESSAGE_AWARENESS, (enc) => encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(awareness, clients)));

  const onUpdate = (update: Uint8Array, origin: unknown): void => {
    if (origin !== remote) send(message(MESSAGE_SYNC, (enc) => syncProtocol.writeUpdate(enc, update)));
  };
  const onAwareness = ({ added, updated, removed }: AwarenessChange, origin: unknown): void => {
    if (origin !== remote) send(awarenessOf([...added, ...updated, ...removed]));
  };

  const receive = (data: Uint8Array): void => {
    const dec = decoding.createDecoder(data);
    const type = decoding.readVarUint(dec);
    if (type === MESSAGE_SYNC) {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MESSAGE_SYNC);
      const kind = syncProtocol.readSyncMessage(dec, enc, doc, remote);
      if (encoding.length(enc) > 1) send(encoding.toUint8Array(enc));
      if (kind === syncProtocol.messageYjsSyncStep2) settle(Effect.void);
    } else if (type === MESSAGE_AWARENESS) {
      awarenessProtocol.applyAwarenessUpdate(awareness, decoding.readVarUint8Array(dec), remote);
    } else if (type === MESSAGE_QUERY_AWARENESS) {
      send(awarenessOf([...awareness.getStates().keys()]));
    } else if (type === MESSAGE_STORED) {
      stored = decoding.readVarUint(dec) === 1;
      if (stored) settle(Effect.void, unstored);
    } else if (type === MESSAGE_AUTH) {
      authProtocol.readAuthMessage(dec, doc, (_doc, reason) => fail(new Error(cloudClientTexts().noPermission(id, reason))));
    }
  };

  doc.on('update', onUpdate);
  awareness.on('update', onAwareness);
  socket = (options.socket ?? nodeSocket)(roomUrl(serverUrl, id), authHeaders(auth), {
    open: () => {
      open = true;
      send(syncStep1());
      if (awareness.getLocalState() !== null) send(awarenessOf([doc.clientID]));
    },
    message: receive,
    close: (code) => {
      open = false;
      fail(new OutsideFailure({ message: cloudClientTexts().lost(id), transient: code !== undefined && SOCKET_LOST.has(code) }));
    },
    error: fail,
  });

  return {
    doc,
    awareness,
    synced,
    flush: async () => {
      const confirmed = answered(cloudClientTexts().notConfirmed);
      send(syncStep1());
      await confirmed;
      if (!stored) await answered(cloudClientTexts().notStored, unstored);
    },
    close: () => {
      if (closed) return;
      if (awareness.getLocalState() !== null) awareness.setLocalState(null);
      closed = true;
      doc.off('update', onUpdate);
      awareness.off('update', onAwareness);
      awareness.destroy();
      fail(new Error(cloudClientTexts().left(id)));
      socket?.close();
    },
  };
}

export type { CloudDocRow } from './cloud-api.js';

/** What a link lets others do; nobody owns a document because of one. */
export const LINK_ROLES = DocRoleSchema.exclude(['owner']).options;
export type LinkRole = (typeof LINK_ROLES)[number];

const ShareLinkSchema = ConnectorLinkSchema.pick({ token: true, url: true });

/** The home of the editor: the list of the documents of the person. */
export const homeUrl = (serverUrl: string): string => `${withSlash(serverUrl)}#/`;

/** Where a person opens a document. */
export const docUrl = (serverUrl: string, id: string): string => `${homeUrl(serverUrl)}d/${encodeURIComponent(id)}`;

export interface CloudConfig {
  url: string;
  token?: string;
}

/** The server named by OAK_SERVER_URL (and OAK_TOKEN in the cloud), or undefined when the MCP works without one. */
export function cloudConfigFromEnv(env: NodeJS.ProcessEnv): CloudConfig | undefined {
  const url = env.OAK_SERVER_URL?.trim();
  if (!url) return undefined;
  const token = env.OAK_TOKEN?.trim();
  return token ? { url, token } : { url };
}

export interface CloudClientDeps {
  fetch?: typeof fetch;
  socket?: SocketFactory;
  /** Name used to log in without a token (local mode). Default "Claude". */
  name?: string;
  timeoutMs?: number;
  /** Waits between retries; tests pass a stand-in. */
  sleep?: (ms: number) => Promise<void>;
  /** Told about each wait for the server's limit. */
  log?: (line: string) => void;
}

/** Times a request limited by the server (429) is sent again before giving up. */
export const RATE_LIMIT_RETRIES = 5;
const DEFAULT_RETRY_MS = 60_000;
const MAX_RETRY_MS = 5 * 60_000;

/** How long the server asked to wait (its Retry-After), else a minute. */
export const retryAfterMs = (header: string | null, now?: number): number => Math.min(askedWaitMs(header, now) ?? DEFAULT_RETRY_MS, MAX_RETRY_MS);

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

const route = (path: string): string => `${CLOUD_BASE.slice(1)}${path}`;

const ErrorBodySchema = z.object({ error: z.string().min(1) });

/** The reason the server gave in an error body (`{ error }`), ready to append to a message. */
function serverMessage(text: string): string {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return '';
  }
  const parsed = ErrorBodySchema.safeParse(body);
  return parsed.success ? `: ${parsed.data.error.replace(/\.$/, '')}` : '';
}

const sessionCookie = (headers: Headers): string | undefined =>
  headers
    .getSetCookie()
    .map((c) => c.split(';')[0]?.trim() ?? '')
    .find((c) => c.startsWith(`${SESSION_COOKIE}=`));

interface Reply {
  text: string;
  headers: Headers;
}

interface Exchange {
  method: Method;
  path: string;
  auth?: CloudAuth;
  body?: object;
  /** Running it twice leaves the same as running it once, so it can go again even if the server may have got it. */
  repeatable: boolean;
  /** The message when the server refuses; `reason` is what the server said. */
  refusal: (status: number, reason: string) => string;
}

/** REST and rooms of one server. Without a token it logs in by name (local mode) and keeps the session cookie. */
export class CloudClient {
  private session: Promise<CloudAuth> | undefined;
  private readonly fetch: typeof fetch;

  constructor(
    readonly config: CloudConfig,
    private readonly deps: CloudClientDeps = {},
  ) {
    this.fetch = deps.fetch ?? fetch;
  }

  auth(): Promise<CloudAuth> {
    if (this.config.token) return Promise.resolve({ token: this.config.token });
    this.session ??= this.login().catch((err: unknown) => {
      this.session = undefined;
      throw err;
    });
    return this.session;
  }

  /** Forgets the session cookie; the next call logs in again. */
  logout(): void {
    this.session = undefined;
  }

  private async login(): Promise<CloudAuth> {
    const { headers } = await Effect.runPromise(
      this.send({
        method: 'POST',
        path: route(cloudPaths.authLocal),
        body: { name: [...(this.deps.name ?? AGENT_USER.name)].slice(0, MAX_NAME).join('') },
        repeatable: true,
        refusal: (status, reason) => {
          const texts = cloudClientTexts();
          return `${texts.loginRefused(this.config.url, status, reason)}${status === 400 ? '' : ` ${texts.needsToken}`}`;
        },
      }),
    );
    const cookie = sessionCookie(headers);
    if (!cookie) throw new Error(cloudClientTexts().noCookie(this.config.url, SESSION_COOKIE));
    return { cookie };
  }

  private endpoint(path: string): string {
    return new URL(path, withSlash(this.config.url)).toString();
  }

  /** Waits `ms`: with the stand-in of the tests, or by telling the schedule how long. */
  private pause(ms: number): Effect.Effect<Duration.Input> {
    const { sleep } = this.deps;
    return sleep ? Effect.promise(() => sleep(ms)).pipe(Effect.as(0)) : Effect.succeed(ms);
  }

  /** One try of a request. */
  private exchange({ method, path, auth, body, refusal }: Exchange): Effect.Effect<Reply, OutsideFailure> {
    const headers = { ...restHeaders(auth), ...(body && { 'content-type': 'application/json' }) };
    return Effect.tryPromise({
      try: async (signal) => {
        const res = await this.fetch(this.endpoint(path), { method, headers, signal, ...(body && { body: JSON.stringify(body) }) });
        const text = await res.text();
        if (res.ok) return { text, headers: res.headers };
        throw new OutsideFailure({
          message: refusal(res.status, serverMessage(text)),
          status: res.status,
          transient: res.status === 429 || UNAVAILABLE.has(res.status),
          retryAfterMs: retryAfterMs(res.headers.get('retry-after')),
        });
      },
      catch: (e) => (e instanceof OutsideFailure ? e : new OutsideFailure({ message: cloudClientTexts().cannotConnect(this.config.url, reasonOf(e)), transient: isTransient(e), cause: e })),
    }).pipe(
      Effect.timeoutOrElse({
        duration: REQUEST_TIMEOUT_MS,
        orElse: () => Effect.fail(new OutsideFailure({ message: cloudClientTexts().noAnswer(this.config.url, REQUEST_TIMEOUT_MS / 1000), transient: true })),
      }),
    );
  }

  private patience(retries: (failed: OutsideFailure) => boolean): Schedule.Schedule<unknown, OutsideFailure> {
    return backoff(retries).pipe(Schedule.modifyDelay(({ duration }) => this.pause(Duration.toMillis(duration))));
  }

  /**
   * Sends a request, again after a passing failure and, when the server limits the requests (429), after the time it asks
   * for. A POST that is not repeatable goes again only when the server never got it, so nothing is created twice.
   */
  private send(exchange: Exchange): Effect.Effect<Reply, OutsideFailure> {
    const limited = Schedule.recurs(RATE_LIMIT_RETRIES).pipe(
      Schedule.setInputType<OutsideFailure>(),
      Schedule.while(({ input }) => input.status === 429),
      Schedule.addDelay(({ input }) => {
        const ms = input.retryAfterMs ?? DEFAULT_RETRY_MS;
        this.deps.log?.(cloudClientTexts().limited(Math.ceil(ms / 1000)));
        return this.pause(ms);
      }),
    );
    return this.exchange(exchange).pipe(
      Effect.retry(this.patience((e) => e.status !== 429 && e.transient && (exchange.repeatable || neverSent(e)))),
      Effect.retry(limited),
    );
  }

  private async request(method: Method, path: string, body?: object): Promise<unknown> {
    const refusal = (status: number, reason: string): string => cloudClientTexts().refused(method, path, status, reason);
    const signedIn = async (): Promise<Effect.Effect<Reply, OutsideFailure>> =>
      this.send({ method, path, auth: await this.auth(), ...(body && { body }), repeatable: method !== 'POST', refusal });
    const expired = (e: OutsideFailure): boolean => e.status === 401 && !this.config.token;
    const { text } = await Effect.runPromise(
      (await signedIn()).pipe(
        Effect.catchIf(expired, () => {
          this.logout();
          return attempt(signedIn).pipe(Effect.flatten);
        }),
      ),
    );
    const parsed: unknown = text ? JSON.parse(text) : undefined;
    return parsed;
  }

  /** Comes in and nothing more: the server notes that the token was used, and refuses one that is wrong. */
  async hello(): Promise<void> {
    await this.request('GET', route(cloudPaths.me));
  }

  async listDocs(): Promise<CloudDocRow[]> {
    return CloudDocRowSchema.array().parse(await this.request('GET', route(cloudPaths.docs)));
  }

  async getDoc(id: string): Promise<CloudDocRow> {
    return CloudDocRowSchema.parse(await this.request('GET', route(cloudPaths.doc(id))));
  }

  async createDoc(title: string, format: DocFormat, content: object): Promise<string> {
    return IdSchema.parse(await this.request('POST', route(cloudPaths.docs), { title, format, content })).id;
  }

  async renameDoc(id: string, title: string): Promise<void> {
    await this.request('PATCH', route(cloudPaths.doc(id)), { title });
  }

  /** For everyone and for good, with its versions and its links. */
  async deleteDoc(id: string): Promise<void> {
    try {
      await this.request('DELETE', route(cloudPaths.doc(id)));
    } catch (err) {
      // It is gone already: the answer of a try before this one was lost.
      if (!(err instanceof OutsideFailure && err.status === 404)) throw err;
    }
  }

  /** Makes a link that opens the document to anyone who has it; without days, it does not expire. */
  async shareDoc(id: string, role: LinkRole, expiresInDays?: number): Promise<string> {
    const body = { role, ...(expiresInDays !== undefined && { expiresInDays }) };
    return ShareLinkSchema.parse(await this.request('POST', route(cloudPaths.links(id)), body)).url;
  }

  async listVersions(id: string): Promise<Version[]> {
    return VersionSchema.array().parse(await this.request('GET', route(cloudPaths.versions(id))));
  }

  async saveVersion(id: string, name: string): Promise<SavedVersion> {
    return SavedVersionSchema.parse(await this.request('POST', route(cloudPaths.versions(id)), { name }));
  }

  async versionContent(id: string, versionId: string): Promise<JsonObject> {
    return VersionContentSchema.parse(await this.request('GET', route(cloudPaths.version(id, versionId)))).content;
  }

  async listTeams(): Promise<Team[]> {
    return TeamSchema.array().parse(await this.request('GET', route(cloudPaths.teams)));
  }

  async teamMembers(teamId: string): Promise<Member[]> {
    return MemberSchema.array().parse(await this.request('GET', route(cloudPaths.teamMembers(teamId))));
  }

  async teamInvites(teamId: string): Promise<Invite[]> {
    return InviteSchema.array().parse(await this.request('GET', route(cloudPaths.teamInvites(teamId))));
  }

  async connect(id: string, user?: AwarenessUser): Promise<DocConnection> {
    return connectDoc(this.config.url, id, await this.auth(), { user, socket: this.deps.socket, timeoutMs: this.deps.timeoutMs });
  }

  /**
   * Joins the room of `id`, waits for the document, runs `work` and leaves: at once when it fails, `stayMs` later when it
   * works (so the people in the room see who changed what before the presence goes away).
   */
  inRoom<T>(id: string, user: AwarenessUser | undefined, work: (conn: DocConnection) => Promise<T> | T, stayMs = 0): Promise<T> {
    const join = attempt(async () => {
      const conn = await this.connect(id, user);
      try {
        await conn.synced;
        return conn;
      } catch (e) {
        conn.close();
        throw e;
      }
    });
    return Effect.runPromise(
      Effect.acquireUseRelease(
        // Only joining is tried again: `work` may already have changed the document.
        join.pipe(Effect.retry(this.patience(isTransient))),
        (conn) => Effect.tryPromise({ try: async () => work(conn), catch: (e) => e }),
        (conn, exit) =>
          Effect.sync(() => {
            if (stayMs > 0 && Exit.isSuccess(exit)) setTimeout(() => conn.close(), stayMs).unref();
            else conn.close();
          }),
      ),
    );
  }
}
