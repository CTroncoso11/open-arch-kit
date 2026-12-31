import { randomInt } from 'node:crypto';
import { ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { and, eq, gt } from 'drizzle-orm';
import type { CookieSerializeOptions } from '@fastify/cookie';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { CONFIG, DAY_MS, GUEST_DAYS, type CloudConfig } from '../config.js';
import { DB, type Db } from '../db/client.js';
import { sessions, users, type UserKind, type UserRow } from '../db/schema.js';
import { bearerToken, queryOf, readCookie, type RequestHead } from '../http.js';
import { newId, newToken } from '../ids.js';
import { RateLimitService } from '../rate-limit.js';
import { TicketsService } from './tickets.service.js';
import { TokensService, hashToken } from './tokens.service.js';
import { cloudTexts } from '../../../src/i18n/cloud.js';
import { SESSION_COOKIE } from '../../../src/sync/protocol.js';

/** The cookie's name before the product was called Oak: a guest has nothing else to get back to their diagrams. */
const OLD_SESSION_COOKIE = 'dk_session';
const SESSION_DAYS: Record<UserKind, number> = { local: 365, guest: GUEST_DAYS, google: 30 };

export interface Session {
  /** Key of the session: the sha256 of the cookie's token; for a personal API token, `api:<token id>` (it holds no link accesses). */
  token: string;
  user: UserRow;
  via: 'cookie' | 'token';
  /** The guest this session signed in from with Google: its documents stay editable here and can be claimed. */
  guestUserId: string | null;
}

interface FindOptions {
  /** Also accept `?token=` in the URL: browsers cannot send headers when they open a WebSocket. */
  queryToken?: boolean;
}

export const apiSessionKey = (tokenId: string): string => `api:${tokenId}`;

const queryToken = (req: RequestHead): string | undefined => queryOf(req.url).get('token') ?? undefined;

export interface Me {
  id: string;
  name: string;
  kind: UserKind;
  avatar?: string;
}

/** A numbered name, so guests without one can still be told apart. */
export const guestName = (): string => cloudTexts().names.guest(randomInt(1, 100));

export const toMe = (user: UserRow): Me => ({ id: user.id, name: user.name, kind: user.kind, ...(user.avatar ? { avatar: user.avatar } : {}) });

interface NewUser {
  kind: UserKind;
  name: string;
  email?: string | null;
  avatar?: string | null;
  googleId?: string;
}

@Injectable()
export class SessionsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: CloudConfig,
    @Inject(TokensService) private readonly tokens: TokensService,
    @Inject(RateLimitService) private readonly limits: RateLimitService,
    @Inject(TicketsService) private readonly tickets: TicketsService,
  ) {}

  /**
   * The caller: a personal token (`Authorization: Bearer`, or `?token=` when allowed) wins over the session cookie.
   * A request that brings a token, even an empty one, is never matched by its cookie: it skipped the Origin check.
   */
  async find(req: RequestHead, opts: FindOptions = {}): Promise<Session | undefined> {
    const apiToken = bearerToken(req.headers.authorization) ?? (opts.queryToken ? queryToken(req) : undefined);
    if (apiToken !== undefined) return apiToken ? this.byApiToken(apiToken) : undefined;
    const key = this.cookieKey(req);
    if (!key) return undefined;
    const rows = await this.db
      .select({ token: sessions.token, user: users, guestUserId: sessions.guestUserId })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(sessions.token, key), gt(sessions.expiresAt, new Date())))
      .limit(1);
    const row = rows[0];
    return row && { ...row, via: 'cookie' };
  }

  private async byApiToken(token: string): Promise<Session | undefined> {
    const owner = this.tickets.find(token) ?? (await this.tokens.owner(token));
    return owner && { token: apiSessionKey(owner.id), user: owner.user, via: 'token', guestUserId: null };
  }

  /** The stored key of the cookie's session, without checking that it exists. */
  cookieKey(req: RequestHead): string | undefined {
    const token = readCookie(req.headers.cookie, SESSION_COOKIE) ?? readCookie(req.headers.cookie, OLD_SESSION_COOKIE);
    return token ? hashToken(token) : undefined;
  }

  async require(req: RequestHead): Promise<Session> {
    const session = await this.find(req);
    if (!session) throw new UnauthorizedException(cloudTexts().auth.signIn);
    return session;
  }

  /** The session of a browser. Access is given and taken away there, so a leaked token cannot mint more. */
  async requireBrowser(req: RequestHead): Promise<Session> {
    const session = await this.require(req);
    if (session.via === 'token') throw new ForbiddenException(cloudTexts().auth.tokensFromPanel);
    return session;
  }

  async createUser(user: NewUser): Promise<UserRow> {
    const [row] = await this.db
      .insert(users)
      .values({ id: newId(), ...user })
      .returning();
    if (!row) throw new Error('No se pudo crear el usuario.');
    return row;
  }

  async start(req: FastifyRequest, res: FastifyReply, user: UserRow, guestUserId: string | null = null): Promise<Session> {
    const token = newToken();
    const key = hashToken(token);
    const expiresAt = new Date(Date.now() + SESSION_DAYS[user.kind] * DAY_MS);
    await this.db.insert(sessions).values({ token: key, userId: user.id, expiresAt, guestUserId });
    res.setCookie(SESSION_COOKIE, token, { ...this.cookieOptions(req), expires: expiresAt });
    return { token: key, user, via: 'cookie', guestUserId };
  }

  /** The current session, or a new one for an anonymous visitor (a guest in the cloud, a local user at home), within the guest login limit. */
  async ensure(req: FastifyRequest, res: FastifyReply): Promise<Session> {
    const found = await this.find(req);
    if (found?.via === 'token') throw new ForbiddenException(cloudTexts().auth.linkNeedsBrowser);
    if (found) return found;
    this.limits.take(req, 'guestLogin');
    const kind: UserKind = this.config.mode === 'local' ? 'local' : 'guest';
    return this.start(req, res, await this.createUser({ kind, name: guestName() }));
  }

  /** Ends the cookie's session; returns its key, or undefined when there was none. */
  async end(req: FastifyRequest, res: FastifyReply): Promise<string | undefined> {
    const key = this.cookieKey(req);
    if (key) await this.db.delete(sessions).where(eq(sessions.token, key));
    for (const name of [SESSION_COOKIE, OLD_SESSION_COOKIE]) res.clearCookie(name, this.cookieOptions(req));
    return key;
  }

  cookieOptions(req: FastifyRequest): CookieSerializeOptions {
    const secure = this.config.publicUrl ? this.config.publicUrl.startsWith('https:') : req.protocol === 'https';
    return { httpOnly: true, sameSite: 'lax', secure, path: '/' };
  }
}
