import { graphKind, isObject, isPagesDoc, pagesOf, setAt, settleErKeys, viewOf, type JsonObject, type VisualKind } from '../model/index.js';
import { renameHeat, settleEnds, settleSteps } from '../model/animation.js';
import { anchorIds, detachOrphans } from 'oak-format/engine/model/comments.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import { lookElements } from 'oak-format/engine/model/look/elements.js';

type Settler = (before: JsonObject, after: JsonObject) => JsonObject;

/** A comment on a piece that the edit took out stays in its place, on nothing. */
const settleComments: Settler = (before, after) => {
  const pinned = objects(after.comments).flatMap(({ on }) => (typeof on === 'string' ? [on] : []));
  if (pinned.length === 0) return after;
  const [known, left] = [anchorIds(before), anchorIds(after)];
  return pinned.some((on) => known.has(on) && !left.has(on)) ? detachOrphans(after, before) : after;
};

/** What names the pieces of a diagram follows them. */
const settleNames: Settler = (before, after) => settleSteps(before, settleEnds(before, settleComments(before, after)));

const SETTLERS: Partial<Record<VisualKind, Settler>> = {
  er: settleErKeys,
};

/** An edit of a whole pages file: the steps of each page follow the elements of that page. */
function settlePages(before: JsonObject, after: JsonObject): JsonObject {
  let next = after;
  for (const { id } of pagesOf(after)) {
    const old = viewOf(before, id);
    const now = viewOf(next, id);
    if (old?.kind !== 'inline' || now?.kind !== 'inline' || old.page.id !== id) continue;
    const settled = settleNames(old.doc, now.doc);
    if (settled !== now.doc) next = setAt(next, now.path, settled);
  }
  return next;
}

const boxPaths = (diagram: JsonObject): Map<string, string> =>
  new Map(lookElements(diagram).flatMap(({ role, element: { id }, path }) => (role === 'node' && typeof id === 'string' ? [[path.join('.'), id] as const] : [])));

/** The box that an edit of a page renamed: the only one that has another id in its place. */
function renamedBox(before: JsonObject, after: JsonObject): { from: string; to: string } | undefined {
  const [old, now] = [boxPaths(before), boxPaths(after)];
  const [had, has] = [new Set(old.values()), new Set(now.values())];
  const changed = [...old].flatMap(([path, from]) => {
    const to = now.get(path);
    return to === undefined || has.has(from) || had.has(to) ? [] : [{ from, to }];
  });
  return changed.length === 1 ? changed[0] : undefined;
}

/**
 * The heat map of a page can paint with a dataset of the whole file, which the edit of that page does not see: its rows follow
 * a renamed box too, unless the heat map of another page still paints a box with the old name. `file` already has the page.
 */
export function followSharedHeat(file: JsonObject, before: JsonObject, after: JsonObject): JsonObject {
  const { heat } = after;
  if (!isPagesDoc(file) || !isObject(heat) || typeof heat.data !== 'string' || !isObject(file.datasets)) return file;
  const name = heat.data;
  if ((isObject(after.datasets) && Object.hasOwn(after.datasets, name)) || !Object.hasOwn(file.datasets, name)) return file;
  const renamed = renamedBox(before, after);
  if (!renamed) return file;
  const { from, to } = renamed;
  const isNeeded = pagesOf(file).some(({ id }) => {
    const view = viewOf(file, id);
    const other = view?.kind === 'inline' && view.page.id === id ? view.doc : undefined;
    return isObject(other?.heat) && other.heat.data === name && [...boxPaths(other).values()].includes(from);
  });
  if (isNeeded) return file;
  const set = file.datasets[name];
  const painted = { heat, datasets: { [name]: set ?? null } };
  const followed = renameHeat(painted, (id) => (id === from ? to : id));
  return followed === painted || !isObject(followed.datasets) ? file : { ...file, datasets: { ...file.datasets, [name]: followed.datasets[name] ?? null } };
}

/** Runs the invariants of the document after a command; returns `after` itself when nothing changes. `edit` is false when `after` is another document. */
export function settleDoc(before: JsonObject, after: JsonObject, edit = true): JsonObject {
  if (isPagesDoc(before) && isPagesDoc(after)) return edit ? settlePages(before, after) : after;
  const kind = graphKind(after);
  const settle = kind === undefined ? undefined : SETTLERS[kind];
  const settled = settle ? settle(before, after) : after;
  return edit ? settleNames(before, settled) : settled;
}
