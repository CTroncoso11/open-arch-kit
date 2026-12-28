import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { TokenBody } from '../docs/schemas.js';
import { GrantsService } from '../oauth/grants.service.js';
import { SessionsService } from './sessions.service.js';
import { TokensService, type CreatedToken, type TokenSummary } from './tokens.service.js';

@Controller('api/cloud/tokens')
export class TokensController {
  constructor(
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(TokensService) private readonly tokens: TokensService,
    @Inject(GrantsService) private readonly grants: GrantsService,
  ) {}

  @Post()
  async create(@Req() req: FastifyRequest, @Body() body: unknown): Promise<CreatedToken> {
    const { name } = TokenBody.parse(body);
    return this.tokens.create((await this.sessions.requireBrowser(req)).user.id, name);
  }

  @Get()
  async list(@Req() req: FastifyRequest): Promise<TokenSummary[]> {
    return this.tokens.list((await this.sessions.require(req)).user.id);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Req() req: FastifyRequest, @Param('id') id: string): Promise<void> {
    await this.tokens.remove((await this.sessions.requireBrowser(req)).user.id, id);
    await this.grants.close(id);
  }
}
