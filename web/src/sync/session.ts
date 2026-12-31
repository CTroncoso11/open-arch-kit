import { IndexeddbPersistence, storeState } from 'y-indexeddb';
import { readAuthMessage } from 'y-protocols/auth';
import type { Awareness } from 'y-protocols/awareness';
import { messageAuth, WebsocketProvider } from 'y-websocket';
import { DOC_META, DOC_ROOT, type JsonObject } from 'oak-sync';
import * as Y from 'yjs';
import { cloud, CloudError, type DocRole } from '../api/cloud';
import { colorFor } from '../api/identity';
import type { EditableFormat, FileKind, LiveFile } from '../api/schemas';
import { codecFor, loadCodecs } from '../spec/codec';
import { docKind } from 'oak-format/engine/model/ops.js';
import { isPagesDoc } from 'oak-format/engine/model/pages.js';
import { MESSAGE_CURSOR, readSamples, type CursorSample } from '../../../src/cursors.ts';
import { CLOSE, MESSAGE_STORED, ROLE_RANK } from '../../../src/sync/protocol.ts';
import { collabTexts } from '../../../src/i18n/collab.ts';
import { useUi } from '../store/ui';
import { useComments } from '../store/comments';
import { dropCursor, moveCursor } from '../store/cursors';
import { collabLoaded, currentFileDoc, flushCollab, lockCollab, refreshCollabSave, useDoc } from '../store/doc';
import { usePresence } from '../store/presence';
import { usePreview } from '../store/preview';
import { markUnsent } from '../store/unsent-docs';
import { useWorkspace } from '../store/workspace';
import { bindDoc } from './binding';
import { dropLocalCopy, localCopyName, oldCopyOf } from './local-copies';
import { bindGestures, bindPresence, writeGesture, writePresence } from './presence';
import { setCursorReporter } from './cursor-port';
import { CursorSender } from './cursor-sender';
import { setGestureReporter } from './gesture-port';
import { setPresenceReporter } from './presence-port';
import { bindTextCursors } from './text-cursors';
import { accessOf, IDLE_SYNC, lossOf, nextStatus, useSync, type AccessLoss, type SyncStatus } from './status';
import { loadCloudUser } from './user';
import { sync } from './yjs';

/** A document of the collaborative server, as the document list gives it. */
export interface CloudDocRef {
  id: string;
  title: string;
  format: EditableFormat;
  role: DocRole;
  /** The list's type of the document: shown until its content arrives. */
  kind?: FileKind;
}

export interface OpenOptions {
  /** Someone renamed the document while it is open. */
  onTitle?: (title: string) => void;
  /** The server changed this session's role while the document was open (a share link revoked, a role changed). */
  onRole?: (role: DocRole) => void;
}

export interface ProviderEvents {
  status: (status: SyncStatus) => void;
  synced: (synced: boolean) => void;
  /** The socket closed: `code` is the server's close code (undefined when this tab closed it). */
  closed: (code: number | undefined) => void;
  /** The server refused a change of this tab (y-protocols auth «permission denied»). */
  denied: () => void;
  /** False while the database of the server did not take the last changes; true once it has them all. */
  stored: (stored: boolean) => void;
  /** Where the pointers of the others are now. */
  cursors: (samples: CursorSample[]) => void;
}

interface ProviderHandle {
  awareness: Awareness;
  /** Sends a message now; nothing while there is no connection. */
  send: (message: Uint8Array) => void;
  /** Stops reconnecting until connect(). */
  disconnect: () => void;
  connect: () => void;
  destroy: () => void;
}

type ProviderFactory = (url: string, room: string, doc: Y.Doc, on: ProviderEvents) => ProviderHandle;
type PersistenceFactory = (name: string, doc: Y.Doc, onLoaded: () => void) => { destroy: () => void };

const PROVIDER_STATUS: Record<'connected' | 'disconnected' | 'connecting', SyncStatus> = { connected: 'online', disconnected: 'offline', connecting: 'connecting' };

