import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSamples, type CursorSample } from '../../src/cursors.js';
import { CursorRelay } from '../src/sync/cursor-relay.js';
import type { RelaySocket } from '../src/sync/relay.js';

class Person implements RelaySocket {
  buffered = 0;
  page: string | null | undefined = null;
  readonly got: CursorSample[][] = [];
  constructor(readonly client: number) {}

  send(message: Uint8Array): void {
    this.got.push(readSamples(message.subarray(1)));
  }

  /** The last x this person got of each pointer. */
  get sees(): Record<number, number> {
    return Object.fromEntries(this.got.flat().map((s) => [s.client, s.x]));
  }
}

const VIEW = { x: 0, y: 0, w: 100, h: 100 };
let relay: CursorRelay;
let people: Person[];

function room(n: number): Person[] {
  people = Array.from({ length: n }, (_, i) => new Person(i + 1));
  const peers = new Map(people.map((p) => [p, undefined]));
  const of = (client: number): Person | undefined => people.find((p) => p.client === client);
  relay = new CursorRelay({ peers, ownerOf: of, pageOf: (client) => of(client)?.page ?? null, pageSeenBy: (socket) => people.find((p) => p === socket)?.page });
  for (const p of people) relay.join(p);
  return people;
}
const move = (p: Person, x: number, over: Partial<CursorSample> = {}): void => relay.point(p, { client: p.client, state: 'move', t: Math.round(performance.now()), x, y: 50, ...over });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
});
afterEach(() => {
  relay.stop();
  vi.useRealTimers();
});

describe('CursorRelay', () => {
  it('with few people every move leaves at once, to all but its author', () => {
    const [a, b, c] = room(3) as [Person, Person, Person];
    move(a, 1);
    move(a, 2);
    expect([a.got.length, b.got.length, c.got.length]).toEqual([0, 2, 2]);
    expect(b.sees).toEqual({ 1: 2 });
  });

  it('with many it gathers the moves, and sends only the last place of each', () => {
    const all = room(20);
    const [a, b, c] = all as [Person, Person, Person];
    move(a, 1);
    for (let x = 2; x < 9; x++) move(a, x);
    move(b, 5);
    expect(c.got).toHaveLength(1);
    vi.advanceTimersByTime(60);
    expect(c.got).toHaveLength(2);
    expect(c.got[1]?.map((s) => [s.client, s.x])).toEqual([[1, 8], [2, 5]]);
    vi.advanceTimersByTime(1000);
    expect(c.got).toHaveLength(2);
  });

  it('ignores a pointer that is not the sender\'s', () => {
    const [a, b, c] = room(3) as [Person, Person, Person];
    move(a, 1, { client: b.client });
    expect(c.got).toEqual([]);
  });

  it('near the view at full pace, around it slowly, far away not at all', () => {
    const [a, b] = room(2) as [Person, Person];
    relay.look(b, VIEW);
    move(a, 110);
    expect(b.sees).toEqual({ 1: 110 });
    const [c, d] = room(2) as [Person, Person];
    relay.look(d, VIEW);
    move(c, 180);
    expect(d.got).toHaveLength(0);
    vi.advanceTimersByTime(250);
    expect(d.sees).toEqual({ 1: 180 });
    move(c, 900);
    vi.advanceTimersByTime(250);
    expect(d.sees).toEqual({ 1: 900 });
    move(c, 950);
    vi.advanceTimersByTime(1000);
    expect(d.sees).toEqual({ 1: 900 });
  });

  it('a pointer that jumps out of sight is seen leaving, and one that was out of sight appears when the view gets there', () => {
    const [a, b] = room(2) as [Person, Person];
    relay.look(b, VIEW);
    move(a, 50);
    move(a, 5000);
    expect(b.sees).toEqual({ 1: 5000 });
    move(a, 6000);
    expect(b.sees).toEqual({ 1: 5000 });
    relay.look(b, { ...VIEW, x: 5950 });
    expect(b.sees).toEqual({ 1: 6000 });
  });

  it('shows only the pointers of the same page, also after turning it', () => {
    const [a, b] = room(2) as [Person, Person];
    a.page = 'p1';
    b.page = 'p2';
    move(a, 5);
    expect(b.got).toEqual([]);
    b.page = 'p1';
    relay.turnedPage(b.client);
    expect(b.sees).toEqual({ 1: 5 });
  });

  it('a pointer does not go along to the page its author turns to: it is gone until it moves there', () => {
    const [a, b, c] = room(3) as [Person, Person, Person];
    for (const p of [a, b]) p.page = 'p1';
    c.page = 'p2';
    move(a, 5);
    a.page = 'p2';
    relay.turnedPage(a.client);
    expect(b.got.at(-1)).toMatchObject([{ client: 1, state: 'gone' }]);
    expect(c.got).toEqual([]);
    move(a, 7);
    expect(c.sees).toEqual({ 1: 7 });
  });

  it('sends nothing to who has not said its page yet', () => {
    const [a, b] = room(2) as [Person, Person];
    b.page = undefined;
    move(a, 5);
    expect(b.got).toEqual([]);
    b.page = null;
    relay.turnedPage(b.client);
    expect(b.sees).toEqual({ 1: 5 });
  });

  it('says where everybody is to who comes later, and not who left', () => {
    const [a, b, c] = room(3) as [Person, Person, Person];
    move(a, 5);
    move(b, 6);
    relay.forget([b.client]);
    relay.leave(c);
    relay.join(c);
    expect(c.got.at(-1)?.map((s) => s.client)).toEqual([1]);
  });

  it('says that a pointer left the drawing, only to who saw it', () => {
    const [a, b] = room(2) as [Person, Person];
    move(a, 5);
    move(a, 5, { state: 'gone' });
    expect(b.got.at(-1)).toMatchObject([{ client: 1, state: 'gone' }]);
    const late = new Person(9);
    people.push(late);
    relay.join(late);
    expect(late.got).toEqual([]);
  });

  it('a slow connection gets nothing until it drains, and then only the last place', () => {
    const [a, b] = room(2) as [Person, Person];
    b.buffered = 1024 * 1024;
    for (let x = 0; x < 50; x++) move(a, x);
    vi.advanceTimersByTime(1000);
    expect(b.got).toEqual([]);
    b.buffered = 0;
    vi.advanceTimersByTime(250);
    expect(b.got).toHaveLength(1);
    expect(b.sees).toEqual({ 1: 49 });
  });

  it('sleeps when nothing moves', () => {
    const [a] = room(20) as [Person];
    move(a, 1);
    vi.advanceTimersByTime(1000);
    expect(vi.getTimerCount()).toBe(0);
  });
});
