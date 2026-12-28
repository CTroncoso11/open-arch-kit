import { Controller, Get, Inject, Req, Res } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { SessionsService } from '../auth/sessions.service.js';
import { EventsService } from './events.service.js';

@Controller('api/cloud')
export class EventsController {
  constructor(
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(EventsService) private readonly events: EventsService,
  ) {}

  /** The caller's server-sent events (see EventsService). */
  @Get('events')
  async stream(@Req() req: FastifyRequest, @Res() res: FastifyReply): Promise<void> {
    const session = await this.sessions.require(req);
    res.hijack();
    this.events.open(session, res.raw);
  }
}
