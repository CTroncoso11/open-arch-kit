import { useMemo } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { ApiError, api, saveBody } from '../api/client';
import { errorText } from '../api/errors';
import { codecFor, formatOf, loadCodecs, type Codec } from '../spec/codec';
import { detachOrphans, onlyCommentsChanged } from 'oak-format/engine/model/comments.js';
import { definitionsFor } from 'oak-format/engine/model/look/definitions.js';
import { resolvedView, type ResolvedDoc } from 'oak-format/engine/model/look/resolve.js';
import type { Box, JsonObject } from 'oak-format/engine/model/model.js';
import { movedIds } from 'oak-format/engine/model/ops.js';
import { activePage, editView, isPagesDoc, viewOf, type DocView } from 'oak-format/engine/model/pages.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { KEYS, keptFields } from './browser-storage';
import { takeKeptPage } from './kept-page';
import { pageIn } from './page-address';
import { useUi } from './ui';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import type { PatchOptions } from '../../../src/json-patch.ts';
import { shellTexts } from '../../../src/i18n/shell.ts';

export type SaveState = 'saved' | 'dirty' | 'saving' | 'error';
/** Whether a change is an undo step of its own or goes on with the last one. */
export type StepMode = 'push' | 'coalesce';
export type HistoryMode = StepMode | 'skip';
/** What this session may change: everything, only the comments (shared «comment» role) or nothing (shared «view» role). */
export type DocAccess = 'edit' | 'comment' | 'view';

const HISTORY_CAP = 100;
const COALESCE_MS = 800;
const AUTOSAVE_MS = 700;
/** The browser lets 64 KB in all outlive a page; the rest is room for the headers and the small reports of this tab. */
export const LEAVE_BYTES = 60_000;
/** In a document slow to convert, typing reaches the shared document this long after the last key. */
export const COLLAB_PUSH_MS = 200;
/** In the others it goes out at once, and at most this often while it goes on. */
export const TYPING_PUSH_MS = 50;
/** A push that takes longer than this would be felt under the keys. */
export const PUSH_BUDGET_MS = 12;
const LOCKED_NOTICE: Record<Exclude<DocAccess, 'edit'>, string> = {
  view: panelTexts().doc.viewOnly,
  comment: panelTexts().doc.commentOnly,
};
const COMPARING_NOTICE = panelTexts().doc.comparing;
const LOCKED_NOTICE_MS = 4000;

/** A write made by the agent (MCP canvas_edit). before/after are set when it replaced the open document, so it can be undone. */
interface AgentChange {
  file: string;
  summary: string;
  before?: string;
  after?: string;
}

interface DocState {
  file: string | undefined;
  /** The text the canvas shows (in a shared document, the last one that parses unless this tab is typing it). */
  text: string;
  /** A shared document's shared text, as everyone types it (undefined in file mode and before anyone types). */
  code: string | undefined;
  saved: string;
  past: string[];
  future: string[];
  lastPush: number;
  /** Edits made in one go (a connection, a drop, a delete…) so far: their drawing does not wait, as the one of typing does. */
  steps: number;
  autosave: boolean;
  saveState: SaveState;
  saveError: string | undefined;
  diskConflict: boolean;
  loading: boolean;
  agentChange: AgentChange | undefined;
  /** Active page of a pages document (undefined: the first one). */
  page: string | undefined;
  /** What the interface lets this session change: `view` while comparing, else the session's own access. */
  access: DocAccess;
  /** A saved version is on screen next to the diagram: every change is turned away until the comparison ends. */
  comparing: boolean;
  setPage: (page: string | undefined) => void;
  open: (file: string) => Promise<void>;
  setText: (text: string, mode?: HistoryMode) => void;
  /**
   * Edits the diagram on the canvas (the active page of a pages document) as one undo step. Pass the canvas `boxes` the
   * edit pins unmoved nodes at: a shared document then keeps the positions it really moves when a concurrent pin wins.
   */
  edit: (fn: (doc: JsonObject) => JsonObject | undefined, mode?: HistoryMode, boxes?: Record<string, Box>) => boolean;
  /** Edits the whole file (pages themselves: add, rename, reorder, delete). */
  editFile: (fn: (doc: JsonObject) => JsonObject | undefined, mode?: HistoryMode) => boolean;
  /** Replaces the whole file with `doc` as one undo step, even when the current text does not parse. */
  replace: (doc: JsonObject) => boolean;
  undo: () => void;
  redo: () => void;
  persist: () => Promise<void>;
  setAutosave: (on: boolean) => void;
  /** Reloads the open file after an external write; pass the agent's summary when the write came from canvas_edit. */
  onDiskChange: (agentSummary?: string) => Promise<void>;
  noteAgentChange: (file: string, summary: string) => void;
  undoAgent: () => Promise<void>;
  dismissAgent: () => void;
  resolveConflict: (keep: 'disk' | 'mine') => Promise<void>;
}

