import { ArgumentsHost, Catch, HttpException, HttpStatus, Logger, NotFoundException, type ExceptionFilter } from '@nestjs/common';
import type { FastifyInstance, FastifyReply, FastifyRequest, onRequestHookHandler, preValidationHookHandler } from 'fastify';
import type { IncomingMessage } from 'node:http';
import { isIP } from 'node:net';
import { z } from 'zod';
import { en, es } from 'zod/locales';
import { inLang } from 'oak-format/engine/i18n/lang.js';
import { requestLang, speakIn } from '../../src/i18n/request-lang.js';
import { cloudTexts } from '../../src/i18n/cloud.js';
import { failureReason, failureTrace, isDatabaseAway } from './db/failure.js';
import { HttpError } from 'oak-format/engine/failure.js';

const zodTexts = inLang(es().localeError, en().localeError);
z.config({ localeError: (issue) => zodTexts()(issue) });

/** What the session and the access checks read of a request: a Fastify request or a WebSocket upgrade. */
export type RequestHead = Pick<IncomingMessage, 'headers' | 'url'>;

/** Answers in the language of the editor that asks. */
export const speakToCaller = ((req, _reply, done) => speakIn(requestLang(req.raw), done)) satisfies onRequestHookHandler & preValidationHookHandler;

const MAX_JSON_MB = 5;

/** The reason of a failure for a log, without the data of the query that failed. */
export const errorMessage = failureReason;

/** For what comes from apps and not from the editor. */
const MAX_APP_MB = 1;
const isFromApp = (req: FastifyRequest): boolean => /^\/(?:mcp|oauth\/)/.test(req.routeOptions.url ?? '');
const maxMb = (req: FastifyRequest): number => (isFromApp(req) ? MAX_APP_MB : MAX_JSON_MB);

function clientError(status: number, mb: number): string {
  const texts = cloudTexts().http;
  if (status === 400) return texts.badJson;
  if (status === 413) return texts.bodyOverMb(mb);
  return status === 415 ? texts.bodyNotJson : texts.badRequest;
}

const hasBody = (req: IncomingMessage): boolean => req.headers['transfer-encoding'] !== undefined || Number(req.headers['content-length'] ?? 0) > 0;

/** The bytes of a request body; past `limit` they are dropped and it rejects with a 413. */
function readRaw(req: IncomingMessage, limit: number, tooBig: string): Promise<Buffer> {
  return new Promise((ok, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size <= limit) chunks.push(chunk);
    });
    req.on('error', reject);
    req.on('end', () => (size > limit ? reject(new HttpError(413, tooBig)) : ok(Buffer.concat(chunks))));
  });
}

async function readText({ raw: req }: FastifyRequest, mb: number): Promise<string> {
  const raw = await readRaw(req, mb * 1024 * 1024, '').catch((err: unknown) => {
    throw refusalOf(req, err instanceof HttpError ? err.status : 400, mb);
  });
  return raw.toString('utf8');
}

const refusalOf = (req: IncomingMessage, status: number, mb = MAX_JSON_MB): HttpException => speakIn(requestLang(req), () => new HttpException(clientError(status, mb), status));

async function readJson(req: FastifyRequest): Promise<unknown> {
  const text = await readText(req, maxMb(req));
  if (text.length === 0) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    throw refusalOf(req.raw, 400);
  }
}

/** The fields of a form; one that comes twice is a list, which no schema of ours takes. */
async function readForm(req: FastifyRequest): Promise<Record<string, string | string[]>> {
  const fields = new Map<string, string[]>();
  for (const [name, value] of new URLSearchParams(await readText(req, MAX_APP_MB))) {
    const values = fields.get(name);
    if (values) values.push(value);
    else fields.set(name, [value]);
  }
  return Object.fromEntries([...fields].map(([name, [value = '', ...more]]) => [name, more.length === 0 ? value : [value, ...more]]));
}