const websocketProvider: ProviderFactory = (url, room, doc, on) => {
  const provider = new WebsocketProvider(url, room, doc);
  provider.on('status', ({ status }) => on.status(PROVIDER_STATUS[status]));
  provider.on('sync', on.synced);
  provider.on('closed', () => on.status('offline'));
  provider.on('connection-close', (event) => on.closed(event?.code));
  provider.messageHandlers[messageAuth] = (_encoder, decoder) => readAuthMessage(decoder, doc, () => on.denied());
  provider.messageHandlers[MESSAGE_CURSOR] = (_encoder, decoder) => on.cursors(readSamples(decoder.arr.subarray(decoder.pos)));
  provider.messageHandlers[MESSAGE_STORED] = (_encoder, decoder) => on.stored(decoder.arr[decoder.pos] === 1);
  const send = (message: Uint8Array): void => {
    if (provider.wsconnected) provider.ws?.send(new Uint8Array(message));
  };
  return { awareness: provider.awareness, send, disconnect: () => provider.disconnect(), connect: () => provider.connect(), destroy: () => provider.destroy() };
};

/** y-indexeddb folds its rows into one only after a quiet second; leaving the tab folds them at once. */
const indexeddbPersistence: PersistenceFactory = (name, doc, onLoaded) => {
  const local = new IndexeddbPersistence(name, doc);
  let open = true;
  const loadOldCopy = async (): Promise<void> => {
    const oldName = await oldCopyOf(name);
    if (!oldName || !open) return;
    const old = new IndexeddbPersistence(oldName, doc);
    await old.whenSynced;
    // It waits for the rows just written to the new copy, so the old one never goes first.
    await storeState(local, true);
    if (open) await old.clearData();
  };
  void local.whenSynced.then(loadOldCopy).catch(() => undefined).then(onLoaded);
  const compact = (): void => {
    if (document.visibilityState === 'hidden') void storeState(local, true);
  };
  document.addEventListener('visibilitychange', compact);
  return {
    destroy: () => {
      open = false;
      document.removeEventListener('visibilitychange', compact);
      void local.destroy();
    },
  };
};

