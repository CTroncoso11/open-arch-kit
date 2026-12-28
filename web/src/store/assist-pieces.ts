import { visits } from '../../../src/commands/refs.ts';
import { shapeName, textOf } from '../../../src/model/diff.ts';
import { pairItems, sameJson } from '../../../src/model/list-pairs.ts';
import { partsOf } from '../../../src/model/parts/index.ts';
import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';
import { findNode, graphKind, nodeIds } from 'oak-format/engine/model/ops.js';
import { objects, str, strings } from 'oak-format/engine/model/parts/common.js';
import { sankeyNodes } from 'oak-format/engine/model/parts/sankey.js';
import { shapesOf } from 'oak-format/engine/model/shapes.js';

export interface Piece {
  /** Undefined in the lists whose items have none. */
  id: string | undefined;
  /** The list it is in, as a person sees them: pieces of two lists are never the same one. */
  list: string;
  label: string;
  written: JsonObject;
}

const pieceOf = (list: string, label: string, written: JsonObject): Piece => ({ id: typeof written.id === 'string' ? written.id : undefined, list, label, written });
const named = (list: string, names: readonly string[]): Piece[] => names.map((label) => pieceOf(list, label, { label }));

/** They only hold the pieces, or say where the next ones go. */
const NOT_COUNTED: ReadonlySet<string> = new Set(['root', 'section', 'checkout']);
/** The lists of a piece whose items are pieces too, and are told apart. */
const HELD: ReadonlySet<string> = new Set(['children', 'elements', 'steps', 'else']);

const alone = (obj: JsonObject): JsonObject => Object.fromEntries(Object.entries(obj).filter(([key]) => !HELD.has(key)));

/** The parts that the editor lets a person choose, in the types that are not graphs. */
function partsIn(doc: JsonObject): Piece[] {
  const parts = partsOf(doc);
  if (!parts) return [];
  return visits(doc).flatMap(({ obj, path, container }) => {
    const role = parts.role(doc, path);
    if (role === undefined || NOT_COUNTED.has(role)) return [];
    const said = role === 'message' ? textOf(obj) : undefined;
    const name = parts.name(doc, path);
    return [pieceOf(container === 'children' ? 'elements' : container, said === undefined ? name : `${name} (${said})`, alone(obj))];
  });
}

const placeOf = ({ x, y }: JsonObject): string => `${String(x)}, ${String(y)}`;

function chartPieces(doc: JsonObject): Piece[] {
  const matrix = isObject(doc.matrix) ? doc.matrix : {};
  const values: Json[] = Array.isArray(matrix.values) ? matrix.values : [];
  return [
    ...objects(doc.series).map((series) => pieceOf('series', str(series.name), series)),
    ...named('category', strings(doc.categories)),
    ...objects(doc.points).map((point) => pieceOf('point', textOf(point) ?? placeOf(point), point)),
    ...strings(matrix.y).map((label, i) => pieceOf('row', label, { label, values: values[i] ?? null })),
    ...named('column', strings(matrix.x)),
  ];
}

const sankeyPieces = (doc: JsonObject): Piece[] => [
  ...sankeyNodes(doc).map(({ id, title, color }) => pieceOf('node', title, { id, title, ...(color === undefined ? {} : { color }) })),
  ...objects(doc.links).map((link) => pieceOf('link', `${str(link.from)} → ${str(link.to)}`, link)),
];

const nodesIn = (doc: JsonObject): Piece[] =>
  nodeIds(doc).flatMap((id) => {
    const node = findNode(doc, id);
    return node ? [pieceOf('node', textOf(node) ?? id, node)] : [];
  });

function ownPieces(doc: JsonObject): Piece[] {
  if (graphKind(doc) !== undefined) return nodesIn(doc);
  if (doc.type === 'chart') return chartPieces(doc);
  return doc.type === 'sankey' ? sankeyPieces(doc) : partsIn(doc);
}

/** What is drawn comes from a table of the file: its pieces cannot be counted here. */
export const isRead = (doc: JsonObject): boolean => (doc.type === 'chart' || doc.type === 'sankey') && doc.data !== undefined;

/** What a diagram of any type is made of, its free shapes too, with the names that a person reads. */
export const piecesOf = (doc: JsonObject): Piece[] => [...(isRead(doc) ? [] : ownPieces(doc)), ...shapesOf(doc).map((shape) => pieceOf('shape', shapeName(shape), shape))];

interface PiecePairs {
  removed: Piece[];
  /** The pieces of the newer side, in its order. */
  kept: { piece: Piece; status: 'added' | 'changed' | 'same' }[];
}

const isOnlyText = ({ written }: Piece): boolean => Object.keys(written).length < 2;

interface Pair {
  was: Piece;
  isMoved: boolean;
}
/** By the piece of the newer side. */
type Pairs = Map<Piece, Pair>;

const pairedIn = (pairs: Pairs): Set<Piece> => new Set([...pairs.values()].map(({ was }) => was));

/** The items of one list that no id joins. What is only a text is, in its place, that one with other words. */
function pairByContent(before: readonly Piece[], after: readonly Piece[]): Pairs {
  const { to, moved } = pairItems(before.map(({ written }) => written), after.map(({ written }) => written));
  const pairs: Pairs = new Map();
  before.forEach((was, i) => {
    const now = after[to[i] ?? -1];
    if (now && (was.id === undefined || now.id === undefined)) pairs.set(now, { was, isMoved: moved.has(i) });
  });
  const used = pairedIn(pairs);
  const free = after.filter((piece) => piece.id === undefined && isOnlyText(piece) && !pairs.has(piece));
  before.filter((was) => was.id === undefined && isOnlyText(was) && !used.has(was)).forEach((was, i) => {
    const now = free[i];
    if (now) pairs.set(now, { was, isMoved: false });
  });
  return pairs;
}

/** Which piece of a newer version of a diagram each piece of an older one is: by id, or by what it says and where it is. */
export function pairPieces(before: readonly Piece[], after: readonly Piece[]): PiecePairs {
  const keyOf = ({ id, list }: Piece): string => `${list}:${id ?? ''}`;
  const old = new Map(before.filter(({ id }) => id !== undefined).map((piece) => [keyOf(piece), piece]));
  const pairs: Pairs = new Map();
  for (const piece of after) {
    const was = old.get(keyOf(piece));
    if (was) pairs.set(piece, { was, isMoved: false });
  }
  const joined = pairedIn(pairs);
  for (const list of new Set(before.map((piece) => piece.list))) {
    const isLeft = (piece: Piece): boolean => piece.list === list && !joined.has(piece) && !pairs.has(piece);
    for (const [now, pair] of pairByContent(before.filter(isLeft), after.filter(isLeft))) pairs.set(now, pair);
  }
  const used = pairedIn(pairs);
  return {
    removed: before.filter((piece) => !used.has(piece)),
    kept: after.map((piece) => {
      const pair = pairs.get(piece);
      return { piece, status: !pair ? 'added' : pair.isMoved || !sameJson(pair.was.written, piece.written) ? 'changed' : 'same' };
    }),
  };
}