/** A node whose position a local edit really moved (not only pinned), in the diagram of `page` (undefined: the file's own). */
export interface MovedNode {
  page: string | undefined;
  id: string;
}

/** Typed text that is not in the shared diagram yet: waiting for a pause in the typing, or not parsing. */
type TypedState = 'converting' | 'invalid';

/** A live collaborative document behind the store: edits go to it, and its history replaces past/future. */
export interface CollabLink {
  access: DocAccess;
  /** True while the server has every local change. */
  online: () => boolean;
  push: (doc: JsonObject, moved: readonly MovedNode[]) => void;
  /** Local edits started: remember the shared document the text shows, the base the next push is merged against. */
  hold: () => void;
  undo: () => void;
  redo: () => void;
  /**
   * The code panel typed `next` over `prev`: it goes into the shared text letter by letter. Without it, typed text is
   * parsed and pushed like any other edit.
   */
  type?: (next: string, prev: string) => void;
  /** Turns typed text waiting for a pause into diagram changes now. */
  flush?: () => void;
  typed?: () => TypedState | undefined;
}

let autosaveTimer: ReturnType<typeof setTimeout> | undefined;
let lastWrite: string | undefined;
/** The file save in flight: the next one waits for it, so its base is the text that save wrote. */
let fileSave: Promise<void> | undefined;
/** The text the save in flight writes: while it runs, the disk can hold it already or not yet. */
let writing: string | undefined;
/** Counts the files opened: what started with one never ends in another, nor in a later opening of the same one. */
let openings = 0;
let collab: CollabLink | undefined;
/** The text holds local edits not pushed yet (waiting for the pause, or not parsing), so remote changes must not replace them. */
let unpushed = false;
let pushTimer: ReturnType<typeof setTimeout> | undefined;
let lastSend = -Infinity;
/** Pushes in a row over the budget: one alone is the computer busy with something else. */
let slowPushes = 0;
let lockedNoticeAt = -Infinity;
/** What the edit being committed really moved, and what the edits not pushed yet moved. */
let editMoves: MovedNode[] = [];
let queuedMoves: MovedNode[] = [];

/** A .oak file is read and written only once its language is loaded (its own chunk, fetched on demand). */
const codecsFor = (file: string): Promise<void> | undefined => (formatOf(file) === 'oak' ? loadCodecs() : undefined);

/** What the file holds on the disk; undefined when it is not there any more. */
const diskText = (file: string): Promise<string | undefined> =>
  api.source(file).catch((err: unknown) => {
    if (err instanceof ApiError && err.status === 404) return undefined;
    throw err;
  });

/** The access the session has now: a shared document's (which can drop while open), else full. */
const sessionAccess = (): DocAccess => collab?.access ?? 'edit';

function collabSaveState(link: CollabLink): SaveState {
  if (!link.online()) return 'dirty';
  const typed = link.typed?.();
  if (!unpushed && typed === undefined) return 'saved';
  return pushTimer === undefined && typed !== 'converting' ? 'dirty' : 'saving';
}

type PendingWork = 'none' | 'unsaved' | 'sending';

