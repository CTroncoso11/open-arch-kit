import { create } from 'zustand';
import { labelSpec, labelStyle, type LabelTarget } from '../../../../src/model/edit/labels.ts';
import type { Box, JsonObject, Point } from 'oak-format/engine/model/model.js';
import { findNode } from 'oak-format/engine/model/ops.js';
import { currentDefinitions, currentDoc, currentResolved, flushCollab, useDoc } from '../../store/doc';
import type { Selection } from '../../store/selected';
import { type EdgeId, edgeIds, edgePlace, keepingEdges, onEdgesMoved } from '../../store/edge-trail';
import { useGestures } from '../../store/gestures';
import { useSelection } from '../../store/selection';
import { useUi } from '../../store/ui';
import { edgeRef, runUi } from '../../commands/run';
import { showProperties } from '../shell/side-panels';
import { inheritedOf } from '../styles/look';
import { fillPart, partsOfNode } from '../elements/box-parts';
import { withPackages } from '../styles/seen';
import { boxAt, boxOf, closestIn, groupOf, idOf, toSvgPoint, type GroupClass, type PointerAt } from './dom';
import { placeOf } from './drawn-edges';
import { edgePoints, midpoint } from './edge-geometry';
import { groupLabelTexts, labelTexts, layOver, pieceTexts, samePlace, TextMask, textsBox, textsIn, textsWithin, type Inplace, type TextArea } from './inplace';
import { namedAlign } from './align-next';
import { isPiece } from '../../../../src/model/pieces.ts';
import { traitsOf } from './kinds';
import { gestureOf } from './parts';
import { activeCanvas } from './registry';
import { isCanvasEditable } from './shape-dom';
import { middle } from 'oak-format/engine/model/edit/placement.js';
import { placeIn, toPage, turnedOf } from './turn';
import { canvasTexts } from '../../../../src/i18n/canvas.ts';
import { CLS, labelSelector, SEL } from './svg-names';

export interface LabelEdit {
  target: LabelTarget;
  /** The part of its element that is written, when it is not the name of the box. */
  part?: string | undefined;
  /** The connection of `target`, which is where this one is. */
  edge?: EdgeId;
  text: string;
  multiline: boolean;
  /** Where the label sits, in file coordinates; `place` follows it on every pan and zoom. */
  box: Box;
  place: Inplace;
  serial: number;
}

interface LabelEditState {
  edit: LabelEdit | undefined;
  set: (edit: LabelEdit | undefined) => void;
}

export const useLabelEdit = create<LabelEditState>()((set) => ({ edit: undefined, set: (edit) => set({ edit }) }));

useDoc.subscribe((s, prev) => {
  if (s.file !== prev.file || s.page !== prev.page) useLabelEdit.getState().set(undefined);
});

/** Closes the editor of a connection that is gone, or that cannot be told from others: its text would go to another one. */
function closeLost(typed: string | undefined): void {
  const { edit, set } = useLabelEdit.getState();
  if (!edit) return;
  set(undefined);
  useUi.getState().notify(canvasTexts().textEdit.lost(typed === edit.text ? undefined : typed), 'bad');
}

const isLost = ({ target, edge }: LabelEdit): boolean => target.kind === 'edge' && (edge === undefined || edgePlace(edge) === undefined);

onEdgesMoved(() => {
  const { edit, set } = useLabelEdit.getState();
  if (edit?.target.kind !== 'edge' || edit.edge === undefined) return;
  const index = edgePlace(edit.edge);
  if (index !== undefined && index !== edit.target.index) set({ ...edit, target: { kind: 'edge', index } });
  // A merge may still say that it gave other names to its boxes.
  if (index === undefined) {
    queueMicrotask(() => {
      const now = useLabelEdit.getState().edit;
      if (now?.serial === edit.serial && isLost(now)) closeLost(useGestures.getState().draft?.value);
    });
  }
});

const mask = new TextMask();

