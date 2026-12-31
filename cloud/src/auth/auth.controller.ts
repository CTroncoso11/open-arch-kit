import { Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, Logger, NotFoundException, Post, Req, Res } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { CONFIG, GUEST_DAYS, type AnalyticsConfig, type CloudConfig, type Mode } from '../config.js';
import { DB, type Db } from '../db/client.js';
import { users, type UserRow } from '../db/schema.js';
import { GuestLoginBody, LocalLoginBody } from '../docs/schemas.js';
import { AccessService } from '../docs/access.service.js';
import { EventsService } from '../events/events.service.js';
import { errorMessage, readCookie, requestOrigin } from '../http.js';
import { newId, newToken } from '../ids.js';
import { forgetTrip, rememberTrip, sameSecret } from '../provider-login.js';
import { RateLimitService } from '../rate-limit.js';
import { RoomsService } from '../sync/rooms.service.js';
import { AccountService } from './account.service.js';
import { GoogleAuth, type GoogleProfile } from './google.js';
import { SessionsService, guestName, toMe, type Me } from './sessions.service.js';
import { isLoopbackAddress } from '../../../src/http-guard.js';
import { cloudTexts } from '../../../src/i18n/cloud.js';

const STATE_COOKIE = 'oak_oauth_state';
const VERIFIER_COOKIE = 'oak_oauth_verifier';

/** Whether the request comes from this machine: only then may a local login take a name someone already uses. */
const fromThisMachine = (req: FastifyRequest): boolean => isLoopbackAddress(req.socket.remoteAddress);
const CallbackQuery = z.object({ code: z.string().min(1).optional(), state: z.string().min(1).optional(), error: z.string().optional() });

/** Why the Google login came back without a session: the panel reads `/?login=<reason>` and says it in the reader's language. */
type LoginFailure = 'cancelado' | 'error' | 'vencido';

interface PublicConfig {
  mode: Mode;
  google: boolean;
  guestDays: number;
  /** Apps of the internet can connect at /mcp. */
  apps: boolean;
  /** Hash of the built panel; an open page with another one asks to reload. */
  build: string | null;
  /** Project of PostHog where the panel counts its use; missing: it counts nothing. */
  analytics?: AnalyticsConfig;
}

@Controller('api/cloud')
export class AuthController {
  private readonly google: GoogleAuth | undefined;
  private readonly logger = new Logger('cloud');

  constructor(
    @Inject(CONFIG) private readonly config: CloudConfig,
    @Inject(DB) private readonly db: Db,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(RoomsService) private readonly rooms: RoomsService,
    @Inject(RateLimitService) private readonly limits: RateLimitService,
    @Inject(EventsService) private readonly events: EventsService,
    @Inject(AccountService) private readonly accounts: AccountService,
  ) {
    this.google = config.google && config.mode === 'cloud' ? new GoogleAuth(config.google, config.fetch) : undefined;
  }

  @Get('config')
  publicConfig(): PublicConfig {
    return { mode: this.config.mode, google: this.google !== undefined, guestDays: GUEST_DAYS, apps: this.config.mcp !== undefined, build: this.config.build, ...(this.config.analytics ? { analytics: this.config.analytics } : {}) };
  }

  @Get('me')
  async me(@Req() req: FastifyRequest): Promise<Me> {
    return toMe((await this.sessions.require(req)).user);
  }

  @Delete('me')
  @HttpCode(204)
  async removeMe(@Req() req: FastifyRequest, @Res({ passthrough: true }) res: FastifyReply): Promise<void> {
    await this.accounts.remove(await this.sessions.requireBrowser(req));
    await this.sessions.end(req, res);
  }

  @Post('auth/local')
  @HttpCode(200)
  async local(@Req() req: FastifyRequest, @Res({ passthrough: true }) res: FastifyReply, @Body() body: unknown): Promise<Me> {
    if (this.config.mode !== 'local') throw new NotFoundException(cloudTexts().auth.localOnlyLogin);
    const { name } = LocalLoginBody.parse(body);
    const [existing] = await this.db
      .select()
      .from(users)
      .where(and(eq(users.kind, 'local'), eq(users.name, name)))
      .limit(1);
    if (existing && !fromThisMachine(req)) throw new ConflictException(cloudTexts().auth.nameTaken);
    const user = existing ?? (await this.sessions.createUser({ kind: 'local', name }));
    await this.sessions.start(req, res, user);
    return toMe(user);
  }

