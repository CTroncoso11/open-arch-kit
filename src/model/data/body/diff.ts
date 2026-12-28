import type { Body, BodyFormat } from 'oak-format/engine/model/data/types.js';
import { isNumberText } from 'oak-format/engine/model/data/body/node.js';
import { compact, readBody } from 'oak-format/engine/model/data/body/read.js';
import { namesPrivate } from 'oak-format/engine/model/data/body/tokens.js';
import type { BodyNode } from 'oak-format/engine/model/data/body/types.js';

export type BodyChange = { path: string; kind: 'new' | 'gone' | 'other'; before?: string; after?: string; private: boolean };

/** Formats that write every value as text, so `null`, empty and a list of one look like something else. */
const UNTYPED = new Set<BodyFormat>(['xml', 'csv', 'form', 'multipart']);
type Loose = { before: boolean; after: boolean; any: boolean };

const step = (path: string, key: string): string => (/^[\p{L}\p{N}_$]+$/u.test(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`);
const shown = (node: BodyNode): string => (node.children ? compact(node) : (node.value ?? 'null'));

/** `1.50` and `1.5` are the same number; no digit of a long one is lost. */
const plainNumber = (text: string): string => (isNumberText(text) && !/e/i.test(text) && text.includes('.') ? text.replace(/\.?0+$/, '') : text);

function scalarKey(node: BodyNode, loose: boolean): string {
  if (node.kind === 'null') return loose ? '' : '\0null';
  return plainNumber(node.value ?? '');
}

const isEmpty = (node: BodyNode): boolean => (node.children ? !node.children.length : node.kind === 'null' || node.value === '');

/** By name, where the `@` of an XML attribute does not count unless an element has the same name. */
function byName(node: BodyNode): Map<string, BodyNode> {
  const children = node.children ?? [];
  const elements = new Set(children.map((child) => child.key));
  return new Map(
    children.map((child, i) => {
      const key = node.kind === 'list' ? String(i) : (child.key ?? '');
      const bare = key.slice(1);
      return [key.startsWith('@') && !elements.has(bare) ? bare : key, child];
    }),
  );
}

function compare(a: BodyNode, b: BodyNode, path: string, loose: Loose, out: BodyChange[]): void {
  const secret = a.private || b.private;
  const other = (): void => void out.push({ path, kind: 'other', before: shown(a), after: shown(b), private: secret });
  if (loose.any && (a.children || b.children) && isEmpty(a) && isEmpty(b)) return;
  if (a.kind === 'list' && b.kind !== 'list' && loose.after) return compare(a, { ...b, kind: 'list', children: [b] }, path, loose, out);
  if (b.kind === 'list' && a.kind !== 'list' && loose.before) return compare({ ...a, kind: 'list', children: [a] }, b, path, loose, out);
  if (!a.children && !b.children) {
    if (scalarKey(a, loose.any) !== scalarKey(b, loose.any)) other();
    return;
  }
  if (a.kind !== b.kind) return other();
  const before = byName(a);
  const after = byName(b);
  const at = (key: string): string => (a.kind === 'list' ? `${path}[${key}]` : step(path, key));
  for (const [key, node] of before) {
    const next = after.get(key);
    if (next) compare(node, next, at(key), loose, out);
    else out.push({ path: at(key), kind: 'gone', before: shown(node), private: node.private });
  }
  for (const [key, node] of after) if (!before.has(key)) out.push({ path: at(key), kind: 'new', after: shown(node), private: node.private });
}

/** What changes from one body to another, whatever their formats. A body that does not read is compared as text. */
export function diffBodies(a: Body, b: Body): BodyChange[] {
  const before = readBody(a);
  const after = readBody(b);
  if ('problem' in before || 'problem' in after) {
    return a.text === b.text ? [] : [{ path: '$', kind: 'other', private: namesPrivate(a.text) || namesPrivate(b.text) }];
  }
  const loose = { before: UNTYPED.has(a.format), after: UNTYPED.has(b.format), any: UNTYPED.has(a.format) || UNTYPED.has(b.format) };
  const out: BodyChange[] = [];
  compare(before.tree, after.tree, '$', loose, out);
  return out;
}
