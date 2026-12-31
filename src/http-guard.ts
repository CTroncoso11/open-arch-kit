import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isIP } from 'node:net';
import { hostname } from 'node:os';
import { serverTexts } from 'oak-format/engine/i18n/server.js';

const LOOPBACK_NAMES: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
/** Whether a host is a name of this machine. */
export const isLoopback = (host: string): boolean => LOOPBACK_NAMES.has(host.toLowerCase());
export const SAFE_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);
export const LAN_COOKIE = 'oak_lan';
export const LAN_PARAM = 'k';

export const hostnameOf = (host: string): string | undefined => {
  try {
    return new URL(`http://${host}`).hostname.toLowerCase();
  } catch {
    return undefined;
  }
};

/** Whether a host name cannot be of a web page: a name of this machine, *.localhost or an IP literal. */
export const isOwnName = (name: string): boolean => isLoopback(name) || name.endsWith('.localhost') || isIP(name.replace(/^\[|\]$/g, '')) !== 0 || name === hostname().toLowerCase();

/**
 * Whether a request may reach a local server under this Host: loopback names, *.localhost, IP literals and this
 * machine's name. A DNS-rebinding page always arrives under its own domain name, so it is refused.
 */
export function hostAllowed(host: string | undefined): boolean {
  const name = host ? hostnameOf(host) : undefined;
  return name !== undefined && isOwnName(name);
}

/** Whether a browser `Origin` may change things: absent (curl, the MCP) or the server's own host. */
export function originAllowed(origin: string | undefined, host: string | undefined): boolean {
  if (origin === undefined) return true;
  try {
    return host !== undefined && new URL(origin).host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

const isJsonType = (type: string | undefined): boolean => type !== undefined && /^application\/json\s*(;|$)/i.test(type);

/** Whether a socket's peer is this machine. */
export const isLoopbackAddress = (address: string | undefined): boolean =>
  address !== undefined && (address === '::1' || address.startsWith('127.') || address.startsWith('::ffff:127.'));

function cookie(req: IncomingMessage, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return undefined;
}

function sameSecret(given: string | undefined | null, secret: string): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface Refusal {
  status: number;
  message: string;
  headers?: Record<string, string>;
}

interface LocalGuard {
  /** The key the LAN link carries (`?k=`); undefined when the server only listens on this machine. */
  readonly lanKey: string | undefined;
  /** Why the request must not reach a route, or undefined when it may. A 302 answer sets the LAN cookie. */
  check(req: IncomingMessage, url: URL, hasRoute: boolean): Refusal | undefined;
}

/**
 * The checks every request to a local server passes before its route: Host (DNS rebinding), Origin and a JSON
 * content type on changes (cross-site requests from other pages), and, when it listens on the network, a per-run key
 * for anyone who is not on this machine (the link printed at start sets it as a cookie).
 */
export function localGuard(lan: boolean): LocalGuard {
  const lanKey = lan ? randomBytes(18).toString('base64url') : undefined;
  return {
    lanKey,
    check(req, url, hasRoute) {
      if (!hostAllowed(req.headers.host)) return { status: 421, message: serverTexts().guard.localOnly };
      if (lanKey !== undefined && !isLoopbackAddress(req.socket.remoteAddress) && !sameSecret(cookie(req, LAN_COOKIE), lanKey)) {
        if (req.method === 'GET' && sameSecret(url.searchParams.get(LAN_PARAM), lanKey)) {
          url.searchParams.delete(LAN_PARAM);
          return {
            status: 302,
            message: '',
            headers: { location: `${url.pathname}${url.search}`, 'set-cookie': `${LAN_COOKIE}=${lanKey}; HttpOnly; SameSite=Strict; Path=/` },
          };
        }
        return { status: 401, message: serverTexts().guard.needsLanKey };
      }
      if (!hasRoute || SAFE_METHODS.has(req.method ?? 'GET')) return undefined;
      if (!originAllowed(req.headers.origin, req.headers.host)) return { status: 403, message: serverTexts().guard.originNotAllowed };
      if (!isJsonType(req.headers['content-type'])) return { status: 415, message: serverTexts().guard.jsonOnly };
      return undefined;
    },
  };
}

export function sendRefusal(res: ServerResponse, refusal: Refusal): void {
  if (refusal.status === 302) {
    res.writeHead(302, { 'cache-control': 'no-store', ...refusal.headers });
    res.end();
    return;
  }
  res.writeHead(refusal.status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...refusal.headers });
  res.end(JSON.stringify({ error: refusal.message }));
}
