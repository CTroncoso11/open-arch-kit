import { useEffect, useMemo, useRef } from 'react';
import { settleDoc } from '../../../../src/commands/settle.ts';
import { dataPressesTexts } from '../../../../src/i18n/data-presses.ts';
import { dataRowsTexts } from '../../../../src/i18n/data-rows.ts';
import { dataIn } from 'oak-format/engine/model/data/case-data.js';
import { DATA_LIMITS } from 'oak-format/engine/model/data/types.js';
import { definitionsIn } from 'oak-format/engine/model/look/definitions.js';
import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import { retargetRefs } from 'oak-format/engine/model/follow.js';
import { patchNode } from 'oak-format/engine/model/ops.js';
import { editView } from 'oak-format/engine/model/pages.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import { objectAt } from 'oak-format/engine/model/path.js';
import type { PieceIndex } from 'oak-format/engine/model/scene/targets.js';
import { runUi } from '../../commands/run';
import { currentDoc, currentFileDoc, useDoc, useParsedDoc } from '../../store/doc';
import { type Selection, selectionParts } from '../../store/selected';
import { useSelection } from '../../store/selection';
import { useUi } from '../../store/ui';
import { useWorkspace } from '../../store/workspace';
import { onDoublePress, onPiecePress } from '../canvas/piece-press';
import { useBoxMarks } from '../canvas/player/step-marks';
import { pieceNames } from '../canvas/player/targets';
import { useTimeline } from '../canvas/player/timeline-store';
import { DOUBLE_TAP_MS } from '../canvas/touch';
import { placeDatum } from '../cases/case-edit';
import { definitionsNow, panelLevels, type StyleLevel } from '../styles/look';
import { CANVAS_PRESS } from '../ui/usePopover';
import { canHold, endpointsOf, freeEndpointId, holdersOf, showTable } from './commands';
import { allPieces, endpointName } from './data-rows';
import { sameDatum, type DatumKey } from './kinds';
import { useDataPanel } from './store';

/* What a press on the canvas does while the data are open: it says which box the list is about, or puts there the datum that is open. */

type Role = 'box' | 'shape';
interface Pressed {
  id: string;
  role: Role;
  element: JsonObject;
}

/** The only box, or free shape, of a selection. The canvas names some of them by their place in the file. */
function boxIn(doc: JsonObject, selection: Selection, index: PieceIndex): Pressed | undefined {
  const { nodes, shapes, zones, edges } = selectionParts(selection);
  const [ref, ...others] = [...nodes, ...shapes, ...zones];
  if (ref === undefined || others.length + edges.length > 0) return undefined;
  const id = index.piece(ref) ? ref : objectAt(doc, ref)?.id;
  const piece = typeof id === 'string' ? index.piece(id) : undefined;
  if (typeof id !== 'string' || !piece || (piece.role !== 'node' && piece.role !== 'shape')) return undefined;
  return { id, role: piece.role === 'node' ? 'box' : 'shape', element: piece.element };
}

/** The box that the list is about: the only one that is selected. */
export function useBoxInView(): string | undefined {
  const doc = useParsedDoc();
  const selection = useSelection((s) => s.selection);
  const index = useMemo(() => doc && allPieces(doc), [doc]);
  return useMemo(() => (doc && index && selection.kind !== 'none' ? boxIn(doc, selection, index)?.id : undefined), [doc, index, selection]);
}

type Placeable = Extract<DatumKey, { kind: 'value' | 'endpoint' }> | (Extract<DatumKey, { level: StyleLevel }> & { kind: 'table' });
const isPlaceable = (key: DatumKey | undefined): key is Placeable => key?.kind === 'value' || key?.kind === 'table' || key?.kind === 'endpoint';

/** Whether the page on the canvas has another table with that name, which is the one that its boxes show. */
export function isReplaced({ name, level }: { name: string; level: StyleLevel }): boolean {
  const file = level === 'file' ? currentFileDoc() : undefined;
  return file !== undefined && panelLevels(file, useDoc.getState().page).some((found) => found.level === 'page' && Object.hasOwn(definitionsIn(found.place.owner).datasets ?? {}, name));
}

