import { Controller, Delete, Get, HttpCode, Inject, Param, Post, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { APP_REQUESTS, type AppAnswer, type AppRequest } from '../../../src/connect/contract.js';
import { SessionsService } from '../auth/sessions.service.js';
import { RateLimitService } from '../rate-limit.js';
import { PermissionsService } from './permissions.service.js';

/** What the editor asks the person when an app wants to come in. */
@Controller(`api/cloud${APP_REQUESTS}`)
export class AppRequestsController {
  constructor(
    @Inject(PermissionsService) private readonly permissions: PermissionsService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(RateLimitService) private readonly limits: RateLimitService,
  ) {}

  @Get(':id')
  async find(@Req() req: FastifyRequest, @Param('id') id: string): Promise<AppRequest> {
    await this.sessions.requireBrowser(req);
    this.limits.take(req, 'connect');
    return this.permissions.find(id);
  }

  @Post(':id/approve')
  @HttpCode(200)
  async approve(@Req() req: FastifyRequest, @Param('id') id: string): Promise<AppAnswer> {
    const { user } = await this.sessions.requireBrowser(req);
    this.limits.take(req, 'connect');
    return this.permissions.approve(id, user);
  }

  @Delete(':id')
  async refuse(@Req() req: FastifyRequest, @Param('id') id: string): Promise<AppAnswer> {
    await this.sessions.requireBrowser(req);
    this.limits.take(req, 'connect');
    return this.permissions.refuse(id);
  }
}
