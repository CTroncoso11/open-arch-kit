import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, Param, Patch, Post, Put, Query, Req, Res } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { JsonObject } from '../../../src/sync/index.js';
import type { ConnectorLink, SavedVersion } from '../../../src/cloud-api.js';
import { cloudTexts } from '../../../src/i18n/cloud.js';
import { CONFIG, type CloudConfig } from '../config.js';
import type { Role } from '../db/schema.js';
import { requestOrigin } from '../http.js';
import { SessionsService } from '../auth/sessions.service.js';
import { RateLimitService } from '../rate-limit.js';
import { AccessService } from './access.service.js';
import { DocsService, type DocSummary } from './docs.service.js';
import { LinksService, matchesEtag, type LinkSummary } from './links.service.js';
import { ConnectorLinkBody, CreateDocBody, DocsQuery, ExportQuery, LinkBody, RenameDocBody, VersionBody, VersionsQuery } from './schemas.js';
import { VersionsService, type VersionSummary } from './versions.service.js';

@Controller('api/cloud')
export class DocsController {
  constructor(
    @Inject(CONFIG) private readonly config: CloudConfig,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(DocsService) private readonly docs: DocsService,
    @Inject(VersionsService) private readonly versions: VersionsService,
    @Inject(LinksService) private readonly links: LinksService,
    @Inject(RateLimitService) private readonly limits: RateLimitService,
  ) {}

  @Get('docs')
  async list(@Req() req: FastifyRequest, @Query() query: unknown): Promise<DocSummary[]> {
    const { team } = DocsQuery.parse(query);
    return this.docs.list(await this.sessions.require(req), team);
  }

  @Post('docs')
  async create(@Req() req: FastifyRequest, @Body() body: unknown): Promise<{ id: string }> {
    const session = await this.sessions.require(req);
    this.limits.take(req, 'createDoc');
    return { id: await this.docs.create(session, CreateDocBody.parse(body)) };
  }

  @Get('docs/:id')
  async get(@Req() req: FastifyRequest, @Param('id') id: string): Promise<DocSummary> {
    const { doc, role } = await this.access.need(req, id, 'view');
    return this.docs.describe(doc, role);
  }

  @Patch('docs/:id')
  async rename(@Req() req: FastifyRequest, @Param('id') id: string, @Body() body: unknown): Promise<DocSummary> {
    const { title } = RenameDocBody.parse(body);
    return this.docs.rename(await this.access.need(req, id, 'edit'), title);
  }

  @Delete('docs/:id')
  @HttpCode(204)
  async remove(@Req() req: FastifyRequest, @Param('id') id: string): Promise<void> {
    await this.access.needManager(req, id);
    await this.docs.remove(id);
  }

  @Post('docs/:id/claim')
  @HttpCode(200)
  async claim(@Req() req: FastifyRequest, @Param('id') id: string): Promise<DocSummary> {
    return this.docs.claim(await this.access.need(req, id, 'edit'));
  }

  @Get('docs/:id/export')
  async export(@Req() req: FastifyRequest, @Res() res: FastifyReply, @Param('id') id: string, @Query() query: unknown): Promise<void> {
    const { format } = ExportQuery.parse(query);
    const { doc } = await this.access.need(req, id, 'view');
    const file = await this.docs.export(doc, format);
    res.headers({ 'content-type': `${file.type}; charset=utf-8`, 'content-disposition': `attachment; filename="${file.name}"`, 'cache-control': 'no-store' });
    res.send(file.body);
  }

  @Get('docs/:id/versions')
  async listVersions(@Req() req: FastifyRequest, @Param('id') id: string, @Query() query: unknown): Promise<VersionSummary[]> {
    const page = VersionsQuery.parse(query);
    return this.versions.list(await this.access.need(req, id, 'view'), page);
  }

  @Post('docs/:id/versions')
  async createVersion(@Req() req: FastifyRequest, @Param('id') id: string, @Body() body: unknown): Promise<SavedVersion> {
    const { name, replace } = VersionBody.parse(body);
    return this.versions.create(await this.access.need(req, id, 'edit'), name, replace);
  }

  @Get('docs/:id/versions/:vid')
  async version(@Req() req: FastifyRequest, @Param('id') id: string, @Param('vid') vid: string): Promise<{ content: JsonObject }> {
    await this.access.need(req, id, 'view');
    return { content: await this.versions.content(id, vid) };
  }

  @Delete('docs/:id/versions/:vid')
  @HttpCode(204)
  async removeVersion(@Req() req: FastifyRequest, @Param('id') id: string, @Param('vid') vid: string): Promise<void> {
    await this.versions.remove(await this.access.need(req, id, 'edit'), vid);
  }

  @Post('docs/:id/links')
  async createLink(@Req() req: FastifyRequest, @Param('id') id: string, @Body() body: unknown): Promise<{ token: string; url: string }> {
    const { role, expiresInDays } = LinkBody.parse(body);
    const { session } = await this.access.needManager(req, id);
    return this.links.create(id, role, expiresInDays, session.user.id, requestOrigin(req, this.config.publicUrl));
  }

  @Get('docs/:id/links')
  async listLinks(@Req() req: FastifyRequest, @Param('id') id: string): Promise<LinkSummary[]> {
    await this.access.needManager(req, id);
    return this.links.list(id, requestOrigin(req, this.config.publicUrl));
  }

  @Delete('docs/:id/links/:token')
  @HttpCode(204)
  async removeLink(@Req() req: FastifyRequest, @Param('id') id: string, @Param('token') token: string): Promise<void> {
    await this.access.needManager(req, id);
    await this.links.remove(id, token);
  }

  @Put('docs/:id/connector-link')
  @HttpCode(200)
  async connectorLink(@Req() req: FastifyRequest, @Param('id') id: string, @Body() body: unknown): Promise<ConnectorLink> {
    const { site } = ConnectorLinkBody.parse(body);
    const { session } = await this.access.needManager(req, id);
    if (session.user.kind === 'guest') throw new ForbiddenException(cloudTexts().docs.connectorNeedsAccount);
    return this.links.connector(id, site, session.user.id, requestOrigin(req, this.config.publicUrl));
  }

  @Get('links/:token/content')
  async linkContent(@Req() req: FastifyRequest, @Res() res: FastifyReply, @Param('token') token: string): Promise<void> {
    /** Before anything can fail: a page in a sandboxed frame reads the status of an error only with CORS. */
    res.headers({ 'access-control-allow-origin': '*', 'x-robots-tag': 'noindex' });
    this.limits.take(req, 'viewLink');
    const { doc, etag } = await this.links.viewSource(token);
    const known = matchesEtag(req.headers['if-none-match'], etag);
    const content = known ? undefined : await this.docs.linkContent(doc);
    res.status(known ? 304 : 200).headers({ 'cache-control': 'private, no-cache', etag }).send(content);
  }

  @Post('links/:token/open')
  @HttpCode(200)
  async openLink(@Req() req: FastifyRequest, @Res({ passthrough: true }) res: FastifyReply, @Param('token') token: string): Promise<{ docId: string; role: Role }> {
    this.limits.take(req, 'openLink');
    return this.links.open(token, () => this.sessions.ensure(req, res));
  }
}
