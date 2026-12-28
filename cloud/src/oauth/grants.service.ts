import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gt, inArray, isNotNull, isNull, lt, notExists, sql } from 'drizzle-orm';
import { createHmac } from 'node:crypto';
import type { OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import { TicketsService } from '../auth/tickets.service.js';
import { hashToken, TokensService, type TokenOwner } from '../auth/tokens.service.js';
import { apiSessionKey } from '../auth/sessions.service.js';
import { DAY_MS } from '../config.js';
import { DB, type Db } from '../db/client.js';
import { apiTokens, oauthGrants, oauthTokens, users, type OauthTokenKind } from '../db/schema.js';
import { newId, newToken } from '../ids.js';
import { EventsService } from '../events/events.service.js';
import { RoomsService } from '../sync/rooms.service.js';
import { ClientsService } from './clients.service.js';
import { SCOPE } from './metadata.js';
import { OauthError } from './oauth-error.js';
import type { Permission } from './permissions.service.js';

const ACCESS_MS = 60 * 60_000;
/** Counted again each time the app comes back. */
const REFRESH_MS = 60 * DAY_MS;
/** An answer can be lost on the way, or two tabs of the app ask at once: until then, the same token gets the same answer. */
export const LOST_ANSWER_MS = 60_000;

const PREFIX: Record<OauthTokenKind, string> = { access: 'oakm_', refresh: 'oakr_' };

/** An app that is inside an account. */
export interface AppAccess extends TokenOwner {
  app: string;
}

type Writer = Pick<Db, 'insert'>;

type Pair = Record<OauthTokenKind, string>;

/** The pair that comes after `token`. Neither who has the token nor who reads the database, where only its hash is, can work it out alone. */
function pairAfter(token: string, seed: string): Pair {
  const made = (kind: OauthTokenKind): string => `${PREFIX[kind]}${createHmac('sha256', seed).update(`${kind}:${token}`).digest('base64url')}`;
  return { access: made('access'), refresh: made('refresh') };
}

const answerOf = ({ access, refresh }: Pair, issuedAt: Date, now: Date): OAuthTokens => ({
  access_token: access,
  token_type: 'Bearer',
  expires_in: Math.floor((issuedAt.getTime() + ACCESS_MS - now.getTime()) / 1000),
  refresh_token: refresh,
  scope: SCOPE,
});

async function issue(db: Writer, grantId: string, pair: Pair, now: Date, parent?: string): Promise<OAuthTokens> {
  const row = (kind: OauthTokenKind, ms: number) => ({ hash: hashToken(pair[kind]), grantId, kind, parent, expiresAt: new Date(now.getTime() + ms) });
  await db.insert(oauthTokens).values([row('access', ACCESS_MS), row('refresh', REFRESH_MS)]);
  return answerOf(pair, now, now);
}

/**
 * Cancels the pair that a refresh token was changed for, if nobody used either of the two. Its refresh token stays as used
 * long ago and without a pair of its own: when somebody comes with it, two have the line.
 */
async function cancelUnseen(tx: Pick<Db, 'update' | 'delete'>, parent: string): Promise<boolean> {
  const isPair = eq(oauthTokens.parent, parent);
  const unseen = await tx.update(oauthTokens).set({ usedAt: new Date(0), parent: null }).where(and(isPair, eq(oauthTokens.kind, 'refresh'), isNull(oauthTokens.usedAt))).returning({ hash: oauthTokens.hash });
  await tx.delete(oauthTokens).where(isPair);
  return unseen.length > 0;
}

/** The apps that are inside an account. Each one is a row of the tokens of the person, who sees it there and removes it there. */
@Injectable()
export class GrantsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(TokensService) private readonly tokens: TokensService,
    @Inject(ClientsService) private readonly clients: ClientsService,
    @Inject(RoomsService) private readonly rooms: RoomsService,
    @Inject(EventsService) private readonly events: EventsService,
    @Inject(TicketsService) private readonly tickets: TicketsService,
  ) {}

  async create({ client, redirectUri, resource }: Permission, userId: string, now = new Date()): Promise<{ id: string; tokens: OAuthTokens }> {
    const id = newId();
    const from = new URL(redirectUri).hostname;
    const tokens = await this.db.transaction(async (tx) => {
      // Nobody ever has this token: the row is for the list, and the app comes in with its own.
      await tx.insert(apiTokens).values({ id, userId, name: `${client.name} · ${from}`, tokenHash: hashToken(newToken()) });
      await tx.insert(oauthGrants).values({ id, clientId: client.id, app: client.name, resource });
      return issue(tx, id, pairAfter(newToken(), newToken()), now);
    });
    return { id, tokens };
  }

  /**
   * New tokens for a refresh token, which is changed once. Asked again within `LOST_ANSWER_MS` it gets the same ones, so
   * there is never a second pair: whoever copied it shares one line with the owner, and the first of the two that comes
   * late to a change puts the app out. Later than that, it is still a lost answer if nobody ever used the pair it was
   * changed for: that pair is cancelled for a new one, and whoever comes with it puts the app out.
   */
  async refresh(sent: { token: string; clientId: string; resource?: string }, now = new Date()): Promise<OAuthTokens> {
    const hash = hashToken(sent.token);
    const refusal = new OauthError('invalid_grant', 'the refresh token is wrong, expired or revoked');
    const [found] = await this.db
      .select({ grantId: oauthTokens.grantId, expiresAt: oauthTokens.expiresAt, clientId: oauthGrants.clientId, resource: oauthGrants.resource })
      .from(oauthTokens)
      .innerJoin(oauthGrants, eq(oauthGrants.id, oauthTokens.grantId))
      .where(and(eq(oauthTokens.hash, hash), eq(oauthTokens.kind, 'refresh')))
      .limit(1);
    if (!found || found.clientId !== sent.clientId || found.expiresAt <= now) throw refusal;
    if (sent.resource !== undefined && sent.resource !== found.resource) throw new OauthError('invalid_target', 'resource');
    const tokens = await this.db.transaction(async (tx) => {
      const isRow = eq(oauthTokens.hash, hash);
      const [row] = await tx.select({ usedAt: oauthTokens.usedAt, seed: oauthTokens.seed }).from(oauthTokens).where(isRow).for('update');
      if (!row) throw refusal;
      if (row.usedAt && now.getTime() - row.usedAt.getTime() <= LOST_ANSWER_MS) {
        if (row.seed === null) throw refusal;
        return answerOf(pairAfter(sent.token, row.seed), row.usedAt, now);
      }
      if (row.usedAt && !(await cancelUnseen(tx, hash))) return undefined;
      const seed = newToken();
      await tx.update(oauthTokens).set({ usedAt: now, seed }).where(isRow);
      return issue(tx, found.grantId, pairAfter(sent.token, seed), now, hash);
    });
    if (tokens) return tokens;
    await this.remove(found.grantId);
    throw refusal;
  }

  /** Who comes in with an access token for `resource`; notes that the app was used. */
  async access(token: string, resource: string, now = new Date()): Promise<AppAccess | undefined> {
    const [row] = await this.db
      .select({ id: apiTokens.id, lastUsedAt: apiTokens.lastUsedAt, user: users, app: oauthGrants.app, parent: oauthTokens.parent })
      .from(oauthTokens)
      .innerJoin(oauthGrants, eq(oauthGrants.id, oauthTokens.grantId))
      .innerJoin(apiTokens, eq(apiTokens.id, oauthGrants.id))
      .innerJoin(users, eq(users.id, apiTokens.userId))
      .where(and(eq(oauthTokens.hash, hashToken(token)), eq(oauthTokens.kind, 'access'), gt(oauthTokens.expiresAt, now), eq(oauthGrants.resource, resource)))
      .limit(1);
    if (!row) return undefined;
    if (row.parent !== null) await this.db.update(oauthTokens).set({ parent: null }).where(eq(oauthTokens.parent, row.parent));
    await this.tokens.touch(row, now);
    return { id: row.id, user: row.user, app: row.app };
  }

  /** The app gives back what it has: with either of its tokens, it is out. */
  async revoke(token: string, clientId: string): Promise<void> {
    const [found] = await this.db
      .select({ id: oauthGrants.id })
      .from(oauthTokens)
      .innerJoin(oauthGrants, eq(oauthGrants.id, oauthTokens.grantId))
      .where(and(eq(oauthTokens.hash, hashToken(token)), eq(oauthGrants.clientId, clientId)))
      .limit(1);
    if (found) await this.remove(found.id);
  }

  async remove(id: string): Promise<void> {
    await this.db.delete(apiTokens).where(eq(apiTokens.id, id));
    await this.close(id);
  }

  /** Whether the app is still in the account. */
  async isOpen(id: string): Promise<boolean> {
    return (await this.db.select({ id: oauthGrants.id }).from(oauthGrants).where(eq(oauthGrants.id, id)).limit(1)).length > 0;
  }

  /** Whether the person has the app in the account. */
  async has(userId: string, clientId: string): Promise<boolean> {
    const found = await this.db
      .select({ id: oauthGrants.id })
      .from(oauthGrants)
      .innerJoin(apiTokens, eq(apiTokens.id, oauthGrants.id))
      .where(and(eq(apiTokens.userId, userId), eq(oauthGrants.clientId, clientId)))
      .limit(1);
    return found.length > 0;
  }

  /** Ends what a token of the account has open, and what its app had asked for. */
  async close(id: string): Promise<void> {
    const key = apiSessionKey(id);
    const ended = this.tickets.close((owner) => owner.id === id);
    this.rooms.kick((peer) => peer.sessionToken === key);
    this.events.end(key);
    await ended;
  }

  /** The same for all the apps of accounts that are gone. */
  async closeAccounts(userIds: readonly string[]): Promise<void> {
    if (userIds.length === 0) return;
    const gone = new Set(userIds);
    const ended = this.tickets.close(({ user }) => gone.has(user.id));
    this.rooms.kick((peer) => gone.has(peer.userId));
    await ended;
  }

  /** Expired tokens go, also the seeds that no answer needs any more, and with the last one that could be renewed, the app. */
  async forget(now: Date): Promise<void> {
    await this.db.delete(oauthTokens).where(lt(oauthTokens.expiresAt, now));
    await this.db.update(oauthTokens).set({ seed: null }).where(and(isNotNull(oauthTokens.seed), lt(oauthTokens.usedAt, new Date(now.getTime() - LOST_ANSWER_MS))));
    const renewable = this.db
      .select({ one: sql`1` })
      .from(oauthTokens)
      .where(and(eq(oauthTokens.grantId, oauthGrants.id), eq(oauthTokens.kind, 'refresh'), isNull(oauthTokens.usedAt)));
    const dead = await this.db.select({ id: oauthGrants.id }).from(oauthGrants).where(notExists(renewable));
    if (dead.length > 0) await this.db.delete(apiTokens).where(inArray(apiTokens.id, dead.map(({ id }) => id)));
    for (const { id } of dead) await this.close(id);
    await this.clients.forgetUnused(now);
  }
}
