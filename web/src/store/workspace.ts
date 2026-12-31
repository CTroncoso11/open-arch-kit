import { create } from 'zustand';
import { api } from '../api/client';
import { holdWhileRecent } from '../api/live-tabs';
import { PANEL_CLIENT_ID } from '../api/panel';
import type { ChangeEvent, FileKind, LiveFile, Vocab } from '../api/schemas';
import { isGraphKind } from 'oak-format/engine/model/graph.js';
import type { VisualKind } from 'oak-format/engine/model/model.js';
import { docKind } from 'oak-format/engine/model/ops.js';
import { isCollab, isCollabMode, useMode } from '../sync/mode';
import { useDoc, useEditable, useView } from './doc';
import { usePresence } from './presence';
import { cursorPending } from './cursors';
import { useGestures } from './gestures';

interface WorkspaceState {
  dir: string;
  files: LiveFile[];
  /** undefined: the start screen. */
  current: string | undefined;
  /** True once the first file listing arrived (before that neither the start screen nor a file is shown). */
  ready: boolean;
  online: boolean;
  vocab: Vocab | undefined;
  refresh: () => Promise<void>;
  select: (path: string) => void;
  /** Asks the server for the tech catalog once (both modes: the palette, the inspector and code completion need it). */
  loadVocab: () => void;
  start: () => () => void;
}

/** The catalog request in flight, so two callers share it. */
let vocabRequest: Promise<void> | undefined;

const fromHash = (): string | undefined => decodeURIComponent(location.hash.slice(1)) || undefined;

const RECENT_KEY = 'oak-recent';
const RECENT_MAX = 8;

function readRecent(): Record<string, string[]> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '{}');
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).map(([dir, list]) => [dir, Array.isArray(list) ? list.filter((p): p is string => typeof p === 'string') : []]));
  } catch {
    return {};
  }
}

/** Files of `dir` the user opened, most recent first. */
export const recentFiles = (dir: string): string[] => readRecent()[dir] ?? [];

function rememberRecent(dir: string, path: string): void {
  const all = readRecent();
  all[dir] = [path, ...(all[dir] ?? []).filter((p) => p !== path)].slice(0, RECENT_MAX);
  localStorage.setItem(RECENT_KEY, JSON.stringify(all));
}

/** The listing after a change event: the changed paths leave it and come back with their new entries. */
export function mergeFiles(files: readonly LiveFile[], changed: readonly string[], entries: readonly LiveFile[]): LiveFile[] {
  const gone = new Set(changed);
  return [...files.filter((f) => !gone.has(f.path)), ...entries].sort((a, b) => a.path.localeCompare(b.path));
}

/** Shows a new listing; leaves a file that is gone, and on the first listing reopens the last file opened here. */
function showFiles(files: LiveFile[]): void {
  const { dir, current, ready, select } = useWorkspace.getState();
  const exists = (path: string): boolean => files.some((f) => f.path === path);
  const next = current && exists(current) ? current : ready ? undefined : recentFiles(dir).find(exists);
  useWorkspace.setState({ files, ready: true });
  if (next !== current || (next && useDoc.getState().file !== next)) select(next ?? '');
}

/** A change event updates the list by itself; only an event without entries (or before the first listing) asks for it again. */
function onFilesChanged(event: ChangeEvent): void {
  const { ready, files, refresh } = useWorkspace.getState();
  if (event.entries && ready) showFiles(mergeFiles(files, event.files, event.entries));
  else void refresh().catch(() => undefined);
}

function setHash(path: string | undefined): void {
  if (fromHash() === path) return;
  history.replaceState(null, '', path ? `#${encodeURIComponent(path)}` : `${location.pathname}${location.search}`);
}

export const useWorkspace = create<WorkspaceState>()((set, get) => ({
  dir: '',
  files: [],
  current: fromHash(),
  ready: false,
  online: false,
  vocab: undefined,

  async refresh() {
    if (isCollab()) return;
    const { dir, files } = await api.files();
    set({ dir });
    showFiles(files);
  },

  select(path) {
    if (isCollab()) return set({ current: path || undefined });
    setHash(path || undefined);
    if (!path) return set({ current: undefined });
    set({ current: path });
    const dir = get().dir;
    if (get().ready) rememberRecent(dir, path);
    if (useDoc.getState().file !== path) void useDoc.getState().open(path);
  },

  loadVocab() {
    if (get().vocab) return;
    vocabRequest ??= api
      .vocab()
      .then(
        (vocab) => set({ vocab }),
        () => undefined,
      )
      .finally(() => {
        vocabRequest = undefined;
      });
  },

  start() {
    get().loadVocab();
    const watchFiles = (): (() => void) => {
      let listing = get().refresh().catch(() => undefined);
      let connected = false;
      const onHash = (): void => {
        const h = fromHash();
        if (h !== get().current) get().select(h ?? '');
      };
      window.addEventListener('hashchange', onHash);
      const stop = holdWhileRecent(() => api.events(
        (event) => {
          onFilesChanged(event);
          if (event.client === PANEL_CLIENT_ID) return;
          const doc = useDoc.getState();
          const agent = event.by === 'agent' ? (event.summary ?? '') : undefined;
          if (doc.file && event.files.includes(doc.file)) void doc.onDiskChange(agent);
          else if (agent !== undefined && event.files[0]) doc.noteAgentChange(event.files[0], agent);
        },
        (online) => {
          if (online) {
            usePresence.getState().reset();
            useGestures.getState().reset();
            const reconnected = connected;
            connected = true;
            // What changed on disk with no stream was not told.
            if (reconnected) void useDoc.getState().onDiskChange().catch(() => undefined);
            listing = listing.then(() => (reconnected || !get().ready ? get().refresh() : undefined)).catch(() => undefined);
          }
          set({ online });
        },
        PANEL_CLIENT_ID,
        (event) => {
          usePresence.getState().apply(event);
          if (event.type === 'leave') useGestures.getState().drop(event.clientId);
        },
        (message) => useGestures.getState().receive(message.clientId, message.file, message.frame, Date.now(), cursorPending(message.clientId)),
      ));
      return () => {
        stop();
        window.removeEventListener('hashchange', onHash);
      };
    };
    let stopFiles = isCollab() ? undefined : watchFiles();
    const stopMode = useMode.subscribe((s) => {
      if (!stopFiles || !isCollabMode(s.mode)) return;
      stopFiles();
      stopFiles = undefined;
    });
    return () => {
      stopMode();
      stopFiles?.();
    };
  },
}));

export const useCurrentFile = (): LiveFile | undefined => useWorkspace((s) => s.files.find((f) => f.path === s.current));

/** The open file's type, or for a pages document the type of its active inline page (undefined for a page from another file). */
export function useViewKind(): FileKind | undefined {
  const file = useCurrentFile();
  const view = useView();
  if (file?.kind !== 'pages') return file?.kind;
  return view?.kind === 'inline' ? docKind(view.doc) : undefined;
}

/** The shown diagram's graph type when the canvas, palette and inspector may change it (.json / .oak), else undefined. */
export function useEditableKind(): VisualKind | undefined {
  const kind = useViewKind();
  const editable = useEditable();
  return editable && isGraphKind(kind) ? kind : undefined;
}
