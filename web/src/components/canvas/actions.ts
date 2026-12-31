import type { Side } from '../../../../src/model/edit/route.ts';
import { echoElement, echoJoin, echoRemoval } from './echo';
import { isGraphKind } from 'oak-format/engine/model/graph-keys.js';
import type { Container, JsonObject, PaletteItem, Point } from 'oak-format/engine/model/model.js';
import { catalogEntry, entryForItem, isPaletteItem } from 'oak-format/engine/model/catalog.js';
import { iconPlacement } from 'oak-format/engine/model/graph.js';
import * as ops from 'oak-format/engine/model/ops.js';
import { partsOf } from '../../spec/parts';
import { useCanvas } from '../../store/canvas';
import { currentDefinitions, currentDoc, flushCollab, useDoc, type HistoryMode } from '../../store/doc';
import { bringSet, needsSet } from '../elements/element-actions';
import { countOf, type Selection, selectionOfParts, selectionParts } from '../../store/selected';
import { useSelection } from '../../store/selection';
import { useUi } from '../../store/ui';
import { ICON_SIZE } from '../../../../src/size/index.ts';
import { allBoxes } from './boxes';
import { containerAt } from './dom';
import { drawnEdges } from './edge-geometry';
import { gestureOf } from './parts';
import type { PartEdit } from '../../spec/parts/types';
import { addPart, currentParts, deleteParts, duplicateParts, prunePaths } from './part-actions';
import { activeCanvas } from './registry';
import { runUi, selectionRefs } from '../../commands/run';
import { shiftable } from './move-handle';
import { deleteShapes, duplicateSelectedShapes, nudgeShapes } from './shape-actions';
import { entryShapeSize, findShape, shapesOf } from 'oak-format/engine/model/shapes.js';
import { markFresh } from './label-edit';
import { stackIds } from './stack-actions';
import { newNodeSpot, obstaclesOf, placesFreely } from './place-new';
import { freeSpot, type Size } from 'oak-format/engine/model/edit/placement.js';
import { canvasTexts } from '../../../../src/i18n/canvas.ts';

export function parsePaletteItem(raw: string): PaletteItem | undefined {
  try {
    const v: unknown = JSON.parse(raw);
    return isPaletteItem(v) ? v : undefined;
  } catch {
    return undefined;
  }
}

/** Runs useDoc.edit and hands back a value computed inside it; `doc: undefined` means "no change". */
export function editWith<T>(fn: (doc: JsonObject) => { doc: JsonObject | undefined; result: T }, mode?: HistoryMode): { changed: boolean; result: T } | undefined {
  const out: { result?: { value: T } } = {};
  const changed = useDoc.getState().edit((doc) => {
    const r = fn(doc);
    out.result = { value: r.result };
    return r.doc;
  }, mode);
  return out.result ? { changed, result: out.result.value } : undefined;
}

/** Where a palette drop at `at` puts a part drawing's new element, when that drawing places by position. */
function partDropAt(at: Point): ((made: PartEdit) => PartEdit | undefined) | undefined {
  const svg = activeCanvas()?.svg();
  const place = svg && gestureOf(svg)?.placeDrop;
  return svg && place ? (made) => place(svg, at, made) : undefined;
}

type IconPaletteItem = Extract<PaletteItem, { type: 'icon' }>;

let dropAlt = false;
let altHeld = false;
if (typeof window !== 'undefined') {
  window.addEventListener('dragover', (e) => {
    dropAlt = e.altKey;
  }, true);
  window.addEventListener('drop', (e) => {
    dropAlt = e.altKey;
  }, true);
  window.addEventListener('drop', () => {
    dropAlt = false;
  }, false);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Alt') altHeld = true;
  }, true);
  window.addEventListener('keyup', (e) => {
    if (e.key === 'Alt') altHeld = false;
  }, true);
  window.addEventListener('blur', () => {
    altHeld = false;
    dropAlt = false;
  });
}

const docKind = (): string | undefined => {
  const doc = currentDoc();
  return typeof doc?.type === 'string' ? doc.type : undefined;
};

/** Top-left of a free shape of this size: centred on the drop, or in the free spot nearest to the middle of the view. */
function freeCorner(size: Size, at: Point | undefined): Point {
  const canvas = activeCanvas();
  const centre = at ?? canvas?.centerPoint() ?? { x: size.w / 2, y: size.h / 2 };
  const corner = { x: Math.round(centre.x - size.w / 2), y: Math.round(centre.y - size.h / 2) };
  const svg = canvas?.svg();
  return at || !svg ? corner : freeSpot({ ...corner, w: size.w, h: Math.max(size.h, 1) }, obstaclesOf(svg));
}

function rememberItem(item: PaletteItem): void {
  if (item.type === 'icon') {
    useUi.getState().rememberIcon(item.ref);
    return;
  }
  if (item.type === 'shape') {
    if (catalogEntry(item.id)) useUi.getState().rememberShape(item.id);
    return;
  }
  const doc = currentDoc();
  const kind = typeof doc?.type === 'string' ? doc.type : undefined;
  if (!isGraphKind(kind)) return;
  const entry = entryForItem(kind, item);
  if (entry) useUi.getState().rememberShape(entry.id);
}

