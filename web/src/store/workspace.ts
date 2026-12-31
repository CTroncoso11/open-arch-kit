import { create } from 'zustand';
import { api } from '../api/client';
import { errorText } from '../api/errors';
import { holdWhileRecent } from '../api/live-tabs';
import { PANEL_CLIENT_ID } from '../api/panel';
import type { ChangeEvent, FileKind, LiveFile, Vocab } from '../api/schemas';
import { isGraphKind } from 'oak-format/engine/model/graph.js';
import type { VisualKind } from 'oak-format/engine/model/model.js';
import { docKind } from 'oak-format/engine/model/ops.js';
import { isCollab, isCollabMode, useMode } from '../sync/mode';
import { shellTexts } from '../../../src/i18n/shell.ts';
import { settleSave, useDoc, useEditable, useView } from './doc';
import { useUi } from './ui';
import { watchLeave } from './leave';
import { KEYS, parsedOf, readLocal, writeLocal } from './browser-storage';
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
  /** Shows a file without asking about the one that is open: people go through `switchFile`. */
  select: (path: string) => void;
  /** Asks the server for the tech catalog once (both modes: the palette, the inspector and code completion need it). */
  loadVocab: () => void;
  start: () => () => void;
}

/** The catalog request in flight, so two callers share it. */
let vocabRequest: Promise<void> | undefined;

/** The file of the address; undefined also for an address written by hand that cannot be read. */
function fromHash(): string | undefined {
  try {
    return decodeURIComponent(location.hash.slice(1)) || undefined;
  } catch {
    return undefined;
  }
}

const RECENT_MAX = 8;

function readRecent(): Record<string, string[]> {
  const raw = parsedOf(readLocal(KEYS.recent));
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).map(([dir, list]) => [dir, Array.isArray(list) ? list.filter((p): p is string => typeof p === 'string') : []]));
}

/** Files of `dir` the user opened, most recent first. */
export const recentFiles = (dir: string): string[] => readRecent()[dir] ?? [];

function rememberRecent(dir: string, path: string): void {
  const all = readRecent();
  all[dir] = [path, ...(all[dir] ?? []).filter((p) => p !== path)].slice(0, RECENT_MAX);
  writeLocal(KEYS.recent, JSON.stringify(all));
}

/** The listing after a change event: the changed paths leave it and come back with their new entries. */
export function mergeFiles(files: readonly LiveFile[], changed: readonly string[], entries: readonly LiveFile[]): LiveFile[] {
  const gone = new Set(changed);
  return [...files.filter((f) => !gone.has(f.path)), ...entries].sort((a, b) => a.path.localeCompare(b.path));
}

/** The open file has changes that no save has written. */
const hasUnsaved = (path: string): boolean => useDoc.getState().file === path && useDoc.getState().saveState !== 'saved';

/** Shows a new listing; leaves a file that is gone, and on the first listing reopens the last file opened here. */
function showFiles(listed: LiveFile[]): void {
  const { dir, files: before, current, ready, select } = useWorkspace.getState();
  // A file deleted under unsaved changes stays open, as a conflict: leaving it would lose them.
  const gone = current && !listed.some((f) => f.path === current) && hasUnsaved(current) ? before.filter((f) => f.path === current) : [];
  if (gone.length > 0) useDoc.setState({ diskConflict: true });
  const files = mergeFiles(listed, [], gone);
  const exists = (path: string): boolean => files.some((f) => f.path === path);
  const next = current && exists(current) ? current : ready ? undefined : recentFiles(dir).find(exists);
  useWorkspace.setState({ files, ready: true });
  if (next !== current || (next && useDoc.getState().file !== next)) select(next ?? '');
}

/** The last change of file asked for: one that waited for a save gives way to it. */
let switching = 0;

/**
 * The only way for a person to go to another file ('': the start screen): the open one is saved first, and what cannot be
 * saved is asked. False when the open file stays.
 */
export async function switchFile(path: string): Promise<boolean> {
  const turn = ++switching;
  const { current, select } = useWorkspace.getState();
  if (path === (current ?? '')) {
    setHash(current);
    return true;
  }
  if (current && hasUnsaved(current)) {
    await settleSave();
    if (turn !== switching) return false;
    if (hasUnsaved(current) && !confirm(shellTexts().files.discard(current))) {
      setHash(useWorkspace.getState().current);
      return false;
    }
  }
  select(path);
  return true;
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
    if (useDoc.getState().file === path) return;
    useDoc
      .getState()
      .open(path)
      .catch((err: unknown) => {
        if (get().current !== path) return;
        setHash(undefined);
        set({ current: undefined });
        useUi.getState().notify(shellTexts().files.openFailed(path, errorText(err)), 'bad');
      });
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
        void switchFile(fromHash() ?? '');
      };
      window.addEventListener('hashchange', onHash);
      // A file that was deleted leaves the list only when the person chose what happens to its changes.
      const stopConflict = useDoc.subscribe((s, prev) => {
        if (prev.diskConflict && !s.diskConflict && s.file === get().current) void get().refresh().catch(() => undefined);
      });
      const stopLeave = watchLeave(() => get().online, (file) => get().current === file);
      const stop = holdWhileRecent(() => api.events(
        (event) => {
          onFilesChanged(event);
          if (event.client === PANEL_CLIENT_ID) return;
          const doc = useDoc.getState();
          const agent = event.by === 'agent' ? (event.summary ?? '') : undefined;
          if (doc.file && event.files.includes(doc.file)) void doc.onDiskChange(agent).catch(() => undefined);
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
        stopConflict();
        stopLeave();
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
