import {
  BadGatewayException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  GatewayTimeoutException,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Logger,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
  UnprocessableEntityException,
} from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ConnectionProviderSchema, type Connection, type ConnectionProvider, type ConnectorLink, type SendTarget } from '../../../src/cloud-api.js';
import { cloudTexts } from '../../../src/i18n/cloud.js';
import { SessionsService, type Session } from '../auth/sessions.service.js';
import { hashToken } from '../auth/tokens.service.js';
import { CONFIG, type CloudConfig } from '../config.js';
import { AccessService } from '../docs/access.service.js';
import { LinksService } from '../docs/links.service.js';
import { SendDocBody } from '../docs/schemas.js';
import { errorMessage, readCookie, requestOrigin } from '../http.js';
import { newToken } from '../ids.js';
import { RateLimitService } from '../rate-limit.js';
import { ConnectionsService } from './connections.service.js';
import { DONE_HEADERS, DONE_STATUS, renderDonePage, type DoneKind } from './done-page.js';
import { ProviderError, type Provider } from './provider.js';

const CONNECT_COOKIE = 'oak_connect_state';
const CONNECT_COOKIE_SECONDS = 10 * 60;
const MAX_QUERY = 200;

const CallbackQuery = z.object({
  code: z.string().min(1).optional(),
  state: z.string().min(1),
  error: z.string().optional(),
});

const TargetsQuery = z
  .object({ q: z.string().optional() })
  .transform(({ q }) => (q ?? '').trim().slice(0, MAX_QUERY));

const stateDigest = (session: Session, provider: ConnectionProvider, state: string): string => hashToken(`${session.token}:${provider}:${state}`);

const sameDigest = (expected: string, got: string | undefined): boolean => {
  const a = Buffer.from(expected);
  const b = Buffer.from(got ?? '');
  return a.length === b.length && timingSafeEqual(a, b);
};

interface Offered {
  name: ConnectionProvider;
  provider: Provider;
}

@Controller('api/cloud')
export class ConnectionsController {
  private readonly logger = new Logger('cloud');

  constructor(
    @Inject(CONFIG) private readonly config: CloudConfig,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(LinksService) private readonly links: LinksService,
    @Inject(ConnectionsService) private readonly connections: ConnectionsService,
    @Inject(RateLimitService) private readonly limits: RateLimitService,
  ) {}

  @Get('connections')
  async list(@Req() req: FastifyRequest): Promise<Connection[]> {
    const session = await this.sessions.requireBrowser(req);
    if (session.user.kind !== 'google') return [];
    return this.connections.list(session.user.id);
  }

  @Get('connections/:provider/connect')
  async connect(@Req() req: FastifyRequest, @Res() res: FastifyReply, @Param('provider') providerParam: string): Promise<void> {
    const session = await this.requireAccount(req);
    const offered = this.offered(providerParam);
    this.limits.take(req, 'connections');
    const state = newToken();
    res.setCookie(CONNECT_COOKIE, stateDigest(session, offered.name, state), {
      ...this.sessions.cookieOptions(req),
      maxAge: CONNECT_COOKIE_SECONDS,
    });
    res.redirect(offered.provider.authUrl(this.redirectUri(req, offered.name), state), 302);
  }

  @Get('connections/:provider/callback')
  async callback(@Req() req: FastifyRequest, @Res() res: FastifyReply, @Param('provider') providerParam: string): Promise<void> {
    const offered = this.offered(providerParam);
    res.clearCookie(CONNECT_COOKIE, this.sessions.cookieOptions(req));
    const kind = await this.finish(req, offered);
    res.status(DONE_STATUS[kind]).headers(DONE_HEADERS).type('text/html; charset=utf-8').send(renderDonePage(kind));
  }

  @Get('connections/:provider/targets')
  async targets(
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply,
    @Param('provider') providerParam: string,
    @Query() rawQuery: unknown,
  ): Promise<SendTarget[]> {
    const session = await this.requireAccount(req);
    const offered = this.offered(providerParam);
    this.limits.take(req, 'connections');
    const query = TargetsQuery.parse(rawQuery);
    return this.mapErrors(res, () => this.connections.targets(session.user.id, offered.name, query));
  }

  @Delete('connections/:provider')
  @HttpCode(204)
  async disconnect(@Req() req: FastifyRequest, @Param('provider') providerParam: string): Promise<void> {
    const session = await this.requireAccount(req);
    const offered = this.offered(providerParam);
    await this.connections.disconnect(session.user.id, offered.name);
  }

  @Post('docs/:id/send')
  @HttpCode(200)
  async send(
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<ConnectorLink> {
    const parsed = SendDocBody.parse(body);
    const session = await this.requireAccount(req);
    const offered = this.offered(parsed.provider);
    const { doc } = await this.access.needManager(req, id);
    this.limits.take(req, 'connections');
    return this.mapErrors(res, () =>
      this.connections.send(session.user.id, offered.name, parsed.target, () =>
        this.links.connector(doc.id, offered.name, session.user.id, requestOrigin(req, this.config.publicUrl)),
      ),
    );
  }

  /** Takes the answer of the provider only in the session that asked for it. */
  private async finish(req: FastifyRequest, { name, provider }: Offered): Promise<DoneKind> {
    const query = CallbackQuery.safeParse(req.query);
    const session = await this.sessions.find(req);
    if (!query.success || session?.via !== 'cookie' || session.user.kind !== 'google') return 'failed';
    const { code, state, error } = query.data;
    if (!sameDigest(stateDigest(session, name, state), readCookie(req.headers.cookie, CONNECT_COOKIE))) return 'failed';
    if (error === 'access_denied') return 'cancelled';
    if (error !== undefined || code === undefined) return 'failed';
    try {
      await this.connections.save(session.user.id, name, await provider.exchange(code, this.redirectUri(req, name)));
      return 'done';
    } catch (err) {
      this.logger.warn(`No se pudo conectar ${name}: ${errorMessage(err)}`);
      return 'failed';
    }
  }

  private async requireAccount(req: FastifyRequest): Promise<Session> {
    const session = await this.sessions.requireBrowser(req);
    if (session.user.kind !== 'google' || this.config.mode !== 'cloud') throw new ForbiddenException(cloudTexts().connections.needsAccount);
    return session;
  }

  private offered(providerParam: string): Offered {
    const parsed = ConnectionProviderSchema.safeParse(providerParam);
    if (!parsed.success) throw new NotFoundException(cloudTexts().connections.off);
    return { name: parsed.data, provider: this.connections.active(parsed.data).provider };
  }

  private redirectUri(req: FastifyRequest, provider: ConnectionProvider): string {
    return `${requestOrigin(req, this.config.publicUrl)}/api/cloud/connections/${provider}/callback`;
  }

  private async mapErrors<T>(res: FastifyReply, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (err) {
      if (!(err instanceof ProviderError)) throw err;
      const texts = cloudTexts().connections;
      if (err.kind === 'noPage') throw new NotFoundException(texts.noPage);
      if (err.kind === 'refused') throw new UnprocessableEntityException(texts.refused);
      if (err.kind === 'busy') {
        const seconds = err.retryAfter ?? 1;
        res.header('retry-after', String(seconds));
        throw new HttpException(texts.busy(seconds), HttpStatus.TOO_MANY_REQUESTS);
      }
      if (err.kind === 'unsure') throw new GatewayTimeoutException(texts.unsure);
      throw new BadGatewayException(texts.down);
    }
  }
}
