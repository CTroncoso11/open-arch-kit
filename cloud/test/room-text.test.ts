import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { DOC_SOURCE, type JsonObject } from '../../src/sync/index.js';
import { MESSAGE_SYNC } from '../../src/sync/protocol.js';
import { Room, type PeerSocket, type RoomStore } from '../src/sync/room.js';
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

function setUp(): { room: Room; ana: Peer; beto: Peer; authors: Array<string | null> } {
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
  const room = new Room('d1', doc, 0, 0, { store, autoVersionMs: 60_000, compactEvery: 1000, flushMs: 60_000, flushEvery: 1, relayMs: 0, maxDocBytes: 1024 * 1024 });
  const ana = new Peer(room);
  const beto = new Peer(room);
  room.add(ana, { userId: 'ana', userName: 'Ana', sessionToken: 's-ana', access: 'edit', trusted: false });
  room.add(beto, { userId: 'beto', userName: 'Beto', sessionToken: 's-beto', access: 'edit', trusted: false });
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
