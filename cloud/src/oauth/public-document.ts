import type { IncomingMessage } from 'node:http';
import { request, type RequestOptions } from 'node:https';
import { isIP } from 'node:net';
import { isPrivate, resolveHost, type ResolveHost } from '../../../src/private-address.js';

export interface PublicDocument {
  text: string;
  /** How long it may be kept, when it says so. */
  maxAgeMs: number | undefined;
}
export type ReadDocument = (url: string) => Promise<PublicDocument>;

export interface DocumentDeps {
  resolve?: ResolveHost;
  /** Opens the connection; tests put a server of their own in its place. */
  open?: (options: RequestOptions, onAnswer: (res: IncomingMessage) => void) => ReturnType<typeof request>;
  timeoutMs?: number;
  maxBytes?: number;
}

const TIMEOUT_MS = 5000;
const MAX_BYTES = 32 * 1024;

function maxAgeOf(header: string | undefined): number | undefined {
  if (header === undefined) return undefined;
  if (/\bno-(?:store|cache)\b/i.test(header)) return 0;
  const seconds = /\bmax-age=(\d+)/i.exec(header)?.[1];
  return seconds === undefined ? undefined : Number(seconds) * 1000;
}

/**
 * Reads a small JSON document from an address that a stranger chose. It connects to the address that was checked, not
 * to the name again (which could answer another one), only by HTTPS on its port, and follows no redirect.
 */
export async function readPublicDocument(address: string, deps: DocumentDeps = {}): Promise<PublicDocument> {
  const { resolve = resolveHost, open = request, timeoutMs = TIMEOUT_MS, maxBytes = MAX_BYTES } = deps;
  const url = new URL(address);
  const host = url.hostname;
  if (url.protocol !== 'https:' || url.port || url.username || url.password || isIP(host.replace(/^\[|\]$/g, '')) !== 0 || !host.includes('.')) throw new Error('La dirección no es pública.');
  const signal = AbortSignal.timeout(timeoutMs);
  const late = new Promise<never>((_ok, reject) => signal.addEventListener('abort', () => reject(new Error('La dirección tardó demasiado.')), { once: true }));
  late.catch(() => undefined);
  const addresses = await Promise.race([resolve(host), late]);
  const [ip] = addresses;
  if (ip === undefined || addresses.some(isPrivate)) throw new Error('La dirección no es pública.');
  const answer = new Promise<PublicDocument>((ok, reject) => {
    const req = open(
      { host: ip, servername: host, port: 443, path: `${url.pathname}${url.search}`, method: 'GET', headers: { host, accept: 'application/json', 'user-agent': 'oak' }, agent: false, signal },
      (res) => {
        const type = res.headers['content-type'] ?? '';
        if (res.statusCode !== 200 || !/^application\/(?:[\w.-]+\+)?json\b/i.test(type)) {
          res.destroy();
          reject(new Error('La dirección no dio un documento JSON.'));
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size <= maxBytes) return void chunks.push(chunk);
          res.destroy();
          reject(new Error('El documento es demasiado grande.'));
        });
        res.on('error', reject);
        res.on('end', () => ok({ text: Buffer.concat(chunks).toString('utf8'), maxAgeMs: maxAgeOf(res.headers['cache-control']) }));
      },
    );
    req.on('error', reject);
    req.end();
  });
  return Promise.race([answer, late]);
}
