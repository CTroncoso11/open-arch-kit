import { Inject, Injectable } from '@nestjs/common';
import { and, eq, exists, isNull, lt, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { CONFIG, DAY_MS, type CloudConfig } from '../config.js';
import { DB, type Db } from '../db/client.js';
import { oauthClients, oauthGrants } from '../db/schema.js';
import { newId } from '../ids.js';
import { networksOf } from '../../../src/private-address.js';
import { OauthError } from './oauth-error.js';
import { isRedirect } from './redirects.js';
import { WaitingList } from './waiting-list.js';

export interface AppClient {
  id: string;
  name: string;
  redirectUris: readonly string[];
  /** The site that answers for the app, when it says who it is with a document of its own. */
  site?: string;
}

const MAX_NAME = 60;
const UNNAMED = 'App';
const Name = z
  .string()
  .max(1000)
  .optional()
  .catch(undefined)
  .transform((name) => [...(name ?? '').replace(/[\p{C}\p{Z}\s]+/gu, ' ').trim()].slice(0, MAX_NAME).join('') || UNNAMED);
const redirectsOf = (most: number, longest: number) => z.array(z.string().max(longest)).min(1).max(most);
/** VS Code sends the most, 6; the longest known has 80 characters. */
const [MAX_REDIRECTS, MAX_REDIRECT] = [8, 300];

const RegistrationBody = z.object({ client_name: Name, redirect_uris: redirectsOf(MAX_REDIRECTS, MAX_REDIRECT) });
const ClientDocument = z.object({
  client_id: z.string(),
  client_name: Name,
  redirect_uris: redirectsOf(10, 2000),
  /** A secret cannot be in a document that anyone reads. */
  token_endpoint_auth_method: z.enum(['none', 'private_key_jwt']).optional(),
});

export interface RegisteredClient {
  client_id: string;
  client_id_issued_at: number;
  client_name: string;
  redirect_uris: string[];
  token_endpoint_auth_method: 'none';
  grant_types: string[];
  response_types: string[];
}

const REGISTERED = 'app_';
/** An app goes away when nobody let it in by the first, or when no account had it for the second. */
const [UNUSED_MS, LEFT_MS] = [DAY_MS, 90 * DAY_MS];
const DOCUMENT_MS = 60 * 60_000;
const [MIN_DOCUMENT_MS, MAX_DOCUMENT_MS] = [5 * 60_000, DAY_MS];
const MAX_DOCUMENTS = 500;
const MAX_ID = 500;

/** Whether `id` is the address of a document that says who the app is: HTTPS, with a path, and written in one way only. */
function isDocumentAddress(id: string): boolean {
  if (id.length > MAX_ID || !id.startsWith('https://') || !URL.canParse(id)) return false;
  const url = new URL(id);
  return url.pathname !== '/' && url.href === id && !id.includes('#') && !url.username && !url.password;
}

/** Who the apps are: some have an address with a document, the others register themselves. None has a secret. */
@Injectable()
export class ClientsService {
  private readonly documents = new Map<string, { client: AppClient; until: number }>();
  /** The apps that nobody let in yet, by the address that registered them, which is never written in the database. */
  private readonly unused: WaitingList<true>;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: CloudConfig,
  ) {
    this.unused = new WaitingList({ each: [config.limits.unusedAppsPerIp, config.limits.unusedAppsPerSite], all: config.limits.unusedApps });
  }

  /** The addresses that Oak does not take are left out: Cursor sends one that only its own program opens, beside two good ones. */
  async register(body: unknown, ip: string, now = Date.now()): Promise<RegisteredClient> {
    const parsed = RegistrationBody.safeParse(body);
    if (!parsed.success) throw new OauthError('invalid_client_metadata', `redirect_uris: 1 to ${MAX_REDIRECTS} addresses of up to ${MAX_REDIRECT} characters`);
    const name = parsed.data.client_name;
    const redirectUris = parsed.data.redirect_uris.filter(isRedirect);
    if (redirectUris.length === 0) throw new OauthError('invalid_redirect_uri', 'redirect_uris: https, or http on localhost');
    if ((await this.db.$count(oauthClients, isNull(oauthClients.usedAt))) >= this.config.limits.unusedApps) throw new OauthError('temporarily_unavailable', 'too many new apps today; try again later', 503);
    const id = `${REGISTERED}${newId()}`;
    if (!this.unused.add(id, { value: true, owners: networksOf(ip), expiresAt: now + UNUSED_MS }, now)) throw new OauthError('temporarily_unavailable', 'too many new apps from this address; try again later', 429);
    await this.db.insert(oauthClients).values({ id, name, redirectUris });
    return {
      client_id: id,
      client_id_issued_at: Math.floor(now / 1000),
      client_name: name,
      redirect_uris: redirectUris,
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    };
  }

  async find(id: string, now = Date.now()): Promise<AppClient | undefined> {
    if (isDocumentAddress(id)) return this.byDocument(id, now);
    if (!id.startsWith(REGISTERED)) return undefined;
    const [row] = await this.db.select().from(oauthClients).where(eq(oauthClients.id, id)).limit(1);
    return row && { id: row.id, name: row.name, redirectUris: row.redirectUris };
  }

  /** From now on the app stays: its registration serves for the next times and for other people. */
  async noteUsed(id: string): Promise<void> {
    this.unused.delete(id);
    await this.db.update(oauthClients).set({ usedAt: sql`now()` }).where(eq(oauthClients.id, id));
  }

  async forgetUnused(now: Date): Promise<void> {
    const before = (ms: number): Date => new Date(now.getTime() - ms);
    const { createdAt, usedAt, id } = oauthClients;
    const accounts = this.db.select({ one: sql`1` }).from(oauthGrants).where(eq(oauthGrants.clientId, id));
    await this.db.update(oauthClients).set({ usedAt: now }).where(and(lt(usedAt, before(DAY_MS)), exists(accounts)));
    await this.db.delete(oauthClients).where(or(and(isNull(usedAt), lt(createdAt, before(UNUSED_MS))), lt(usedAt, before(LEFT_MS))));
  }

  private async byDocument(id: string, now: number): Promise<AppClient | undefined> {
    const known = this.documents.get(id);
    if (known && known.until > now) return known.client;
    const read = await this.config.readDocument(id).catch(() => undefined);
    if (!read) return undefined;
    const client = clientFrom(id, read.text);
    if (!client) return undefined;
    if (this.documents.size >= MAX_DOCUMENTS) this.documents.clear();
    this.documents.set(id, { client, until: now + Math.min(Math.max(read.maxAgeMs ?? DOCUMENT_MS, MIN_DOCUMENT_MS), MAX_DOCUMENT_MS) });
    return client;
  }
}

function clientFrom(id: string, text: string): AppClient | undefined {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return undefined;
  }
  const parsed = ClientDocument.safeParse(json);
  if (!parsed.success || parsed.data.client_id !== id) return undefined;
  const redirectUris = parsed.data.redirect_uris.filter(isRedirect);
  return redirectUris.length === 0 ? undefined : { id, name: parsed.data.client_name, redirectUris, site: new URL(id).host };
}
