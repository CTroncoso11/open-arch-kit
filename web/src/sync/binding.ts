import { DOC_ROOT, DOC_SOURCE, sameDoc, type JsonObject, type YTypeLike } from 'oak-sync';
import * as Y from 'yjs';
import { codecFor } from '../spec/codec';
import { withCommentsOf } from 'oak-format/engine/model/comments.js';
import { raiseFormat } from 'oak-format/engine/model/look/format.js';
import { isObject } from 'oak-format/engine/model/model.js';
import { canRead } from 'oak-format/engine/read-diagram.js';
import {
  attachCollab,
  COLLAB_PUSH_MS,
  detachCollab,
  receiveCode,
  receiveCollab,
  refreshCollabSave,
  setCollabHistory,
  useDoc,
  type CollabView,
  type DocAccess,
  type MovedNode,
} from '../store/doc';
import { useUi } from '../store/ui';
import { watchFocusedField } from './focus-guard';
import { followRenames } from './follow-renames';
import { collabTexts } from '../../../src/i18n/collab.ts';
import { guardFields } from './keep-fields';
import { guardForeign } from './keep-foreign';
import { guardMoves, keepDeleted, type DeleteSet } from './keep-moves';
import { afterPageStep, inPlaceOf, isPaged, pagesSeen, recentEdits } from './page-list';
import { dropReturnedCells, repairLists, rowLengths } from './repair-lists';
import { clashesIn, dropDanglingRefs, idsByDiagram, renameRepeatedIds } from './repeated-ids';
import { useTextCursors } from './text-cursor-store';
import { rebaseDoc, replaceSource, sourceOf, writeSource } from './text-source';
import { guardSteps, withoutRange, type StackItem } from './undo-steps';
import { LOCAL_ORIGIN, RESTORE_ORIGIN, SOURCE_ORIGIN, sync } from './yjs';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';

/** Repeats of one edit (typing, a long press) closer than this are one undo step. */
export const UNDO_CAPTURE_MS = 800;
/** The first remote change shows at once; the ones that arrive closer than this to the last show go together: one serialize and one parse for a burst of keys. */
export const SHOW_MS = 50;
/** The longest wait before showing remote changes, for documents so big that showing them is slow. */
export const MAX_SHOW_MS = 250;
const SHOW_COST_FACTOR = 4;
/** Typing whose diagram changes take longer than this (a big document) becomes diagram changes after a pause, not per letter. */
export const CONVERT_BUDGET_MS = 12;
/** A shared text that misses changes of the diagram (made by someone who does not write it) is written again after this long without changes. */
export const SOURCE_QUIET_MS = 1200;

/** How long to gather remote changes before the next show, from how long the last one took: big documents wait longer. */
export const showDelay = (lastCostMs: number): number => Math.min(MAX_SHOW_MS, Math.max(SHOW_MS, Math.round(lastCostMs * SHOW_COST_FACTOR)));

type Step = 'undo' | 'redo';
/** Meta key of the undo steps made by typing in the code panel: undoing them follows the shared text. */
const TYPED = 'typed';
/** Meta key of the undo steps: how many changes of others had arrived when it was made. */
const SEEN = 'seen';

const isTyped = (item: StackItem | undefined): boolean => item?.meta.get(TYPED) === true;
const seenBy = (item: StackItem | undefined): unknown => item?.meta.get(SEEN);

const NOTHING_TO: Record<Step, string> = {
  undo: panelTexts().sync.nothingToUndo,
  redo: panelTexts().sync.nothingToRedo,
};
/** The step changed the diagram before that one, and someone else left it without effect. */
const SKIPPED: Record<Step, string> = {
  undo: panelTexts().sync.skippedUndo,
  redo: panelTexts().sync.skippedRedo,
};
/** The same two notices when nobody else had to do with it. */
const NO_EFFECT = collabTexts().noEffect;

interface BindOptions {
  /** Store file name, `<id>.<format>`, so the store picks the right codec. */
  file: string;
  access: DocAccess;
  online: () => boolean;
  /** Gives the undo history, which keeps what the person deleted. */
  onHistory?: (history: Y.UndoManager) => void;
}

