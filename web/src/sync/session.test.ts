// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyAwarenessUpdate, Awareness, encodeAwarenessUpdate } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { AGENT_CLIENT_ID } from '../api/identity';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { useComments } from '../store/comments';
import { COLLAB_PUSH_MS, PUSH_BUDGET_MS, TYPING_PUSH_MS, useDoc } from '../store/doc';
import { usePresence } from '../store/presence';
import { useUi } from '../store/ui';
import { unsentDocs } from '../store/unsent-docs';
import { useWorkspace } from '../store/workspace';
import { json, notFound, setupDom, stubFetch } from '../test/setup-dom';
import { CONVERT_BUDGET_MS, MAX_SHOW_MS, SHOW_MS, UNDO_CAPTURE_MS } from './binding';
import { useMode } from './mode';
import { reportPresence } from './presence-port';
import { usePreview } from '../store/preview';
import { DOC_META } from 'oak-sync';
import type { CloudDoc, DocRole } from '../api/cloud';
import { LOST_FIELD_KEYS_MS, LOST_FIELD_NOTICE } from './focus-guard';
import { ACCESS_CHECK_MS, AHEAD_MS, closeCloudDoc, configureSync, connectAhead, openCloudDoc, readLocalCopy, REFUSAL_RETRY_MS, SMALLER_MS, type CloudDocRef, type OpenOptions, type ProviderEvents } from './session';
import { useSync } from './status';
import { CLOSE } from '../../../src/sync/protocol.ts';
import { collabTexts } from '../../../src/i18n/collab.ts';
import { readCursorMessage, type CursorSample, type CursorState } from '../../../src/cursors.ts';
import { cursorTrack } from '../store/cursors';
import { reportCursor, reportView } from './cursor-port';
import { reportTextCursor, useTextCursors } from './text-cursors';
import { sourceOf } from './text-source';
import { cloudUser, forgetCloudUser } from './user';
import { sync } from './yjs';

setupDom();

const REMOTE = 'remote';
const USER = { id: 'u1', name: 'Ana Pérez', kind: 'local' };

interface FakeProvider {
  url: string;
  room: string;
  on: ProviderEvents;
  awareness: Awareness;
  destroyed: boolean;
  connected: boolean;
  sent: Uint8Array[];
}

let providers: FakeProvider[] = [];
let stores: string[] = [];
let server: Y.Doc;

const nodes = (...ids: string[]): JsonObject[] => ids.map((id) => ({ id, label: id.toUpperCase() }));
const diagram = (...ids: string[]): JsonObject => ({ type: 'flow', nodes: nodes(...ids), edges: [] });
const COMMENT: JsonObject = { id: 'c1', x: 10, y: 20, by: 'Ana Pérez', at: '2026-12-17T10:00:00Z', text: '¿Y el reintento?' };
const nodeIds = (doc: unknown): string[] => (isObject(doc) && Array.isArray(doc.nodes) ? doc.nodes.flatMap((n) => (isObject(n) && typeof n.id === 'string' ? [n.id] : [])) : []);
const shownIds = (): string[] => nodeIds(JSON.parse(useDoc.getState().text));
const serverIds = (): string[] => nodeIds(sync.readDoc(server));
/** Lets the pause after typing and the wait before showing remote changes go by. */
const settle = (): void => {
  vi.advanceTimersByTime(COLLAB_PUSH_MS + SHOW_MS);
};

/** Relays updates both ways between `doc` and the fake server, like the socket would. */
function connect(doc: Y.Doc): void {
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(server), REMOTE);
  doc.on('update', (update: Uint8Array, origin: unknown) => {
    if (origin !== REMOTE) Y.applyUpdate(server, update, REMOTE);
  });
  server.on('update', (update: Uint8Array, origin: unknown) => {
    if (origin !== REMOTE) Y.applyUpdate(doc, update, REMOTE);
  });
}

const provider = (): FakeProvider => {
  const p = providers.at(-1);
  if (!p) throw new Error('no provider');
  return p;
};

async function open(ref: Partial<CloudDocRef> = {}, options?: OpenOptions): Promise<FakeProvider> {
  await openCloudDoc({ id: 'd1', title: 'Pagos', format: 'json', role: 'owner', ...ref }, options);
  const p = provider();
  p.on.status('online');
  p.on.synced(true);
  settle();
  return p;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  providers = [];
  stores = [];
  server = new Y.Doc();
  sync.setDoc(server, diagram('a'), 'seed');
  forgetCloudUser();
  useMode.setState({ mode: 'local' });
  stubFetch((call) => (call.url === '/api/cloud/me' ? json(USER) : notFound()));
  configureSync({
    wsBase: () => 'ws://test',
    persistence: (name) => {
      stores.push(name);
      return { destroy: () => undefined };
    },
    provider: (url, room, doc, on) => {
      connect(doc);
      const fake: FakeProvider = { url, room, on, awareness: new Awareness(doc), destroyed: false, connected: true, sent: [] };
      providers.push(fake);
      return {
        awareness: fake.awareness,
        send: (message) => fake.sent.push(message),
        connect: () => {
          fake.connected = true;
        },
        disconnect: () => {
          fake.connected = false;
        },
        destroy: () => {
          fake.destroyed = true;
          fake.awareness.destroy();
        },
      };
    },
  });
});

afterEach(() => {
  closeCloudDoc();
  useMode.setState({ mode: undefined });
  vi.useRealTimers();
});

