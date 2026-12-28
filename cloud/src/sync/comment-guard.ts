import { isDeepStrictEqual } from 'node:util';
import * as Y from 'yjs';
import { DOC_ROOT } from '../../../src/sync/index.js';
import { CommentSchema } from 'oak-format/engine/specs/comment.js';

const COMMENTS = 'comments';
/** Array items have no key: their step in a path is this marker. */
const ITEM = '#';
/** The maps that hold a `comments` list: the diagram, and the inline diagram of each page of a pages document. */
const HOLDERS: readonly (readonly string[])[] = [[DOC_ROOT], [DOC_ROOT, 'pages', ITEM, 'diagram']];
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** The part of a Yjs type a path walk needs. */
interface TypeNode {
  readonly parent: TypeNode | null;
  readonly _item: { readonly parentSub: string | null } | null;
}

type Plain = null | boolean | number | string | Uint8Array | Plain[] | { [key: string]: Plain };
type PlainRecord = { [key: string]: Plain };

const isRecord = (v: Plain | undefined): v is PlainRecord => typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof Uint8Array);
const startsWith = (path: readonly string[], prefix: readonly string[]): boolean => prefix.length <= path.length && prefix.every((step, i) => path[i] === step);
const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && startsWith(a, b);

/** Where a type sits in the document: its root's name, then one key per map level and ITEM per array level. */
function pathOf(doc: Y.Doc, type: TypeNode): string[] {
  const path: string[] = [];
  let node = type;
  for (let parent = node.parent; parent !== null; parent = node.parent) {
    path.unshift(node._item?.parentSub ?? ITEM);
    node = parent;
  }
  for (const [name, root] of doc.share) if (root === node) return [name, ...path];
  return path;
}

/** Whether `update` holds nothing `doc` lacks: every struct in it is known and every deletion already done. */
export function changesNothing(doc: Y.Doc, update: Uint8Array): boolean {
  const { structs, ds } = Y.decodeUpdate(update);
  if (structs.some((s) => !(s instanceof Y.Skip) && s.id.clock + s.length > Y.getState(doc.store, s.id.client))) return false;
  for (const [client, ranges] of ds.clients) {
    const known = doc.store.clients.get(client);
    for (const { clock, len } of ranges) {
      if (len === 0) continue;
      if (!known || clock + len > Y.getState(doc.store, client)) return false;
      for (let i = Y.findIndexSS(known, clock); i < known.length; i++) {
        const struct = known[i];
        if (!struct || struct.id.clock >= clock + len) break;
        if (!struct.deleted) return false;
      }
    }
  }
  return true;
}

/** Whether a change to `keys` of `type` stays inside comment lists (or only adds, replaces or removes a whole list). */
export function onlyCommentPaths(doc: Y.Doc, changed: ReadonlyMap<TypeNode, ReadonlySet<string | null>>): boolean {
  for (const [type, keys] of changed) {
    const path = pathOf(doc, type);
    if (HOLDERS.some((holder) => startsWith(path, [...holder, COMMENTS]))) continue;
    if (HOLDERS.some((holder) => same(path, holder)) && [...keys].every((key) => key === COMMENTS)) continue;
    return false;
  }
  return true;
}

/** Plain JSON of a Yjs value, with objects that have no prototype: a `__proto__` key stays a key. */
function plain(value: unknown): Plain {
  if (value instanceof Y.Map) {
    const out: PlainRecord = Object.create(null) as PlainRecord;
    for (const [key, item] of value.entries()) out[key] = plain(item);
    return out;
  }
  if (value instanceof Y.Array) return value.toArray().map(plain);
  if (value instanceof Y.AbstractType) return null;
  if (value === undefined) return null;
  return value as Plain;
}

/** The comment lists of the document, by holder ('' for the diagram, `pages.<i>` for a page); undefined when a holder has none. */
export function commentLists(doc: Y.Doc): Map<string, Plain | undefined> {
  const root = doc.getMap(DOC_ROOT);
  const lists = new Map<string, Plain | undefined>([['', root.has(COMMENTS) ? plain(root.get(COMMENTS)) : undefined]]);
  const pages = root.get('pages');
  if (pages instanceof Y.Array) {
    pages.forEach((page: unknown, i: number) => {
      const diagram = page instanceof Y.Map ? page.get('diagram') : undefined;
      if (diagram instanceof Y.Map) lists.set(`pages.${i}`, diagram.has(COMMENTS) ? plain(diagram.get(COMMENTS)) : undefined);
    });
  }
  return lists;
}

function hasUnsafeKey(value: Plain): boolean {
  if (Array.isArray(value)) return value.some(hasUnsafeKey);
  if (!isRecord(value)) return false;
  return Object.keys(value).some((key) => UNSAFE_KEYS.has(key) || hasUnsafeKey(value[key] ?? null));
}

/** The comments of a valid list (each one a valid comment, ids unique), or undefined. */
function validComments(list: Plain | undefined): PlainRecord[] | undefined {
  if (list === undefined) return [];
  if (!Array.isArray(list) || hasUnsafeKey(list)) return undefined;
  const ids = new Set<string>();
  const out: PlainRecord[] = [];
  for (const item of list) {
    if (!isRecord(item) || !CommentSchema.safeParse(item).success) return undefined;
    const id = String(item.id);
    if (ids.has(id)) return undefined;
    ids.add(id);
    out.push(item);
  }
  return out;
}

const repliesOf = (c: PlainRecord): Plain[] => (Array.isArray(c.replies) ? c.replies : []);
const signedBy = (name: string) => (r: Plain): boolean => isRecord(r) && r.by === name;

function withoutThread({ replies: _replies, resolved: _resolved, ...rest }: PlainRecord): PlainRecord {
  return rest;
}

/** A change to an existing comment: replies are only added, signed by `name`; others' comments may only be resolved or answered. */
function changeAllowed(name: string, before: PlainRecord, after: PlainRecord): boolean {
  const old = repliesOf(before);
  const next = repliesOf(after);
  if (next.length < old.length || !old.every((r, i) => isDeepStrictEqual(r, next[i]))) return false;
  if (!next.slice(old.length).every(signedBy(name))) return false;
  if (before.by === name) return after.by === name;
  return isDeepStrictEqual(withoutThread(before), withoutThread(after));
}

function listChangeAllowed(name: string, before: Plain | undefined, after: Plain | undefined): boolean {
  const next = validComments(after);
  if (!next) return false;
  const old = new Map((validComments(before) ?? []).map((c) => [String(c.id), c]));
  const kept = new Set<string>();
  for (const c of next) {
    const id = String(c.id);
    kept.add(id);
    const prev = old.get(id);
    if (!prev) {
      if (c.by !== name || !repliesOf(c).every(signedBy(name))) return false;
    } else if (!isDeepStrictEqual(prev, c) && !changeAllowed(name, prev, c)) return false;
  }
  return [...old].every(([id, c]) => kept.has(id) || c.by === name);
}

/**
 * Whether a comment-only user named `name` may turn the comment lists `before` into `after`: lists stay valid, new
 * comments and replies carry the user's name, and only the user's own comments are edited or deleted.
 */
export function commentEditAllowed(name: string, before: ReadonlyMap<string, Plain | undefined>, after: ReadonlyMap<string, Plain | undefined>): boolean {
  if (before.size !== after.size) return false;
  for (const [where, list] of after) {
    if (!before.has(where)) return false;
    const prev = before.get(where);
    if (!isDeepStrictEqual(prev, list) && !listChangeAllowed(name, prev, list)) return false;
  }
  return true;
}