export function freeShapeItem(item: PaletteItem): string | undefined {
  if (item.type !== 'shape') return undefined;
  const entry = catalogEntry(item.id);
  return entry?.create?.into === 'shape' ? entry.id : undefined;
}

export function addFreeEntry(id: string, at?: Point): void {
  const entry = catalogEntry(id);
  const doc = currentDoc();
  if (!doc || !entry || entry.create?.into !== 'shape') return;
  const r = runUi('add_node', { shape: id, ...freeCorner(entryShapeSize(doc, entry, currentDefinitions()), at) });
  if (r.changed) echoMade(r.result?.selection);
  if (r.changed) useUi.getState().rememberShape(id);
}

function addFreeIcon(item: IconPaletteItem, at?: Point): void {
  const r = runUi('add_node', { shape: 'icon', icon: item.ref, label: item.title, ...freeCorner(ICON_SIZE, at) });
  if (r.changed) useUi.getState().rememberIcon(item.ref);
}


/** Draws the free shape a command just made, and marks it as selected on it. */
function echoMade(made: Selection | undefined): void {
  if (made?.kind !== 'shape') return;
  for (const id of made.ids) echoElement(id);
  useSelection.getState().select({ ...made });
}

function addGraphItem(item: PaletteItem, at: Point, target: Container, follow: boolean): void {
  // The set goes into the file with its first element: both are one undo step.
  const brings = needsSet(item);
  if (brings && !bringSet()) return;
  const r = editWith((doc) => {
    const { doc: next, selection } = ops.addItem(ops.pinAll(doc, allBoxes()), item, at, target, currentDefinitions());
    return { doc: selection.kind === 'none' ? undefined : next, result: selection };
  }, brings ? 'skip' : undefined);
  if (!r?.changed) return;
  rememberItem(item);
  const ids = r.result.kind === 'node' ? r.result.ids : [];
  for (const id of ids) echoElement(id);
  useSelection.getState().select(r.result);
  markFresh(ids);
  if (follow) activeCanvas()?.follow?.(ids);
}

function addIconAt(item: IconPaletteItem, at: Point, target: Container, follow: boolean): void {
  const free = dropAlt || altHeld || item.free === true;
  if (altHeld) altHeld = false;
  const planned: IconPaletteItem = free && !item.free ? { ...item, free: true } : item;
  if (iconPlacement(docKind(), planned) === 'shape') {
    addFreeIcon(planned, at);
    return;
  }
  addGraphItem(planned, at, target, follow);
}

/** Adds an item where the person dropped it. The view stays still: only `follow` (a click, that picks the place itself) may move it. */
export function addItemAt(item: PaletteItem, at: Point, target: Container, follow = false): void {
  if (item.type === 'icon') return addIconAt(item, at, target, follow);
  const free = freeShapeItem(item);
  if (free !== undefined) return addFreeEntry(free, at);
  if (item.type === 'part') return addPart(item.key, partDropAt(at));
  addGraphItem(item, at, target, follow);
}

/** Palette click: the new node goes to a free spot next to the selection (or the view centre), off other nodes and edges. */
export function addAtCenter(item: PaletteItem): void {
  if (item.type === 'icon' && iconPlacement(docKind(), item) === 'shape') return addFreeIcon(item);
  const free = freeShapeItem(item);
  if (free !== undefined) return addFreeEntry(free);
  if (item.type === 'part') return addPart(item.key);
  const canvas = activeCanvas();
  const svg = canvas?.svg();
  const centre = canvas?.centerPoint();
  if (!svg || !centre) {
    useUi.getState().notify(canvasTexts().actions.openEditable);
    return;
  }
  const spot = placesFreely(item) ? newNodeSpot(svg, centre, item) : undefined;
  const at = spot?.centre ?? centre;
  addItemAt(item, at, spot?.container ?? containerAt(svg, at, true), true);
}

/** Joins two elements; `side`: the side of `to` it enters by (none: automatic). It is drawn at once, before the server answers. */
export function connectNodes(from: string, to: string, side?: Side): void {
  if (from === to) return;
  const preset = useUi.getState().edgePreset;
  const svg = activeCanvas()?.svg();
  const undo = svg && preset === undefined ? echoJoin(svg, from, to, side) : undefined;
  const r = runUi('connect', { from, to, ...(side ? { enter: side } : {}), ...(preset === undefined ? {} : { preset }) }, { pin: true });
  if (!r.changed) undo?.();
  if (preset !== undefined && r.changed) useUi.getState().setEdgePreset(undefined);
  if (r.changed && r.result?.selection) useSelection.getState().select(r.result.selection);
}