const isFull = (index: PieceIndex, box: string): boolean => endpointsOf(index, box).length >= DATA_LIMITS.endpoints;

/** The pieces that can take a datum. */
function placesOf(doc: JsonObject, index: PieceIndex, key: Placeable): string[] {
  switch (key.kind) {
    case 'value':
      return index.ids.filter((id) => index.piece(id)?.role === 'node' && !index.piece(id)?.path.includes('endpoints'));
    case 'table':
      return isReplaced(key) ? [] : holdersOf(doc, index, 'table');
    case 'endpoint':
      return holdersOf(doc, index, 'endpoint').filter((id) => id === key.box || !isFull(index, id));
  }
}

/** The diagram with a row of a box in another one, and all that names it. A connection with its new box stays in the old one: a box does not connect to itself. */
function withRowMoved(view: JsonObject, index: PieceIndex, row: JsonObject, from: string, to: string, id: string): JsonObject {
  const [old, now] = [`${from}.${String(row.id)}`, `${to}.${id}`];
  const isTo = (end: Json | undefined): boolean => typeof end === 'string' && (end === to || end.startsWith(`${to}.`));
  const edges = objects(view.edges).map((edge) => {
    const end = isTo(edge.from) || isTo(edge.to) ? from : now;
    return edge.from === old ? { ...edge, from: end } : edge.to === old ? { ...edge, to: end } : edge;
  });
  const both = patchNode({ ...view, ...(edges.length > 0 ? { edges } : {}) }, to, { endpoints: [...endpointsOf(index, to), { ...row, id }] });
  // The packets go after their connections before the old name goes away.
  const settled = settleDoc(view, both);
  return retargetRefs(patchNode(settled, from, { endpoints: endpointsOf(index, from).filter((other) => other.id !== row.id) }), old, now);
}

/** Takes an endpoint to another box in one undo step, with all that it says and all that names it. Its new name, or undefined when it could not. */
export function moveEndpoint(doc: JsonObject, { box, id }: { box: string; id: string }, to: string): DatumKey | undefined {
  const index = allPieces(doc);
  const row = index.piece(`${box}.${id}`)?.element;
  const file = currentFileDoc();
  if (!row || !file || box === to) return undefined;
  if (isFull(index, to)) {
    const names = pieceNames(doc, useWorkspace.getState().vocab, index, definitionsNow().values);
    useUi.getState().notify(dataRowsTexts().full(names.piece(to), DATA_LIMITS.endpoints), 'bad');
    return undefined;
  }
  const free = freeEndpointId(index, to, id);
  const next = editView(file, useDoc.getState().page, (view) => withRowMoved(view, index, row, box, to, free));
  return next && runUi('replace', { doc: next }, { keepSelection: true }).changed ? { kind: 'endpoint', box: to, id: free } : undefined;
}

/** What a box shows now, and the table that it showed before, which is not there any more. */
export const tableSaid = (table: string, box: string, before: Json | undefined): string =>
  typeof before === 'string' && before !== table ? dataPressesTexts().tableInstead(table, box, before) : dataRowsTexts().placed.table(table, box);

/** Puts a datum where the person has pressed, and says so, or why it cannot be there. */
function putAt(key: Placeable, selection: Selection): void {
  const doc = currentDoc();
  if (!doc) return;
  const t = dataRowsTexts();
  const { notify } = useUi.getState();
  const index = allPieces(doc);
  const pressed = boxIn(doc, selection, index);
  if (!pressed) return notify(t.onlyBox, 'bad');
  const { id: box, role, element } = pressed;
  const name = pieceNames(doc, useWorkspace.getState().vocab, index, definitionsNow().values).piece(box);
  switch (key.kind) {
    case 'value': {
      if (role !== 'box') return notify(t.onlyBox, 'bad');
      const data = dataIn(doc, key.caseId);
      const isThere = data.find((datum) => datum.name === key.name)?.place?.on === box;
      if (isThere || placeDatum(key.caseId, data, key.name, { on: box })) notify(t.placed.value(key.name, name), 'good');
      return;
    }
    case 'table': {
      if (isReplaced(key)) return notify(dataPressesTexts().tableReplaced(key.name), 'bad');
      if (!canHold(doc, index.piece(box), 'table')) return notify(t.noTableHere, 'bad');
      // The columns that it showed are those of the other table.
      if (element.table === key.name || showTable(index, key.name, box)) notify(tableSaid(key.name, name, element.table), 'good');
      return;
    }
    case 'endpoint': {
      if (!canHold(doc, index.piece(box), 'endpoint')) return notify(t.noEndpointHere, 'bad');
      const called = endpointName(index.piece(`${key.box}.${key.id}`)?.element ?? { id: key.id });
      if (key.box !== box) {
        const said = useUi.getState().toast;
        const moved = moveEndpoint(doc, key, box);
        if (!moved) return;
        useDataPanel.getState().edit(moved);
        // What went away with the move, and its undo, is worth more than where it is now.
        if (useUi.getState().toast !== said) return;
      }
      notify(t.placed.endpoint(called, name), 'good');
    }
  }
}

