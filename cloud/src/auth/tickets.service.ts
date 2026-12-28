import { Injectable } from '@nestjs/common';
import type { TokenOwner } from './tokens.service.js';
import { newToken } from '../ids.js';

interface Ticket {
  owner: TokenOwner;
  out: AbortController;
  /** What came in with it and has not ended. */
  inside: Set<Promise<unknown>>;
}

/**
 * Lets the process that answers an app into the account of the person, from inside and only while it answers. The token
 * of the app never goes past the door: whoever got a ticket has nothing once the request ends or the app is out.
 */
@Injectable()
export class TicketsService {
  private readonly open = new Map<string, Ticket>();

  /** `out` fires when the app is put out while `work` runs. */
  async lend<T>(owner: TokenOwner, work: (ticket: string, out: AbortSignal) => Promise<T>): Promise<T> {
    const ticket = newToken();
    const out = new AbortController();
    this.open.set(ticket, { owner, out, inside: new Set() });
    try {
      return await work(ticket, out.signal);
    } finally {
      this.open.delete(ticket);
    }
  }

  find(ticket: string | undefined): TokenOwner | undefined {
    return ticket === undefined ? undefined : this.open.get(ticket)?.owner;
  }

  /** Runs what a request does; when it came with a ticket, `close` waits for it. */
  async during<T>(ticket: string | undefined, work: () => Promise<T>): Promise<T> {
    const inside = ticket === undefined ? undefined : this.open.get(ticket)?.inside;
    const working = work();
    if (!inside) return working;
    inside.add(working);
    try {
      return await working;
    } finally {
      inside.delete(working);
    }
  }

  /** Takes back at once the tickets of the owners that `match` picks. When it ends, nothing that came in with them still writes. */
  async close(match: (owner: TokenOwner) => boolean): Promise<void> {
    const taken = [...this.open].filter(([, { owner }]) => match(owner));
    for (const [ticket, { out }] of taken) {
      this.open.delete(ticket);
      out.abort();
    }
    await Promise.allSettled(taken.flatMap(([, { inside }]) => [...inside]));
  }
}
