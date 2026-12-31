import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DOC_SOURCE, type JsonObject } from '../../src/sync/index.js';
import { MESSAGE_SYNC } from '../../src/sync/protocol.js';
import { Room, type PeerSocket, type RoomStore } from '../src/sync/room.js';
import { reachesTexts } from '../src/sync/shared-text.js';
import { yjsSync } from '../src/sync/ydoc.js';
import { FLOW } from './helpers.js';

const JSON_TEXT = `${JSON.stringify(FLOW, null, 2)}\n`;

/** A peer whose socket applies what the room sends to its own copy of the document, as y-websocket does. */
class Peer implements PeerSocket {
  readonly buffered = 0;
  readonly doc = new Y.Doc();
  updates = 0;

  constructor(readonly room: Room) {
    Y.applyUpdate(this.doc, room.state());
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === this) return;
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.writeUpdate(encoder, update);
      room.receive(this, encoding.toUint8Array(encoder));
    });
  }

  send(message: Uint8Array): void {
    const decoder = decoding.createDecoder(message);
    if (decoding.readVarUint(decoder) !== MESSAGE_SYNC || decoding.readVarUint(decoder) !== syncProtocol.messageYjsUpdate) return;
    this.updates += 1;
    Y.applyUpdate(this.doc, decoding.readVarUint8Array(decoder), this);
  }

  close(): void {}

  text(): Y.Text {
    const text = this.doc.getMap(DOC_SOURCE).get('json');
    if (!(text instanceof Y.Text)) throw new Error('sin texto compartido');
    return text;
  }

  /** Where a caret placed at `index` of the shared text is now. */
  caret(index: number): () => number | undefined {
    const at = Y.createRelativePositionFromTypeIndex(this.text(), index);
    return () => Y.createAbsolutePositionFromRelativePosition(at, this.doc)?.index;
  }
}

function setUp({ relayMs = 0, others = 0, flushEvery = 1 } = {}): { room: Room; ana: Peer; beto: Peer; authors: Array<string | null> } {
  const authors: Array<string | null> = [];
  const store: RoomStore = {
    append: async (_id, _update, userId) => authors.push(userId),
    compact: async () => true,
    since: async (_id, seq) => ({ updates: [], seq }),
    saveVersion: async () => 'v1',
    setKind: async () => undefined,
    touch: async () => undefined,
  };
  const doc = new Y.Doc();
  yjsSync.setDoc(doc, FLOW);
  const room = new Room('d1', doc, 0, 0, { store, autoVersionMs: 60_000, compactEvery: 1000, flushMs: 60_000, flushEvery, relayMs, maxDocBytes: 1024 * 1024 });
  const ana = new Peer(room);
  const beto = new Peer(room);
  room.add(ana, { userId: 'ana', userName: 'Ana', sessionToken: 's-ana', access: 'edit', trusted: false });
  room.add(beto, { userId: 'beto', userName: 'Beto', sessionToken: 's-beto', access: 'edit', trusted: false });
  for (let i = 0; i < others; i++) room.add(new Peer(room), { userId: `u${i}`, userName: `U${i}`, sessionToken: `s${i}`, access: 'edit', trusted: false });
  ana.doc.getMap(DOC_SOURCE).set('json', new Y.Text(JSON_TEXT));
  return { room, ana, beto, authors };
}

const relabelled = (label: string): JsonObject => ({ ...FLOW, nodes: [{ id: 'a', label }, ...(FLOW.nodes as JsonObject[]).slice(1)] });

/** A server change of the diagram alone, as RoomsService.mutate makes it (a restore). */
function mutate(room: Room, userId: string, next: JsonObject): void {
  room.actor = userId;
  try {
    yjsSync.setDoc(room.doc, next, 'restore');
  } finally {
    room.actor = null;
  }
}

describe('Room: shared text', () => {
  it('writes a server change of the diagram into the shared text with the fewest edits, so carets stay on their letters', async () => {
    const { room, ana, beto, authors } = setUp();
    const edgesAt = JSON_TEXT.indexOf('"edges"');
    const betoCaret = beto.caret(edgesAt);
    const anaCaret = ana.caret(JSON_TEXT.indexOf('"title"'));

    mutate(room, 'ana', relabelled('Recibir pedido'));

    const expected = JSON_TEXT.replace('"Recibir"', '"Recibir pedido"');
    expect(ana.text().toString()).toBe(expected);
    expect(beto.text().toString()).toBe(expected);
    expect(betoCaret()).toBe(expected.indexOf('"edges"'));
    expect(anaCaret()).toBe(expected.indexOf('"title"'));
    await room.flush();
    expect(authors.slice(-2)).toEqual(['ana', 'ana']);
  });

  it('keeps letters typed but not yet turned into diagram changes, and leaves a text that does not parse alone', () => {
    const { room, ana, beto } = setUp();
    beto.doc.transact(() => {
      const text = beto.text();
      const at = JSON_TEXT.indexOf('Pedido') + 'Pedido'.length;
      text.insert(at, ' 2');
    });

    mutate(room, 'ana', relabelled('Uno'));
    expect(ana.text().toString()).toBe(JSON_TEXT.replace('"Pedido"', '"Pedido 2"').replace('"Recibir"', '"Uno"'));

    beto.text().insert(0, '{');
    const broken = beto.text().toString();
    mutate(room, 'ana', relabelled('Dos'));
    expect(ana.text().toString()).toBe(broken);
  });

  it('does not write the text again when the peer changed the diagram and the text together', () => {
    const { room, ana, beto } = setUp();
    const before = beto.updates;
    ana.doc.transact(() => {
      yjsSync.applyChanges(ana.doc.getMap('doc'), FLOW, relabelled('Junto'));
      const text = ana.text();
      const at = JSON_TEXT.indexOf('Recibir');
      text.delete(at, 'Recibir'.length);
      text.insert(at, 'Junto');
    });
    expect(beto.updates - before).toBe(1);
    expect(beto.text().toString()).toBe(JSON_TEXT.replace('"Recibir"', '"Junto"'));
    expect(room.content()).toEqual(relabelled('Junto'));
  });
});