/** Puts it there. What it gives takes it out again while nothing else has changed; there is nothing to take out when it was there already. */
function putToUndo(key: Placeable, pressed: Selection): (() => void) | undefined {
  const { text: before } = useDoc.getState();
  const { editing } = useDataPanel.getState();
  putAt(key, pressed);
  const { text } = useDoc.getState();
  if (text === before) return undefined;
  const { toast } = useUi.getState();
  const { editing: moved } = useDataPanel.getState();
  return () => {
    if (useDoc.getState().text !== text) return;
    useDoc.getState().undo();
    if (useUi.getState().toast === toast) useUi.setState({ toast: undefined });
    if (moved !== editing && sameDatum(useDataPanel.getState().editing, moved)) useDataPanel.getState().edit(editing);
  };
}

interface Waiting {
  pressed: Selection;
  timer: ReturnType<typeof setTimeout>;
}

interface Put {
  pressed: Selection;
  undo: () => void;
}

const isSame = (a: Selection, b: Selection): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * A press on a box puts there what is open. What was selected stays so, and the list with it.
 * A double click is for the text of the box, so each press waits for a second one. What a slower one has put there goes out again.
 */
export function usePlacing(open: Placeable | undefined): void {
  const latest = useRef(open);
  latest.current = open;
  const isOn = open !== undefined;
  useEffect(() => {
    if (!isOn) return;
    let waiting: Waiting | undefined;
    let first: Waiting | undefined;
    /** What the last press put, and what the one before it did. */
    let put: Put | undefined;
    let putBefore: Put | undefined;
    const hold = (): void => {
      first = waiting;
      waiting = undefined;
      clearTimeout(first?.timer);
      putBefore = put;
      put = undefined;
    };
    const stop = onPiecePress(({ before, pressed }) => {
      const key = latest.current;
      const isSecond = first !== undefined && isSame(first.pressed, pressed);
      if (putBefore && !isSame(putBefore.pressed, pressed)) putBefore = undefined;
      if (!isSecond) useSelection.getState().select(before);
      const timer = setTimeout(() => {
        waiting = undefined;
        if (isSecond || !key || !sameDatum(latest.current, key)) return;
        const undo = putToUndo(key, pressed);
        put = undo && { pressed, undo };
      }, DOUBLE_TAP_MS);
      waiting = { pressed, timer };
    });
    const stopDouble = onDoublePress(() => {
      const slow = putBefore;
      hold();
      putBefore = undefined;
      slow?.undo();
    });
    window.addEventListener(CANVAS_PRESS, hold);
    return () => {
      hold();
      stop();
      stopDouble();
      window.removeEventListener(CANVAS_PRESS, hold);
    };
  }, [isOn]);
}

/** While a value, a table or an endpoint is open, a press on a box puts it there, and the boxes that can take it are marked. */
export function useDataPresses(editing: DatumKey | undefined): void {
  const doc = useParsedDoc();
  // What plays, and who asks for boxes for something else, have the presses first.
  const isFree = useTimeline((s) => s.pick === undefined && s.atMs === undefined);
  const open = isFree && isPlaceable(editing) ? editing : undefined;
  usePlacing(open);
  useBoxMarks(useMemo(() => (doc && open ? placesOf(doc, allPieces(doc), open) : undefined), [doc, open]));
}