/** What closing the page now would lose. Shared text that does not parse is in the shared document already. */
export function pendingWork(): PendingWork {
  if (!collab) return useDoc.getState().saveState === 'saved' ? 'none' : 'unsaved';
  if (!collab.online()) return 'sending';
  return unpushed || collab.typed?.() === 'converting' ? 'unsaved' : 'none';
}

/** Lets the save in flight end, and saves what autosave would save later: whoever leaves the file then reads `saveState`. */
export async function settleSave(): Promise<void> {
  await fileSave;
  // What is typed while a save runs needs another one.
  for (let tries = 0; tries < 3; tries++) {
    const s = useDoc.getState();
    if (s.saveState === 'saved' || !s.autosave || s.diskConflict || !currentFileDoc()) return;
    await s.persist();
    if (useDoc.getState().saveState === 'error') return;
  }
}

/**
 * The requests that keep the unsaved text when the page goes away, or undefined when they cannot. A save in flight can
 * die with the page before or after it wrote, so there is one request for each text the disk can hold: the server takes
 * only the one whose base is on the disk.
 */
function leaveBodies(): string[] | undefined {
  const { file, text, saved, autosave, diskConflict, loading } = useDoc.getState();
  if (collab || !file || loading || !autosave || diskConflict || !currentFileDoc()) return undefined;
  const bases = writing === undefined || writing === text ? [saved] : [saved, writing];
  if (bases.length * text.length > LEAVE_BYTES) return undefined;
  const bodies = bases.map((base) => saveBody(file, text, base));
  const size = bodies.reduce((sum, body) => sum + new TextEncoder().encode(body).length, 0);
  return size <= LEAVE_BYTES ? bodies : undefined;
}

/** Whether `saveOnLeave` can keep every change of the open file. */
export function canSaveOnLeave(): boolean {
  const { saveState } = useDoc.getState();
  return saveState === 'saved' || (saveState !== 'error' && leaveBodies() !== undefined);
}

/** The page goes away: sends what is not saved with requests that outlive it. */
export function saveOnLeave(): void {
  const { saveState, text } = useDoc.getState();
  const bodies = saveState === 'saved' ? undefined : leaveBodies();
  if (!bodies) return;
  clearTimeout(autosaveTimer);
  lastWrite = text;
  // The page can come back as it was (back/forward cache): the next save waits for these.
  const sent = Promise.allSettled([fileSave, ...bodies.map((body) => api.saveOnLeave(body))]).then(() => undefined);
  fileSave = sent;
  void sent.finally(() => {
    if (fileSave === sent) fileSave = undefined;
  });
}

/** The page came back from the back/forward cache: finds out what the disk holds now and goes on from there. */
export async function resumeAfterLeave(): Promise<void> {
  await fileSave;
  await useDoc.getState().onDiskChange();
  if (useDoc.getState().saveState !== 'saved') await settleSave();
}

/** The diagram itself (not its comments) cannot be changed. */
export const diagramLocked = (s: { access: DocAccess; comparing: boolean }): boolean => s.comparing || s.access !== 'edit';

interface History {
  comparing: boolean;
  past: readonly string[];
  future: readonly string[];
}

/** Undo and redo are turned away only while comparing (a comment-only session still undoes its comments). */
export const undoable = (s: History): boolean => !s.comparing && s.past.length > 0;
export const redoable = (s: History): boolean => !s.comparing && s.future.length > 0;

/** Says why a change was turned away, once in a while (not on every key). */
function refuse(notice: string): false {
  const now = Date.now();
  if (now - lockedNoticeAt >= LOCKED_NOTICE_MS) {
    lockedNoticeAt = now;
    useUi.getState().notify(notice);
  }
  return false;
}

/** Whether the document accepts `after` in place of `before` from a session with `access`; a refused edit says why. */
function mayChange(comparing: boolean, access: DocAccess, file: string | undefined, before: string, after: string): boolean {
  if (comparing) return refuse(COMPARING_NOTICE);
  if (access === 'edit') return true;
  if (access === 'comment') {
    const codec = codecFor(file);
    const from = codec.parse(before);
    const to = codec.parse(after);
    if (from && to && onlyCommentsChanged(from, to)) return true;
  }
  return refuse(LOCKED_NOTICE[access]);
}

