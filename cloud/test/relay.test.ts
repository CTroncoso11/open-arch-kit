import { Awareness, applyAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MESSAGE_AWARENESS, MESSAGE_SYNC } from '../../src/sync/protocol.js';
import { MAX_BUFFERED_BYTES, Relay, type RelaySocket } from '../src/sync/relay.js';

const WINDOW_MS = 50;

/** A connected person: applies what arrives to a copy of the document and of the presence. */
class Person implements RelaySocket {
  buffered = 0;
  readonly types: number[] = [];
  readonly doc = new Y.Doc();
  readonly awareness = new Awareness(this.doc);

  send(message: Uint8Array): void {
    const decoder = decoding.createDecoder(message);
    const type = decoding.readVarUint(decoder);
    this.types.push(type);
    if (type === MESSAGE_SYNC) syncProtocol.readSyncMessage(decoder, encoding.createEncoder(), this.doc, null);
    else applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(decoder), null);
  }

  get text(): Record<string, unknown> {
    return this.doc.getMap('doc').toJSON();
  }

  seen(id: number): unknown {
    return this.awareness.getStates().get(id);
  }
}

const made: Array<{ destroy(): void }> = [];

function setUp(people: number): { relay: Relay; doc: Y.Doc; awareness: Awareness; persons: Person[]; edit: (key: string, value: unknown, origin?: unknown) => void } {
  const doc = new Y.Doc();
  const awareness = new Awareness(doc);
  awareness.setLocalState(null);
  const persons = Array.from({ length: people }, () => new Person());
  const relay = new Relay(new Map(persons.map((p) => [p, undefined])), doc, awareness, () => WINDOW_MS);
  doc.on('update', (update: Uint8Array, origin: unknown) => relay.update(update, origin));
  made.push(awareness, ...persons.map((p) => p.awareness), { destroy: () => relay.stop() });
  return { relay, doc, awareness, persons, edit: (key, value, origin) => doc.transact(() => void doc.getMap('doc').set(key, value), origin) };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
});
afterEach(() => {
  for (const m of made.splice(0)) m.destroy();
  vi.useRealTimers();
});

describe('Relay', () => {
  it('sends a change at once and joins the ones that follow within the window', () => {
    const { persons, edit } = setUp(3);
    edit('a', 1);
    expect(persons.map((p) => p.types.length)).toEqual([1, 1, 1]);
    for (let i = 0; i < 100; i++) edit(`k${i}`, i);
    expect(persons.map((p) => p.types.length)).toEqual([1, 1, 1]);
    vi.advanceTimersByTime(WINDOW_MS);
    expect(persons.map((p) => p.types.length)).toEqual([2, 2, 2]);
    expect(Object.keys(persons[0]?.text ?? {})).toHaveLength(101);
  });

  it('keeps a lone sender out of its own message', () => {
    const { persons, edit } = setUp(2);
    const [ana, beto] = persons;
    edit('a', 1, ana);
    edit('b', 2, ana);
    vi.advanceTimersByTime(WINDOW_MS);
    expect(ana?.types).toEqual([]);
    expect(beto?.text).toEqual({ a: 1, b: 2 });
  });

  it('sends the last presence of each person, and one message when many leave together', () => {
    const { relay, awareness, persons } = setUp(2);
    const ids = Array.from({ length: 500 }, (_, i) => i + 1);
    for (const id of ids) {
      awareness.states.set(id, { x: id });
      awareness.meta.set(id, { clock: 1, lastUpdated: 0 });
    }
    relay.presence(ids);
    expect(persons[0]?.seen(500)).toEqual({ x: 500 });
    awareness.on('update', ({ removed }: { removed: number[] }) => relay.presence(removed));
    for (const id of ids) removeAwarenessStates(awareness, [id], null);
    vi.advanceTimersByTime(WINDOW_MS);
    expect(persons[0]?.types).toEqual([MESSAGE_AWARENESS, MESSAGE_AWARENESS]);
    expect(persons[0]?.seen(1)).toBeUndefined();
    expect(persons[0]?.seen(500)).toBeUndefined();
  });

  it('sends nothing to a slow connection until it drains, then all it missed', () => {
    const { relay, doc, awareness, persons, edit } = setUp(2);
    const [slow, fast] = persons;
    edit('before', 1);
    edit('gone', 1);
    vi.advanceTimersByTime(WINDOW_MS);
    if (slow) slow.buffered = MAX_BUFFERED_BYTES + 1;
    for (let i = 0; i < 20; i++) {
      edit(`k${i}`, i);
      vi.advanceTimersByTime(WINDOW_MS);
    }
    doc.getMap('doc').delete('gone');
    awareness.states.set(7, { x: 1 });
    awareness.meta.set(7, { clock: 1, lastUpdated: 0 });
    relay.presence([7]);
    vi.advanceTimersByTime(WINDOW_MS);
    expect(slow?.text).toEqual({ before: 1, gone: 1 });
    expect(fast?.text).toEqual(doc.getMap('doc').toJSON());

    if (slow) slow.buffered = 0;
    vi.advanceTimersByTime(WINDOW_MS);
    expect(slow?.text).toEqual(doc.getMap('doc').toJSON());
    expect(slow?.seen(7)).toEqual({ x: 1 });
    const caughtUp = slow?.types.length;
    vi.advanceTimersByTime(WINDOW_MS * 10);
    expect(slow?.types.length).toBe(caughtUp);
  });
});