describe('openCloudDoc', () => {
  it('opens the room, the browser copy and shows the shared document', async () => {
    const p = await open();
    expect(p.url).toBe('ws://test/sync');
    expect(p.room).toBe('d1');
    expect(stores).toEqual(['oak-d1']);
    expect(cloudUser()?.name).toBe('Ana Pérez');
    expect(useDoc.getState()).toMatchObject({ file: 'd1.json', loading: false, saveState: 'saved' });
    expect(shownIds()).toEqual(['a']);
    expect(useSync.getState()).toMatchObject({ docId: 'd1', role: 'owner', access: 'edit', status: 'online', synced: true });
    expect(useWorkspace.getState()).toMatchObject({ current: 'd1.json', online: true, ready: true });
    expect(useWorkspace.getState().files[0]).toMatchObject({ path: 'd1.json', kind: 'flow', title: 'Pagos', valid: true });
  });

  it('offline, queues only the changes made since the last sync, until it syncs again', async () => {
    const p = await open();
    p.on.status('offline');
    expect(useSync.getState()).toMatchObject({ status: 'offline', synced: false });
    expect(useDoc.getState().saveState).toBe('saved');
    expect(useWorkspace.getState().online).toBe(false);
    useDoc.getState().setText(JSON.stringify(diagram('a', 'q')));
    settle();
    expect(useDoc.getState().saveState).toBe('dirty');
    p.on.status('online');
    expect(useDoc.getState().saveState).toBe('dirty');
    p.on.synced(true);
    expect(useDoc.getState().saveState).toBe('saved');
  });

  it('offline, remote changes in the browser copy are not queued changes', async () => {
    const p = await open();
    p.on.status('offline');
    sync.setDoc(server, diagram('a', 'z'), 'peer');
    settle();
    expect(useDoc.getState().saveState).toBe('saved');
  });

  it('stays offline while the socket retries, until it really connects', async () => {
    const p = await open();
    p.on.status('offline');
    p.on.status('connecting');
    expect(useSync.getState().status).toBe('offline');
    p.on.status('online');
    expect(useSync.getState().status).toBe('online');
  });

  it('a full document stays offline and full through the retries, until a sync', async () => {
    const p = await open();
    const full = (): void => {
      p.on.closed(1013);
      p.on.status('offline');
    };
    full();
    p.on.status('connecting');
    p.on.status('online');
    expect(useSync.getState()).toMatchObject({ status: 'offline', full: true });
    full();
    p.on.status('online');
    p.on.synced(true);
    expect(useSync.getState()).toMatchObject({ status: 'online', synced: true, full: undefined });
    expect(useDoc.getState().saveState).toBe('saved');
  });

  it('signs comments with the session user while the document is open', async () => {
    await open();
    expect(useComments.getState().signer).toBe('Ana Pérez');
    closeCloudDoc();
    expect(useComments.getState().signer).toBeUndefined();
  });

  it('closes everything and empties the store', async () => {
    const p = await open();
    closeCloudDoc();
    expect(p.destroyed).toBe(true);
    expect(useSync.getState()).toMatchObject({ docId: undefined, status: 'idle' });
    expect(useDoc.getState()).toMatchObject({ file: undefined, text: '' });
    expect(useWorkspace.getState().files).toEqual([]);
  });

  it('a close while the user is still loading cancels the open', async () => {
    const opening = openCloudDoc({ id: 'd1', title: 'Pagos', format: 'json', role: 'owner' });
    closeCloudDoc();
    await opening;
    expect(providers).toEqual([]);
    expect(useDoc.getState().file).toBeUndefined();
  });
});

describe('connectAhead', () => {
  const openD1 = (): Promise<void> => openCloudDoc({ id: 'd1', title: 'Pagos', format: 'json', role: 'owner' });

  it('the session takes the socket with what it already received', async () => {
    connectAhead('d1');
    const p = provider();
    p.on.status('online');
    p.on.synced(true);
    await openD1();
    expect(providers).toHaveLength(1);
    expect(shownIds()).toEqual(['a']);
    expect(useSync.getState()).toMatchObject({ docId: 'd1', status: 'online', synced: true });
    expect(useDoc.getState()).toMatchObject({ loading: false, saveState: 'saved', past: [] });
    expect(useWorkspace.getState().files[0]).toMatchObject({ kind: 'flow', valid: true });

    vi.advanceTimersByTime(AHEAD_MS);
    expect(p.destroyed).toBe(false);
    useDoc.getState().edit((doc) => ({ ...doc, nodes: nodes('a', 'b') }));
    expect(serverIds()).toEqual(['a', 'b']);
    p.on.status('offline');
    expect(useSync.getState().status).toBe('offline');
    closeCloudDoc();
    expect(p.destroyed).toBe(true);
  });

  it('one still connecting tells the session when it syncs', async () => {
    connectAhead('d1');
    await openD1();
    expect(useSync.getState()).toMatchObject({ status: 'connecting', synced: false });
    provider().on.status('online');
    provider().on.synced(true);
    expect(useSync.getState()).toMatchObject({ status: 'online', synced: true });
  });

  it('one the server refused is dropped, and the session opens its own', async () => {
    connectAhead('d1');
    provider().on.closed(1006);
    expect(providers[0]?.destroyed).toBe(true);
    await open();
    expect(providers).toHaveLength(2);
    expect(shownIds()).toEqual(['a']);
  });

  it('one for another document closes, and so does one nobody takes', async () => {
    connectAhead('d2');
    await open();
    expect(providers.map((p) => [p.room, p.destroyed])).toEqual([['d2', true], ['d1', false]]);
    connectAhead('d3');
    vi.advanceTimersByTime(AHEAD_MS);
    expect(providers.at(-1)?.destroyed).toBe(true);
  });
});