/** A file with nothing in it yet. */
const NO_TEXT = {
  text: '',
  saved: '',
  past: [],
  future: [],
  lastPush: 0,
  saveState: 'saved',
  saveError: undefined,
  diskConflict: false,
  agentChange: undefined,
} satisfies Partial<DocState>;

/** The page to open `file` on: the one before a reload, or the one that the address names. */
const firstPage = (file: string): string | undefined => takeKeptPage(file) ?? pageIn(location.hash);

export const useDoc = create<DocState>()(
  persist(
    (set, get) => {
      const scheduleAutosave = (): void => {
        clearTimeout(autosaveTimer);
        if (!get().autosave || get().diskConflict) return;
        autosaveTimer = setTimeout(() => {
          if (currentFileDoc() && !get().diskConflict) void get().persist();
        }, AUTOSAVE_MS);
      };

      const commitCollab = (link: CollabLink, text: string, mode: HistoryMode, moved: MovedNode[]): void => {
        queuedMoves.push(...moved);
        link.flush?.();
        if (!unpushed) link.hold();
        unpushed = true;
        const slow = slowPushes > 1;
        const wait = mode === 'push' ? 0 : slow ? COLLAB_PUSH_MS : Math.min(lastSend + TYPING_PUSH_MS - Date.now(), TYPING_PUSH_MS);
        if (wait <= 0 || slow) {
          clearTimeout(pushTimer);
          pushTimer = undefined;
        }
        if (wait > 0) pushTimer ??= setTimeout(flushCollab, wait);
        set((s) => ({ text, saveState: collabSaveState(link), steps: mode === 'push' ? s.steps + 1 : s.steps }));
        if (wait <= 0) flushCollab();
      };

      /** Typing in a shared document: the text goes to everyone at once, and the binding turns it into diagram changes. */
      const typeCollab = (link: CollabLink, type: NonNullable<CollabLink['type']>, text: string, mode: HistoryMode): void => {
        const s = get();
        const prev = s.code ?? s.text;
        if (text === prev || !mayChange(s.comparing, link.access, s.file, prev, text)) return;
        if (unpushed) flushCollab();
        // A count before and one after: neither what was typed just before nor what is typed next joins this step.
        const count = mode === 'push' ? 1 : 0;
        set({ text, code: text, steps: s.steps + count });
        type(text, prev);
        set((now) => ({ saveState: collabSaveState(link), steps: now.steps + count }));
      };

      /** False when a shared document refused the change. */
      const commit = (text: string, mode: HistoryMode): boolean => {
        const moved = editMoves;
        editMoves = [];
        const s = get();
        if (text === s.text) return true;
        if (s.loading && !collab) return false;
        if (!mayChange(s.comparing, sessionAccess(), s.file, s.text, text)) return false;
        if (collab) {
          commitCollab(collab, text, mode, moved);
          return true;
        }
        const now = Date.now();
        const push = mode === 'push' || (mode === 'coalesce' && now - s.lastPush > COALESCE_MS);
        set({
          text,
          past: push ? [...s.past, s.text].slice(-HISTORY_CAP) : s.past,
          future: mode === 'skip' ? s.future : [],
          lastPush: push ? now : s.lastPush,
          steps: mode === 'push' ? s.steps + 1 : s.steps,
          saveState: text === s.saved ? 'saved' : 'dirty',
        });
        scheduleAutosave();
        return true;
      };

      /** Writes the text only if the disk still holds the last saved text; otherwise flags the conflict and keeps the text. */
      const saveFile = async (opening: number): Promise<void> => {
        const { file, text, saved, loading } = get();
        if (opening !== openings || loading || !file || !codecFor(file).editable) return;
        const isOpen = (): boolean => opening === openings && get().file === file;
        clearTimeout(autosaveTimer);
        set({ saveState: 'saving' });
        writing = text;
        try {
          await codecsFor(file);
          lastWrite = text;
          await api.save(file, text, saved);
          if (isOpen()) set((s) => ({ saved: text, saveState: s.text === text ? 'saved' : 'dirty', saveError: undefined, diskConflict: false }));
        } catch (err) {
          if (!isOpen()) useUi.getState().notify(shellTexts().files.saveFailed(file, errorText(err)), 'bad');
          else if (err instanceof ApiError && err.status === 409) set({ diskConflict: true, saveState: 'dirty' });
          else set({ saveState: 'error', saveError: err instanceof Error ? err.message : String(err) });
        } finally {
          writing = undefined;
        }
      };

      /** What an edit is written over, so that a file keeps the format of its author. In a shared document the binding does it, on the text of everyone. */
      const written = (): [previous?: string, options?: PatchOptions] => (collab ? [] : [get().text, { keyOrder: true }]);

      const editWhole = (fn: (doc: JsonObject) => JsonObject | undefined, mode: HistoryMode): boolean => {
        const codec = codecFor(get().file);
        const doc = codec.editable ? codec.parse(get().text) : undefined;
        const next = doc && fn(doc);
        const text = next && codec.serialize(next, ...written());
        return text !== undefined && commit(text, mode);
      };

      return {
        file: undefined,
        text: '',
        code: undefined,
        saved: '',
        past: [],
        future: [],
        lastPush: 0,
        steps: 0,
        autosave: true,
        saveState: 'saved',
        saveError: undefined,
        diskConflict: false,
        loading: false,
        agentChange: undefined,
        page: undefined,
        access: 'edit',
        comparing: false,

        setPage: (page) => set({ page }),

        async open(file) {
          if (collab) return;
          clearTimeout(autosaveTimer);
          const opening = ++openings;
          lastWrite = undefined;
          const { file: open, page } = get();
          // The text of the file before must not stay under the name of this one, not even while it loads.
          set({ ...NO_TEXT, file, loading: true, page: open === file ? page : firstPage(file) });
          try {
            const [text] = await Promise.all([api.source(file), codecsFor(file)]);
            if (opening === openings) set({ text, saved: text, loading: false });
          } catch (err) {
            if (opening !== openings) return;
            set({ file: undefined, loading: false, page: undefined });
            throw err;
          }
        },

        setText: (text, mode = 'coalesce') => {
          if (collab?.type) typeCollab(collab, collab.type, text, mode);
          else commit(text, mode);
        },

        edit: (fn, mode = 'push', boxes) => {
          editMoves = [];
          return editWhole((doc) => {
            const page = isPagesDoc(doc) ? activePage(doc, get().page)?.id : undefined;
            return editView(doc, get().page, (view) => {
              const changed = fn(view);
              if (changed && boxes) editMoves = movedIds(view, changed, boxes).map((id) => ({ page, id }));
              return changed && detachOrphans(changed, view);
            });
          }, mode);
        },

        editFile: (fn, mode = 'push') => editWhole(fn, mode),

        replace(doc) {
          const text = codecFor(get().file).serialize(doc, ...written());
          return text !== undefined && commit(text, 'push');
        },

        undo() {
          if (get().comparing) return void refuse(COMPARING_NOTICE);
          if (collab) return collabStep(collab.undo);
          const s = get();
          const prev = s.past[s.past.length - 1];
          if (prev === undefined) return;
          set({ text: prev, past: s.past.slice(0, -1), future: [s.text, ...s.future], lastPush: 0, saveState: prev === s.saved ? 'saved' : 'dirty' });
          scheduleAutosave();
        },

        redo() {
          if (get().comparing) return void refuse(COMPARING_NOTICE);
          if (collab) return collabStep(collab.redo);
          const s = get();
          const next = s.future[0];
          if (next === undefined) return;
          set({ text: next, past: [...s.past, s.text], future: s.future.slice(1), lastPush: 0, saveState: next === s.saved ? 'saved' : 'dirty' });
          scheduleAutosave();
        },

        async persist() {
          if (collab) return flushCollab();
          const opening = openings;
          const save = fileSave ? fileSave.then(() => saveFile(opening)) : saveFile(opening);
          fileSave = save;
          void save.finally(() => {
            if (fileSave === save) fileSave = undefined;
          });
          return save;
        },

        setAutosave(on) {
          set({ autosave: on });
          if (on && get().saveState === 'dirty') scheduleAutosave();
        },

        async onDiskChange(agentSummary) {
          const { file } = get();
          if (collab || !file) return;
          const byAgent = agentSummary !== undefined;
          if (get().loading) {
            // The text on its way can be from before the change.
            await get().open(file);
            if (byAgent && get().file === file) get().noteAgentChange(file, agentSummary);
            return;
          }
          const opening = openings;
          const disk = await api.source(file);
          const s = get();
          if (opening !== openings || s.file !== file || disk === s.saved) return;
          const note = (extra: Partial<AgentChange> = {}): AgentChange | undefined =>
            byAgent ? { file, summary: agentSummary, ...extra } : s.agentChange;
          // Our own text got there (a save of this tab whose answer did not come yet, or never will): nothing to choose.
          if (disk === s.text || (!byAgent && disk === lastWrite)) {
            const state = disk === s.text ? 'saved' : 'dirty';
            set({ saved: disk, diskConflict: false, saveError: undefined, saveState: s.saveState === 'saving' ? 'saving' : state, agentChange: note() });
            return;
          }
          if (s.text !== s.saved) {
            set({ diskConflict: true, agentChange: note() });
            return;
          }
          lastWrite = undefined;
          set({
            text: disk,
            saved: disk,
            past: [...s.past, s.text].slice(-HISTORY_CAP),
            future: [],
            lastPush: 0,
            agentChange: note({ before: s.text, after: disk }),
          });
        },

        noteAgentChange: (file, summary) => set({ agentChange: { file, summary } }),

        async undoAgent() {
          const s = get();
          const change = s.agentChange;
          set({ agentChange: undefined });
          if (collab || change?.before === undefined || change.file !== s.file) return;
          if (s.text === change.after && s.past[s.past.length - 1] === change.before) s.undo();
          else commit(change.before, 'push');
          await get().persist();
        },

        dismissAgent: () => set({ agentChange: undefined }),

        async resolveConflict(keep) {
          const { file } = get();
          if (!file) return;
          if (collab) {
            set({ diskConflict: false });
            return get().persist();
          }
          const opening = openings;
          const disk = await diskText(file);
          if (opening !== openings || get().file !== file) return;
          if (keep === 'mine') {
            // A file that was deleted is written again.
            if (disk === undefined) {
              lastWrite = get().text;
              await api.createFile(file, lastWrite);
            }
            if (opening !== openings) return;
            set((s) => ({ diskConflict: false, saved: disk ?? s.saved }));
            if (disk === undefined) return void (await get().onDiskChange());
            return get().persist();
          }
          set((s) => (disk === undefined ? { ...NO_TEXT } : { text: disk, saved: disk, past: [...s.past, s.text].slice(-HISTORY_CAP), future: [], lastPush: 0, diskConflict: false, saveState: 'saved' }));
        },
      };
    },
    { name: KEYS.doc, storage: keptFields(), partialize: (s) => ({ autosave: s.autosave }) },
  ),
);

