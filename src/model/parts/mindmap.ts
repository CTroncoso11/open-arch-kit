import { modelTexts } from 'oak-format/engine/i18n/model.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { isInside, joinPath, listAt, moveTo, objectAt, produce, splitPath } from 'oak-format/engine/model/path.js';
import { duplicateAfter, insertNear, removeGuarded, str } from 'oak-format/engine/model/parts/common.js';
import type { PartDescriptor, PartEdit, PartKey } from 'oak-format/engine/model/parts/types.js';

const ROOT = 'root';

const isNode = (doc: JsonObject, path: string): boolean => (path === ROOT || path.startsWith(`${ROOT}.children.`)) && objectAt(doc, path) !== undefined;

const parentOf = (path: string): string | undefined => {
  const at = splitPath(path);
  return at?.list.endsWith('.children') ? at.list.slice(0, -'.children'.length) : undefined;
};

function addChild(doc: JsonObject, parent: string): PartEdit | undefined {
  return isNode(doc, parent) ? insertNear(doc, joinPath(parent, 'children'), undefined, { label: modelTexts().mindmap.newIdea }) : undefined;
}

function addSibling(doc: JsonObject, path: string): PartEdit | undefined {
  const parent = parentOf(path);
  return parent === undefined ? addChild(doc, ROOT) : insertNear(doc, joinPath(parent, 'children'), path, { label: modelTexts().mindmap.newIdea });
}

const target = (doc: JsonObject, selected: readonly string[]): string => selected.find((p) => isNode(doc, p)) ?? ROOT;

/** Moves a node (with its subtree) to the end of `parent`'s children; refused for the root and for its own descendants. */
export function adopt(doc: JsonObject, path: string, parent: string): PartEdit | undefined {
  if (path === ROOT || !isNode(doc, path) || !isNode(doc, parent) || parent === path || isInside(parent, path) || parentOf(path) === parent) return undefined;
  const list = joinPath(parent, 'children');
  const ready = listAt(doc, list)
    ? doc
    : produce(doc, (d) => {
        const p = objectAt(d, parent);
        if (p) p.children = [];
      });
  const r = moveTo(ready, path, list, listAt(ready, list)?.length ?? 0);
  return r && { doc: r.doc, paths: [r.path] };
}

export const mindmap: PartDescriptor = {
  kind: 'mindmap',
  role: (doc, path) => (path === '' ? 'root' : isNode(doc, path) ? (path === ROOT ? 'center' : 'node') : undefined),
  name: (doc, path) => {
    const n = objectAt(doc, path);
    return str(n?.label) || str(n?.tech) || (path === '' ? str(doc.title) : '') || modelTexts().parts.noText;
  },
  get palette() {
    return [{ key: 'node', label: modelTexts().mindmap.idea, thumb: 'mind-node' as const }];
  },
  add: (doc, key, selected) => (key === 'node' ? addChild(doc, target(doc, selected)) : undefined),
  remove: (doc, paths) => removeGuarded(doc, paths.filter((p) => p !== ROOT && isNode(doc, p)), []),
  duplicate: (doc, paths) => duplicateAfter(doc, paths.filter((p) => p !== ROOT && isNode(doc, p))),
  rename: (doc) => doc,
  refs: () => [],
  key: (doc, key: PartKey, selected) => {
    const at = target(doc, selected);
    return key === 'Tab' ? addChild(doc, at) : addSibling(doc, at);
  },
};