/** JSON bodies up to MAX_JSON_MB; a body too big, not JSON or of another type is a 4xx in the caller's language, not a logged 500. */
export function jsonBody(app: FastifyInstance): void {
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('application/json', (req: FastifyRequest) => readJson(req));
  app.addContentTypeParser('application/x-www-form-urlencoded', async (req: FastifyRequest) => (isFromApp(req) ? readForm(req) : refuseOther(req)));
  app.addContentTypeParser('*', async (req: FastifyRequest) => refuseOther(req));
}

function refuseOther(req: FastifyRequest): void {
  if (hasBody(req.raw) && isApi(req)) throw refusalOf(req.raw, 415);
}

const API = '/api/cloud/';

/** Whether the request goes to the REST API, by its route: Fastify decodes the path (`/api/clou%64/`) before it picks one. */
export const isApi = (req: FastifyRequest): boolean => (req.routeOptions.url ?? '').startsWith(API) || pathOf(req).startsWith(API);

export const pathOf = (req: Pick<FastifyRequest, 'url'>): string => req.url.split('?', 1)[0] ?? '/';

/** The query of a request, read without `new URL`, which throws on targets such as `//[`. */
export const queryOf = (url = '/'): URLSearchParams => new URLSearchParams(url.includes('?') ? url.slice(url.indexOf('?')) : '');

/** Nest's answer for a route that does not exist: "Cannot GET /x". */
const NO_ROUTE = /^Cannot [A-Z]+ \S/;

const formatZod = (err: z.ZodError): string =>
  err.issues.map((i) => (i.path.length > 0 ? `${i.path.join('.')}: ${i.message}` : i.message)).join('; ');

/** An error whose answer also has data for the client, beside the reason. */
export class HttpErrorWith extends HttpException {
  constructor(
    status: HttpStatus,
    message: string,
    readonly more: object,
  ) {
    super(message, status);
  }
}

/** A database that restarts is back in seconds. */
const RETRY_AFTER_SECONDS = 5;

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('cloud');

  catch(err: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<FastifyReply>();
    if (res.sent || res.raw.headersSent) {
      res.raw.end();
      return;
    }
    if (err instanceof z.ZodError) {
      res.status(HttpStatus.BAD_REQUEST).send({ error: formatZod(err) });
      return;
    }
    if (err instanceof HttpException) {
      const body = err.getResponse();
      const message = typeof body === 'string' ? body : err.message;
      const unknownRoute = err instanceof NotFoundException && NO_ROUTE.test(message);
      const more = err instanceof HttpErrorWith ? err.more : undefined;
      res.status(err.getStatus()).send({ error: unknownRoute ? cloudTexts().http.noRoute : message, ...more });
      return;
    }
    if (isDatabaseAway(err)) {
      this.logger.warn(`La base no respondió: ${failureReason(err)}`);
      res.status(HttpStatus.SERVICE_UNAVAILABLE).header('retry-after', RETRY_AFTER_SECONDS).send({ error: cloudTexts().http.databaseAway });
      return;
    }
    this.logger.error(failureTrace(err));
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).send({ error: cloudTexts().http.internal });
  }
}

export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/** The token of an `Authorization: Bearer <token>` header. */
export function bearerToken(header: string | undefined): string | undefined {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header ?? '');
  return match?.[1];
}

/**
 * Behind a CDN the proxy next to the app only sees the CDN's address: the visitor's comes in a header of the CDN.
 * It takes the place of X-Forwarded-For, so `req.ip` and the per-IP limits are the visitor's when `trustProxy` is on.
 */
export const visitorIp =
  (header: string): onRequestHookHandler =>
  (req, _reply, done) => {
    const ip = req.headers[header];
    if (typeof ip === 'string' && isIP(ip) !== 0) req.headers['x-forwarded-for'] = ip;
    done();
  };

export function requestOrigin(req: FastifyRequest, publicUrl: string | undefined): string {
  return publicUrl ?? `${req.protocol}://${req.headers.host ?? 'localhost'}`;
}
