import { z } from 'zod';
import { allDocIds, findNode, retargetRefs, type JsonObject, type Selection } from '../model/index.js';
import { getAt, objectAt, pathOf } from 'oak-format/engine/model/path.js';
import { PARTS, partsOf } from '../model/parts/index.js';
import type { PartDescriptor } from 'oak-format/engine/model/parts/types.js';
import { isRefusal, resolverOf, type Refusal, type Target } from './refs.js';
import { RefListSchema, RefSchema } from './schemas.js';
import { defineCommand, edited, refuse, type Command } from './types.js';
import { commandsTexts } from '../i18n/commands.js';
import { modelTexts } from 'oak-format/engine/i18n/model.js';

const PART_TYPES = ['sequence', 'mindmap', 'gantt', 'gitgraph', 'chart', 'wireframe', 'sankey', 'topic'] as const;

const PALETTE_HELP = PART_TYPES.map((kind) => `${kind}: ${PARTS[kind].palette.map((entry) => `${entry.key} = ${entry.label}`).join(', ')}`).join('; ');

function descriptorFor(doc: JsonObject, command: string): PartDescriptor | Refusal {
  const parts = partsOf(doc);
  return parts ?? { refused: `${command}: ${commandsTexts().common.notApplicable(PART_TYPES.join(', '))}` };
}

function targetPath(doc: JsonObject, target: Target): string | undefined {
  if (target.kind === 'part') return target.path;
  if (target.kind === 'node') {
    const node = findNode(doc, target.id);
    return node === undefined ? undefined : pathOf(doc, node);
  }
  return undefined;
}

function resolvePartPaths(doc: JsonObject, parts: PartDescriptor, refs: readonly string[], command: string): string[] | Refusal {
  const paths: string[] = [];
  const resolve = resolverOf(doc);
  for (const ref of refs) {
    if (parts.isNamedOnly?.(doc, ref)) {
      paths.push(ref);
      continue;
    }
    const target = resolve(ref);
    if (isRefusal(target)) {
      if (getAt(doc, ref) !== undefined) {
        paths.push(ref);
        continue;
      }
      return target;
    }
    const path = targetPath(doc, target);
    if (path === undefined) return { refused: `${command}: ${commandsTexts().parts.notElement(ref)}` };
    paths.push(path);
  }
  return paths;
}

const labelsOf = (doc: JsonObject, parts: PartDescriptor, paths: readonly string[]): string[] =>
  paths.map((path) => parts.name(doc, path) || path);

export const nodeSelection = (paths: readonly string[]): Selection => ({ kind: 'node', ids: [...paths] });

const partAddCommand = defineCommand({
  name: 'part_add',
  title: 'Add part',
  description:
    'Adds an element to a drawing made of parts (sequence, mind map, gantt, gitgraph, chart, wireframe, Sankey or event topic) with a key of its palette. near says which elements to insert it next to, like the selection in the editor. One undoable step.',
  args: z.object({
    item: z.string().min(1).describe(`Palette key of the diagram type (${PALETTE_HELP}).`),
    near: RefListSchema.optional().describe('Elements to insert next to (context, like the selection in the editor).'),
  }),
  scope: 'diagram',
  types: PART_TYPES,
  run(doc, { item, near }) {
    const parts = descriptorFor(doc, 'part_add');
    if (isRefusal(parts)) return refuse(parts.refused);
    const entry = parts.palette.find((p) => p.key === item);
    if (!entry) {
      const keys = parts.palette.map((p) => p.key);
      return refuse(`part_add: ${commandsTexts().parts.badKey(item, parts.kind, keys.join(', '))}`);
    }
    const nearPaths = near === undefined ? [] : resolvePartPaths(doc, parts, near, 'part_add');
    if (isRefusal(nearPaths)) return refuse(nearPaths.refused);
    const edit = parts.add(doc, item, nearPaths);
    if (!edit) return refuse(commandsTexts().parts.notAdded(entry.label));
    return edited(doc, edit.doc, edit.paths, commandsTexts().parts.added(entry.label, edit.paths.join(', ')), nodeSelection(edit.paths));
  },
});

