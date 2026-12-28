import { compact } from 'oak-format/engine/model/data/body/read.js';
import type { BodyNode, BodyTable, BodyToken } from 'oak-format/engine/model/data/body/types.js';
import { HIDDEN, isPrivateName } from 'oak-format/engine/model/data/private.js';

export { HIDDEN as MASK };

export interface Segment {
  text: string;
  kind: BodyToken['kind'];
  secret: boolean;
}

export interface Line {
  segments: Segment[];
  cut: boolean;
}

/** The characters of one line that are drawn: a minified body of 64 KB must not make thousands of spans. */
export const LINE_CHARS = 2_000;

export function shownLine(tokens: readonly BodyToken[], revealed: boolean): Line {
  const segments: Segment[] = [];
  let room = LINE_CHARS;
  for (const token of tokens) {
    if (room <= 0) return { segments, cut: true };
    const secret = token.private === true && !revealed;
    const text = secret ? HIDDEN : token.text.slice(0, room);
    segments.push({ text, kind: token.kind, secret });
    room -= text.length;
    if (!secret && text.length < token.text.length) return { segments, cut: true };
  }
  return { segments, cut: false };
}

export const hasSecrets = (lines: readonly (readonly BodyToken[])[]): boolean => lines.some((line) => line.some((token) => token.private === true));

export const coveredText = (lines: readonly (readonly BodyToken[])[]): string =>
  lines.map((line) => line.map((token) => (token.private ? HIDDEN : token.text)).join('')).join('\n');

export const byteSize = (text: string): number => new TextEncoder().encode(text).length;

export const uncovered = (node: BodyNode): BodyNode => ({ ...node, private: false, ...(node.children ? { children: node.children.map(uncovered) } : {}) });

export const nodeText = (node: BodyNode): string => (node.kind === 'null' ? 'null' : (node.value ?? ''));

/** The table of the view, with private columns covered, or with every value once the person asks. */
export function shownTable(table: BodyTable, tree: BodyNode, revealed: boolean): BodyTable {
  if (!revealed) return { columns: table.columns, rows: table.rows.map((row) => row.map((cell, i) => (isPrivateName(table.columns[i] ?? '') ? HIDDEN : cell))) };
  const items = tree.kind === 'list' ? (tree.children ?? []) : [];
  if (items.length !== table.rows.length || items.some((item) => item.kind !== 'object')) return table;
  return {
    columns: table.columns,
    rows: items.map((item, r) => {
      const cells = new Map((item.children ?? []).map((cell) => [cell.key ?? '', cell]));
      return table.columns.map((column, i) => {
        const cell = cells.get(column);
        if (!cell) return table.rows[r]?.[i] ?? '';
        return cell.children ? compact(uncovered(cell)) : (cell.value ?? '');
      });
    }),
  };
}

export interface TreeRow {
  id: string;
  parent: string | undefined;
  depth: number;
  node: BodyNode;
  /** A node whose children cannot be seen stays closed. */
  expandable: boolean;
  open: boolean;
  /** Set on the row that says how many children are not listed. */
  rest?: number;
}

export const TREE_PAGE = 100;
/** The levels that are open before the person opens or closes anything. */
const OPEN_DEPTH = 2;

export interface TreeState {
  toggled: ReadonlyMap<string, boolean>;
  limits: ReadonlyMap<string, number>;
  revealed: boolean;
}

export function treeRows(root: BodyNode, { toggled, limits, revealed }: TreeState): TreeRow[] {
  const rows: TreeRow[] = [];
  const visit = (node: BodyNode, id: string, parent: string | undefined, depth: number): void => {
    const expandable = (node.children?.length ?? 0) > 0 && (revealed || !node.private);
    const open = expandable && (toggled.get(id) ?? depth < OPEN_DEPTH);
    rows.push({ id, parent, depth, node, expandable, open });
    if (!open) return;
    const children = node.children ?? [];
    const limit = limits.get(id) ?? TREE_PAGE;
    children.slice(0, limit).forEach((child, i) => visit(child, `${id}/${i}`, id, depth + 1));
    if (children.length > limit) rows.push({ id: `${id}/more`, parent: id, depth: depth + 1, node, expandable: false, open: false, rest: children.length - limit });
  };
  visit(root, '0', undefined, 0);
  return rows;
}