function collabStep(step: () => void): void {
  flushCollab();
  clearTimeout(pushTimer);
  pushTimer = undefined;
  unpushed = false;
  step();
}

/** Sends the text typed since the last push now (after the pause, on blur, before undo and when leaving); text that does not parse stays local. */
export function flushCollab(): void {
  clearTimeout(pushTimer);
  pushTimer = undefined;
  const link = collab;
  link?.flush?.();
  if (!link || !unpushed) return;
  const { file, text } = useDoc.getState();
  const started = performance.now();
  lastSend = Date.now();
  const doc = codecFor(file).parse(text);
  if (!doc) {
    useDoc.setState({ saveState: collabSaveState(link) });
    return;
  }
  unpushed = false;
  const moved = queuedMoves;
  queuedMoves = [];
  useDoc.setState({ saved: text, saveState: collabSaveState(link) });
  link.push(doc, moved);
  slowPushes = performance.now() - started > PUSH_BUDGET_MS ? slowPushes + 1 : 0;
}

const blankHistory = (size: number): string[] => Array.from({ length: size }, () => '');

/**
 * Turns the comparison with a saved version on or off. Ending it gives back the access the session has by then, so
 * access lost while comparing stays lost.
 */
export function setComparing(comparing: boolean): void {
  useDoc.setState({ comparing, access: comparing ? 'view' : sessionAccess() });
  if (!comparing && useUi.getState().toast === COMPARING_NOTICE) useUi.setState({ toast: undefined });
}

