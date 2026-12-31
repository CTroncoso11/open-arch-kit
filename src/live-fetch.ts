import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { Readable } from 'node:stream';
import type { FetchLike } from './assist/providers.js';
import { connectionTo } from './private-address.js';

/** Errors of an address that does not answer, when the next one of the same name may. */
const NO_WAY = new Set(['ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH', 'EADDRNOTAVAIL', 'ETIMEDOUT']);

/** An answer without a body: `Response` takes none for these. */
const EMPTY = new Set([204, 205, 304]);

/**
 * `fetch` that connects only to `addresses`, the ones that were checked: `fetch` alone would ask for the name again,
 * and whoever owns the name could answer another address the second time. It follows no redirect.
 */
export function fetchAt(addresses: readonly string[]): FetchLike {
  return async (input, init = {}) => {
    const url = new URL(input);
    const headers = Object.fromEntries(new Headers(init.headers));
    const send = (address: string): Promise<IncomingMessage> =>
      new Promise((ok, reject) => {
        const open = url.protocol === 'https:' ? httpsRequest : httpRequest;
        const req = open({ ...connectionTo(url, address), method: init.method ?? 'GET', headers: { ...headers, host: url.host }, agent: false, ...(init.signal ? { signal: init.signal } : {}) }, ok);
        req.on('error', reject);
        req.end(init.body);
      });
    let failure: unknown;
    for (const address of addresses) {
      try {
        const res = await send(address);
        const status = res.statusCode ?? 502;
        const answered = new Headers();
        for (const [name, value] of Object.entries(res.headers)) for (const each of [value ?? []].flat()) answered.append(name, each);
        if (EMPTY.has(status)) {
          res.resume();
          return new Response(null, { status, headers: answered });
        }
        return new Response(Readable.toWeb(res) as ReadableStream<Uint8Array>, { status, headers: answered });
      } catch (err) {
        failure = err;
        if (!(err instanceof Error && 'code' in err && NO_WAY.has(String(err.code)))) break;
      }
    }
    throw failure;
  };
}
