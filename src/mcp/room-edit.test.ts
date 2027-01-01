import * as awarenessProtocol from 'y-protocols/awareness';
import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import type { DocConnection } from '../cloud-client.js';
import { speakUsually } from '../i18n/request-lang.js';
import { align, isObject } from '../model/index.js';
import type { Box } from 'oak-format/engine/render/boxes.js';
import { jsonSync, type JsonObject } from '../sync/json-yjs.js';
import type { BoxesProvider } from './boxes.js';
import { editRoom } from './room-edit.js';

speakUsually('en');

const sync = jsonSync(Y);
const FLOW: JsonObject = {
  type: 'flow',
  nodes: [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
    { id: 'c', label: 'C' },
  ],
  edges: [{ from: 'a', to: 'b' }],
};
const BOXES: Record<string, Box> = {
  a: { x: 100, y: 0, w: 80, h: 40 },
  b: { x: 20, y: 100, w: 80, h: 40 },
  c: { x: 60, y: 200, w: 80, h: 40 },
};

/** Boxes that follow the pinned positions of the document, as a render would. */
const placed: BoxesProvider = async (file) => {
  const positions = isObject(file.positions) ? file.positions : {};
  return Object.fromEntries(Object.entries(BOXES).map(([id, box]) => [id, { ...box, ...(isObject(positions[id]) ? { x: Number(positions[id].x), y: Number(positions[id].y) } : {}) }]));
};

function connection(): DocConnection {
  const doc = sync.docFromJson(FLOW);
  return { doc, awareness: new awarenessProtocol.Awareness(doc), synced: Promise.resolve(), flush: async () => undefined, close: () => undefined };
}

describe('editRoom with commands', () => {
  it('writes what the core command computes from the given boxes and shows the agent there', async () => {
    const conn = connection();
    const seen: unknown[] = [];
    conn.awareness.on('change', () => seen.push(conn.awareness.getLocalState()?.gesture));
    const out = await editRoom(conn, 'doc', [{ op: 'command', name: 'align', args: { ids: ['a', 'b', 'c'], mode: 'left' } }], undefined, { boxes: placed, gestureMs: 0 });
    expect(out).toMatchObject({ id: 'doc', changed: true, type: 'flow', done: [{ command: 'align', ids: ['a', 'b', 'c'] }], issues: expect.any(Array) });
    expect(sync.readDoc(conn.doc).positions).toEqual(align(FLOW, ['a', 'b', 'c'], 'left', BOXES).positions);
    expect(conn.awareness.getLocalState()).toMatchObject({ selection: ['a', 'b', 'c'], page: null, cursor: { x: 64, y: 20 }, gesture: null });
    expect(seen.some((g) => typeof g === 'object' && g !== null && 'end' in g)).toBe(true);
    conn.awareness.destroy();
  });

  it('says only that nothing changed when the edit leaves the document as it was', async () => {
    const conn = connection();
    expect(await editRoom(conn, 'doc', [{ op: 'set', id: 'a', fields: { label: 'A' } }], undefined, { boxes: placed })).toEqual({ id: 'doc', changed: false });
    conn.awareness.destroy();
  });

  it('refuses a command without changing the room', async () => {
    const conn = connection();
    await expect(editRoom(conn, 'doc', [{ op: 'command', name: 'align', args: { ids: ['a'], mode: 'left' } }], undefined, { boxes: placed })).rejects.toThrow(/at least 2 nodes/);
    expect(sync.readDoc(conn.doc)).toEqual(FLOW);
    conn.awareness.destroy();
  });
});
