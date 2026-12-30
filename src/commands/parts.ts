import { z } from 'zod';
import { allDocIds, findNode, retargetRefs, type JsonObject, type Selection } from '../model/index.js';
import { getAt, objectAt, pathOf } from 'oak-format/engine/model/path.js';
import { PARTS, partsOf } from '../model/parts/index.js';
import type { PartDescriptor } from 'oak-format/engine/model/parts/types.js';
import { isRefusal, resolveRef, type Refusal, type Target } from './refs.js';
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
  for (const ref of refs) {
    if (parts.isNamedOnly?.(doc, ref)) {
      paths.push(ref);
      continue;
    }
    const target = resolveRef(doc, ref);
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

export const partAddCommand = defineCommand({
  name: 'part_add',
  title: 'Agregar parte',
  description:
    'Agrega un elemento a un dibujo por partes (secuencia, mapa mental, gantt, gitgraph, gráfico, wireframe, Sankey o tema de eventos) con una clave de su paleta. near indica junto a qué elementos se inserta, como la selección en el editor. Un solo paso deshacible.',
  args: z.object({
    item: z.string().min(1).describe(`Clave de la paleta del tipo de diagrama (${PALETTE_HELP}).`),
    near: RefListSchema.optional().describe('Elementos junto a los que se inserta (contexto, como la selección en el editor).'),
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

export const partDeleteCommand = defineCommand({
  name: 'part_delete',
  title: 'Eliminar partes',
  description:
    'Elimina elementos de un dibujo por partes (secuencia, mapa mental, gantt, gitgraph, gráfico, wireframe, Sankey o tema de eventos). Úsalo en vez de delete en estos diagramas: quita también las referencias a lo borrado (mensajes a un participante eliminado, enlaces a una tarea eliminada...) y no deja el diagrama incompleto o inválido. Un solo paso deshacible.',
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

export const partDuplicateCommand = defineCommand({
  name: 'part_duplicate',
  title: 'Duplicar partes',
  description:
    'Duplica elementos de un dibujo por partes justo después de cada uno, con ids nuevos y sus referencias internas ajustadas; en el mapa mental no duplica el centro. Un solo paso deshacible.',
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

export const partRenameCommand = defineCommand({
  name: 'part_rename',
  title: 'Renombrar campo id de una parte',
  description:
    'Cambia un campo tipo id de una parte (id por defecto, name de una rama, mainBranch del diagrama...) y actualiza las referencias y los comentarios anclados. Un solo paso deshacible.',
  args: z.object({
    id: RefSchema,
    key: z.string().min(1).default('id').describe('Campo tipo id: id, name de rama, etc.'),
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

export const partKeyCommand = defineCommand({
  name: 'part_key',
  title: 'Crear hijo o hermano (mapa mental)',
  description: 'Crea un hijo (Tab) o un hermano (Enter) del elemento seleccionado en un mapa mental, como los atajos del editor. Un solo paso deshacible.',
  args: z.object({
    ids: RefListSchema,
    key: z.enum(['Tab', 'Enter']).describe('Tab = hijo, Enter = hermano.'),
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
