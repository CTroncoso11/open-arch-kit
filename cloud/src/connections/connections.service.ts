import { ConflictException, HttpException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { and, eq, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { CONNECTION_LOST, CONNECTION_PROVIDERS, type Connection, type ConnectionProvider, type ConnectorLink, type SendTarget } from '../../../src/cloud-api.js';
import { cloudTexts } from '../../../src/i18n/cloud.js';
import { CONFIG, type CloudConfig } from '../config.js';
import { DB, type Db } from '../db/client.js';
import { connections, type ConnectionRow } from '../db/schema.js';
import { errorMessage } from '../http.js';
import { NotionProvider } from './notion.js';
import { ProviderError, type Granted, type Provider } from './provider.js';
import { SecretBox } from './secret-box.js';

const Tokens = z.object({ access: z.string().min(1), refresh: z.string().min(1).nullable() });
type Tokens = z.infer<typeof Tokens>;

interface Active {
  provider: Provider;
  box: SecretBox;
}

const ownerOf = (userId: string, provider: ConnectionProvider): string => `${userId}:${provider}`;

const rowOf = (userId: string, provider: ConnectionProvider): SQL | undefined => and(eq(connections.userId, userId), eq(connections.provider, provider));
/** The row while it still holds this permission: neither disconnected nor connected again. */
const unchanged = (row: ConnectionRow): SQL | undefined => and(rowOf(row.userId, row.provider), eq(connections.secret, row.secret));

function seal(box: SecretBox, userId: string, provider: ConnectionProvider, { access, refresh }: Granted): string {
  const tokens: Tokens = { access, refresh };
  return box.seal(JSON.stringify(tokens), ownerOf(userId, provider));
}

function unseal(box: SecretBox, row: ConnectionRow): Tokens | undefined {
  const plain = box.open(row.secret, ownerOf(row.userId, row.provider));
  return plain === undefined ? undefined : Tokens.safeParse(JSON.parse(plain)).data;
}

/** The error of a failed query lists its values, and it would take the permission to the log. */
async function withoutValues<T>(query: PromiseLike<T>): Promise<T> {
  try {
    return await query;
  } catch {
    throw new Error('Falló una consulta de la tabla connections.');
  }
}

const lostError = (): HttpException => new HttpException(cloudTexts().connections.lost, CONNECTION_LOST);
const isExpired = (err: unknown): boolean => err instanceof ProviderError && err.kind === 'expired';

/** Keeps each person's permissions encrypted, refreshes them once at a time and talks to the provider. */
@Injectable()
export class ConnectionsService {
  private readonly actives: Partial<Record<ConnectionProvider, Active>>;
  private readonly refreshing = new Map<string, Promise<ConnectionRow | undefined>>();
  private readonly logger = new Logger('cloud');

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) { mode, notion, fetch }: CloudConfig,
  ) {
    this.actives = mode === 'cloud' && notion ? { notion: { provider: new NotionProvider(notion, fetch), box: new SecretBox(notion.secretsKey) } } : {};
  }

  /** The provider when the server has its keys; 404 otherwise. */
  active(provider: ConnectionProvider): Active {
    const active = this.actives[provider];
    if (!active) throw new NotFoundException(cloudTexts().connections.off);
    return active;
  }

  private async row(userId: string, provider: ConnectionProvider): Promise<ConnectionRow | undefined> {
    const [found] = await this.db.select().from(connections).where(rowOf(userId, provider)).limit(1);
    return found;
  }

  private async dropIfSame(row: ConnectionRow): Promise<void> {
    await withoutValues(this.db.delete(connections).where(unchanged(row)));
  }

  async list(userId: string): Promise<Connection[]> {
    const offered = CONNECTION_PROVIDERS.filter((provider) => this.actives[provider]);
    return Promise.all(
      offered.map(async (provider) => {
        const row = await this.row(userId, provider);
        return { provider, connected: row !== undefined, workspace: row?.workspace ?? null };
      }),
    );
  }

  async save(userId: string, provider: ConnectionProvider, granted: Granted): Promise<void> {
    const values = { workspace: granted.workspace, secret: seal(this.active(provider).box, userId, provider, granted) };
    await withoutValues(
      this.db
        .insert(connections)
        .values({ userId, provider, ...values })
        .onConflictDoUpdate({ target: [connections.userId, connections.provider], set: values }),
    );
  }

  async targets(userId: string, provider: ConnectionProvider, query: string): Promise<SendTarget[]> {
    return this.withAccess(userId, provider, (place, access) => place.targets(access, query));
  }

  /** `linkFor` runs only for a connected person: it makes the diagram public. */
  async send(userId: string, provider: ConnectionProvider, target: string, linkFor: () => Promise<ConnectorLink>): Promise<ConnectorLink> {
    return this.withAccess(userId, provider, async (place, access) => {
      const link = await linkFor();
      await place.append(access, target, link.url);
      return link;
    });
  }

  /** Deletes the stored permission first; revoking at the provider is best effort. */
  async disconnect(userId: string, provider: ConnectionProvider): Promise<void> {
    const { provider: place, box } = this.active(provider);
    const [row] = await this.db.delete(connections).where(rowOf(userId, provider)).returning();
    const tokens = row && unseal(box, row);
    if (tokens) await this.revoke(place, tokens.access);
  }

  /** Of an account that is going away. */
  async disconnectAll(userId: string): Promise<void> {
    for (const provider of CONNECTION_PROVIDERS) if (this.actives[provider]) await this.disconnect(userId, provider);
  }

  private async revoke(place: Provider, access: string): Promise<void> {
    try {
      await place.revoke(access);
    } catch (err) {
      this.logger.warn(`No se pudo revocar un permiso: ${errorMessage(err)}`);
    }
  }

  private async withAccess<T>(userId: string, provider: ConnectionProvider, run: (place: Provider, access: string) => Promise<T>): Promise<T> {
    const { provider: place, box } = this.active(provider);
    const attempt = async (row: ConnectionRow): Promise<T> => {
      const tokens = unseal(box, row);
      if (!tokens) {
        await this.dropIfSame(row);
        throw lostError();
      }
      return run(place, tokens.access);
    };
    const row = await this.row(userId, provider);
    if (!row) throw new ConflictException(cloudTexts().connections.notConnected);
    try {
      return await attempt(row);
    } catch (err) {
      if (!isExpired(err)) throw err;
    }
    const next = await this.refresh(row);
    if (!next) throw lostError();
    try {
      return await attempt(next);
    } catch (err) {
      if (!isExpired(err)) throw err;
      await this.dropIfSame(next);
      throw lostError();
    }
  }

  /** The row to go on with after `failed` expired. One refresh per person and provider at a time: Notion takes each refresh token once. */
  private refresh(failed: ConnectionRow): Promise<ConnectionRow | undefined> {
    const key = ownerOf(failed.userId, failed.provider);
    const running = this.refreshing.get(key);
    if (running) return running;
    const started = this.runRefresh(failed).finally(() => this.refreshing.delete(key));
    this.refreshing.set(key, started);
    return started;
  }

  private async runRefresh(failed: ConnectionRow): Promise<ConnectionRow | undefined> {
    const { userId, provider } = failed;
    const { provider: place, box } = this.active(provider);
    const current = await this.row(userId, provider);
    if (current?.secret !== failed.secret) return current;
    const refreshToken = unseal(box, failed)?.refresh;
    const granted = refreshToken ? await place.refresh(refreshToken) : undefined;
    if (granted) {
      const values = { workspace: granted.workspace ?? failed.workspace, secret: seal(box, userId, provider, granted) };
      const [stored] = await withoutValues(this.db.update(connections).set(values).where(unchanged(failed)).returning());
      if (stored) return stored;
    } else {
      await this.dropIfSame(failed);
    }
    const latest = await this.row(userId, provider);
    /** Disconnected in the meantime: nobody keeps the new permission, so it must not stay alive at the provider. */
    if (granted && !latest) await this.revoke(place, granted.access);
    return latest;
  }
}
