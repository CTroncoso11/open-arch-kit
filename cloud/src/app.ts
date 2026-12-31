import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import fastifyCookie from '@fastify/cookie';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { sql } from 'drizzle-orm';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { isLoopback } from '../../src/http-guard.js';
import { AppModule } from './app.module.js';
import { TicketsInterceptor } from './auth/tickets.interceptor.js';
import { TicketsService } from './auth/tickets.service.js';
import { SessionsService } from './auth/sessions.service.js';
import { DEFAULT_PORT, resolveConfig, type CloudConfig, type CloudOptions, type TrustProxy } from './config.js';
import { openDatabase, type Db } from './db/client.js';
import { AccessService } from './docs/access.service.js';
import { CleanupService } from './docs/cleanup.service.js';
import { ApiExceptionFilter, jsonBody, speakToCaller, visitorIp } from './http.js';
import { goneRoutes } from './gone-routes.js';
import { McpController } from './mcp/mcp.controller.js';
import { originGuard } from './origin.js';
import { panelStatic } from './panel-static.js';
import { RateLimitService } from './rate-limit.js';
import { RoomsService } from './sync/rooms.service.js';
import { attachSync } from './sync/sync.server.js';

export interface CloudApp {
  url: string;
  port: number;
  config: CloudConfig;
  db: Db;
  rooms: RoomsService;
  cleanup: CleanupService;
  close(): Promise<void>;
}

/** Fastify trusts nobody when it gets a hop count, so the count becomes a check of each address's distance. */
const trustedProxies = (trust: TrustProxy): Exclude<TrustProxy, number> | ((address: string, hop: number) => boolean) =>
  typeof trust === 'number' ? (_address, hop) => hop < trust : trust;

/** Longest time to receive a request: Fastify turns Node's own limit off unless it is given. */
const REQUEST_TIMEOUT_MS = 5 * 60 * 1000;

const READY_MS = 2000;

/** Whether the database answers now. */
async function answers(db: Db): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<false>((ok) => {
    timer = setTimeout(() => ok(false), READY_MS);
  });
  const asked = db.execute(sql`select 1`).then(
    () => true,
    () => false,
  );
  try {
    return await Promise.race([asked, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Starts the collaborative server: REST under /api/cloud, Yjs sync under /sync and the panel, which draws in the browser. */
export async function createCloudApp(opts: CloudOptions): Promise<CloudApp> {
  const config = resolveConfig(opts);
  const database = await openDatabase({ dataDir: opts.dataDir ?? null, ...(opts.databaseUrl ? { databaseUrl: opts.databaseUrl } : {}) });
  try {
    const adapter = new FastifyAdapter({ trustProxy: trustedProxies(config.trustProxy), requestTimeout: REQUEST_TIMEOUT_MS, routerOptions: { ignoreTrailingSlash: true } });
    const app = await NestFactory.create<NestFastifyApplication>(AppModule.create(config, database.db), adapter, { bodyParser: false, logger: opts.logger ?? ['error', 'warn'] });
    const http = adapter.getInstance();
    if (config.clientIpHeader) http.addHook('onRequest', visitorIp(config.clientIpHeader));
    http.addHook('onRequest', speakToCaller);
    http.addHook('onRequest', originGuard(config));
    http.addHook('onRequest', goneRoutes);
    http.addHook('onRequest', (_req, reply, done) => {
      reply.header('cache-control', 'no-store');
      /** Another site cannot show the editor inside its page and make the user press something there. */
      reply.header('content-security-policy', "frame-ancestors 'self'");
      reply.header('x-content-type-options', 'nosniff');
      /** The addresses hold the ids of documents and the tokens of links. */
      reply.header('referrer-policy', 'same-origin');
      done();
    });
    jsonBody(http);
    // The body is read from the socket's events, outside the language of the request.
    http.addHook('preValidation', speakToCaller);
    await http.register(fastifyCookie);
    http.get('/api/cloud/ready', async (_req, reply) => {
      const isReady = await answers(database.db);
      return reply.code(isReady ? 200 : 503).send({ ready: isReady });
    });
    await panelStatic(http, config.webDir);
    app.useGlobalFilters(new ApiExceptionFilter());
    app.useGlobalInterceptors(new TicketsInterceptor(app.get(TicketsService)));
    await app.listen(opts.port ?? DEFAULT_PORT, opts.host ?? '127.0.0.1');
    if (config.mode === 'local' && !isLoopback(opts.host ?? '127.0.0.1')) {
      new Logger('cloud').warn(`El modo local escucha en ${opts.host ?? ''}: cualquiera en la red puede entrar con un nombre y editar o borrar todos los documentos.`);
    }

    if (config.mode === 'cloud' && config.reviewers.size === 0) {
      new Logger('cloud').warn('Nadie revisa los reportes de paquetes: uno que se oculta por reportes no vuelve. Pon en OAK_REVIEWERS los ids de las cuentas que revisan.');
    }

    const server = app.getHttpServer() as Server;
    const rooms = app.get(RoomsService);
    const sync = attachSync(server, { config, sessions: app.get(SessionsService), access: app.get(AccessService), rooms, limits: app.get(RateLimitService) });
    const { port } = server.address() as AddressInfo;
    const host = opts.host && opts.host !== '0.0.0.0' && opts.host !== '::' ? opts.host : '127.0.0.1';
    const url = `http://${host}:${port}`;
    if (config.mcp) app.get(McpController).reachableAt(url);
    let closing: Promise<void> | undefined;
    return {
      url,
      port,
      config,
      db: database.db,
      rooms,
      cleanup: app.get(CleanupService),
      close: () =>
        (closing ??= (async () => {
          sync.close();
          await rooms.closeAll();
          await app.close();
          await database.close();
        })()),
    };
  } catch (err) {
    await database.close();
    throw err;
  }
}