describe('typing in a field', () => {
  let clock = 0;
  let cost = 0;
  beforeEach(() => {
    cost = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (clock += cost));
  });
  afterEach(() => vi.restoreAllMocks());
  const type = (id: string): boolean => useDoc.getState().edit((doc) => ({ ...doc, nodes: nodes('a', id) }), 'coalesce');

  it('goes out with the first key, then at most once per wait, and is one undo step', async () => {
    await open();
    let sends = 0;
    server.on('update', () => sends++);
    type('b');
    expect(serverIds()).toEqual(['a', 'b']);
    type('bc');
    type('bcd');
    expect(sends).toBe(1);
    expect(useDoc.getState().saveState).toBe('saving');
    vi.advanceTimersByTime(TYPING_PUSH_MS);
    expect(sends).toBe(2);
    expect(serverIds()).toEqual(['a', 'bcd']);
    expect(useDoc.getState().saveState).toBe('saved');
    useDoc.getState().undo();
    expect(serverIds()).toEqual(['a']);
  });

  it('keeps going out while the keys do not stop', async () => {
    await open();
    for (let i = 0; i < 10; i++) {
      type(`k${i}`);
      vi.advanceTimersByTime(TYPING_PUSH_MS / 2);
    }
    expect(Number(serverIds()[1]?.slice(1))).toBeGreaterThanOrEqual(8);
  });

  it('one slow push does not stop it', async () => {
    await open();
    cost = PUSH_BUDGET_MS + 1;
    type('b');
    cost = 0;
    type('bc');
    vi.advanceTimersByTime(TYPING_PUSH_MS);
    expect(serverIds()).toEqual(['a', 'bc']);
  });

  it('waits for a pause in a document slow to convert', async () => {
    await open();
    cost = PUSH_BUDGET_MS + 1;
    type('a1');
    vi.advanceTimersByTime(TYPING_PUSH_MS);
    type('b');
    type('bc');
    vi.advanceTimersByTime(COLLAB_PUSH_MS - 1);
    type('bcd');
    vi.advanceTimersByTime(COLLAB_PUSH_MS - 1);
    expect(serverIds()).toEqual(['a', 'b']);
    vi.advanceTimersByTime(1);
    expect(serverIds()).toEqual(['a', 'bcd']);
  });
});