useLabelEdit.subscribe((s) => {
  if (!s.edit) mask.show();
});

const TITLE_W = 280;
const TITLE_H = 30;
const EDGE_W = 160;
const EDGE_LINE = 16;
const EDGE_MAX_LINES = 5;

let serial = 0;

/** Nodes created in this session keep an id that follows their first inline rename (e.g. «nueva-accion» → «validar-pago»). */
const fresh = new Set<string>();

export function markFresh(ids: readonly string[]): void {
  for (const id of ids) fresh.add(id);
}

/** The title strip of a zone or lane: as wide as its title when that is longer, never wider than the box; it hides the title and fades its subtitle. */
function titleStrip(svg: SVGSVGElement, g: Element, text: string): TextArea {
  const b = boxOf(g);
  const strip = { x: b.x, y: b.y, w: Math.min(b.w, TITLE_W), h: Math.min(b.h, TITLE_H) };
  const inStrip = textsWithin(svg, { ...strip, w: b.w });
  const drawn = labelTexts(inStrip, text);
  const texts = drawn.length > 0 ? drawn : groupLabelTexts(g, text);
  const title = textsBox(texts);
  const box = title ? { ...strip, w: Math.min(b.w, Math.max(strip.w, title.x + title.w + (title.x - b.x) - b.x)) } : strip;
  return { box, texts, around: inStrip };
}

/** An edge label is edited in a band at least `EDGE_W` wide around its middle, growing as its lines wrap. */
function edgeArea(mid: Point, label: Element | null, text: string): TextArea {
  const b = label ? boxOf(label) : undefined;
  const w = Math.max(b?.w ?? 0, EDGE_W);
  const h = Math.max(b?.h ?? 0, EDGE_LINE);
  return {
    box: { x: mid.x - w / 2, y: mid.y - h / 2, w, h },
    texts: label ? groupLabelTexts(label, text) : [],
    around: label ? textsIn(label) : [],
    grow: EDGE_LINE * EDGE_MAX_LINES,
  };
}

/** Around the letters of a part, so that the editor does not touch them. */
const PART_PAD = 4;
const PART_W = 60;

/** The lines that show `text` in the piece at `path`. */
function partTexts(svg: SVGSVGElement, path: string, text: string): SVGTextElement[] {
  const own = gestureOf(svg)?.textsOf?.(svg, path, text) ?? [];
  return own.length > 0 ? own : labelTexts(pieceTexts(svg, path), text);
}

/** The group of a part inside the element of a box. */
const partGroup = (svg: SVGSVGElement, id: string, part: string): Element | null => groupOf(svg, CLS.node, id)?.querySelector(`.${CLS.part}[data-part="${CSS.escape(part)}"]`) ?? null;

/** Over the letters of a part, with room to write more. */
function elementPartArea(svg: SVGSVGElement, id: string, part: string): TextArea | undefined {
  const [node, g] = [groupOf(svg, CLS.node, id), partGroup(svg, id, part)];
  const texts = g ? textsIn(g) : [];
  const b = textsBox(texts);
  if (!node || !b) return undefined;
  const body = turnedOf(node);
  const at = placeIn(node).toSeen({ x: b.x - PART_PAD, y: b.y - 1, w: Math.max(b.w + 2 * PART_PAD, PART_W), h: b.h + 2 });
  const mid = toPage(middle(at), body);
  return { box: { x: mid.x - at.w / 2, y: mid.y - at.h / 2, w: at.w, h: at.h, ...(body.turn ? { turn: body.turn } : {}) }, texts, around: textsIn(node), grow: EDGE_LINE * EDGE_MAX_LINES };
}

/** The text of an element under the pointer that the box can say. */
function partUnder(svg: SVGSVGElement, e: PointerAt, id: string): string | undefined {
  const inPart = (el: Element): boolean => {
    const { left, right, top, bottom } = el.getBoundingClientRect();
    return e.clientX >= left - PART_PAD && e.clientX <= right + PART_PAD && e.clientY >= top - PART_PAD && e.clientY <= bottom + PART_PAD;
  };
  return partsOfNode(id).find(({ name, kind }) => {
    const g = kind === 'text' ? partGroup(svg, id, name) : null;
    return g !== null && (closestIn(e.target, `.${CLS.part}`) === g || inPart(g));
  })?.name;
}