/** The references of a selection with several kinds of elements; undefined for any other. */
function mixedRefs(): string[] | undefined {
  const sel = useSelection.getState().selection;
  return sel.kind === 'mixed' || sel.kind === 'several' ? selectionRefs(sel) : undefined;
}

export function deleteSelection(): boolean {
  flushCollab();
  const sel = useSelection.getState().selection;
  const gone = selectionParts(sel);
  const erase = echoRemoval([...gone.nodes, ...gone.shapes], gone.edges);
  const refs = mixedRefs();
  if (refs) {
    if (runUi('delete', { ids: refs }).changed && gone.zones.length === 0) erase();
    return true;
  }
  if (deleteShapes()) {
    erase();
    return true;
  }
  if (currentParts()) return deleteParts();
  const ids = selectionRefs(sel);
  if (ids.length === 0) return false;
  if (runUi('delete', { ids }).changed && (sel.kind === 'node' || sel.kind === 'edge')) erase();
  return true;
}

export function duplicateSelection(): boolean {
  const mixed = useSelection.getState().selection;
  if ((mixed.kind === 'mixed' || mixed.kind === 'several') && !currentParts()) {
    const ids = stackIds(mixed);
    if (ids.length > 0) runUi('duplicate', { ids });
    return true;
  }
  if (duplicateSelectedShapes()) return true;
  if (currentParts()) return duplicateParts();
  const sel = useSelection.getState().selection;
  if (sel.kind !== 'node') return false;
  runUi('duplicate', { ids: sel.ids });
  return true;
}

/** What moves with the selection: its connections go where their boxes go. */
export const movableRefs = (sel: Selection): string[] => selectionRefs(selectionOfParts({ ...selectionParts(sel), edges: [] }));

export function nudgeSelection(delta: Point): boolean {
  const { selection } = useSelection.getState();
  if ((selection.kind === 'mixed' || selection.kind === 'several') && !currentParts()) {
    const ids = movableRefs(selection);
    if (ids.length > 0) runUi('nudge', { ids, dx: delta.x, dy: delta.y }, { mode: 'coalesce', keepSelection: true });
    return true;
  }
  if (nudgeShapes(delta)) return true;
  const sel = useSelection.getState().selection;
  if (sel.kind !== 'node') return false;
  if (currentParts()) {
    const svg = activeCanvas()?.svg();
    const ids = svg ? shiftable(svg, sel) : [];
    return ids.length > 0 && runUi('nudge', { ids, dx: delta.x, dy: delta.y }, { mode: 'coalesce', keepSelection: true }).changed;
  }
  const boxes = allBoxes();
  useDoc.getState().edit((doc) => ops.nudge(doc, sel.ids, delta, boxes), 'coalesce', boxes);
  return true;
}

/** Selects every box, free shape and connection. */
export function selectAllNodes(): boolean {
  const doc = currentDoc();
  const svg = activeCanvas()?.svg();
  const all = selectionOfParts({
    nodes: Object.keys(useCanvas.getState().nodeBoxes),
    shapes: doc ? shapesOf(doc).flatMap((s) => (typeof s.id === 'string' ? [s.id] : [])) : [],
    edges: svg ? drawnEdges(svg) : [],
  });
  if (all.kind === 'none') return false;
  useSelection.getState().select(all);
  return true;
}

/** Drops selected items that no longer exist in the document (undo, code edits, deletions). */
export function pruneSelection(): void {
  const doc = currentDoc();
  if (!doc) return;
  const { selection: sel, select, clear } = useSelection.getState();
  if (sel.kind === 'shape') {
    const ids = sel.ids.filter((id) => findShape(doc, id));
    if (ids.length === 0) clear();
    else if (ids.length !== sel.ids.length) select({ kind: 'shape', ids });
    return;
  }
  const parts = partsOf(doc);
  if (sel.kind === 'mixed' || sel.kind === 'several') {
    const held = selectionParts(sel);
    const next = selectionOfParts({
      nodes: held.nodes.filter((id) => (parts ? parts.role(doc, id) !== undefined : (ops.findNode(doc, id) ?? ops.attachedOwner(doc, id)))),
      shapes: held.shapes.filter((id) => findShape(doc, id)),
      zones: held.zones.filter((id) => ops.findZone(doc, id)),
      edges: held.edges.filter((index) => ops.edgeAt(doc, index)),
    });
    if (countOf(next) !== countOf(sel)) select(next);
    return;
  }
  if (parts) return prunePaths(doc, parts);
  switch (sel.kind) {
    case 'none':
      return;
    case 'node': {
      const ids = sel.ids.filter((id) => ops.findNode(doc, id) ?? ops.attachedOwner(doc, id));
      if (ids.length === 0) clear();
      else if (ids.length !== sel.ids.length) select({ kind: 'node', ids });
      return;
    }
    case 'zone':
      if (!ops.findZone(doc, sel.id)) clear();
      return;
    case 'lane':
      if (!ops.findLane(doc, sel.id)) clear();
      return;
    case 'edge':
      if (!ops.edgeAt(doc, sel.index)) clear();
  }
}
