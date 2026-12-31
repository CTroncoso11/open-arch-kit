import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ConnectRequestSchema, type ConnectClaim, type ConnectRequest, type ConnectStarted } from '../../../src/connect/contract.js';
import { RateLimitService } from '../rate-limit.js';
import { ConnectService } from './connect.service.js';
import { SessionsService } from './sessions.service.js';
import { TokensService } from './tokens.service.js';

const ClaimBody = z.object({ device: z.string().min(1).max(200) });

@Controller('api/cloud/connect')
export class ConnectController {
  constructor(
    @Inject(ConnectService) private readonly connect: ConnectService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(RateLimitService) private readonly limits: RateLimitService,
    @Inject(TokensService) private readonly tokens: TokensService,
  ) {}

  @Post()
  start(@Req() req: FastifyRequest, @Body() body: unknown): ConnectStarted {
    this.limits.take(req, 'connect');
    return this.connect.start(ConnectRequestSchema.parse(body), req.ip);
  }

  @Post('claim')
  @HttpCode(200)
  claim(@Req() req: FastifyRequest, @Body() body: unknown): Promise<ConnectClaim> {
    this.limits.take(req, 'connectClaim');
    return this.connect.claim(ClaimBody.parse(body).device);
  }

  @Get(':code')
  async find(@Req() req: FastifyRequest, @Param('code') code: string): Promise<ConnectRequest> {
    await this.sessions.requireBrowser(req);
    this.limits.take(req, 'connect');
    return this.connect.find(code);
  }

  @Post(':code/approve')
  @HttpCode(204)
  async approve(@Req() req: FastifyRequest, @Param('code') code: string): Promise<void> {
    const { user } = await this.sessions.requireBrowser(req);
    this.limits.take(req, 'connect');
    // Said here, where the person reads why: the terminal only knows that it got nothing.
    await this.tokens.needRoom(user.id, this.connect.find(code).agents.length);
    this.connect.approve(code, user.id);
  }

  @Delete(':code')
  @HttpCode(204)
  async cancel(@Req() req: FastifyRequest, @Param('code') code: string): Promise<void> {
    await this.sessions.requireBrowser(req);
    this.limits.take(req, 'connect');
    this.connect.cancel(code);
  }
}