/** A piece with letters away from its middle is not a box around them: a message, or a frame with others inside. */
const hasLooseText = (svg: SVGSVGElement, path: string): boolean => traitsOf(svg).hasLooseText || !isPiece(currentDoc() ?? {}, path);

function partArea(svg: SVGSVGElement, path: string, text: string): TextArea | undefined {
  const g = groupOf(svg, CLS.node, path);
  if (!g) return undefined;
  const texts = partTexts(svg, path, text);
  if (!hasLooseText(svg, path)) return { box: turnedOf(g), texts, around: textsIn(g) };
  const b = textsBox(texts);
  const own = boxOf(g);
  const mid = b ? { x: b.x + b.w / 2, y: b.y + b.h / 2 } : { x: own.x + own.w / 2, y: own.y + own.h / 2 };
  const w = Math.max((b?.w ?? 0) + 2 * PART_PAD, EDGE_W);
  const h = Math.max((b?.h ?? 0) + 2, EDGE_LINE);
  // A text that is tied to a side grows from there.
  const anchor = b && (texts[0]?.getAttribute('text-anchor') ?? 'start');
  const x = b && anchor === 'start' ? b.x - PART_PAD : b && anchor === 'end' ? b.x + b.w + PART_PAD - w : mid.x - w / 2;
  return { box: { x, y: mid.y - h / 2, w, h }, texts, around: [], grow: EDGE_LINE * EDGE_MAX_LINES };
}

/** Where the label of `t` is edited: the element's box, the lines of `text` in it and the texts around them. */
function targetArea(svg: SVGSVGElement, t: LabelTarget, text: string): TextArea | undefined {
  switch (t.kind) {
    case 'part':
      return partArea(svg, t.path, text);
    case 'node': {
      const g = groupOf(svg, CLS.node, t.id);
      return g ? { box: turnedOf(g), texts: groupLabelTexts(g, text), around: textsIn(g) } : undefined;
    }
    case 'zone':
    case 'lane': {
      const g = groupOf(svg, t.kind === 'zone' ? CLS.zone : CLS.lane, t.id);
      return g ? titleStrip(svg, g, text) : undefined;
    }
    case 'edge': {
      const label = svg.querySelector(labelSelector(t.index));
      const b = label && boxOf(label);
      const mid = b ? { x: b.x + b.w / 2, y: b.y + b.h / 2 } : midpoint(edgePoints(svg, t.index));
      return mid && edgeArea(mid, label, text);
    }
  }
}

/** Lays the editor over the label and hides the rendered text it replaces. */
function placeOver(svg: SVGSVGElement, t: LabelTarget, part?: string): { box: Box; place: Inplace } | undefined {
  const doc = currentResolved();
  // What is drawn has the values of the constants, and what is written has their names.
  const area = part !== undefined && t.kind === 'node' ? elementPartArea(svg, t.id, part) : targetArea(svg, t, (doc && labelSpec(doc, t)?.text) ?? '');
  return doc && area && layOver(svg, mask, area, labelStyle(doc, t));
}

/** The text that the template of a box gives it, when it has none of its own. */
function templateText(doc: JsonObject, t: LabelTarget, key: string): string | undefined {
  const node = t.kind === 'node' ? findNode(doc, t.id) : undefined;
  const definitions = currentDefinitions();
  if (!node || node[key] !== undefined || !definitions) return undefined;
  const { from, selector = '' } = inheritedOf(doc, node, 'node', definitions)[key] ?? {};
  const given = from === 'template' ? withPackages(definitions).templates?.[selector]?.[key] : undefined;
  return typeof given === 'string' ? given : undefined;
}

