import type { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { from, lastValueFrom, type Observable } from 'rxjs';
import { bearerToken } from '../http.js';
import type { TicketsService } from './tickets.service.js';

/** Counts what comes in with a ticket, from before its session is read until it ends. */
export class TicketsInterceptor implements NestInterceptor {
  constructor(private readonly tickets: TicketsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const ticket = bearerToken(context.switchToHttp().getRequest<FastifyRequest>().headers.authorization);
    if (!this.tickets.find(ticket)) return next.handle();
    return from(this.tickets.during(ticket, () => lastValueFrom(next.handle(), { defaultValue: undefined })));
  }
}
