import { askedWaitMs } from '../../effects.js';
import type { FetchLike } from './config.js';
import { eventsOf, type ServiceEvent } from './events.js';
import { failureIn, RefusedRequest } from './failures.js';
import { listen } from './listen.js';

export interface ServicePost {
  fetch: FetchLike;
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
  signal: AbortSignal | undefined;
}

/** A model can think for minutes, but its service sends something meanwhile. */
const SILENCE_MS = 180_000;

/** Sends a request to the service of a model and gives each event of its answer to `take`, which says true at the last one it needs. */
export const askService = ({ fetch, url, headers, body, signal }: ServicePost, take: (event: ServiceEvent) => boolean): Promise<void> =>
  listen({
    open: (gone) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: gone }),
    refused: async (res) => new RefusedRequest(res.status, await res.text().catch(() => ''), askedWaitMs(res.headers.get('retry-after'))),
    read: eventsOf,
    take: (event) => {
      const failure = failureIn(event);
      if (failure !== undefined) throw failure;
      return take(event);
    },
    silenceMs: SILENCE_MS,
    signal,
  });
