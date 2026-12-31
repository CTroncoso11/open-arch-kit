import { isLoopback } from '../../../src/http-guard.js';

const parsed = (uri: string): URL | undefined => (URL.canParse(uri) ? new URL(uri) : undefined);

/** Whether an address belongs to a program on the computer of the person. */
export const isLocalRedirect = (uri: string): boolean => isLoopback(parsed(uri)?.hostname ?? '');

/** Whether an app may have `uri` to come back to: HTTPS, or HTTP in the computer of the person. */
export function isRedirect(uri: string): boolean {
  const url = parsed(uri);
  if (!url || uri.includes('#') || url.username || url.password) return false;
  return url.protocol === 'https:' || (url.protocol === 'http:' && isLocalRedirect(uri));
}

const withoutPort = (uri: string): string => uri.replace(/^(http:\/\/(?:\[[^\]/?]*\]|[^:/?]+)):\d{1,5}(?=[/?]|$)/, '$1');

/** Whether `uri` is one of the addresses of the app: the same text, except the port of a program on the computer. */
export function isOwnRedirect(uri: string, own: readonly string[]): boolean {
  if (!isRedirect(uri)) return false;
  return own.includes(uri) || (isLocalRedirect(uri) && own.some((known) => isLocalRedirect(known) && withoutPort(known) === withoutPort(uri)));
}
