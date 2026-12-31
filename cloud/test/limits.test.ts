import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CloudApp } from '../src/app.js';
import { DrizzleQueryError } from 'drizzle-orm/errors';
import { failureTrace, isDatabaseAway } from '../src/db/failure.js';
import { RateLimiter } from '../src/rate-limit.js';
import { CLOSE } from '../../src/sync/protocol.js';
import { closeCode, createDoc, FLOW, guest, joinRoom, startApp } from './helpers.js';

let app: CloudApp | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('RateLimiter', () => {
  it('counts each key for its window', () => {
    let now = 0;
    const limiter = new RateLimiter(2, 1000, () => now);
    expect([limiter.take('a'), limiter.take('a'), limiter.take('a'), limiter.take('b')]).toEqual([true, true, false, true]);
    now = 1000;
    expect(limiter.take('a')).toBe(true);
  });

  it('takes as long with very many keys as with a few', () => {
    const limiter = new RateLimiter(2, 60_000, () => 0);
    for (let i = 0; i < 90_000; i++) limiter.take(`k${i}`);
    const start = performance.now();
    for (let i = 0; i < 5000; i++) limiter.take('k1');
    // One look at every key each time took 2 s.
    expect(performance.now() - start).toBeLessThan(200);
  });

  it('holds only so many keys', () => {
    const limiter = new RateLimiter(1, 60_000, () => 0);
    for (let i = 0; i < 100_001; i++) limiter.take(`k${i}`);
    expect(limiter.take('k100000')).toBe(false);
    expect(limiter.take('k0')).toBe(true);
  });
});

describe('one person', () => {
  it('has so many places in a document, and leaves the rest for others', async () => {
    app = await startApp({ mode: 'cloud', limits: { peersPerPerson: 2 } });
    const ana = await guest(app.url, 'Ana');
    const beto = await guest(app.url, 'Beto');
    const { id } = await createDoc(ana);
    const link = await ana.json<{ token: string }>('POST', `/api/cloud/docs/${id}/links`, { role: 'edit' }, 201);
    await beto.json('POST', `/api/cloud/links/${link.token}/open`);
    const sockets = [];
    for (let i = 0; i < 2; i++) sockets.push(await joinRoom(app.url, id, { cookie: ana.cookie }));
    const third = await joinRoom(app.url, id, { cookie: ana.cookie });
    if (typeof third === 'string') throw new Error(third);
    expect(await closeCode(third)).toBe(CLOSE.full);
    const other = await joinRoom(app.url, id, { cookie: beto.cookie });
    if (typeof other === 'string') throw new Error(other);
    await new Promise((ok) => setTimeout(ok, 100));
    expect(other.readyState).toBe(other.OPEN);
    for (const socket of [...sockets, other]) if (typeof socket !== 'string') socket.terminate();
  });

  it('joins so many times in a minute', async () => {
    app = await startApp({ mode: 'cloud', limits: { joinsPerMinute: 2 } });
    const ana = await guest(app.url, 'Ana');
    const { id } = await createDoc(ana);
    const answers = [];
    for (let i = 0; i < 3; i++) {
      const socket = await joinRoom(app.url, id, { cookie: ana.cookie });
      answers.push(typeof socket === 'string' ? socket : 'in');
      if (typeof socket !== 'string') socket.terminate();
    }
    expect(answers).toEqual(['in', 'in', '429']);
  });

  it('who is a guest has so many documents, also when it asks for many at once', async () => {
    app = await startApp({ mode: 'cloud', limits: { guestDocs: 3 } });
    const ana = await guest(app.url, 'Ana');
    const answers = await Promise.all(Array.from({ length: 12 }, () => ana.status('POST', '/api/cloud/docs', { title: 'T', format: 'json', content: FLOW })));
    expect(answers.filter((status) => status === 201)).toHaveLength(3);
  });
});

it('says whether it can work, for who looks after the server', async () => {
  app = await startApp({ mode: 'cloud' });
  const ready = async (): Promise<unknown> => {
    const res = await fetch(`${app?.url ?? ''}/api/cloud/ready`);
    return [res.status, await res.json()];
  };
  expect(await ready()).toEqual([200, { ready: true }]);
  const execute = vi.spyOn(app.db, 'execute').mockRejectedValue(new Error('Connection terminated unexpectedly'));
  expect(await ready()).toEqual([503, { ready: false }]);
  execute.mockRestore();
});

it('the log of a failed query has its cause and not its values', () => {
  const cause = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' });
  const err = new DrizzleQueryError('select * from sessions where token = $1', ['the-key-of-a-session'], cause);
  expect(isDatabaseAway(err)).toBe(true);
  expect(failureTrace(err)).toContain('connect ECONNREFUSED');
  expect(failureTrace(err)).not.toContain('the-key-of-a-session');
});
