import { Body, Controller, Get, Header, HttpCode, Inject, Post, Query, Req, Res, UseFilters } from '@nestjs/common';
import type { OAuthMetadata, OAuthProtectedResourceMetadata, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { appRequestHash } from '../../../src/connect/contract.js';
import { SessionsService } from '../auth/sessions.service.js';
import { CONFIG, type CloudConfig } from '../config.js';
import { requestOrigin } from '../http.js';
import { RateLimitService } from '../rate-limit.js';
import { ClientsService, type RegisteredClient } from './clients.service.js';
import { failurePage, type Failure } from './failure-page.js';
import { GrantsService } from './grants.service.js';
import { MCP_PATH, RESOURCE_METADATA, resourceMetadata, resourceOf, SERVER_METADATA, serverMetadata } from './metadata.js';
import { OauthError, OauthErrorFilter } from './oauth-error.js';
import { backTo, PermissionsService } from './permissions.service.js';
import { isOwnRedirect } from './redirects.js';

const Text = z.string().min(1).max(4000);
const AppQuery = z.object({ client_id: Text, redirect_uri: Text });
const AuthorizeQuery = z.object({
  response_type: Text,
  code_challenge: z.string().regex(/^[\w-]{43}$/),
  code_challenge_method: z.literal('S256'),
  resource: Text.optional(),
});
const StateQuery = z.object({ state: z.string().max(4000).optional() });
const TokenBody = z.discriminatedUnion('grant_type', [
  z.object({ grant_type: z.literal('authorization_code'), code: Text, redirect_uri: Text, client_id: Text, code_verifier: Text, resource: Text.optional() }),
  z.object({ grant_type: z.literal('refresh_token'), refresh_token: Text, client_id: Text, resource: Text.optional() }),
]);
const GrantType = z.object({ grant_type: Text });
const GRANT_TYPES: readonly string[] = ['authorization_code', 'refresh_token'];
const RevokeBody = z.object({ token: Text, client_id: Text });

/** Lets the apps of the internet (claude.ai, ChatGPT) into an account with the yes of the person: OAuth 2.1, public clients and PKCE. */
@Controller()
@UseFilters(OauthErrorFilter)
export class OauthController {
  constructor(
    @Inject(CONFIG) private readonly config: CloudConfig,
    @Inject(ClientsService) private readonly clients: ClientsService,
    @Inject(PermissionsService) private readonly permissions: PermissionsService,
    @Inject(GrantsService) private readonly grants: GrantsService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(RateLimitService) private readonly limits: RateLimitService,
  ) {}

  @Get([RESOURCE_METADATA, `${RESOURCE_METADATA}${MCP_PATH}`])
  @Header('access-control-allow-origin', '*')
  resource(@Req() req: FastifyRequest): OAuthProtectedResourceMetadata {
    return resourceMetadata(this.origin(req));
  }

  @Get(SERVER_METADATA)
  @Header('access-control-allow-origin', '*')
  server(@Req() req: FastifyRequest): OAuthMetadata {
    return serverMetadata(this.origin(req));
  }

  @Post('oauth/register')
  @HttpCode(201)
  register(@Req() req: FastifyRequest, @Body() body: unknown): Promise<RegisteredClient> {
    this.limits.take(req, 'appRegistration');
    return this.clients.register(body, req.ip);
  }

  /** Until the app and its way back are right, the answer stays here: nothing goes to an address that nobody checked. */
  @Get('oauth/authorize')
  async authorize(@Req() req: FastifyRequest, @Res() res: FastifyReply, @Query() query: unknown): Promise<void> {
    const fail = (status: number, reason: Failure): void => failurePage(req, res, status, reason);
    if (!this.limits.allows(req.ip, 'appLogin')) return fail(429, ({ tooMany }) => tooMany);
    const asked = AppQuery.safeParse(query);
    const client = asked.success ? await this.clients.find(asked.data.client_id) : undefined;
    if (!asked.success || !client) return fail(400, ({ noApp }) => noApp);
    const redirectUri = asked.data.redirect_uri;
    if (!isOwnRedirect(redirectUri, client.redirectUris)) return fail(400, ({ badReturn }) => badReturn);

    const issuer = this.origin(req);
    const sent = StateQuery.safeParse(query);
    // An app takes an answer without its state for an attack, so one that cannot go back whole stays here.
    if (!sent.success) return fail(400, ({ badRequest }) => badRequest('invalid_request'));
    const { state } = sent.data;
    const back = { redirectUri, issuer, ...(state && { state }) };
    // Anyone can make an app: only one that this person let in gets the browser back without asking (RFC 9700, 4.11.2).
    const refuse = async (error: string): Promise<void> => {
      const session = await this.sessions.find(req);
      if (!session || !(await this.grants.has(session.user.id, client.id))) return fail(400, ({ badRequest }) => badRequest(error));
      res.redirect(backTo(back, { error }), 302);
    };
    const parsed = AuthorizeQuery.safeParse(query);
    if (!parsed.success) return refuse('invalid_request');
    if (parsed.data.response_type !== 'code') return refuse('unsupported_response_type');
    const resource = resourceOf(issuer);
    if ((parsed.data.resource ?? resource) !== resource) return refuse('invalid_target');
    const id = this.permissions.ask({ ...back, client, challenge: parsed.data.code_challenge, resource }, req.ip);
    if (id === undefined) return fail(429, ({ tooMany }) => tooMany);
    res.redirect(`/${appRequestHash(id)}`, 302);
  }

  @Post('oauth/token')
  @HttpCode(200)
  @Header('pragma', 'no-cache')
  async token(@Req() req: FastifyRequest, @Body() body: unknown): Promise<OAuthTokens> {
    this.limits.take(req, 'appToken');
    if (!GRANT_TYPES.includes(GrantType.parse(body).grant_type)) throw new OauthError('unsupported_grant_type', 'grant_type');
    const sent = TokenBody.parse(body);
    if (sent.grant_type === 'refresh_token') return this.grants.refresh({ token: sent.refresh_token, clientId: sent.client_id, ...(sent.resource !== undefined && { resource: sent.resource }) });
    const { permission, user, done } = await this.permissions.redeem(
      { code: sent.code, clientId: sent.client_id, redirectUri: sent.redirect_uri, verifier: sent.code_verifier, ...(sent.resource !== undefined && { resource: sent.resource }) },
      (grantId) => this.grants.remove(grantId),
    );
    const { id, tokens } = await this.grants.create(permission, user.id);
    if (!done(id)) {
      await this.grants.remove(id);
      throw new OauthError('invalid_grant', 'the code was used twice');
    }
    return tokens;
  }

  /** The same answer for a token that does not exist, so it says nothing about others. */
  @Post('oauth/revoke')
  @HttpCode(200)
  async revoke(@Req() req: FastifyRequest, @Body() body: unknown): Promise<object> {
    this.limits.take(req, 'appToken');
    const { token, client_id } = RevokeBody.parse(body);
    await this.grants.revoke(token, client_id);
    return {};
  }

  private origin(req: FastifyRequest): string {
    return requestOrigin(req, this.config.publicUrl);
  }
}