describe('Room: shared text, with many people', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  /** A change of the diagram alone by a person. */
  const relabel = (peer: Peer, at: number, label: string): void => {
    (peer.doc.getMap('doc').get('nodes') as Y.Array<Y.Map<unknown>>).get(at).set('label', label);
  };
  const crowd = () => {
    const made = setUp({ relayMs: 50, others: 10, flushEvery: 50 });
    vi.advanceTimersByTime(1000);
    return made;
  };
  const written = (...labels: string[]): string => ['Recibir', 'Procesar', 'Entregar'].reduce((text, old, i) => text.replace(`"${old}"`, `"${labels[i] ?? old}"`), JSON_TEXT);

  it('reads the diagram once for the changes of one window, and the text ends with all of them', async () => {
    const { room, ana, beto, authors } = crowd();
    relabel(ana, 0, 'One');
    expect(room.doc.getMap(DOC_SOURCE).get('json')?.toString()).toBe(written('One'));
    const read = vi.spyOn(room, 'content');
    relabel(ana, 1, 'Two');
    relabel(beto, 2, 'Three');
    relabel(ana, 0, 'Four');
    expect(read).not.toHaveBeenCalled();
    vi.advanceTimersByTime(50);
    expect(read).toHaveBeenCalledTimes(1);
    for (const peer of [ana, beto]) expect(peer.text().toString()).toBe(written('Four', 'Two', 'Three'));
    await room.flush();
    // The text of several people has no author.
    expect(authors.at(-1)).toBeNull();
  });

  it('writes what waits before the letters of who types, also when they leave the text half written', () => {
    const { room, ana, beto } = crowd();
    relabel(ana, 0, 'One');
    vi.advanceTimersByTime(10);
    relabel(ana, 1, 'Two');
    beto.text().insert(0, '{');
    vi.advanceTimersByTime(1000);
    for (const peer of [ana, beto]) expect(peer.text().toString()).toBe(`{${written('One', 'Two')}`);
    expect(room.content()).toMatchObject({ nodes: [{ label: 'One' }, { label: 'Two' }, { label: 'Entregar' }] });
  });

  it('stores the text together with the diagram', async () => {
    const { room, ana } = crowd();
    relabel(ana, 0, 'One');
    relabel(ana, 1, 'Two');
    await room.flush();
    expect(room.doc.getMap(DOC_SOURCE).get('json')?.toString()).toBe(written('One', 'Two'));
  });

  it('gives the text also to a person whose connection was full', () => {
    const { ana, beto } = crowd();
    const slow = beto as { buffered: number };
    slow.buffered = 10 * 1024 * 1024;
    relabel(ana, 0, 'One');
    relabel(ana, 1, 'Two');
    vi.advanceTimersByTime(100);
    slow.buffered = 0;
    vi.advanceTimersByTime(1000);
    expect(beto.text().toString()).toBe(written('One', 'Two'));
  });
});

it('tells which updates reach the shared texts', () => {
  const doc = new Y.Doc();
  yjsSync.setDoc(doc, FLOW);
  doc.getMap(DOC_SOURCE).set('json', new Y.Text(JSON_TEXT));
  const reaches = (change: (copy: Y.Doc) => void): boolean => {
    const copy = new Y.Doc();
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
    const updates: Uint8Array[] = [];
    copy.on('update', (update: Uint8Array) => updates.push(update));
    copy.transact(() => change(copy));
    return reachesTexts(doc, Y.mergeUpdates(updates));
  };
  const text = (copy: Y.Doc): Y.Text => copy.getMap(DOC_SOURCE).get('json') as Y.Text;
  const nodes = (copy: Y.Doc): Y.Array<Y.Map<unknown>> => copy.getMap('doc').get('nodes') as Y.Array<Y.Map<unknown>>;
  expect(reaches((copy) => text(copy).insert(0, 'a'))).toBe(true);
  expect(reaches((copy) => text(copy).insert(5, 'a'))).toBe(true);
  expect(reaches((copy) => text(copy).delete(3, 2))).toBe(true);
  expect(reaches((copy) => copy.getMap(DOC_SOURCE).set('oak', new Y.Text('x')))).toBe(true);
  expect(reaches((copy) => copy.getMap(DOC_SOURCE).delete('json'))).toBe(true);
  expect(reaches((copy) => (nodes(copy).get(0).set('label', 'x'), text(copy).insert(9, 'x')))).toBe(true);
  expect(reaches((copy) => nodes(copy).get(0).set('label', 'x'))).toBe(false);
  expect(reaches((copy) => nodes(copy).push([new Y.Map([['id', 'z']])]))).toBe(false);
  expect(reaches((copy) => nodes(copy).delete(0, 1))).toBe(false);
  expect(reaches((copy) => copy.getMap('meta').set('title', 'x'))).toBe(false);
});