const partDeleteCommand = defineCommand({
  name: 'part_delete',
  title: 'Delete parts',
  description:
    'Deletes elements from a drawing made of parts (sequence, mind map, gantt, gitgraph, chart, wireframe, Sankey or event topic). Use it instead of delete in these diagrams: it also removes the references to what was deleted (messages to a deleted participant, links to a deleted task...) and does not leave the diagram incomplete or invalid. One undoable step.',
  args: z.object({ ids: RefListSchema }),
  scope: 'diagram',
  types: PART_TYPES,
  run(doc, { ids }) {
    const parts = descriptorFor(doc, 'part_delete');
    if (isRefusal(parts)) return refuse(parts.refused);
    const paths = resolvePartPaths(doc, parts, ids, 'part_delete');
    if (isRefusal(paths)) return refuse(paths.refused);
    const result = edited(doc, parts.remove(doc, paths), paths, commandsTexts().parts.removed(labelsOf(doc, parts, paths).join(', ')), { kind: 'none' });
    return result.doc === undefined ? refuse(commandsTexts().parts.notRemovable) : result;
  },
});

const partDuplicateCommand = defineCommand({
  name: 'part_duplicate',
  title: 'Duplicate parts',
  description:
    'Duplicates elements of a drawing made of parts right after each one, with new ids and their internal references adjusted; in a mind map it does not duplicate the center. One undoable step.',
  args: z.object({ ids: RefListSchema }),
  scope: 'diagram',
  types: PART_TYPES,
  run(doc, { ids }) {
    const parts = descriptorFor(doc, 'part_duplicate');
    if (isRefusal(parts)) return refuse(parts.refused);
    const paths = resolvePartPaths(doc, parts, ids, 'part_duplicate');
    if (isRefusal(paths)) return refuse(paths.refused);
    const edit = parts.duplicate(doc, paths);
    if (!edit) return refuse(commandsTexts().parts.notDuplicated(labelsOf(doc, parts, paths).join(', '), parts.kind));
    return edited(doc, edit.doc, edit.paths, commandsTexts().parts.duplicated(labelsOf(doc, parts, paths).join(', ')), nodeSelection(edit.paths));
  },
});

const partRenameCommand = defineCommand({
  name: 'part_rename',
  title: 'Rename an id field of a part',
  description:
    'Changes an id-like field of a part (id by default, name of a branch, mainBranch of the diagram...) and updates the references and the anchored comments. One undoable step.',
  args: z.object({
    id: RefSchema,
    key: z.string().min(1).default('id').describe('Id-like field: id, name of a branch, etc.'),
    to: z.string().min(1),
  }),
  scope: 'diagram',
  types: PART_TYPES,
  run(doc, args) {
    const parts = descriptorFor(doc, 'part_rename');
    if (isRefusal(parts)) return refuse(parts.refused);
    const resolved = resolvePartPaths(doc, parts, [args.id], 'part_rename');
    if (isRefusal(resolved)) return refuse(resolved.refused);
    const path = resolved[0] ?? '';
    const to = args.to.trim();
    const next = parts.rename(doc, path, args.key, to);
    if (typeof next === 'string') return refuse(next);
    const t = commandsTexts().parts;
    const where = path === '' ? t.root : path;
    const before = objectAt(doc, path)?.[args.key];
    const from = typeof before === 'string' ? before : '';
    const selection = nodeSelection([path]);
    if (next === doc) return edited(doc, next, [path], t.renamed(args.key, where, from, to), selection);
    if (args.key === 'id' && to !== from && allDocIds(doc).has(to)) return refuse(modelTexts().ids.taken(to));
    const fixed = typeof before === 'string' ? retargetRefs(next, before, to) : next;
    return edited(doc, fixed, [path], t.renamed(args.key, where, from, to), selection);
  },
});

const partKeyCommand = defineCommand({
  name: 'part_key',
  title: 'Create child or sibling (mind map)',
  description: 'Creates a child (Tab) or a sibling (Enter) of the selected element in a mind map, like the editor shortcuts. One undoable step.',
  args: z.object({
    ids: RefListSchema,
    key: z.enum(['Tab', 'Enter']).describe('Tab = child, Enter = sibling.'),
  }),
  scope: 'diagram',
  types: PART_TYPES,
  run(doc, { ids, key }) {
    const parts = descriptorFor(doc, 'part_key');
    if (isRefusal(parts)) return refuse(parts.refused);
    if (!parts.key) return refuse(`part_key: ${commandsTexts().parts.noKeyboard(parts.kind)}`);
    const paths = resolvePartPaths(doc, parts, ids, 'part_key');
    if (isRefusal(paths)) return refuse(paths.refused);
    const edit = parts.key(doc, key, paths);
    const t = commandsTexts().parts;
    const made = key === 'Tab' ? t.child : t.sibling;
    if (!edit) return refuse(t.notCreated(made, key));
    return edited(doc, edit.doc, edit.paths, t.created(made, labelsOf(doc, parts, paths).join(', ')), nodeSelection(edit.paths));
  },
});

export const PART_COMMANDS: readonly Command[] = [partAddCommand, partDeleteCommand, partDuplicateCommand, partRenameCommand, partKeyCommand];
