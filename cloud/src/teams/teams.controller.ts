import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Put, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { CONFIG, type CloudConfig } from '../config.js';
import { requestOrigin } from '../http.js';
import { RateLimitService } from '../rate-limit.js';
import { SessionsService, type Session } from '../auth/sessions.service.js';
import { AccessService } from '../docs/access.service.js';
import { InviteBody, MemberBody, MoveDocBody, TeamBody } from '../docs/schemas.js';
import { TeamsService, type CreatedInvite, type InviteSummary, type MemberSummary, type TeamSummary } from './teams.service.js';

@Controller('api/cloud')
export class TeamsController {
  constructor(
    @Inject(CONFIG) private readonly config: CloudConfig,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(TeamsService) private readonly teams: TeamsService,
    @Inject(RateLimitService) private readonly limits: RateLimitService,
  ) {}

  @Get('teams')
  async list(@Req() req: FastifyRequest): Promise<TeamSummary[]> {
    return this.teams.list((await this.sessions.require(req)).user.id);
  }

  @Post('teams')
  async create(@Req() req: FastifyRequest, @Body() body: unknown): Promise<TeamSummary> {
    const { name } = TeamBody.parse(body);
    return this.teams.create(await this.sessions.require(req), name);
  }

  @Get('teams/:id')
  async get(@Req() req: FastifyRequest, @Param('id') id: string): Promise<TeamSummary> {
    const session = await this.sessions.require(req);
    await this.access.needTeam(session, id);
    return this.teams.summary(id, session.user.id);
  }

  @Patch('teams/:id')
  async rename(@Req() req: FastifyRequest, @Param('id') id: string, @Body() body: unknown): Promise<TeamSummary> {
    const { name } = TeamBody.parse(body);
    const session = await this.admin(req, id);
    return this.teams.rename(id, name, session.user.id);
  }

  @Delete('teams/:id')
  @HttpCode(204)
  async remove(@Req() req: FastifyRequest, @Param('id') id: string): Promise<void> {
    await this.admin(req, id);
    await this.teams.remove(id);
  }

  @Get('teams/:id/members')
  async members(@Req() req: FastifyRequest, @Param('id') id: string): Promise<MemberSummary[]> {
    await this.access.needTeam(await this.sessions.require(req), id);
    return this.teams.members(id);
  }

  @Patch('teams/:id/members/:userId')
  async setRole(@Req() req: FastifyRequest, @Param('id') id: string, @Param('userId') userId: string, @Body() body: unknown): Promise<MemberSummary> {
    const { role } = MemberBody.parse(body);
    await this.admin(req, id);
    return this.teams.setRole(id, userId, role);
  }

  @Delete('teams/:id/members/:userId')
  @HttpCode(204)
  async removeMember(@Req() req: FastifyRequest, @Param('id') id: string, @Param('userId') userId: string): Promise<void> {
    const session = await this.sessions.require(req);
    await this.access.needTeam(session, id, userId === session.user.id ? 'member' : 'admin');
    await this.teams.removeMember(id, userId);
  }

  @Post('teams/:id/leave')
  @HttpCode(204)
  async leave(@Req() req: FastifyRequest, @Param('id') id: string): Promise<void> {
    const session = await this.sessions.require(req);
    await this.access.needTeam(session, id);
    await this.teams.removeMember(id, session.user.id);
  }

  @Get('teams/:id/invites')
  async invites(@Req() req: FastifyRequest, @Param('id') id: string): Promise<InviteSummary[]> {
    await this.admin(req, id);
    return this.teams.invites(id);
  }

  @Post('teams/:id/invites')
  async createInvite(@Req() req: FastifyRequest, @Param('id') id: string, @Body() body: unknown): Promise<CreatedInvite> {
    const { role, expiresInDays } = InviteBody.parse(body ?? {});
    const session = await this.admin(req, id);
    return this.teams.createInvite(id, role, expiresInDays, session.user.id, requestOrigin(req, this.config.publicUrl));
  }

  @Delete('teams/:id/invites/:inviteId')
  @HttpCode(204)
  async revokeInvite(@Req() req: FastifyRequest, @Param('id') id: string, @Param('inviteId') inviteId: string): Promise<void> {
    await this.admin(req, id);
    await this.teams.revokeInvite(id, inviteId);
  }

  @Post('invites/:token/join')
  @HttpCode(200)
  async join(@Req() req: FastifyRequest, @Param('token') token: string): Promise<TeamSummary> {
    this.limits.take(req, 'openLink');
    return this.teams.join(token, await this.sessions.require(req));
  }

  /** Moves the document between spaces; an admin who takes it out of the team may lose it, so nothing comes back. */
  @Put('docs/:id/team')
  @HttpCode(204)
  async move(@Req() req: FastifyRequest, @Param('id') id: string, @Body() body: unknown): Promise<void> {
    const { teamId } = MoveDocBody.parse(body);
    await this.teams.moveDoc(await this.access.need(req, id, 'view'), teamId);
  }

  private async admin(req: FastifyRequest, teamId: string): Promise<Session> {
    const session = await this.sessions.require(req);
    await this.access.needTeam(session, teamId, 'admin');
    return session;
  }
}