const locationWsBase = (): string => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`;

export interface SyncDeps {
  provider: ProviderFactory;
  persistence: PersistenceFactory;
  wsBase: () => string;
}

const deps: SyncDeps = { provider: websocketProvider, persistence: indexeddbPersistence, wsBase: locationWsBase };

/** Replaces how the socket, the browser copy and the server address are made (tests use fakes). */
export function configureSync(next: Partial<SyncDeps>): void {
  Object.assign(deps, next);
}

/** A socket opened ahead that no session took by then closes. */
export const AHEAD_MS = 15_000;

interface Ahead {
  docId: string;
  ydoc: Y.Doc;
  provider: ProviderHandle;
  /** Hands the socket over: `on` hears what happens from now on. Returns what it has to be told of what happened before. */
  take: (on: ProviderEvents) => () => void;
  drop: () => void;
}

let ahead: Ahead | undefined;

/**
 * Opens the socket of a document before the rest of what its session needs is there: it is the slowest part of opening
 * one. openCloudDoc takes it with what it received. One that fails is dropped, and the session opens its own.
 */
export function connectAhead(docId: string): void {
  ahead?.drop();
  const ydoc = new Y.Doc();
  let status: SyncStatus = 'connecting';
  let synced = false;
  let stored = true;
  let taker: ProviderEvents | undefined;
  const provider = deps.provider(`${deps.wsBase()}/sync`, docId, ydoc, {
    status(next) {
      status = next;
      if (next !== 'online') stored = true;
      taker?.status(next);
    },
    synced(next) {
      synced = next;
      taker?.synced(next);
    },
    closed: (code) => (taker ? taker.closed(code) : opened.drop()),
    denied: () => taker?.denied(),
    stored(next) {
      stored = next;
      taker?.stored(next);
    },
    cursors: (samples) => taker?.cursors(samples),
  });
  const forget = (): void => {
    clearTimeout(timer);
    if (ahead === opened) ahead = undefined;
  };
  const opened: Ahead = {
    docId,
    ydoc,
    provider,
    take(on) {
      forget();
      taker = on;
      return () => {
        on.status(status);
        if (!stored) on.stored(false);
        if (synced) on.synced(true);
      };
    },
    drop() {
      if (ahead !== opened) return;
      forget();
      provider.destroy();
      ydoc.destroy();
    },
  };
  const timer = setTimeout(opened.drop, AHEAD_MS);
  ahead = opened;
}

interface Session {
  stop: () => void;
}

let session: Session | undefined;
let generation = 0;

type OpenDocListener = (ydoc: Y.Doc | undefined) => void;
const openDocListeners = new Set<OpenDocListener>();
let openDoc: Y.Doc | undefined;

function setOpenDoc(ydoc: Y.Doc | undefined): void {
  openDoc = ydoc;
  for (const listener of openDocListeners) listener(ydoc);
}

/** Calls `listener` with the open shared document now and whenever another one opens or it closes (undefined). */
export function subscribeOpenDoc(listener: OpenDocListener): () => void {
  openDocListeners.add(listener);
  listener(openDoc);
  return () => openDocListeners.delete(listener);
}

/** A close the server chose (document deleted, access revoked) asks at once; other drops ask at most this often. */
export const ACCESS_CHECK_MS = 10_000;
const DELIBERATE_CLOSE = new Set<number>([CLOSE.gone, CLOSE.policy]);
/** After a change that was too big, how long the person has to stop editing before the socket tries with what is left. */
export const SMALLER_MS = 1000;
/** Size of the document as a new reader of it has it. In this tab the undo history also keeps what was deleted. */
function bytesWithoutDeleted(ydoc: Y.Doc): number {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(ydoc));
  const { length } = Y.encodeStateAsUpdate(copy);
  copy.destroy();
  return length;
}

const LOCAL_COPY_WAIT_MS = 3000;
/** A second refusal this soon after reopening from the server's copy stops the socket for good: never a reconnect loop. */
export const REFUSAL_RETRY_MS = 10_000;

/** What the canvas showed belongs to the document left behind: nobody else may see it. */
function clearPreview(): void {
  usePreview.setState({ html: undefined, file: undefined, page: '', meta: undefined, diagnostics: [], error: undefined });
}

function kindOf(doc: ReturnType<typeof currentFileDoc>, fallback: FileKind): FileKind {
  if (!doc) return fallback;
  return isPagesDoc(doc) ? 'pages' : (docKind(doc) ?? fallback);
}

/** Keeps the workspace listing the open document, so the views that read the current file (its kind) keep working. */
function showInWorkspace(file: string, doc: CloudDocRef): { stop: () => void; retitle: (title: string) => void } {
  let title = doc.title;
  const show = (force = false): void => {
    const parsed = currentFileDoc();
    const { loading } = useDoc.getState();
    const shown = useWorkspace.getState().files.find((f) => f.path === file);
    const next: LiveFile = { path: file, kind: kindOf(parsed, shown?.kind ?? doc.kind ?? 'flow'), format: doc.format, title, valid: parsed !== undefined || loading };
    if (!force && shown?.kind === next.kind && shown.valid === next.valid) return;
    useWorkspace.setState({ files: [next], current: file, ready: true });
  };
  show(true);
  const stop = useDoc.subscribe((s, prev) => {
    if (s.text !== prev.text || s.loading !== prev.loading) show();
  });
  return {
    stop,
    retitle(next) {
      title = next;
      show(true);
    },
  };
}

/** The diagram kept in this browser for `docId` (undefined when there is none): a last copy of a document that is gone. */
export function readLocalCopy(docId: string): Promise<JsonObject | undefined> {
  const ydoc = new Y.Doc();
  return new Promise((resolve) => {
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      clearTimeout(timeout);
      const doc = ydoc.getMap(DOC_ROOT).size > 0 ? sync.readDoc(ydoc) : undefined;
      local.destroy();
      ydoc.destroy();
      resolve(doc);
    };
    const timeout = setTimeout(finish, LOCAL_COPY_WAIT_MS);
    const local = deps.persistence(localCopyName(docId), ydoc, () => queueMicrotask(finish));
  });
}

/** Opens a document of the collaborative server: local copy, live socket, presence, and the doc store bound to it. */
export function openCloudDoc(doc: CloudDocRef, options: OpenOptions = {}): Promise<void> {
  return startSession(doc, options, undefined);
}

/** `refusedAt`: when the server refused a change of the session this one replaces. */
async function startSession(doc: CloudDocRef, options: OpenOptions, refusedAt: number | undefined): Promise<void> {
  closeCloudDoc();
  clearPreview();
  const ticket = generation;
  const [user] = await Promise.all([loadCloudUser(), loadCodecs()]);
  if (ticket !== generation) return;

  const file = `${doc.id}.${doc.format}`;
  if (ahead?.docId !== doc.id) ahead?.drop();
  const early = ahead;
  const ydoc = early?.ydoc ?? new Y.Doc();
  const access = accessOf(doc.role);
  useSync.setState({ docId: doc.id, role: doc.role, access, status: 'connecting', synced: false });
  const connected = (): boolean => {
    const s = useSync.getState();
    return s.status === 'online' && s.synced;
  };
  /** This tab changed the shared document while it was not synced: the server may not have those changes yet. */
  let unsent = false;
  /** The list of diagrams keeps the note of it, also after this tab is closed. */
  const setUnsent = (next: boolean): void => {
    unsent = next;
    markUnsent(doc.id, next);
  };
  /** False while the server says that its database did not take the last changes. */
  let isStored = true;
  /** Size of the document when the server refused it for its size. */
  let refusedBytes: number | undefined;
  let smallerTimer: ReturnType<typeof setTimeout> | undefined;
  const onUpdate = (_update: Uint8Array, _origin: unknown, _doc: Y.Doc, tr: Y.Transaction): void => {
    if (tr.local && refusedBytes !== undefined) {
      clearTimeout(smallerTimer);
      smallerTimer = setTimeout(tryIfSmaller, SMALLER_MS);
    }
    if (!tr.local || unsent || connected()) return;
    setUnsent(true);
    refreshCollabSave();
  };
  ydoc.on('update', onUpdate);
  let history: Y.UndoManager | undefined;
  const unbind = bindDoc(ydoc, { file, access, online: () => (connected() && isStored) || !unsent, onHistory: (made) => (history = made) });
  /** A document with content stops loading when the binding shows it, never before (an empty text would be drawn). */
  const loadedEmpty = (): void => {
    if (ydoc.getMap(DOC_ROOT).size === 0) collabLoaded();
  };
  const local = deps.persistence(localCopyName(doc.id), ydoc, () => undefined);
  const setStatus = (next: SyncStatus): void => {
    if (next !== 'online') isStored = true;
    // The socket of a full or refused document opens on each try, and then closes: only a sync means it is in.
    if (next === 'online' && (useSync.getState().full || useSync.getState().tooBig)) return;
    const status = nextStatus(useSync.getState().status, next);
    useSync.setState(status === 'online' ? { status } : { status, synced: false });
    useWorkspace.setState({ online: status === 'online' });
    refreshCollabSave();
  };
  let lastCheck = -Infinity;
  let checking = false;
  let refusing = false;
  const lose = (loss: AccessLoss): void => {
    if (ticket !== generation || useSync.getState().lost) return;
    provider.disconnect();
    lockCollab();
    useSync.setState({ lost: loss, access: 'view' });
    setStatus('offline');
  };
  /**
   * The server does not take this tab's changes for their size, and sending them again gives the same answer. The
   * socket stops and the changes stay in this browser, where the person can make them smaller.
   */
  const refuseSize = (): void => {
    if (ticket !== generation || useSync.getState().lost) return;
    provider.disconnect();
    refusedBytes = bytesWithoutDeleted(ydoc);
    setUnsent(true);
    useSync.setState({ tooBig: true });
    setStatus('offline');
    useUi.getState().notify(collabTexts().access.tooBig, 'bad');
  };
  const tryIfSmaller = (): void => {
    if (refusedBytes === undefined || ticket !== generation || useSync.getState().lost) return;
    if (bytesWithoutDeleted(ydoc) >= refusedBytes) return;
    refusedBytes = undefined;
    // The history holds the big part that the person took out, and it would go to the server again.
    history?.clear();
    Y.tryGc(Y.createDeleteSetFromStructStore(ydoc.store), ydoc.store, () => true);
    provider.connect();
  };
  /**
   * Opens the document again from the server's copy with the role the server gives now. The browser copy goes first:
   * it may hold changes the new role cannot send, which the socket would send again on every reconnect. Text the
   * server never took is kept to download.
   */
  const reopen = async (role: DocRole, refused: number | undefined): Promise<void> => {
    const text = useDoc.getState().text;
    const lower = ROLE_RANK[role] < ROLE_RANK[doc.role];
    closeCloudDoc();
    dropLocalCopy(doc.id);
    await startSession({ ...doc, role }, options, refused);
    if (useSync.getState().docId !== doc.id) return;
    if (role !== doc.role) options.onRole?.(role);
    if (refused !== undefined || lower) useSync.setState({ refused: { role, text } });
  };
  const lossOfError = (err: unknown): AccessLoss | undefined => (err instanceof CloudError ? lossOf(err.status) : undefined);
  /**
   * The socket refuses a document that is gone without saying why (a failed upgrade): the REST answer tells, with the
   * role. The REST answer hides a document the session may not see as missing: after an access close it was revoked.
   */
  const checkAccess = async (now: boolean, accessClosed = false): Promise<void> => {
    if (checking || (!now && Date.now() - lastCheck < ACCESS_CHECK_MS)) return;
    checking = true;
    lastCheck = Date.now();
    try {
      const fresh = await cloud.doc(doc.id);
      if (ticket === generation && !refusing && fresh.role !== doc.role) await reopen(fresh.role, undefined);
    } catch (err) {
      const loss = lossOfError(err);
      if (loss) lose(accessClosed && loss === 'deleted' ? 'revoked' : loss);
    } finally {
      checking = false;
    }
  };
  /** The server refused a change of this tab: stop the socket at once, then reopen with the role it gives now. */
  const refuse = async (): Promise<void> => {
    if (refusing || ticket !== generation || useSync.getState().lost) return;
    refusing = true;
    provider.disconnect();
    setStatus('offline');
    const now = Date.now();
    if (refusedAt !== undefined && now - refusedAt < REFUSAL_RETRY_MS) {
      dropLocalCopy(doc.id);
      return lose('refused');
    }
    try {
      const fresh = await cloud.doc(doc.id);
      if (ticket === generation) await reopen(fresh.role, now);
    } catch (err) {
      lose(lossOfError(err) ?? 'refused');
    }
  };
  const events: ProviderEvents = {
    status: setStatus,
    synced(synced) {
      if (synced && (useSync.getState().full || useSync.getState().tooBig)) {
        useSync.setState({ full: undefined, tooBig: undefined });
        setStatus('online');
      }
      useSync.setState({ synced });
      if (synced) {
        setUnsent(!isStored);
        loadedEmpty();
        // The server forgot this tab, and takes its state again only with a newer clock.
        provider.awareness.setLocalState(provider.awareness.getLocalState());
        cursors.resume();
      }
      refreshCollabSave();
    },
    closed(code) {
      if (code === CLOSE.full) return void useSync.setState({ full: true });
      if (code === CLOSE.tooBig) return refuseSize();
      if (code !== undefined && !refusing) void checkAccess(DELIBERATE_CLOSE.has(code), code === CLOSE.policy);
    },
    stored(stored) {
      isStored = stored;
      if (!stored) setUnsent(true);
      else if (connected()) setUnsent(false);
      refreshCollabSave();
    },
    denied: () => void refuse(),
    cursors(samples) {
      for (const { client, state, ...at } of samples) {
        if (client === ydoc.clientID) continue;
        if (state === 'gone') dropCursor(String(client));
        else moveCursor(String(client), { ...at, rest: state === 'rest' });
      }
    },
  };
  const catchUp = early?.take(events);
  const provider = early?.provider ?? deps.provider(`${deps.wsBase()}/sync`, doc.id, ydoc, events);
  const cursors = new CursorSender({ client: ydoc.clientID, send: provider.send, people: () => provider.awareness.getStates().size });
  /** The browser knows it lost the network long before the socket times out: say so at once, and resync on return. */
  const goOffline = (): void => {
    if (useSync.getState().lost) return;
    provider.disconnect();
    setStatus('offline');
  };
  const goOnline = (): void => {
    if (!useSync.getState().lost && refusedBytes === undefined) provider.connect();
  };
  window.addEventListener('offline', goOffline);
  window.addEventListener('online', goOnline);

  const before = usePresence.getState().me;
  const userId = user?.id ?? `anon-${ydoc.clientID}`;
  const identity = { name: user?.name ?? before.name, color: colorFor(userId) };
  usePresence.setState({ me: identity });
  writePresence(provider.awareness, userId, { ...identity, selection: [], page: null });
  const stopPresence = bindPresence(provider.awareness, file);
  const stopGestures = bindGestures(provider.awareness, file);
  const stopCursors = bindTextCursors(provider.awareness, ydoc, codecFor(file).format, file);
  const workspace = showInWorkspace(file, doc);
  const meta = ydoc.getMap(DOC_META);
  let title = doc.title;
  const onMeta = (): void => {
    const next = meta.get('title');
    if (typeof next !== 'string' || !next || next === title) return;
    title = next;
    workspace.retitle(next);
    options.onTitle?.(next);
  };
  meta.observe(onMeta);
  setPresenceReporter((body) => writePresence(provider.awareness, userId, body));
  setCursorReporter({ move: (point) => cursors.move(point), look: (view) => cursors.look(view) });
  setGestureReporter((frame) => writeGesture(provider.awareness, frame));
  useComments.getState().setSigner(user?.name);
  window.addEventListener('pagehide', flushCollab);
  setOpenDoc(ydoc);

  session = {
    stop() {
      setOpenDoc(undefined);
      clearTimeout(smallerTimer);
      flushCollab();
      window.removeEventListener('pagehide', flushCollab);
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
      meta.unobserve(onMeta);
      ydoc.off('update', onUpdate);
      useComments.getState().setSigner(undefined);
      setPresenceReporter(undefined);
      setCursorReporter(undefined);
      cursors.stop();
      setGestureReporter(undefined);
      workspace.stop();
      stopCursors();
      stopGestures();
      stopPresence();
      provider.destroy();
      local.destroy();
      unbind();
      ydoc.destroy();
      const { lost } = useSync.getState();
      if (lost === 'deleted' || lost === 'revoked' || lost === 'refused') dropLocalCopy(doc.id);
      usePresence.setState({ me: before });
      useSync.setState(IDLE_SYNC);
      useWorkspace.setState({ files: [], current: undefined, online: false });
      clearPreview();
    },
  };
  catchUp?.();
}

/** Leaves the open collaborative document (also cancels one still opening). */
export function closeCloudDoc(): void {
  generation++;
  const open = session;
  session = undefined;
  open?.stop();
}