function selectionFor(t: LabelTarget): Selection {
  switch (t.kind) {
    case 'node':
      return { kind: 'node', ids: [t.id] };
    case 'part':
      return { kind: 'node', ids: [t.path] };
    case 'zone':
    case 'lane':
      return { kind: t.kind, id: t.id };
    case 'edge':
      return { kind: 'edge', index: t.index };
  }
}

export function openLabelEditor(svg: SVGSVGElement, target: LabelTarget, part?: string): boolean {
  if (!isCanvasEditable()) return false;
  const doc = currentDoc();
  const spec = doc && labelSpec(doc, target);
  const over = spec && placeOver(svg, target, part);
  if (!spec || !over) return false;
  useSelection.getState().select(selectionFor(target));
  const [edge] = target.kind === 'edge' ? edgeIds([target.index]) : [];
  const written = target.kind === 'node' && part !== undefined ? partsOfNode(target.id).find(({ name }) => name === part) : undefined;
  useLabelEdit.getState().set({ target, part, ...(edge === undefined ? {} : { edge }), text: written ? (written.own ?? written.usual ?? '') : (templateText(doc, target, spec.key) ?? spec.text), multiline: !written && spec.multiline, ...over, serial: ++serial });
  return true;
}

/** Keeps the open editor over its element, its rendered text hidden, after a pan, a zoom or a re-render that moved it. */
export function relayoutLabelEditor(svg: SVGSVGElement): void {
  const { edit, set } = useLabelEdit.getState();
  if (!edit) return;
  const over = placeOver(svg, edit.target, edit.part);
  if (over && !samePlace(over, edit)) set({ ...edit, ...over });
}

/** Closes the editor; a text (not a cancel) is written as one undo step. */
export function finishLabel(edit: LabelEdit, text: string | undefined): void {
  if (useLabelEdit.getState().edit?.serial !== edit.serial) return;
  // What waits to be sent goes first, as in any edit, and that can bring changes of others.
  flushCollab();
  const open = useLabelEdit.getState().edit;
  if (open?.serial !== edit.serial) return;
  if (text !== undefined && isLost(open)) return closeLost(text);
  useLabelEdit.getState().set(undefined);
  const t = open.target;
  if (t.kind === 'node' && open.part !== undefined) {
    if (text !== undefined && text !== edit.text) fillPart(t.id, open.part, text);
    return;
  }
  if (text === undefined || text === edit.text) {
    if (t.kind === 'node') namedAlign(t.id, t.id);
    return;
  }
  const follow = t.kind === 'node' && fresh.delete(t.id);
  const ref = t.kind === 'edge' ? edgeRef(t.index) : t.kind === 'part' ? t.path : t.id;
  const { result } = keepingEdges(() => runUi('set_text', { id: ref, text, followId: follow }));
  const nextId = result?.selection?.kind === 'node' ? result.selection.ids[0] : undefined;
  if (t.kind === 'node') namedAlign(t.id, nextId ?? t.id);
  if (t.kind === 'node' && nextId !== undefined && nextId !== t.id) useSelection.getState().select({ kind: 'node', ids: [nextId] });
}

/** The zone or lane whose title strip is under `p` (titles may be drawn outside their group). */
function titleAt(svg: SVGSVGElement, target: EventTarget | null, cls: GroupClass, p: Point): string | undefined {
  const hit = closestIn(target, `g.${cls}`);
  const id = hit ? idOf(hit) : boxAt(svg, cls, p);
  const g = id === undefined ? null : groupOf(svg, cls, id);
  return g && p.y - boxOf(g).y <= TITLE_H ? id : undefined;
}

/** The edge label under the pointer, beneath the grips drawn over it (the bend grip sits on the middle of the line). */
function labelUnder(svg: SVGSVGElement, x: number, y: number): Element | undefined {
  const doc = svg.ownerDocument;
  if (typeof doc.elementsFromPoint !== 'function') return undefined;
  return doc
    .elementsFromPoint(x, y)
    .map((el) => el.closest(SEL.label))
    .find((el): el is Element => el !== null);
}