describe('binding', () => {
  it('a local edit reaches the shared document', async () => {
    await open();
    expect(useDoc.getState().edit((doc) => ({ ...doc, nodes: nodes('a', 'b') }))).toBe(true);
    expect(serverIds()).toEqual(['a', 'b']);
    expect(shownIds()).toEqual(['a', 'b']);
  });

  it('a remote change updates the text without touching undo', async () => {
    await open();
    sync.setDoc(server, diagram('a', 'z'), 'peer');
    settle();
    expect(shownIds()).toEqual(['a', 'z']);
    expect(useDoc.getState().past).toEqual([]);
  });

  it('a burst of remote changes is shown once, after a short wait', async () => {
    await open();
    const texts: string[] = [];
    const stop = useDoc.subscribe((s, prev) => {
      if (s.text !== prev.text) texts.push(s.text);
    });
    for (const id of ['b', 'c', 'd', 'e']) sync.setDoc(server, diagram('a', id), 'peer');
    expect(shownIds()).toEqual(['a']);
    vi.advanceTimersByTime(SHOW_MS);
    stop();
    expect(texts).toHaveLength(1);
    expect(shownIds()).toEqual(['a', 'e']);
  });

  it('typing in a small document reaches the shared document at once, and a remote change after it keeps both', async () => {
    await open();
    useDoc.getState().setText(JSON.stringify(diagram('a', 'q')));
    expect(serverIds()).toEqual(['a', 'q']);
    expect(useDoc.getState().saveState).toBe('saved');

    sync.setDoc(server, diagram('a', 'q', 'z'), 'peer');
    settle();
    expect(shownIds()).toEqual(['a', 'q', 'z']);
  });

  it('typing in a big document reaches the shared document after a pause, and a remote change meanwhile keeps the typed text', async () => {
    let clock = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (clock += CONVERT_BUDGET_MS + 8));
    await open();
    useDoc.getState().setText(JSON.stringify(diagram('a', 'q')));
    expect(serverIds()).toEqual(['a', 'q']);
    useDoc.getState().setText(JSON.stringify(diagram('a', 'q', 'r')));
    expect(serverIds()).toEqual(['a', 'q']);
    expect(useDoc.getState().saveState).toBe('saving');

    sync.setDoc(server, diagram('a', 'q', 'z'), 'peer');
    vi.advanceTimersByTime(COLLAB_PUSH_MS - 1);
    expect(nodeIds(JSON.parse(useDoc.getState().code ?? ''))).toEqual(['a', 'q', 'r']);

    vi.advanceTimersByTime(COLLAB_PUSH_MS + MAX_SHOW_MS);
    expect(serverIds()).toEqual(['a', 'q', 'r', 'z']);
    expect(shownIds()).toEqual(['a', 'q', 'r', 'z']);
    expect(useDoc.getState().saveState).toBe('saved');
    vi.restoreAllMocks();
  });

  it('leaving the document sends what was typed in the last pause', async () => {
    await open();
    useDoc.getState().setText(JSON.stringify(diagram('a', 'q')));
    closeCloudDoc();
    expect(serverIds()).toEqual(['a', 'q']);
  });

  it('text that does not parse stays local; once it parses only its own changes go out and remote ones survive', async () => {
    await open();
    useDoc.getState().setText('{ "type": "flow", "nodes": [');
    settle();
    expect(serverIds()).toEqual(['a']);
    expect(useDoc.getState().saveState).toBe('dirty');

    sync.setDoc(server, diagram('a', 'z'), 'peer');
    settle();
    expect(useDoc.getState().text).toBe('{ "type": "flow", "nodes": [');

    useDoc.getState().setText(JSON.stringify(diagram('a', 'q')));
    settle();
    expect(serverIds()).toEqual(['a', 'q', 'z']);
    expect(shownIds()).toEqual(['a', 'q', 'z']);
    expect(useDoc.getState().saveState).toBe('saved');

    sync.setDoc(server, diagram('a', 'q', 'z', 'w'), 'peer');
    settle();
    expect(shownIds()).toEqual(['a', 'q', 'z', 'w']);
    useDoc.getState().setText(JSON.stringify(diagram('a', 'z', 'w')));
    settle();
    expect(serverIds()).toEqual(['a', 'z', 'w']);
  });

  it('undo while the text does not parse drops the held base', async () => {
    await open();
    useDoc.getState().edit((doc) => ({ ...doc, nodes: nodes('a', 'b') }));
    useDoc.getState().setText('{ "type": "flow"');
    useDoc.getState().undo();
    expect(shownIds()).toEqual(['a', 'b']);
    useDoc.getState().setText(JSON.stringify(diagram('c')));
    settle();
    expect(serverIds()).toEqual(['c']);
  });

  it('a restored version is this tab\'s change: everyone gets it and undo takes it back', async () => {
    await open();
    expect(useDoc.getState().replace(diagram('v1', 'v2'))).toBe(true);
    expect(serverIds()).toEqual(['v1', 'v2']);
    expect(useDoc.getState().past).toHaveLength(1);
    useDoc.getState().undo();
    expect(serverIds()).toEqual(['a']);
    expect(shownIds()).toEqual(['a']);
  });

  it('undo reverts only this tab\'s changes, not a peer\'s', async () => {
    await open();
    useDoc.getState().edit((doc) => ({ ...doc, nodes: nodes('a', 'b') }));
    const peer = new Y.Doc();
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(server));
    sync.setDoc(peer, diagram('a', 'b', 'c'), 'peer');
    Y.applyUpdate(server, Y.encodeStateAsUpdate(peer, Y.encodeStateVector(server)), 'peer');
    settle();
    expect(shownIds()).toEqual(['a', 'b', 'c']);
    expect(useDoc.getState().past).toHaveLength(1);

    useDoc.getState().undo();
    expect(shownIds()).toEqual(['a', 'c']);
    expect(serverIds()).toEqual(['a', 'c']);
    expect(useDoc.getState().past).toHaveLength(0);
    expect(useDoc.getState().future).toHaveLength(1);

    useDoc.getState().redo();
    expect(shownIds()).toEqual(['a', 'b', 'c']);
  });

  it('the view role refuses every edit, comments included, and says why', async () => {
    await open({ role: 'view' });
    expect(useSync.getState().access).toBe('view');
    expect(useDoc.getState().access).toBe('view');
    expect(useDoc.getState().edit((doc) => ({ ...doc, comments: [COMMENT] }))).toBe(false);
    expect(useDoc.getState().edit((doc) => ({ ...doc, nodes: nodes('a', 'b') }))).toBe(false);
    expect(useUi.getState().toast).toBe('Solo lectura: no puedes editar este diagrama');
    useDoc.getState().setText(JSON.stringify(diagram('x')));
    expect(useDoc.getState().replace(diagram('x'))).toBe(false);
    settle();
    expect(serverIds()).toEqual(['a']);
    expect(shownIds()).toEqual(['a']);
    closeCloudDoc();
    expect(useDoc.getState().access).toBe('edit');
  });

  it('the comment role sends comment changes and refuses the rest', async () => {
    vi.setSystemTime(Date.now() + 60_000);
    await open({ role: 'comment' });
    expect(useSync.getState().access).toBe('comment');
    expect(useDoc.getState().access).toBe('comment');

    expect(useDoc.getState().edit((doc) => ({ ...doc, nodes: nodes('a', 'b') }))).toBe(false);
    expect(useUi.getState().toast).toBe('Solo comentarios: puedes comentar este diagrama, no editarlo');
    expect(useDoc.getState().edit((doc) => ({ ...doc, nodes: nodes('a', 'b'), comments: [COMMENT] }))).toBe(false);
    expect(useDoc.getState().replace(diagram('x'))).toBe(false);

    expect(useDoc.getState().edit((doc) => ({ ...doc, comments: [COMMENT] }))).toBe(true);
    settle();
    expect(sync.readDoc(server)).toEqual({ ...diagram('a'), comments: [COMMENT] });

    useDoc.getState().undo();
    expect(sync.readDoc(server)).toEqual(diagram('a'));
  });

  it('a comment-only push carries the comments and nothing else', async () => {
    await open({ role: 'comment' });
    const text = JSON.stringify({ ...diagram('a'), title: 'normalizado', comments: [COMMENT] });
    useDoc.setState({ text: JSON.stringify({ ...diagram('a'), title: 'normalizado' }) });
    useDoc.getState().setText(text, 'push');
    settle();
    expect(sync.readDoc(server)).toEqual({ ...diagram('a'), comments: [COMMENT] });
  });

  it('file-server actions do nothing in collaborative mode', async () => {
    const calls = stubFetch(() => notFound());
    await open();
    await useDoc.getState().persist();
    await useDoc.getState().onDiskChange();
    await useDoc.getState().open('other.json');
    expect(calls.filter((c) => c.url.startsWith('/api/source') || c.url.startsWith('/api/save'))).toEqual([]);
    expect(useDoc.getState().file).toBe('d1.json');
  });
});

