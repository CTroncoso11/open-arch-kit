import { retargetRefs } from 'oak-format/engine/model/comments.js';
import { GRAPHS } from 'oak-format/engine/model/graph.js';
import { slugId } from 'oak-format/engine/model/ids.js';
import { isObject, type JsonObject, type Patch, type VisualKind } from 'oak-format/engine/model/model.js';
import { attachedOwner, edgeAt, findLane, findNode, findZone, graphKind, patchEdge, patchLane, patchNode, patchZone, renameId, uniqueId } from 'oak-format/engine/model/ops.js';
import { joinPath, objectAt, patchAt, pathOf, setAt } from 'oak-format/engine/model/path.js';
import { textStyleOf } from 'oak-format/engine/render/text-style.js';
import type { TextStyle } from 'oak-format/engine/specs/style.js';

/** What an inline label editor writes to: a graph element, or a node of a part drawing (mind map) by JSON path. */
export type LabelTarget =
  | { kind: 'node'; id: string }
  | { kind: 'zone'; id: string }
  | { kind: 'lane'; id: string }
  | { kind: 'edge'; index: number }
  | { kind: 'part'; path: string };

export interface LabelSpec {
  key: string;
  text: string;
  /** The renderer wraps this text and honours line breaks (Shift+Enter). */
  multiline: boolean;
  /** What the drawing shows without a label (the id); typing it back removes the label. */
  fallback?: string;
}

interface NodeLabel {
  key: string;
  multiline: boolean;
  idFallback: boolean;
}

const NODE_LABEL: Record<VisualKind, NodeLabel> = {
  architecture: { key: 'title', multiline: true, idFallback: false },
  flow: { key: 'label', multiline: true, idFallback: false },
  er: { key: 'label', multiline: false, idFallback: true },
  class: { key: 'label', multiline: false, idFallback: true },
  state: { key: 'label', multiline: false, idFallback: true },
};

const NOTE_KEY = 'note';

const textOf = (o: JsonObject, key: string): string => {
  const v = o[key];
  return typeof v === 'string' ? v : '';
};

const withFallback = (spec: LabelSpec, fallback: string | undefined): LabelSpec =>
  fallback === undefined ? spec : { ...spec, text: spec.text || fallback, fallback };

function nodeSpec(doc: JsonObject, id: string): LabelSpec | undefined {
  const owner = attachedOwner(doc, id);
  if (owner !== undefined) {
    const o = findNode(doc, owner) ?? findZone(doc, owner);
    return o && { key: NOTE_KEY, text: textOf(o, NOTE_KEY), multiline: true };
  }
  const kind = graphKind(doc);
  const node = findNode(doc, id);
  if (!kind || !node) return undefined;
  const l = NODE_LABEL[kind];
  return withFallback({ key: l.key, text: textOf(node, l.key), multiline: l.multiline }, l.idFallback ? id : undefined);
}

/** The key of the visible text of each part, by its place: the first pattern that its path has. What has none shows no text of its own. */
const PART_TEXTS: readonly (readonly [place: RegExp, key: string, type?: string])[] = [
  [/^(?:scenarios|traces)\.\d+$/, 'title'],
  [/^(?:animate|scenarios\.\d+)\.steps\.\d+$/, 'label'],
  [/^datasets\./, 'title'],
  [/^packets\./, 'label'],
  [/^nodes\.\d+$/, 'title', 'sankey'],
  [/^groups\.\d+$/, 'title', 'topic'],
  [/^events\.\d+$/, 'label', 'topic'],
  [/^root(?:\.children\.\d+)*$/, 'label', 'mindmap'],
  [/^sections\.\d+\.tasks\.\d+$/, 'name', 'gantt'],
  [/^sections\.\d+$/, 'title', 'gantt'],
  [/^markers\.\d+$/, 'label', 'gantt'],
  [/^participants\.\d+$/, 'label', 'sequence'],
  [/^screens\.\d+$/, 'title', 'wireframe'],
  [/^screens\.\d+\.elements\.\d+(?:\.children\.\d+)*$/, 'text', 'wireframe'],
];

/** The steps of a sequence that are only a text. */
const SEQUENCE_TEXTS = ['note', 'divider'] as const;

/** A definition is one level under its list; what is further in is not a text. */
const isDefinition = (doc: JsonObject, path: string): boolean => {
  const [list = ''] = path.split('.');
  const found = doc[list];
  return isObject(found) && Object.hasOwn(found, path.slice(list.length + 1));
};

/** Only the commits of a git graph show a text of their own. */
function partTextKey(doc: JsonObject, path: string, part: JsonObject): string | undefined {
  if (doc.type === 'gitgraph' && path.startsWith('actions.')) return part.do === 'commit' ? 'message' : undefined;
  if (doc.type === 'sequence' && path.startsWith('steps.')) return SEQUENCE_TEXTS.find((key) => key in part) ?? 'label';
  const [, key] = PART_TEXTS.find(([place, , type]) => place.test(path) && (type === undefined || type === doc.type)) ?? [];
  return /^(?:datasets|packets)\./.test(path) && !isDefinition(doc, path) ? undefined : key;
}

