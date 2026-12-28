import type { onRequestHookHandler } from 'fastify';
import type { IncomingMessage } from 'node:http';
import { isIP } from 'node:net';
import { hostname } from 'node:os';
import { isLoopback, type CloudConfig } from './config.js';
import { bearerToken, isApi } from './http.js';
import { cloudTexts } from '../../src/i18n/cloud.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
/** A GET that a cross-site page could hold open with the session cookie: checked like a change. */
const EVENTS_PATH = '/api/cloud/events';

const hostnameOf = (host: string): string | undefined => {
  try {
    return new URL(`http://${host}`).hostname.toLowerCase();
  } catch {
    return undefined;
  }
};

const publicHost = (publicUrl: string | undefined): string | undefined => (publicUrl ? new URL(publicUrl).hostname.toLowerCase() : undefined);

/**
 * Whether a request may reach the server under this Host. In local mode only loopback names, IP literals, this
 * machine's name and PUBLIC_URL's host pass: a DNS-rebinding page always arrives under its own domain name.
 */
export function hostAllowed(host: string | undefined, config: Pick<CloudConfig, 'mode' | 'publicUrl'>): boolean {
  if (config.mode !== 'local') return true;
  const name = host ? hostnameOf(host) : undefined;
  if (!name) return false;
  if (isLoopback(name) || name.endsWith('.localhost') || isIP(name.replace(/^\[|\]$/g, '')) !== 0) return true;
  return name === hostname().toLowerCase() || name === publicHost(config.publicUrl);
}

/** Whether a browser `Origin` may act with the session cookie: absent, PUBLIC_URL's origin, or the server's own host. */
export function originAllowed(origin: string | undefined, host: string | undefined, publicUrl: string | undefined): boolean {
  if (origin === undefined) return true;
  let from: URL;
  try {
    from = new URL(origin);
  } catch {
    return false;
  }
  if (publicUrl && from.origin === new URL(publicUrl).origin) return true;
  return host !== undefined && from.host.toLowerCase() === host.toLowerCase();
}

/** Why a request (or WebSocket upgrade) is refused before it reaches a route: 421 for the Host, 403 for the Origin. */
export function refusal(req: IncomingMessage, config: Pick<CloudConfig, 'mode' | 'publicUrl'>, usesCookie: boolean): { status: 421 | 403; message: string } | undefined {
  if (!hostAllowed(req.headers.host, config)) return { status: 421, message: cloudTexts().http.localOnly };
  if (usesCookie && !originAllowed(req.headers.origin, req.headers.host, config.publicUrl)) return { status: 403, message: cloudTexts().http.originRefused };
  return undefined;
}

/** Host check on every request; Origin check on cookie-authenticated changes under /api/cloud and on the event stream. */
export function originGuard(config: Pick<CloudConfig, 'mode' | 'publicUrl'>): onRequestHookHandler {
  return (req, reply, done) => {
    const changes = (isApi(req) && !SAFE_METHODS.has(req.method)) || req.routeOptions.url === EVENTS_PATH;
    const refused = refusal(req.raw, config, changes && bearerToken(req.headers.authorization) === undefined);
    if (!refused) return done();
    reply.status(refused.status).send({ error: refused.message });
  };
}
