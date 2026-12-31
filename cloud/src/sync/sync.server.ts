import { Logger } from '@nestjs/common';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import { SessionsService, type Session } from '../auth/sessions.service.js';
import type { CloudConfig } from '../config.js';
import type { LinkRole, Role } from '../db/schema.js';
import { AccessService, peerAccess } from '../docs/access.service.js';
import { isDatabaseAway } from '../db/failure.js';
import { bearerToken, errorMessage, pathOf, queryOf } from '../http.js';
import { requestLang } from '../../../src/i18n/request-lang.js';
import { CLOSE } from '../../../src/sync/protocol.js';
import { bytesOf } from '../../../src/sync/socket-bytes.js';
import { refusal } from '../origin.js';
import { RateLimitService, TokenBucket } from '../rate-limit.js';
import type { PeerSocket } from './room.js';
import { ACCESS_REVOKED, DOC_DELETED, JoinRefused, RoomsService } from './rooms.service.js';

const SYNC_PATH = /^\/sync\/([^/]+)\/?$/;
const PING_MS = 30_000;

export interface SyncDeps {
  config: CloudConfig;
  sessions: SessionsService;
  access: AccessService;
  rooms: RoomsService;
  limits: RateLimitService;
}


/** Reason phrases stay ASCII: they travel in the HTTP status line. */
const REASONS = { 401: 'No autorizado', 403: 'Sin permiso', 404: 'No encontrado', 421: 'Host no permitido', 429: 'Demasiadas conexiones', 500: 'Error interno', 503: 'Vuelve en unos segundos' } as const;

function refuse(socket: Duplex, status: keyof typeof REASONS): void {
  if (!socket.writable) return void socket.destroy();
  socket.end(`HTTP/1.1 ${status} ${REASONS[status]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

function peerOf(ws: WebSocket): PeerSocket {
  return {
    get buffered() {
      return ws.bufferedAmount;
    },
    send: (message) => {
      if (ws.readyState === ws.OPEN) ws.send(message, (err) => err && ws.terminate());
    },
    close: (code, reason) => ws.close(code, reason),
  };
}

/** Closes the socket once it sends more messages or bytes per second than the limits allow. */
function throttle(ws: WebSocket, config: CloudConfig): (data: RawData) => boolean {
  const { messagesPerSecond, bytesPerSecond, maxMessageBytes } = config.limits;
  const messages = new TokenBucket(messagesPerSecond, messagesPerSecond * 2);
  const bytes = new TokenBucket(bytesPerSecond, maxMessageBytes);
  return (data) => {
    if (messages.take() && bytes.take(bytesOf(data).length)) return true;
    ws.close(CLOSE.policy, 'Demasiados mensajes');
    return false;
  };
}

/** Serves `/sync/<docId>` with the y-websocket protocol on the app's HTTP server; the caller comes in the cookie, a Bearer header or `?token=`. */
export function attachSync(server: Server, deps: SyncDeps): { close: () => void } {
  const logger = new Logger('sync');
  const { config } = deps;
  const wss = new WebSocketServer({ noServer: true, maxPayload: config.limits.maxMessageBytes });
  const alive = new WeakSet<WebSocket>();

  /** The caller and its role on the document, or the HTTP status that refuses it. */
  const authorize = async (req: IncomingMessage, docId: string): Promise<{ session: Session; role: Role } | { status: 401 | 403 | 404 }> => {
    const session = await deps.sessions.find(req, { queryToken: true });
    if (!session) return { status: 401 };
    const doc = await deps.access.document(docId);
    if (!doc) return { status: 404 };
    const role = await deps.access.roleOf(session, doc);
    return role ? { session, role } : { status: 403 };
  };

  const recheck = async (req: IncomingMessage, docId: string): Promise<LinkRole | JoinRefused> => {
    const now = await authorize(req, docId);
    if ('role' in now) return peerAccess(now.role);
    return now.status === 404 ? new JoinRefused(CLOSE.gone, DOC_DELETED) : new JoinRefused(CLOSE.policy, ACCESS_REVOKED);
  };

  const accept = async (req: IncomingMessage, socket: Duplex, head: Buffer, docId: string): Promise<void> => {
    const since = deps.rooms.epoch;
    const viaToken = bearerToken(req.headers.authorization) !== undefined || queryOf(req.url).has('token');
    const refused = refusal(req, config, !viaToken);
    if (refused) return refuse(socket, refused.status);
    const caller = await authorize(req, docId);
    if (!('role' in caller)) return refuse(socket, caller.status === 401 ? 401 : 403);
    const { session, role } = caller;
    if (!deps.limits.allows(session.user.id, 'join')) return refuse(socket, 429);
    if (socket.destroyed) return;
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.on('error', (err) => logger.warn(`Se cerró un socket de ${docId}: ${err.message}`));
      alive.add(ws);
      ws.on('pong', () => alive.add(ws));
      const allowed = throttle(ws, config);
      const peer = peerOf(ws);
      const inbox: RawData[] = [];
      let receive: ((message: Uint8Array) => void) | undefined;
      ws.on('message', (data: RawData) => {
        if (!allowed(data)) return;
        if (receive) receive(bytesOf(data));
        else inbox.push(data);
      });
      const info = { userId: session.user.id, userName: session.user.name, sessionToken: session.token, access: peerAccess(role), trusted: config.mode === 'local' || session.via === 'token', lang: requestLang(req) };
      deps.rooms.join(docId, peer, info, { since, recheck: () => recheck(req, docId) }).then(
        (link) => {
          receive = link.receive;
          for (const data of inbox.splice(0)) link.receive(bytesOf(data));
          ws.on('close', link.leave);
          if (ws.readyState !== ws.OPEN) link.leave();
        },
        (err: unknown) => {
          if (err instanceof JoinRefused) return ws.close(err.code, err.reason);
          logger.error(`No se pudo abrir el documento ${docId}: ${errorMessage(err)}`);
          ws.close(isDatabaseAway(err) ? CLOSE.restart : CLOSE.failed);
        },
      );
    });
  };

  const onUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer): void => {
    socket.on('error', () => socket.destroy());
    const match = SYNC_PATH.exec(pathOf({ url: req.url ?? '/' }));
    if (!match?.[1]) return refuse(socket, 404);
    let docId: string;
    try {
      docId = decodeURIComponent(match[1]);
    } catch {
      return refuse(socket, 404);
    }
    accept(req, socket, head, docId).catch((err: unknown) => {
      logger.error(`No se pudo entrar a un documento: ${errorMessage(err)}`);
      refuse(socket, isDatabaseAway(err) ? 503 : 500);
    });
  };
  server.on('upgrade', onUpgrade);

  const ping = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.has(ws)) {
        ws.terminate();
        continue;
      }
      alive.delete(ws);
      ws.ping();
    }
  }, PING_MS);
  ping.unref();

  return {
    close: () => {
      clearInterval(ping);
      server.off('upgrade', onUpgrade);
      for (const ws of wss.clients) ws.terminate();
      wss.close();
    },
  };
}
