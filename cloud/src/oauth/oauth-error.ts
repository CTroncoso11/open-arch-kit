import { Catch, HttpException, Logger, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';

type OauthCode =
  | 'access_denied'
  | 'invalid_client'
  | 'invalid_client_metadata'
  | 'invalid_grant'
  | 'invalid_redirect_uri'
  | 'invalid_request'
  | 'invalid_target'
  | 'server_error'
  | 'temporarily_unavailable'
  | 'unsupported_grant_type'
  | 'unsupported_response_type';

/** A refusal in the words of OAuth: the app reads the code; the text is for whoever builds the app. */
export class OauthError extends Error {
  constructor(
    readonly code: OauthCode,
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

@Catch()
export class OauthErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('oauth');

  catch(err: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<FastifyReply>();
    const { code, message, status } = this.refusal(err);
    if (status === 429) res.header('retry-after', '60');
    res.status(status).send({ error: code, error_description: message });
  }

  private refusal(err: unknown): Pick<OauthError, 'code' | 'message' | 'status'> {
    if (err instanceof OauthError) return err;
    if (err instanceof z.ZodError) return { code: 'invalid_request', message: err.issues.map(({ path }) => path.join('.')).filter(Boolean).join(', ') || 'body', status: 400 };
    if (err instanceof HttpException) {
      const status = err.getStatus();
      return { code: status === 429 ? 'temporarily_unavailable' : 'invalid_request', message: err.message, status };
    }
    this.logger.error(err instanceof Error ? err.name : 'error');
    return { code: 'server_error', message: 'server error', status: 500 };
  }
}