/**
 * Connects `ydoc` to the doc store: local edits become Yjs changes tagged LOCAL_ORIGIN, every other change (people,
 * agent, undo) becomes the store's text, and undo/redo only revert this tab's own changes. A push applies only what
 * changed since the document the text shows (or since `hold`, while the user types), so remote changes that arrived
 * meanwhile survive.
 *
 * The code panel types into a shared text (one per format) that everyone sees letter by letter; the diagram stays the
 * source of truth for the canvas. Whoever types a change turns it into diagram changes (in the same update, or after a
 * pause in a big document); whoever makes a diagram change writes it into the text with the fewest edits. Text that
 * does not parse stays shared while the canvas keeps the last diagram. Returns the unbind.
 */
export function bindDoc(ydoc: Y.Doc, { file, access, online, onHistory }: BindOptions): () => void {
  const root = ydoc.getMap(DOC_ROOT);
  const source = ydoc.getMap(DOC_SOURCE);
  const codec = codecFor(file);
  const format = codec.format;
  const history = new Y.UndoManager([root, source], { trackedOrigins: new Set([LOCAL_ORIGIN]), captureTimeout: UNDO_CAPTURE_MS });
  onHistory?.(history);
  /** Counts the changes made by others; `shownAt` and `heldAt` say which of them `shown` and `base` include. */
  let remote = 0;
  let shown: JsonObject | undefined;
  let shownAt = 0;
  let base: JsonObject | undefined;
  let heldAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let delay = SHOW_MS;
  let lastShow = -Infinity;
  /** Old id → new id of this tab's items that a merge renamed (here or in another tab), until the store shows them. */
  const renames = new Map<string, string>();
  const foreign = guardForeign(ydoc, root);
  const moves = guardMoves(ydoc, root);
  const fields = guardFields(ydoc);
  const steps = guardSteps(ydoc, history);
  const recent = recentEdits(online);
  /** The edits made in one go that are in the shared document: the store counts them, and each one is its own undo step. */
  let stepsSent = useDoc.getState().steps;
  /** The last text parsed, with its diagram: typing parses each text once. */
  let parsed: { text: string; doc: JsonObject | undefined } | undefined;
  /** The diagram of the last shared text the shared diagram agreed with: the base of typing that ends a text that did not parse. */
  let agreed: JsonObject | undefined;
  /** This tab typed the shared text into a state that does not parse: only it sees the text as invalid. */
  let authoring = false;
  /** Converting typed text is slow here (a big document): typing waits for a pause. */
  let slow = false;
  /** While typing waits: a copy of the document without this tab's typing since, whose text is the base of the conversion. */
  let pending: Y.Doc | undefined;
  let typing = false;
  let pendingTimer: ReturnType<typeof setTimeout> | undefined;
  let quietTimer: ReturnType<typeof setTimeout> | undefined;
  /** Which of the text and the diagram changed last (equal: in the same update). */
  let changes = 0;
  let textAt = 0;
  let modelAt = 0;
  /** The transaction under way is this tab's typing: its undo step is marked as such. */
  let typingStep = false;
  /** The step the last undo or redo reverted (Yjs says it in an event), and what that took away. */
  let reverted: StackItem | undefined;
  let removed: DeleteSet = Y.createDeleteSet();
  /** The pages this tab deleted, as they were. */
  const deletedPages = new Map<string, { item: Y.ID; page: JsonObject }>();
  /** An undo of this tab took away the `format` it had raised: if what others write needs it, it comes back. */
  let lowered = false;
  /**
   * The text of others changed last together with the diagram, or an undo here put letters back among those others
   * wrote since: nobody has letters on their way.
   */
  let wholeText = false;
  /** When each person's text changed last. */
  const wroteAt = new Map<number, number>();
  /** Items with an id that someone else gave to another one while this tab was offline. */
  const clashed = new Set<Y.Map<unknown>>();
  let repeatsTimer: ReturnType<typeof setTimeout> | undefined;

  const parse = (text: string): JsonObject | undefined => {
    if (parsed?.text !== text) parsed = { text, doc: codec.parse(text) };
    return parsed.doc;
  };
  const readSource = (): string | undefined => sourceOf(ydoc, format)?.toString();

  const clock = (): number => Y.getState(ydoc.store, ydoc.clientID);

  /**
   * What this tab inserted since `from` becomes part of `steps`: undoing or redoing them takes it away, and brings back
   * `deleted`. Returns the clock now.
   */
  const joinSteps = (steps: readonly StackItem[], from: number, deleted?: DeleteSet): number => {
    const end = clock();
    if (steps.length === 0) return end;
    const inserted = Y.createDeleteSet();
    if (end > from) inserted.clients.set(ydoc.clientID, [{ clock: from, len: end - from }]);
    for (const item of steps) {
      item.insertions = Y.mergeDeleteSets([item.insertions, inserted]);
      if (deleted) item.deletions = Y.mergeDeleteSets([item.deletions, deleted]);
    }
    return end;
  };

  /** The steps that created a list or object, found by the item that holds it. */
  const stepsWith = (type: YTypeLike): StackItem[] => {
    const id = type instanceof Y.AbstractType ? type._item?.id : undefined;
    return id ? [...history.undoStack, ...history.redoStack].filter((item) => Y.isDeleted(item.insertions, id)) : [];
  };

  /**
   * Puts back what a merge dropped (see repairMerge). The copies join the step that created the lost list or object,
   * so undoing that step takes this tab's items away again, from the list that won, and nothing else.
   */
  const restoreLost = (): void => {
    let from = clock();
    sync.restoreLost(ydoc, RESTORE_ORIGIN, (lost) => {
      from = joinSteps(stepsWith(lost), from);
    });
  };

  /** A move set again after a merge joins the step of the drag: undoing it gives back the other person's position. */
  const keepMoves = (): void => {
    const from = clock();
    const kept = moves.restore();
    if (kept) joinSteps([...new Set(kept.lost.flatMap(stepsWith))], from, kept.deleted);
  };

  /** Whoever has the cursor in the code panel or has just typed: an id they wrote can be the first letters of something else. */
  const writing = (): Set<number> => {
    const now = Date.now();
    const { cursors, writing: here } = useTextCursors.getState();
    const recent = [...wroteAt].filter(([, at]) => now - at < SOURCE_QUIET_MS).map(([client]) => client);
    return new Set([...recent, ...cursors.map(({ clientId }) => Number(clientId)), ...(here ? [ydoc.clientID] : [])]);
  };

  /** Returns whether it changed something. An id left alone because its author may still be writing it is looked at again later. */
  const repairRepeats = (): boolean => {
    const { fixed, left } = renameRepeatedIds(ydoc, root, access === 'comment' ? 'comments' : 'all', writing(), clashed);
    clashed.clear();
    clearTimeout(repeatsTimer);
    repeatsTimer = left > 0 ? setTimeout(() => repairRepeats() && show(false), SOURCE_QUIET_MS) : undefined;
    return fixed > 0;
  };

  /**
   * A merge can drop a list two people created at once (the first comment), a position someone moved (the other one
   * pinned it at the same time) and repeat an id; a view-only session cannot write, the others put back what they lost
   * and fix what they may change. None of it is an undo step.
   */
  const repairMerge = (): void => {
    if (access === 'view') return;
    restoreLost();
    keepMoves();
    repairRepeats();
    if (access !== 'edit') return;
    keepAPage();
    repairLists(ydoc, root);
    keepFormat();
  };

  /** Someone put the diagram in a list of pages, or took it out, without seeing the last edits of this tab: they are made again where it is now. */
  const followPages = (): void => {
    if (!shown || access === 'view' || root.size === 0 || (shown.type === 'pages') === isPaged(root)) return;
    const first = recent.first();
    recent.clear();
    const from = first && inPlaceOf(isPaged(root), first);
    const seen = first && (access === 'comment' ? withCommentsOf(first, shown) : shown);
    const to = seen && inPlaceOf(isPaged(root), seen);
    if (from && to) ydoc.transact(() => sync.applyChanges(root, from, to), RESTORE_ORIGIN);
  };

  /** Remembers the pages that `edited` leaves out, before they go. */
  const notePages = (from: JsonObject, edited: JsonObject): void => {
    if (!Array.isArray(from.pages) || !Array.isArray(edited.pages) || edited.pages.length >= from.pages.length) return;
    const pages = root.get('pages');
    if (!(pages instanceof Y.Array)) return;
    const left = new Set<unknown>(edited.pages.map((page) => (isObject(page) ? page.id : undefined)));
    for (const page of pages.toArray()) {
      if (!(page instanceof Y.Map) || !page._item) continue;
      const id: unknown = page.get('id');
      const json = sync.toJson(page);
      if (typeof id === 'string' && !left.has(id) && isObject(json)) deletedPages.set(id, { item: page._item.id, page: json });
    }
  };

  /** Each person deletes a page while the other deletes the last one left: a file without pages does not draw, so each tab brings back its own. */
  const keepAPage = (): void => {
    const pages = root.get('pages');
    const last = [...deletedPages.values()].at(-1);
    if (!(pages instanceof Y.Array) || pages.length > 0 || !last) return;
    const from = clock();
    ydoc.transact(() => pages.insert(0, [sync.toYjs(last.page)]), RESTORE_ORIGIN);
    joinSteps(history.undoStack.filter((item) => Y.isDeleted(item.deletions, last.item)), from);
    deletedPages.clear();
  };

  /** Styles are not read without `format`, so it stays while the document needs it, whoever wrote it first. */
  const keepFormat = (): void => {
    if (!lowered) return;
    if (root.has('format')) {
      lowered = false;
      return;
    }
    const { format: needed } = raiseFormat(sync.readDoc(ydoc));
    if (needed !== undefined) ydoc.transact(() => root.set('format', needed), RESTORE_ORIGIN);
  };

  /** Notes when an item this tab created gets another id from anything but this tab's own edits and undo. */
  const onDeep = (events: Y.YEvent<Y.AbstractType<unknown>>[], tr: Y.Transaction): void => {
    if (tr.origin === LOCAL_ORIGIN || tr.origin === history) return;
    for (const event of events) {
      const { target } = event;
      if (!(event instanceof Y.YMapEvent) || !(target instanceof Y.Map) || !event.keysChanged.has('id') || target._item?.id.client !== ydoc.clientID) continue;
      const before: unknown = event.changes.keys.get('id')?.oldValue;
      const after: unknown = target.get('id');
      if (typeof before !== 'string' || typeof after !== 'string' || before === after) continue;
      for (const [from, to] of renames) if (to === before) renames.set(from, after);
      renames.set(before, after);
    }
  };

  /**
   * The canvas shows the shared text when it agrees with the diagram or has letters typed since (someone's typing
   * waiting for a pause), and the diagram otherwise. A text that does not parse shows as such only to whoever typed it.
   */
  const present = (model: JsonObject): CollabView & { doc: JsonObject } => {
    const code = readSource();
    if (code === undefined) {
      agreed = model;
      return { doc: model };
    }
    const doc = parse(code);
    if (!doc) return authoring ? { text: code, code, doc: model } : { code, doc: model };
    authoring = false;
    if (sameDoc(doc, model)) agreed = doc;
    else if (textAt <= modelAt) return { code, doc: model };
    return { text: code, code, doc };
  };

  /** `byOthers`: the change came from someone else, so a field it removes from under the user's keys is reported. */
  const show = (byOthers = true): void => {
    followPages();
    repairMerge();
    clearTimeout(timer);
    timer = undefined;
    if (root.size === 0) return;
    const started = performance.now();
    const view = present(sync.readDoc(ydoc));
    shown = view.doc;
    shownAt = remote;
    const shownField = byOthers ? watchFocusedField() : undefined;
    const showing = receiveCollab(shown, view);
    shownField?.();
    if (showing) {
      followRenames(renames);
      renames.clear();
    }
    if (pending && view.code !== undefined && parse(view.code)) waitForPause();
    lastShow = performance.now();
    delay = showDelay(lastShow - started);
  };

  /**
   * Turns typed `value` (its diagram `next`) into diagram changes from `base`, in one update with `write` (the typing
   * itself) when given. When the diagram has changes the text lacks, the text is written again from it.
   */
  const convert = (base: JsonObject, next: JsonObject, value: string, write?: () => void): void => {
    const started = performance.now();
    const stale = modelAt > textAt;
    let written: { text: string; doc: JsonObject } | undefined;
    restoreLost();
    recent.note(base);
    ydoc.transact(() => {
      write?.();
      sync.applyChanges(root, base, next);
      if (slow && !stale) return;
      const after = sync.readDoc(ydoc);
      if (sameDoc(after, next)) return;
      const text = codec.serialize(after, value);
      if (text !== undefined && writeSource(ydoc, format, text)) written = { text, doc: after };
    }, LOCAL_ORIGIN);
    foreign.prune();
    slow = performance.now() - started > CONVERT_BUDGET_MS;
    agreed = written?.doc ?? next;
    shown = agreed;
    if (written) receiveCollab(written.doc, { text: written.text, code: written.text });
  };

  const waitForPause = (): void => {
    clearTimeout(pendingTimer);
    pendingTimer = setTimeout(finishTyping, COLLAB_PUSH_MS);
  };

  /** Typing that waited for a pause becomes diagram changes: only this tab's letters, the others' are theirs to convert. */
  const finishTyping = (): void => {
    clearTimeout(pendingTimer);
    pendingTimer = undefined;
    const copy = pending;
    const value = readSource();
    const next = value === undefined ? undefined : parse(value);
    if (!copy || value === undefined || !next) return;
    pending = undefined;
    const old = sourceOf(copy, format)?.toString();
    const base = (old === undefined ? undefined : codec.parse(old)) ?? agreed;
    copy.destroy();
    if (base && !sameDoc(sync.readDoc(ydoc), next)) convert(base, next, value);
    else agreed = next;
    if (steps.dropEmpty()) onStack();
    refreshCollabSave();
  };

  /** The code panel typed `value` over `prev` (what it showed when the document had no shared text yet). */
  const type = (value: string, prev: string): void => {
    const before = readSource() ?? prev;
    if (value === before) return;
    const base = parse(before) ?? agreed ?? shown;
    const next = parse(value);
    authoring = next === undefined && (authoring || parse(before) !== undefined || !wholeText);
    const stale = readSource() !== undefined && modelAt > textAt;
    let created: { clock: number; len: number } | undefined;
    const write = (): void => {
      if (!sourceOf(ydoc, format)) {
        const from = clock();
        writeSource(ydoc, format, prev);
        created = { clock: from, len: clock() - from };
      }
      writeSource(ydoc, format, value);
    };
    steps.begin();
    const { steps: counted } = useDoc.getState();
    if (counted !== stepsSent || !isTyped(history.undoStack.at(-1))) history.stopCapturing();
    stepsSent = counted;
    typingStep = true;
    try {
      if (!slow && next && base) convert(base, next, value, write);
      else {
        if (slow && !pending) {
          pending = new Y.Doc();
          Y.applyUpdate(pending, Y.encodeStateAsUpdate(ydoc));
        }
        typing = true;
        try {
          ydoc.transact(write, LOCAL_ORIGIN);
        } finally {
          typing = false;
        }
        if (pending && next) waitForPause();
      }
    } finally {
      typingStep = false;
    }
    const made = history.undoStack.at(-1);
    if (created && made) made.insertions = withoutRange(made.insertions, ydoc.clientID, created.clock, created.len);
    steps.note(stale ? undefined : before, value);
    if (!pending && steps.dropEmpty()) onStack();
  };

  /**
   * The shared text missed changes of the diagram (the agent, a restore, a comment): once things are quiet, it is written
   * again. So is a text that nobody left half typed and does not parse: two whole edits at once that do not fit together.
   */
  const rewriteSource = (): void => {
    quietTimer = undefined;
    const code = readSource();
    if (code === undefined || pending) return;
    const doc = parse(code);
    if (!doc && (authoring || !wholeText)) return;
    const model = sync.readDoc(ydoc);
    if (doc && sameDoc(doc, model)) return;
    const says = (value: string | undefined): boolean => value !== undefined && sameDoc(codec.parse(value), model);
    const whole = codec.serialize(model);
    const patched = doc && codec.serialize(model, code);
    // Two people who add the same name at once leave it twice in a JSON text, and a patch changes only one of them.
    const text = patched !== undefined && (says(patched) || !says(whole)) ? patched : whole;
    if (text === undefined) return;
    ydoc.transact(() => replaceSource(ydoc, format, text), SOURCE_ORIGIN);
    show(false);
  };

  const onTransaction = (tr: Y.Transaction): void => {
    if (!tr.local) steps.keep(tr);
    if (tr.origin === history) removed = tr.deleteSet;
    else if (tr.origin !== LOCAL_ORIGIN) fields.keep(tr);
    const changed = [...tr.changedParentTypes.keys()];
    const text = changed.some((type) => Object.is(type, source));
    const model = changed.some((type) => Object.is(type, root));
    if (!text && !model) return;
    changes++;
    if (text) textAt = changes;
    if (model) modelAt = changes;
    if (text && tr.origin !== LOCAL_ORIGIN) wholeText = model;
    if (text) for (const [client, at] of tr.afterState) if (at > (tr.beforeState.get(client) ?? 0)) wroteAt.set(client, Date.now());
    if (model && !tr.local && !online()) for (const map of clashesIn(tr, root)) clashed.add(map);
    if (text) receiveCode(readSource());
    if (access !== 'edit') return;
    clearTimeout(quietTimer);
    quietTimer = setTimeout(rewriteSource, SOURCE_QUIET_MS);
  };
  /** A comment-only session sends nothing but the comments, so the server never drops its update for a stray change. */
  const push = (edited: JsonObject, moved: readonly MovedNode[]): void => {
    finishTyping();
    steps.begin();
    const { steps: made } = useDoc.getState();
    if (made !== stepsSent || isTyped(history.undoStack.at(-1))) history.stopCapturing();
    stepsSent = made;
    let from = base ?? shown;
    const since = base ? heldAt : shownAt;
    base = undefined;
    if (access === 'view') return;
    if (!from) {
      if (access === 'comment') return;
      sync.setDoc(ydoc, edited, LOCAL_ORIGIN);
      moves.note(moved);
      shown = edited;
      shownAt = remote;
      return;
    }
    let doc = access === 'comment' ? withCommentsOf(from, edited) : edited;
    recent.note(from);
    // The list of pages came or went while this edit was made, and the canvas has not shown it yet.
    if (root.size > 0 && (from.type === 'pages') !== isPaged(root)) {
      followPages();
      const [was, is] = [inPlaceOf(isPaged(root), from), inPlaceOf(isPaged(root), doc)];
      if (!was || !is) return show();
      [from, doc] = [was, is];
    }
    restoreLost();
    const code = access === 'edit' ? readSource() : undefined;
    const typed = code === undefined ? undefined : parse(code);
    const stale = modelAt > textAt;
    notePages(from, doc);
    ydoc.transact(() => {
      const before = typed && sync.readDoc(ydoc);
      sync.applyChanges(root, from, doc);
      if (!typed || !before || code === undefined) return;
      const after = sync.readDoc(ydoc);
      const target = stale || sameDoc(typed, before) ? after : rebaseDoc(typed, before, after);
      const text = codec.serialize(target, code);
      if (text !== undefined) writeSource(ydoc, format, text);
    }, LOCAL_ORIGIN);
    moves.note(moved);
    foreign.prune();
    steps.note(from, doc);
    if (steps.dropEmpty()) onStack();
    if (since !== remote || timer !== undefined) return show();
    shown = doc;
  };
  const onStack = (): void => setCollabHistory(history.undoStack.length, history.redoStack.length);
  const onStackItem = ({ stackItem, type }: { stackItem: StackItem; type: Step }): void => {
    if (typingStep && type === 'undo') stackItem.meta.set(TYPED, true);
    stackItem.meta.set(SEEN, remote);
    onStack();
  };
  const onPopped = ({ stackItem }: { stackItem: StackItem }): void => {
    reverted = stackItem;
    onStack();
  };

  /**
   * Undoing typing takes back this tab's letters from the shared text, keeping the letters others typed in the same
   * label since; the diagram then follows what the step changed in the text, from `before` (the text before the step).
   * The diagram change joins the step, so the opposite step takes it back.
   */
  const followText = (before: string | undefined, made: StackItem): void => {
    made.meta.set(TYPED, true);
    const after = readSource();
    const next = after === undefined ? undefined : parse(after);
    const from = before === undefined ? undefined : parse(before);
    if (!next || !from || sameDoc(sync.readDoc(ydoc), next)) return;
    // Letters of this step can come back in the middle of what someone else wrote over them since: "build" + "pulse".
    if (canRead(from) && !canRead(next)) return;
    const start = clock();
    const tr = ydoc.transact((t) => {
      sync.applyChanges(root, from, next);
      return keepDeleted(t);
    }, RESTORE_ORIGIN);
    joinSteps([made], start, tr.deleteSet);
    agreed = next;
  };
  /**
   * Yjs skips the steps a peer already overwrote: say so, and keep the button state right even when nothing was popped.
   * References the step left naming removed items (renamed after a merge, so not part of it) go with them. What others
   * had put inside the lists and objects the step removed comes back, and so does the value of a field that someone else
   * had set too; the opposite step (redo after an undo) takes the copies away again when it brings back the originals.
   */
  const step = (kind: Step): void => {
    finishTyping();
    base = undefined;
    const stack = kind === 'undo' ? history.undoStack : history.redoStack;
    const waiting = [...stack];
    steps.spare(stack);
    const ids = access === 'edit' ? idsByDiagram(root) : undefined;
    const others = foreign.snapshot();
    const cells = rowLengths(root);
    const hadFormat = root.has('format');
    const code = readSource();
    const before = access === 'edit' ? pagesSeen(root, sync.readDoc(ydoc)) : undefined;
    const start = clock();
    reverted = undefined;
    removed = Y.createDeleteSet();
    const done = kind === 'undo' ? history.undo() : history.redo();
    const from = clock();
    const made = done && (kind === 'undo' ? history.redoStack.at(-1) : history.undoStack.at(-1));
    foreign.restore(others, start);
    if (reverted) fields.restore(reverted, removed);
    dropReturnedCells(ydoc, root, cells, start);
    if (before && done) {
      const now = sync.readDoc(ydoc);
      const wanted = afterPageStep(before, now, done.insertions);
      if (wanted) ydoc.transact(() => sync.applyChanges(root, now, wanted), RESTORE_ORIGIN);
    }
    if (hadFormat && !root.has('format')) lowered = true;
    if (done && seenBy(reverted) !== remote) wholeText = true;
    if (made) joinSteps([made], from);
    if (made && reverted) steps.carry(reverted, made);
    if (made && access === 'edit' && isTyped(reverted)) followText(code, made);
    if (ids) dropDanglingRefs(ydoc, ids, root);
    const skipped = waiting.slice((kind === 'undo' ? history.undoStack : history.redoStack).length).filter((item) => item !== reverted);
    onStack();
    if (skipped.length > 0) {
      const { nothing, one } = steps.takenByOthers(skipped) ? { nothing: NOTHING_TO[kind], one: SKIPPED[kind] } : NO_EFFECT[kind];
      useUi.getState().notify(done === null ? nothing : one);
    }
    show(false);
  };

  attachCollab(file, {
    access,
    online,
    push,
    hold: () => {
      if (base) return;
      base = shown;
      heldAt = shownAt;
    },
    undo: () => step('undo'),
    redo: () => step('redo'),
    type: access === 'edit' ? type : undefined,
    flush: finishTyping,
    typed: () => (authoring ? 'invalid' : pending ? 'converting' : undefined),
  });

  const onUpdate = (update: Uint8Array, origin: unknown): void => {
    if (pending && !typing) Y.applyUpdate(pending, update);
    if (origin === LOCAL_ORIGIN || origin === SOURCE_ORIGIN) return;
    remote++;
    timer ??= setTimeout(show, Math.max(0, lastShow + delay - performance.now()));
  };

  ydoc.on('update', onUpdate);
  ydoc.on('afterTransaction', onTransaction);
  root.observeDeep(onDeep);
  history.on('stack-item-added', onStackItem);
  history.on('stack-item-updated', onStackItem);
  history.on('stack-item-popped', onPopped);
  history.on('stack-cleared', onStack);
  show();

  return () => {
    ydoc.off('update', onUpdate);
    ydoc.off('afterTransaction', onTransaction);
    root.unobserveDeep(onDeep);
    clearTimeout(timer);
    clearTimeout(pendingTimer);
    clearTimeout(quietTimer);
    clearTimeout(repeatsTimer);
    pending?.destroy();
    detachCollab();
    history.destroy();
  };
}