  @Post('auth/guest')
  @HttpCode(200)
  async guest(@Req() req: FastifyRequest, @Res({ passthrough: true }) res: FastifyReply, @Body() body: unknown): Promise<Me> {
    if (this.config.mode !== 'cloud') throw new NotFoundException(cloudTexts().auth.guestCloudOnly);
    this.limits.take(req, 'guestLogin');
    const { name } = GuestLoginBody.parse(body ?? {});
    const user = await this.sessions.createUser({ kind: 'guest', name: name ?? guestName() });
    await this.sessions.start(req, res, user);
    return toMe(user);
  }

  @Get('auth/google')
  googleStart(@Req() req: FastifyRequest, @Res() res: FastifyReply): void {
    const google = this.requireGoogle();
    const state = newToken();
    const verifier = newToken();
    rememberTrip(res, this.sessions.cookieOptions(req), { [STATE_COOKIE]: state, [VERIFIER_COOKIE]: verifier });
    res.redirect(google.authUrl(this.redirectUri(req), state, verifier), 302);
  }

  @Get('auth/google/callback')
  async googleCallback(@Req() req: FastifyRequest, @Res() res: FastifyReply): Promise<void> {
    const google = this.requireGoogle();
    const parsed = CallbackQuery.safeParse(req.query);
    const expected = readCookie(req.headers.cookie, STATE_COOKIE);
    const verifier = readCookie(req.headers.cookie, VERIFIER_COOKIE);
    if (!parsed.success) return this.failed(res, 'error');
    const { code, state, error } = parsed.data;
    if (error !== undefined) {
      this.forgetOAuth(req, res);
      return this.failed(res, error === 'access_denied' ? 'cancelado' : 'error');
    }
    if (!code || !state || !verifier || !sameSecret(state, expected)) return this.failed(res, 'vencido');
    this.forgetOAuth(req, res);
    const profile = await this.profile(google, code, req, verifier);
    if (!profile) return this.failed(res, 'error');
    const { user, isNew } = await this.googleUser(profile);
    const previous = await this.sessions.find(req);
    const guest = previous?.user.kind === 'guest' ? previous : undefined;
    const session = await this.sessions.start(req, res, user, guest?.user.id ?? null);
    if (guest) await this.access.carryOver(guest, session.token);
    res.redirect(isNew && this.config.analytics ? '/?signup=google' : '/', 302);
  }

  @Post('auth/logout')
  @HttpCode(204)
  async logout(@Req() req: FastifyRequest, @Res({ passthrough: true }) res: FastifyReply): Promise<void> {
    const key = await this.sessions.end(req, res);
    if (!key) return;
    this.rooms.kick((peer) => peer.sessionToken === key);
    this.events.end(key);
  }

  private requireGoogle(): GoogleAuth {
    if (!this.google) throw new NotFoundException(cloudTexts().auth.googleOff);
    return this.google;
  }

  /** The Google account behind `code`, or undefined when Google refused it or did not answer. */
  private async profile(google: GoogleAuth, code: string, req: FastifyRequest, verifier: string): Promise<GoogleProfile | undefined> {
    try {
      return await google.profile(code, this.redirectUri(req), verifier);
    } catch (err) {
      this.logger.warn(`Acceso con Google fallido: ${errorMessage(err)}`);
      return undefined;
    }
  }

  private forgetOAuth(req: FastifyRequest, res: FastifyReply): void {
    forgetTrip(res, this.sessions.cookieOptions(req), [STATE_COOKIE, VERIFIER_COOKIE]);
  }

  private failed(res: FastifyReply, reason: LoginFailure): void {
    res.redirect(`/?login=${reason}`, 302);
  }

  private redirectUri(req: FastifyRequest): string {
    return `${requestOrigin(req, this.config.publicUrl)}/api/cloud/auth/google/callback`;
  }

  private async googleUser(profile: GoogleProfile): Promise<{ user: UserRow; isNew: boolean }> {
    const fields = { name: profile.name ?? profile.email ?? cloudTexts().names.googleUser, email: profile.email ?? null, avatar: profile.picture ?? null };
    const id = newId();
    // In one statement: the same person can come in for the first time in two tabs at once.
    const [user] = await this.db
      .insert(users)
      .values({ id, kind: 'google', googleId: profile.sub, ...fields })
      .onConflictDoUpdate({ target: users.googleId, set: fields })
      .returning();
    if (!user) throw new Error('No se pudo guardar la cuenta de Google.');
    return { user, isNew: user.id === id };
  }
}