/** Puts the store in collaborative mode on `file` (e.g. "abc.oak", so the codec matches); the text arrives with receiveCollab. */
export function attachCollab(file: string, link: CollabLink): void {
  clearTimeout(autosaveTimer);
  clearTimeout(pushTimer);
  pushTimer = undefined;
  openings++;
  collab = link;
  unpushed = false;
  lastSend = -Infinity;
  slowPushes = 0;
  queuedMoves = [];
  useDoc.setState({
    access: useDoc.getState().comparing ? 'view' : link.access,
    file,
    text: '',
    code: undefined,
    saved: '',
    past: [],
    future: [],
    lastPush: 0,
    saveState: 'saved',
    saveError: undefined,
    diskConflict: false,
    loading: true,
    agentChange: undefined,
    page: firstPage(file),
  });
}

/** Leaves collaborative mode and empties the store. */
export function detachCollab(): void {
  if (!collab) return;
  flushCollab();
  collab = undefined;
  unpushed = false;
  queuedMoves = [];
  useDoc.setState({ file: undefined, text: '', code: undefined, saved: '', past: [], future: [], saveState: 'saved', loading: false, page: undefined, access: useDoc.getState().comparing ? 'view' : 'edit' });
}

/** What a shared document shows: the canvas text (`doc` written out when not given) and the shared text. */
export interface CollabView {
  text?: string;
  code?: string;
}