describe('presence', () => {
  const remote = (user: { id: string; name: string; color: string }, extra: Record<string, unknown> = {}): Awareness => {
    const other = new Awareness(new Y.Doc());
    other.setLocalState({ user, ...extra });
    return other;
  };
  const deliver = (to: Awareness, from: Awareness): void => applyAwarenessUpdate(to, encodeAwarenessUpdate(from, [from.clientID]), REMOTE);

  it('maps other clients to peers on the open document', async () => {
    const p = await open();
    const other = remote({ id: 'u2', name: 'Beto', color: '#c2255c' }, { cursor: { x: 1, y: 2 }, selection: ['a'], page: null });
    deliver(p.awareness, other);
    const peer = usePresence.getState().peers[String(other.clientID)];
    expect(peer).toMatchObject({ name: 'Beto', file: 'd1.json', cursor: { x: 1, y: 2 }, selection: ['a'], page: null });
    expect(Object.keys(usePresence.getState().peers)).toHaveLength(1);
    other.destroy();
  });

  it('the agent is the peer "agent", and a new selection of it counts as an edit', async () => {
    const p = await open();
    const agent = remote({ id: AGENT_CLIENT_ID, name: 'Claude', color: '#000000' }, { selection: ['a'] });
    deliver(p.awareness, agent);
    expect(usePresence.getState().peers[AGENT_CLIENT_ID]?.agent).toBe(true);
    expect(usePresence.getState().agentEdits).toBe(1);
    agent.setLocalStateField('selection', ['b']);
    deliver(p.awareness, agent);
    expect(usePresence.getState().agentEdits).toBe(2);
    agent.destroy();
  });

  it('a peer color that is not a plain hex color is replaced, so it never reaches the CSS', async () => {
    const p = await open();
    const other = remote({ id: 'u2', name: 'Beto', color: 'url(https://x.test/a.png)' });
    deliver(p.awareness, other);
    expect(usePresence.getState().peers[String(other.clientID)]?.color).toMatch(/^#[0-9a-f]{6}$/i);
    other.destroy();
  });

  it('shows where the others are in the code panel, keeps this tab\'s code cursor when the selection changes, and forgets them on close', async () => {
    const p = await open();
    useDoc.getState().setText(JSON.stringify(diagram('a', 'b')));
    const text = sourceOf(server, 'json');
    if (!text) throw new Error('no shared text');
    const at = (index: number): unknown => Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(text, index));
    const other = remote({ id: 'u2', name: 'Beto', color: '#c2255c' }, { text: { format: 'json', anchor: at(3), head: at(5) } });
    deliver(p.awareness, other);
    expect(useTextCursors.getState().cursors).toEqual([{ clientId: String(other.clientID), name: 'Beto', color: '#c2255c', anchor: 3, head: 5 }]);

    reportTextCursor({ anchor: 2, head: 2 });
    reportPresence({ name: 'Ana Pérez', color: '#364fc7', selection: ['a'], page: null });
    expect(p.awareness.getLocalState()).toMatchObject({ selection: ['a'], text: { format: 'json' } });

    closeCloudDoc();
    expect(useTextCursors.getState().cursors).toEqual([]);
    other.destroy();
  });

  it('publishes the session user and this tab\'s selection', async () => {
    const p = await open();
    expect(p.awareness.getLocalState()).toMatchObject({ user: { id: 'u1', name: 'Ana Pérez' } });
    reportPresence({ name: 'Ana Pérez', color: '#364fc7', selection: ['a'], page: 'p1' });
    expect(p.awareness.getLocalState()).toMatchObject({ user: { id: 'u1', color: '#364fc7' }, selection: ['a'], page: 'p1' });
  });
});

describe('pointers', () => {
  const read = (p: FakeProvider): unknown[] => p.sent.map((m) => readCursorMessage(m.subarray(1)));

  it('sends the pointer and the view on their own channel, and again when the connection comes back', async () => {
    const p = await open();
    reportView({ x: 0, y: 0, w: 800, h: 600 });
    reportCursor({ x: 3, y: 4 });
    expect(read(p)).toMatchObject([
      { kind: 'view', view: { w: 800 } },
      { kind: 'point', sample: { client: p.awareness.clientID, state: 'move', x: 3, y: 4 } },
    ]);
    vi.advanceTimersByTime(200);
    p.sent = [];
    p.on.synced(true);
    expect(read(p)).toMatchObject([{ kind: 'view' }, { kind: 'point', sample: { state: 'rest', x: 3, y: 4 } }]);
  });

  it('follows the pointers of the others, ignores its own, and forgets them when they go or the document closes', async () => {
    const p = await open();
    const at = (client: number, state: CursorState): CursorSample => ({ client, state, t: 1000, x: 7, y: 8 });
    p.on.cursors([at(77, 'rest'), at(78, 'rest'), at(p.awareness.clientID, 'rest')]);
    expect(cursorTrack('77')?.last).toMatchObject({ x: 7, y: 8 });
    expect(cursorTrack(String(p.awareness.clientID))).toBeUndefined();
    p.on.cursors([at(77, 'gone')]);
    expect(cursorTrack('77')).toBeUndefined();
    closeCloudDoc();
    expect(cursorTrack('78')).toBeUndefined();
  });
});