export function labelSpec(doc: JsonObject, t: LabelTarget): LabelSpec | undefined {
  switch (t.kind) {
    case 'node':
      return nodeSpec(doc, t.id);
    case 'zone': {
      const z = findZone(doc, t.id);
      const state = graphKind(doc) === 'state';
      const key = state ? 'label' : 'title';
      return z && withFallback({ key, text: textOf(z, key), multiline: false }, state ? t.id : undefined);
    }
    case 'lane': {
      const l = findLane(doc, t.id);
      return l && withFallback({ key: 'title', text: textOf(l, 'title'), multiline: false }, t.id);
    }
    case 'edge': {
      const e = edgeAt(doc, t.index);
      return e && { key: 'label', text: textOf(e, 'label'), multiline: true };
    }
    case 'part': {
      const o = objectAt(doc, t.path);
      const key = o && partTextKey(doc, t.path, o);
      return o && key !== undefined ? { key, text: textOf(o, key), multiline: true } : undefined;
    }
  }
}

/** The text style the renderer applies to the label of `t` (nodes and mind map ideas carry one; titles and edge labels keep the theme's). */
export function labelStyle(doc: JsonObject, t: LabelTarget): TextStyle {
  switch (t.kind) {
    case 'node':
      return attachedOwner(doc, t.id) === undefined ? textStyleOf(findNode(doc, t.id)) : {};
    case 'part':
      return textStyleOf(objectAt(doc, t.path));
    default:
      return {};
  }
}

function patchLabel(doc: JsonObject, t: LabelTarget, patch: Patch): JsonObject {
  switch (t.kind) {
    case 'node': {
      const owner = attachedOwner(doc, t.id);
      if (owner === undefined) return patchNode(doc, t.id, patch);
      return findNode(doc, owner) ? patchNode(doc, owner, patch) : patchZone(doc, owner, patch);
    }
    case 'zone':
      return patchZone(doc, t.id, patch);
    case 'lane':
      return patchLane(doc, t.id, patch);
    case 'edge':
      return patchEdge(doc, t.index, patch);
    case 'part':
      return patchAt(doc, t.path, patch);
  }
}

/** Lanes, zones and boxes without a technology do not draw without a title: the element that needs one, or undefined. */
function needsText(doc: JsonObject, t: LabelTarget): JsonObject | undefined {
  const kind = graphKind(doc);
  if (t.kind === 'lane') return findLane(doc, t.id);
  if (t.kind === 'zone') return kind === 'state' ? undefined : findZone(doc, t.id);
  if (t.kind !== 'node' || kind !== 'architecture' || attachedOwner(doc, t.id) !== undefined) return undefined;
  const node = findNode(doc, t.id);
  return node?.tech === undefined ? node : undefined;
}

/** A part that is only its text, or that is not right without it. */
const isPartText = (doc: JsonObject, t: LabelTarget, key: string): boolean =>
  t.kind === 'part' && ((doc.type === 'sequence' && key !== 'label') || (doc.type === 'gantt' && /^(?:sections|markers)\./.test(t.path)) || (doc.type === 'topic' && t.path.startsWith('events.')) || /^(?:scenarios|traces)\.\d+$/.test(t.path));

/** The document with `text` as the label of `t`, or without it. */
function writeLabel(doc: JsonObject, t: LabelTarget, { key, fallback }: LabelSpec, text: string): JsonObject {
  if (text === '' && t.kind === 'part' && isPartText(doc, t, key)) return setAt(doc, joinPath(t.path, key), text);
  const needed = needsText(doc, t);
  if (needed && text === '') return setAt(doc, joinPath(pathOf(doc, needed) ?? '', key), text);
  return patchLabel(doc, t, { [key]: text === '' || (text === fallback && !needed) ? undefined : text });
}

const isIdTarget = (t: LabelTarget): t is { kind: 'node' | 'zone' | 'lane'; id: string } => t.kind === 'node' || t.kind === 'zone' || t.kind === 'lane';

/**
 * Writes the label of `t`. An empty text removes the key, or stays empty when the element needs one; a single-line label gets its line breaks folded into spaces;
 * a label equal to the id it falls back to is removed. With `followId`, a node takes a unique id slugged from the new
 * text (edges, lanes, positions and comments follow). `id` is the element's id afterwards.
 */
export function setLabel(doc: JsonObject, t: LabelTarget, text: string, followId = false): { doc: JsonObject; id: string | undefined } {
  const id = isIdTarget(t) ? t.id : undefined;
  const spec = labelSpec(doc, t);
  if (!spec) return { doc, id };
  const typed = spec.multiline ? text.trim() : text.replace(/\s*\n\s*/g, ' ').trim();
  const patched = typed === spec.text ? doc : writeLabel(doc, t, spec, typed);
  const kind = graphKind(doc);
  const sep = kind === undefined ? '-' : GRAPHS[kind].idSep;
  if (!followId || t.kind !== 'node' || typed === '' || slugId(typed, sep) === t.id || attachedOwner(doc, t.id) !== undefined) return { doc: patched, id };
  const next = uniqueId(patched, typed);
  const renamed = renameId(patched, t.id, next);
  return renamed === patched ? { doc: patched, id } : { doc: retargetRefs(renamed, t.id, next), id: next };
}
