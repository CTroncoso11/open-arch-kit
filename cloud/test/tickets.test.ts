import { describe, expect, it } from 'vitest';
import type { TokenOwner } from '../src/auth/tokens.service.js';
import { TicketsService } from '../src/auth/tickets.service.js';

const owner = (id: string): TokenOwner => ({ id, user: { id: `user-${id}`, kind: 'guest', name: id, email: null, avatar: null, googleId: null, createdAt: new Date() } });

describe('a ticket of an app', () => {
  it('opens the account only while its request lasts', async () => {
    const tickets = new TicketsService();
    let seen = '';
    await tickets.lend(owner('a'), async (ticket) => {
      seen = ticket;
      expect(tickets.find(ticket)?.id).toBe('a');
    });
    expect(tickets.find(seen)).toBeUndefined();
  });

  it('is worth nothing once its app is out, and who removed it waits for what was already inside', async () => {
    const tickets = new TicketsService();
    const order: string[] = [];
    let finish = (): void => undefined;
    const request = tickets.lend(owner('a'), async (ticket, out) => {
      const inside = tickets.during(ticket, async () => {
        await new Promise<void>((done) => (finish = done));
        order.push('written');
      });
      const other = tickets.lend(owner('b'), async (mine, stays) => {
        const closing = tickets.close(({ id }) => id === 'a').then(() => order.push('removed'));
        expect([tickets.find(ticket), out.aborted]).toEqual([undefined, true]);
        expect([tickets.find(mine)?.id, stays.aborted]).toEqual(['b', false]);
        finish();
        await closing;
      });
      await Promise.all([inside, other]);
    });
    await request;
    expect(order).toEqual(['written', 'removed']);
  });
});