/**
 * The shared document changed (another person, the agent, an undo): shows it unless the text holds local edits not
 * pushed yet (they are merged and shown with the next push). Returns whether the text now shows `doc`.
 */
export function receiveCollab(doc: JsonObject, view: CollabView = {}): boolean {
  const link = collab;
  if (!link) return false;
  const s = useDoc.getState();
  const text = unpushed ? undefined : (view.text ?? codecFor(s.file).serialize(doc));
  const changed = text !== undefined && text !== s.text;
  const shared = { code: view.code, loading: false, saveState: collabSaveState(link) };
  useDoc.setState(changed ? { ...shared, text, saved: text } : shared);
  return text !== undefined;
}

/** The shared text changed: the code panel shows it at once, the canvas with the next show. */
export function receiveCode(code: string | undefined): void {
  if (collab && useDoc.getState().code !== code) useDoc.setState({ code });
}

/** The session may no longer change the shared document (access revoked, document deleted, session ended): lock it. */
export function lockCollab(): void {
  const link = collab;
  if (!link) return;
  flushCollab();
  collab = { ...link, access: 'view' };
  useDoc.setState({ access: 'view', saveState: collabSaveState(link) });
}

/** The shared document finished loading (from this browser or the server), even if it is empty. */
export function collabLoaded(): void {
  useDoc.setState({ loading: false });
}

/** Re-reads whether everything is on the server: call when the connection changes. */
export function refreshCollabSave(): void {
  if (collab) useDoc.setState({ saveState: collabSaveState(collab) });
}

/** past/future mirror the sizes of the collaborative undo stacks, so canUndo/canRedo read the same as in file mode. */
export function setCollabHistory(undo: number, redo: number): void {
  const s = useDoc.getState();
  if (s.past.length === undo && s.future.length === redo) return;
  useDoc.setState({ past: blankHistory(undo), future: blankHistory(redo) });
}