function edgeTarget(el: Element): LabelTarget | undefined {
  const index = placeOf(el);
  return index === undefined ? undefined : { kind: 'edge', index };
}

function targetAt(svg: SVGSVGElement, e: PointerAt): LabelTarget | undefined {
  if (closestIn(e.target, `.${CLS.overlay}`)) {
    const label = labelUnder(svg, e.clientX, e.clientY);
    return label && edgeTarget(label);
  }
  const node = closestIn(e.target, SEL.node);
  if (traitsOf(svg).key === 'data-path') {
    const at = toSvgPoint(svg, e.clientX, e.clientY);
    const path = node ? idOf(node) : at && gestureOf(svg)?.textAt?.(svg, at);
    return path === undefined ? undefined : { kind: 'part', path };
  }
  const edge = closestIn(e.target, `${SEL.edge}, ${SEL.label}`);
  if (edge) return edgeTarget(edge);
  if (node) return { kind: 'node', id: idOf(node) };
  const p = toSvgPoint(svg, e.clientX, e.clientY);
  if (!p) return undefined;
  const zone = titleAt(svg, e.target, CLS.zone, p);
  if (zone !== undefined) return { kind: 'zone', id: zone };
  const lane = titleAt(svg, e.target, CLS.lane, p);
  return lane === undefined ? undefined : { kind: 'lane', id: lane };
}

/** Double-click (or double tap) on a node, edge, zone title or lane: rename in place. */
export function labelDoubleClick(svg: SVGSVGElement, e: PointerAt): boolean {
  const t = targetAt(svg, e);
  return t !== undefined && openLabelEditor(svg, t, t.kind === 'node' ? partUnder(svg, e, t.id) : undefined);
}

/** How near its letters a double press is on a text, in screen px. */
const TEXT_PX = 6;

function onText({ clientX, clientY }: PointerAt, texts: readonly Element[]): boolean {
  return texts.some((el) => {
    const { left, right, top, bottom } = el.getBoundingClientRect();
    return clientX >= left - TEXT_PX && clientX <= right + TEXT_PX && clientY >= top - TEXT_PX && clientY <= bottom + TEXT_PX;
  });
}

/** Double-click (or double tap): over a text it is changed there; over the rest of a box, or on one with no text, its properties open. */
export function elementDoubleClick(svg: SVGSVGElement, e: PointerAt): boolean {
  const t = targetAt(svg, e);
  const box = t?.kind === 'node' ? t.id : t?.kind === 'part' && !hasLooseText(svg, t.path) ? t.path : undefined;
  if (!t || box === undefined) return labelDoubleClick(svg, e);
  if (onText(e, t.kind === 'part' ? pieceTexts(svg, box) : textsIn(groupOf(svg, CLS.node, box) ?? svg)) && labelDoubleClick(svg, e)) return true;
  if (!isCanvasEditable()) return false;
  useSelection.getState().select(selectionFor(t));
  showProperties();
  return true;
}

function selectedTarget(svg: SVGSVGElement): LabelTarget | undefined {
  const sel = useSelection.getState().selection;
  switch (sel.kind) {
    case 'node': {
      const [id] = sel.ids;
      if (sel.ids.length !== 1 || id === undefined) return undefined;
      return traitsOf(svg).key === 'data-path' ? { kind: 'part', path: id } : { kind: 'node', id };
    }
    case 'zone':
    case 'lane':
      return { kind: sel.kind, id: sel.id };
    case 'edge':
      return { kind: 'edge', index: sel.index };
    default:
      return undefined;
  }
}

/** F2 / Enter: rename the selected element in place. */
export function openSelectedLabel(): boolean {
  const svg = activeCanvas()?.svg();
  const t = svg && selectedTarget(svg);
  return !!svg && t !== undefined && openLabelEditor(svg, t);
}
