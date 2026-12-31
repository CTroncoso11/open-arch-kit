import type { CookieSerializeOptions } from '@fastify/cookie';
import type { FastifyReply } from 'fastify';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { FetchFn } from './config.js';

/* What the login with Google and the connections with other places share: both send the person away and wait for the browser to come back. */

const ANSWER_MS = 10_000;
const AWAY_SECONDS = 10 * 60;

/** `fetchFn`, for a provider that may never answer. */
export const withTimeLimit =
  (fetchFn: FetchFn): FetchFn =>
  (url, init) =>
    fetchFn(url, { ...init, signal: AbortSignal.timeout(ANSWER_MS) });

/** The PKCE S256 challenge of a code verifier. */
export const codeChallenge = (verifier: string): string => createHash('sha256').update(verifier).digest('base64url');

export function sameSecret(expected: string, got: string | undefined): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(got ?? '');
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Leaves in the browser what proves, on the way back, that it is the one that went. */
export function rememberTrip(res: FastifyReply, options: CookieSerializeOptions, cookies: Readonly<Record<string, string>>): void {
  for (const [name, value] of Object.entries(cookies)) res.setCookie(name, value, { ...options, maxAge: AWAY_SECONDS });
}

export function forgetTrip(res: FastifyReply, options: CookieSerializeOptions, names: readonly string[]): void {
  for (const name of names) res.clearCookie(name, options);
}