describe('connection', () => {
  it('the browser going offline says «Sin conexión» at once and reconnects (resyncs) when it is back', async () => {
    const p = await open();
    window.dispatchEvent(new Event('offline'));
    expect(p.connected).toBe(false);
    expect(useSync.getState().status).toBe('offline');
    expect(useDoc.getState().saveState).toBe('saved');
    window.dispatchEvent(new Event('online'));
    expect(p.connected).toBe(true);
    expect(useSync.getState().status).toBe('offline');
    p.on.status('online');
    expect(useSync.getState().status).toBe('online');
  });

  it.each([
    [1000, 404, 'deleted'],
    [1008, 404, 'revoked'],
    [1008, 403, 'revoked'],
    [1008, 401, 'session'],
  ] as const)('a server close %i answered with %i stops the socket and locks the document (%s)', async (code, status, loss) => {
    const deleted: string[] = [];
    vi.stubGlobal('indexedDB', { deleteDatabase: (name: string) => deleted.push(name) });
    stubFetch((call) => (call.url === '/api/cloud/me' ? json(USER) : json({ message: 'no' }, status)));
    const p = await open();
    p.on.closed(code);
    await vi.waitFor(() => expect(useSync.getState().lost).toBe(loss));
    expect(p.connected).toBe(false);
    expect(useSync.getState()).toMatchObject({ access: 'view', status: 'offline' });
    expect(useDoc.getState().access).toBe('view');
    expect(useDoc.getState().edit((doc) => ({ ...doc, nodes: nodes('a', 'b') }))).toBe(false);
    window.dispatchEvent(new Event('online'));
    expect(p.connected).toBe(false);
    closeCloudDoc();
    expect(deleted.includes('oak-d1')).toBe(loss !== 'session');
    vi.unstubAllGlobals();
  });

  it('a refused reconnect asks the server at most once in a while, and a reachable document keeps retrying', async () => {
    const calls = stubFetch((call) => (call.url === '/api/cloud/me' ? json(USER) : json({ id: 'd1' })));
    const p = await open();
    p.on.closed(1006);
    p.on.closed(1006);
    await vi.waitFor(() => expect(calls.filter((c) => c.url === '/api/cloud/docs/d1')).toHaveLength(1));
    await vi.advanceTimersByTimeAsync(ACCESS_CHECK_MS);
    p.on.closed(1006);
    await vi.waitFor(() => expect(calls.filter((c) => c.url === '/api/cloud/docs/d1')).toHaveLength(2));
    p.on.closed(undefined);
    expect(useSync.getState().lost).toBeUndefined();
    expect(p.connected).toBe(true);
  });
});

