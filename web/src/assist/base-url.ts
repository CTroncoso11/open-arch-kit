import { AssistError } from '../../../src/assist/errors.ts';
import { serverTexts } from 'oak-format/engine/i18n/server.js';

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function ipv4Parts(host: string): number[] | undefined {
  const match = IPV4.exec(host);
  if (!match) return undefined;
  const parts = match.slice(1).map(Number);
  return parts.every((part) => part >= 0 && part <= 255) ? parts : undefined;
}

const isLinkLocalV4 = (parts: readonly number[]): boolean => parts[0] === 169 && parts[1] === 254;

function isPrivateV4(parts: readonly number[]): boolean {
  const [a = 0, b = 0] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

function ipv6Groups(host: string): number[] | undefined {
  let text = host.toLowerCase();
  const zone = text.indexOf('%');
  if (zone >= 0) text = text.slice(0, zone);
  if (text.includes('.')) {
    const colon = text.lastIndexOf(':');
    if (colon < 0) return undefined;
    const v4 = ipv4Parts(text.slice(colon + 1));
    if (!v4) return undefined;
    const high = (((v4[0] ?? 0) << 8) | (v4[1] ?? 0)) & 0xffff;
    const low = (((v4[2] ?? 0) << 8) | (v4[3] ?? 0)) & 0xffff;
    text = `${text.slice(0, colon + 1)}${high.toString(16)}:${low.toString(16)}`;
  }
  const parse = (part: string): number[] | undefined => {
    if (part === '') return [];
    if (!part.split(':').every((group) => /^[0-9a-f]{1,4}$/.test(group))) return undefined;
    return part.split(':').map((group) => parseInt(group, 16));
  };
  const halves = text.split('::');
  if (halves.length > 2) return undefined;
  if (halves.length === 1) {
    const groups = parse(halves[0] ?? '');
    return groups?.length === 8 ? groups : undefined;
  }
  const head = parse(halves[0] ?? '');
  const tail = parse(halves[1] ?? '');
  if (!head || !tail) return undefined;
  const missing = 8 - head.length - tail.length;
  if (missing < 1) return undefined;
  return [...head, ...Array<number>(missing).fill(0), ...tail];
}

function blockReasonV6(groups: readonly number[]): string | undefined {
  const first = groups[0] ?? 0;
  if ((first & 0xffc0) === 0xfe80) return serverTexts().assist.reservedUrl;
  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
    const high = groups[6] ?? 0;
    const low = groups[7] ?? 0;
    const v4 = [high >> 8, high & 0xff, low >> 8, low & 0xff];
    if (isLinkLocalV4(v4)) return serverTexts().assist.reservedUrl;
    return isPrivateV4(v4) ? serverTexts().assist.privateUrlBrowser : undefined;
  }
  if (groups.slice(0, 6).every((group) => group === 0)) {
    const high = groups[6] ?? 0;
    const low = groups[7] ?? 0;
    if (high === 0 && (low === 0 || low === 1)) return serverTexts().assist.privateUrlBrowser;
  }
  if ((first & 0xfe00) === 0xfc00) return serverTexts().assist.privateUrlBrowser;
  return undefined;
}

/** Base URL rules for a web page: https only, no literal link-local or private address, and no localhost name. */
export function checkBrowserBaseUrl(baseUrl: string): void {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new AssistError(400, serverTexts().assist.invalidUrl);
  }
  if (url.protocol !== 'https:') throw new AssistError(400, serverTexts().assist.httpsUrlBrowser);
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost')) throw new AssistError(400, serverTexts().assist.privateUrlBrowser);
  const v4 = ipv4Parts(host);
  if (v4) {
    if (isLinkLocalV4(v4)) throw new AssistError(400, serverTexts().assist.reservedUrl);
    if (isPrivateV4(v4)) throw new AssistError(400, serverTexts().assist.privateUrlBrowser);
    return;
  }
  // A host name that resolves to a private address cannot be checked from a browser without a DNS service; it is accepted here.
  if (!host.includes(':')) return;
  const groups = ipv6Groups(host);
  const reason = groups ? blockReasonV6(groups) : undefined;
  if (reason !== undefined) throw new AssistError(400, reason);
}