let parsedFile: { file: string | undefined; text: string; doc: JsonObject | undefined } | undefined;
let parsedView: { doc: JsonObject | undefined; page: string | undefined; view: DocView | undefined } | undefined;

/** `text` parsed once per change, however many views and hooks ask for it. */
function parseText(file: string | undefined, text: string): JsonObject | undefined {
  const hit = parsedFile;
  if (hit && hit.file === file && hit.text === text) return hit.doc;
  parsedFile = { file, text, doc: codecFor(file).parse(text) };
  return parsedFile.doc;
}

function viewFor(doc: JsonObject | undefined, page: string | undefined): DocView | undefined {
  const hit = parsedView;
  if (hit && hit.doc === doc && hit.page === page) return hit.view;
  parsedView = { doc, page, view: doc && viewOf(doc, page) };
  return parsedView.view;
}

/** The whole open file parsed with its codec; undefined for invalid text and read-only (imported) formats. */
export function currentFileDoc(): JsonObject | undefined {
  const { file, text } = useDoc.getState();
  return parseText(file, text);
}

/** What the canvas shows and edits: the file, or the active page of a pages document. */
export function currentView(): DocView | undefined {
  return viewFor(currentFileDoc(), useDoc.getState().page);
}

/** Which document and page is on screen, as a key; undefined while there is none. */
export function docPlace(): string | undefined {
  const { file, page, loading } = useDoc.getState();
  if (file === undefined || loading) return undefined;
  const doc = currentFileDoc();
  return `${file}\n${doc && isPagesDoc(doc) ? (activePage(doc, page)?.id ?? '') : ''}`;
}

/**
 * For work that waits for a file or for the network and then writes in the open document: call it before the wait, and
 * its answer after it. When the person went to another document or page meanwhile, it says so and nothing may be written.
 */
export function watchPlace(): () => boolean {
  const place = docPlace();
  return () => {
    if (docPlace() === place) return true;
    useUi.getState().notify(shellTexts().common.leftBehind, 'bad');
    return false;
  };
}

/** The diagram the canvas edits (the active inline page of a pages file); undefined when there is none. */
export function currentDoc(): JsonObject | undefined {
  const view = currentView();
  return view && view.kind !== 'file' ? view.doc : undefined;
}

/** The colours and styles the active page sees, its own ones and those of its file, for who measures something not in the document yet. */
export function currentDefinitions(): Definitions | undefined {
  const file = currentFileDoc();
  return file && definitionsFor(file, useDoc.getState().page);
}

/** The diagram of `currentDoc` with the final look of each element: what the canvas measures and draws. Edits go to the raw one. */
export function currentResolved(): ResolvedDoc | undefined {
  const file = currentFileDoc();
  return file && resolvedView(file, useDoc.getState().page);
}

export function useCodec(): Codec {
  const file = useDoc((s) => s.file);
  return useMemo(() => codecFor(file), [file]);
}

/** False for imported formats and for shared documents this session may only look at or comment. */
export function useEditable(): boolean {
  const editable = useCodec().editable;
  const locked = useDoc(diagramLocked);
  return editable && !locked;
}

/**
 * Comments can be added, answered, resolved and deleted: everywhere but imported formats and shared documents opened
 * only to look at. A comment-only session reaches the file's own comments, not those of a page (the server's rule).
 */
export function useCommentable(): boolean {
  const editable = useCodec().editable;
  const access = useDoc((s) => s.access);
  const page = useView()?.kind === 'inline';
  return editable && (access === 'edit' || (access === 'comment' && !page));
}

export function useFileDoc(): JsonObject | undefined {
  return useDoc((s) => parseText(s.file, s.text));
}

export function useView(): DocView | undefined {
  const doc = useFileDoc();
  const page = useDoc((s) => s.page);
  return viewFor(doc, page);
}

/** The diagram the canvas edits: the file, or the active inline page of a pages document. */
export function useParsedDoc(): JsonObject | undefined {
  const view = useView();
  return view && view.kind !== 'file' ? view.doc : undefined;
}