describe('changes that the server does not keep', () => {
  const add = (...ids: string[]) => useDoc.getState().edit((doc) => ({ ...doc, nodes: nodes(...ids) }));

  it('a change over the size limit stops the socket, says why and never says saved; a smaller document goes out again', async () => {
    const p = await open();
    expect(add('a', 'b'.repeat(5000))).toBe(true);
    settle();
    p.on.closed(CLOSE.tooBig);
    p.on.status('offline');
    expect(p.connected).toBe(false);
    expect(useSync.getState()).toMatchObject({ tooBig: true, status: 'offline', access: 'edit' });
    expect(useSync.getState().lost).toBeUndefined();
    expect(useDoc.getState().saveState).toBe('dirty');
    expect(useUi.getState().toast).toBe(collabTexts().access.tooBig);
    expect(unsentDocs()).toEqual(['d1']);

    expect(add('a', 'b'.repeat(5000), 'c')).toBe(true);
    vi.advanceTimersByTime(SMALLER_MS + COLLAB_PUSH_MS);
    expect(p.connected).toBe(false);

    expect(add('a', 'c')).toBe(true);
    vi.advanceTimersByTime(SMALLER_MS + COLLAB_PUSH_MS);
    expect(p.connected).toBe(true);
    // Also what the history kept is out, or the server would refuse it again.
    expect(Y.encodeStateAsUpdate(p.awareness.doc).length).toBeLessThan(5000);
    p.on.status('online');
    p.on.synced(true);
    expect(useSync.getState()).toMatchObject({ status: 'online' });
    expect(useSync.getState().tooBig).toBeUndefined();
    expect(useDoc.getState().saveState).toBe('saved');
    expect(unsentDocs()).toEqual([]);
  });

  it('leaving a document with a change that was too big keeps the copy of this browser', async () => {
    const dropped = vi.fn();
    vi.stubGlobal('indexedDB', { deleteDatabase: dropped });
    const p = await open();
    add('a', 'b'.repeat(5000));
    settle();
    p.on.closed(CLOSE.tooBig);
    closeCloudDoc();
    expect(dropped).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('while the database of the server is away it is not saved, and it is again once the server says so or syncs', async () => {
    const p = await open();
    add('a', 'b');
    settle();
    expect(useDoc.getState().saveState).toBe('saved');
    p.on.stored(false);
    expect(useDoc.getState().saveState).toBe('dirty');
    expect(unsentDocs()).toEqual(['d1']);
    p.on.stored(true);
    expect(useDoc.getState().saveState).toBe('saved');
    expect(unsentDocs()).toEqual([]);

    p.on.stored(false);
    p.on.synced(true);
    expect(useDoc.getState().saveState).toBe('dirty');
    p.on.status('offline');
    p.on.synced(false);
    expect(useDoc.getState().saveState).toBe('dirty');
    p.on.status('online');
    p.on.synced(true);
    expect(useDoc.getState().saveState).toBe('saved');
  });
});

describe('document state around the session', () => {
  it('a rename in the room retitles the open document', async () => {
    const onTitle = vi.fn();
    await open({}, { onTitle });
    server.getMap(DOC_META).set('title', 'Pagos v2');
    expect(onTitle).toHaveBeenCalledWith('Pagos v2');
    expect(useWorkspace.getState().files[0]?.title).toBe('Pagos v2');
  });

  it('shows the list kind, and no error, until the content arrives', async () => {
    await openCloudDoc({ id: 'd1', title: 'Pagos', format: 'json', role: 'owner', kind: 'architecture' });
    expect(useDoc.getState()).toMatchObject({ text: '', loading: true });
    expect(useWorkspace.getState().files[0]).toMatchObject({ kind: 'architecture', valid: true });
  });

  it('forgets the previous canvas when a document opens or closes', async () => {
    usePreview.setState({ html: '<svg>otro</svg>', file: 'd0.json', meta: { kind: 'flow', nodes: 6, edges: 6, width: 668, height: 134 }, error: 'viejo' });
    await open();
    expect(usePreview.getState()).toMatchObject({ html: undefined, file: undefined, meta: undefined, error: undefined });
    usePreview.setState({ html: '<svg>d1</svg>', file: 'd1.json' });
    closeCloudDoc();
    expect(usePreview.getState().html).toBeUndefined();
  });

  it('reads the browser copy of a document', async () => {
    configureSync({
      persistence: (_name, doc, onLoaded) => {
        sync.setDoc(doc, diagram('x'));
        onLoaded();
        return { destroy: () => undefined };
      },
    });
    await expect(readLocalCopy('d1')).resolves.toEqual(diagram('x'));
  });
});

describe('repeated ids after a merge', () => {
  const commentIds = (doc: JsonObject): string[] => (Array.isArray(doc.comments) ? doc.comments.flatMap((c) => (isObject(c) && typeof c.id === 'string' ? [c.id] : [])) : []);

  it('two people adding the same next comment id end with two different ids for everyone', async () => {
    sync.setDoc(server, { ...diagram('a'), comments: [COMMENT] }, 'seed');
    const peer = new Y.Doc();
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(server));
    await open({ role: 'comment' });
    expect(useDoc.getState().edit((doc) => ({ ...doc, comments: [COMMENT, { ...COMMENT, id: 'c-2', text: 'mío' }] }))).toBe(true);
    sync.setDoc(peer, { ...diagram('a'), comments: [COMMENT, { ...COMMENT, id: 'c-2', text: 'del otro' }] }, 'peer');
    Y.applyUpdate(server, Y.encodeStateAsUpdate(peer, Y.encodeStateVector(server)), 'peer');
    settle();
    const ids = commentIds(sync.readDoc(server));
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
    expect(commentIds(JSON.parse(useDoc.getState().text))).toEqual(ids);
  });
});

describe('undo after other people changed the same thing', () => {
  const peerSets = (doc: JsonObject): void => {
    const peer = new Y.Doc();
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(server));
    sync.setDoc(peer, doc, 'peer');
    Y.applyUpdate(server, Y.encodeStateAsUpdate(peer, Y.encodeStateVector(server)), 'peer');
    settle();
  };
  /** Yjs reads the real clock (lib0 keeps the original Date.now): two steps need real time between them. */
  const outlastUndoCapture = async (): Promise<void> => {
    vi.useRealTimers();
    await new Promise((resolve) => setTimeout(resolve, UNDO_CAPTURE_MS + 50));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  };
  const relabel = (label: string) => (doc: JsonObject): JsonObject => ({ ...doc, nodes: [{ id: 'a', label }] });

  it('an undo with nothing left to revert says so and turns Deshacer off', async () => {
    await open();
    useDoc.getState().edit(relabel('Mío'));
    expect(useDoc.getState().past).toHaveLength(1);
    peerSets({ ...diagram('a'), nodes: [{ id: 'a', label: 'Del otro' }] });
    useDoc.getState().undo();
    expect(useUi.getState().toast).toBe('No hay nada que deshacer: otra persona ya cambió o borró lo que editaste');
    expect(useDoc.getState().past).toHaveLength(0);
    expect(JSON.parse(useDoc.getState().text).nodes).toEqual([{ id: 'a', label: 'Del otro' }]);
  });

  it('an undo that had to skip an overwritten change says it reverted the one before', async () => {
    await open();
    useDoc.getState().edit((doc) => ({ ...doc, nodes: nodes('a', 'b') }));
    await outlastUndoCapture();
    useDoc.getState().edit((doc) => ({ ...doc, nodes: [{ id: 'a', label: 'Mío' }, { id: 'b', label: 'B' }] }));
    expect(useDoc.getState().past).toHaveLength(2);
    peerSets({ ...diagram('a', 'b'), nodes: [{ id: 'a', label: 'Del otro' }, { id: 'b', label: 'B' }] });
    useDoc.getState().undo();
    expect(useUi.getState().toast).toBe('Tu último cambio ya lo reemplazó otra persona: se deshizo el cambio anterior');
    expect(shownIds()).toEqual(['a']);
    expect(useDoc.getState().past).toHaveLength(0);
  });
});

