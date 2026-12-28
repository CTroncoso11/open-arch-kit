import { paletteItemKey, type JsonObject, type PaletteItem } from 'oak-format/engine/model/model.js';
import { attachedOwner, edgeAt, nodeIds } from 'oak-format/engine/model/ops.js';
import { itemLike } from './quick-add.js';

/** Why the first choice is the likely one: what follows this kind of node here, what most nodes are, a copy of it, or none. */
export type NextReason = 'after' | 'common' | 'same' | 'none';

export interface NextRanking {
  /** The candidates, the likely one first. */
  order: PaletteItem[];
  reason: NextReason;
  /** The evidence behind `after` and `common`: `count` of `of` (edges leaving nodes like the source, or all nodes). */
  count: number;
  of: number;
  /** The likely one creates a node of the source's own kind. */
  sameAsSource: boolean;
}

/** Two items with the same key create the same kind of node. */
export const itemKey = (item: PaletteItem): string => paletteItemKey(item);

function edgesOf(doc: JsonObject): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = [];
  for (let i = 0, e = edgeAt(doc, 0); e; e = edgeAt(doc, ++i)) {
    if (typeof e.from === 'string' && typeof e.to === 'string') out.push({ from: e.from, to: e.to });
  }
  return out;
}

const bump = (counts: Map<string, number>, key: string | undefined): void => {
  if (key !== undefined) counts.set(key, (counts.get(key) ?? 0) + 1);
};

/**
 * Orders the choices of the "what comes next" menu for a node connected from `from`: first the kind that most often follows
 * a node like it in this diagram, else the kind most nodes have (two or more), else one like `from`.
 */
export function rankNext(doc: JsonObject, from: string, candidates: readonly PaletteItem[]): NextRanking | undefined {
  const unique = candidates.filter((c, i) => candidates.findIndex((o) => itemKey(o) === itemKey(c)) === i);
  if (unique.length === 0) return undefined;
  const keyOf = new Map<string, string>();
  for (const id of nodeIds(doc)) {
    const item = attachedOwner(doc, id) === undefined ? itemLike(doc, id) : undefined;
    if (item) keyOf.set(id, itemKey(item));
  }
  const own = keyOf.get(from);
  const after = new Map<string, number>();
  const common = new Map<string, number>();
  for (const key of keyOf.values()) bump(common, key);
  for (const e of edgesOf(doc)) if (own !== undefined && keyOf.get(e.from) === own) bump(after, keyOf.get(e.to));
  const score = (m: Map<string, number>, c: PaletteItem): number => m.get(itemKey(c)) ?? 0;
  const top = (m: Map<string, number>, min: number): PaletteItem | undefined => {
    const best = unique.reduce<PaletteItem | undefined>((b, c) => (b === undefined || score(m, c) > score(m, b) ? c : b), undefined);
    return best && score(m, best) >= min ? best : undefined;
  };
  const followed = top(after, 1);
  const usual = followed ? undefined : top(common, 2);
  const same = unique.find((c) => itemKey(c) === own);
  const likely = followed ?? usual ?? same ?? unique[0];
  const rest = unique
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => c !== likely)
    .sort((a, b) => score(after, b.c) - score(after, a.c) || score(common, b.c) - score(common, a.c) || a.i - b.i)
    .map(({ c }) => c);
  const total = (m: Map<string, number>): number => [...m.values()].reduce((a, b) => a + b, 0);
  const evidence = followed ? { count: score(after, followed), of: total(after) } : usual ? { count: score(common, usual), of: total(common) } : { count: 0, of: 0 };
  return {
    order: likely ? [likely, ...rest] : rest,
    reason: followed ? 'after' : usual ? 'common' : same ? 'same' : 'none',
    ...evidence,
    sameAsSource: likely !== undefined && itemKey(likely) === own,
  };
}