describe('the server refuses a change or lowers the role', () => {
  const listed = (role: DocRole): CloudDoc => ({ id: 'd1', title: 'Pagos', format: 'json', kind: 'flow', updatedAt: '2026-12-17T10:00:00Z', expiresAt: null, role });
  let deleted: string[] = [];
  const serveRole = (role: DocRole): ReturnType<typeof stubFetch> =>
    stubFetch((call) => (call.url === '/api/cloud/me' ? json(USER) : call.url === '/api/cloud/docs/d1' ? json(listed(role)) : notFound()));
  const docChecks = (calls: ReturnType<typeof stubFetch>): number => calls.filter((c) => c.url === '/api/cloud/docs/d1').length;

  beforeEach(() => {
    deleted = [];
    vi.stubGlobal('indexedDB', { deleteDatabase: (name: string) => deleted.push(name) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('a refused change stops the socket, reopens from the server copy with the new role and keeps the text to download', async () => {
    serveRole('view');
    const onRole = vi.fn();
    const first = await open({ role: 'edit' }, { onRole });
    useDoc.getState().edit((doc) => ({ ...doc, nodes: nodes('a', 'b') }));
    const typed = useDoc.getState().text;
    first.on.denied();
    expect(first.connected).toBe(false);
    await vi.waitFor(() => expect(providers).toHaveLength(2));
    expect(first.destroyed).toBe(true);
    expect(deleted).toContain('oak-d1');
    expect(useSync.getState()).toMatchObject({ role: 'view', access: 'view', refused: { role: 'view', text: typed } });
    expect(useSync.getState().lost).toBeUndefined();
    expect(useDoc.getState().access).toBe('view');
    expect(onRole).toHaveBeenCalledWith('view');
  });

  it('a second refusal right after reopening stops for good instead of looping', async () => {
    const calls = serveRole('edit');
    const first = await open({ role: 'edit' });
    first.on.denied();
    await vi.waitFor(() => expect(providers).toHaveLength(2));
    const second = provider();
    second.on.denied();
    expect(useSync.getState().lost).toBe('refused');
    expect(second.connected).toBe(false);
    expect(docChecks(calls)).toBe(1);
    window.dispatchEvent(new Event('online'));
    expect(second.connected).toBe(false);
    expect(providers).toHaveLength(2);
  });

  it('a refusal long after the last one reopens again', async () => {
    serveRole('comment');
    const first = await open({ role: 'edit' });
    first.on.denied();
    await vi.waitFor(() => expect(providers).toHaveLength(2));
    vi.advanceTimersByTime(REFUSAL_RETRY_MS);
    provider().on.denied();
    await vi.waitFor(() => expect(providers).toHaveLength(3));
    expect(useSync.getState()).toMatchObject({ role: 'comment', access: 'comment', lost: undefined });
  });

  it('a server close answered with a lower role reopens with it and says so', async () => {
    serveRole('comment');
    const onRole = vi.fn();
    const first = await open({ role: 'edit' }, { onRole });
    first.on.closed(1008);
    await vi.waitFor(() => expect(providers).toHaveLength(2));
    expect(useSync.getState()).toMatchObject({ role: 'comment', access: 'comment', refused: { role: 'comment' } });
    expect(onRole).toHaveBeenCalledWith('comment');
  });

  it('the same role after a close keeps the session as it is', async () => {
    serveRole('edit');
    const first = await open({ role: 'edit' });
    first.on.closed(1008);
    await vi.advanceTimersByTimeAsync(0);
    expect(providers).toHaveLength(1);
    expect(first.connected).toBe(true);
    expect(useSync.getState().refused).toBeUndefined();
  });
});

describe('what the user sees while the document arrives', () => {
  it('never marks an empty text as loaded while the content is on its way', async () => {
    const loaded: string[] = [];
    const stop = useDoc.subscribe((s) => {
      if (!s.loading && s.file === 'd1.json') loaded.push(s.text);
    });
    await open();
    stop();
    expect(loaded.length).toBeGreaterThan(0);
    expect(loaded).not.toContain('');
  });

  it('a remote change that removes the field being typed in says so and keeps the next keys from the canvas shortcuts', async () => {
    await open();
    const field = document.createElement('input');
    document.body.append(field);
    field.focus();
    const unmount = useDoc.subscribe(() => field.remove());
    sync.setDoc(server, diagram('b'), 'peer');
    settle();
    unmount();
    vi.advanceTimersByTime(0);
    expect(useUi.getState().toast).toBe(LOST_FIELD_NOTICE);
    const shortcut = vi.fn();
    window.addEventListener('keydown', shortcut);
    const press = (): boolean => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true }));
    press();
    vi.advanceTimersByTime(LOST_FIELD_KEYS_MS - 100);
    press();
    vi.advanceTimersByTime(LOST_FIELD_KEYS_MS - 100);
    press();
    expect(shortcut).not.toHaveBeenCalled();
    vi.advanceTimersByTime(LOST_FIELD_KEYS_MS);
    press();
    expect(shortcut).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', shortcut);
  });

  it('a field that stays keeps the keys', async () => {
    await open();
    const field = document.createElement('input');
    document.body.append(field);
    field.focus();
    sync.setDoc(server, diagram('b'), 'peer');
    settle();
    vi.advanceTimersByTime(0);
    expect(useUi.getState().toast).not.toBe(LOST_FIELD_NOTICE);
    field.remove();
  });
});
