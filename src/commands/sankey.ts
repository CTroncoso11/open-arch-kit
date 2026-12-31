import { z } from 'zod';
import { sankeyTexts } from 'oak-format/engine/i18n/sankey.js';
import { flows } from 'oak-format/engine/model/data/query.js';
import type { Dataset } from 'oak-format/engine/model/data/types.js';
import { takeId } from 'oak-format/engine/model/ids.js';
import { type Json, type JsonObject } from 'oak-format/engine/model/model.js';
import { objects, str, takenBeside } from 'oak-format/engine/model/parts/common.js';
import { freshNodeId, sankeyNodes, withoutNodes } from 'oak-format/engine/model/parts/sankey.js';
import { QuerySchema } from 'oak-format/engine/specs/data.js';
import { SankeyShape, checkSankey } from 'oak-format/engine/specs/sankey-shape.js';
import { definitionsSeen } from './definitions.js';
import { JsonObjectSchema } from './schemas.js';
import { firstWrong } from './spec-check.js';
import { defineCommand, edited, refuse, type Command, type CommandCtx, type CommandResult } from './types.js';

const Name = z.string().min(1);
const Value = z.number().positive({ error: () => sankeyTexts().valueAboveZero });
const Index = z.number().int().min(0);
const Color = z.string().nullable().optional().describe('Color de la paleta o #rrggbb; null lo quita.');

const SankeyArgsSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('add_node'), title: Name, id: Name.optional(), color: Color }),
  z.object({ action: z.literal('set_node'), id: Name, title: z.string().optional(), color: Color }),
  z.object({ action: z.literal('delete_node'), id: Name }),
  z.object({ action: z.literal('add_link'), from: Name, to: Name, value: Value }),
  z.object({ action: z.literal('set_link'), index: Index, from: Name.optional(), to: Name.optional(), value: Value.optional() }),
  z.object({ action: z.literal('delete_link'), index: Index }),
  z.object({ action: z.literal('unit'), unit: z.string() }),
  z.object({ action: z.literal('data'), data: JsonObjectSchema.nullable() }),
]);
type SankeyArgs = z.infer<typeof SankeyArgsSchema>;

const Form = z.object(SankeyShape).superRefine(checkSankey);

const set = (node: JsonObject, key: string, value: Json | undefined): JsonObject => {
  const { [key]: _old, ...rest } = node;
  return value === undefined || value === null || value === '' ? rest : { ...rest, [key]: value };
};

/** A node that only links name is written the first time something is said of it. */
function writtenNodes(doc: JsonObject, id: string): JsonObject[] {
  const nodes = objects(doc.nodes);
  return nodes.some((node) => node.id === id) ? nodes : [...nodes, { id }];
}

/** The id of a node for a name that a person wrote: an id, or the title of a node. */
function nodeFor(doc: JsonObject, ref: string): string | undefined {
  const all = sankeyNodes(doc);
  return (all.find((node) => node.id === ref) ?? all.find((node) => node.title === ref))?.id;
}

/** A link end: a node that is there, or a new one with that name. */
function ensureNode(doc: JsonObject, ref: string): { doc: JsonObject; id: string } {
  const known = nodeFor(doc, ref);
  if (known !== undefined) return { doc, id: known };
  const id = freshNodeId(doc, ref);
  return { doc: { ...doc, nodes: [...objects(doc.nodes), id === ref ? { id } : { id, title: ref }] }, id };
}

/** The written nodes and links that draw what the data says now. */
function unlinked(doc: JsonObject, { shared }: CommandCtx): JsonObject {
  const { data, ...rest } = doc;
  const query = QuerySchema.safeParse(data);
  const datasets: Record<string, Dataset> = definitionsSeen(doc, shared).datasets ?? {};
  const table = query.success && Object.hasOwn(datasets, query.data.from) ? datasets[query.data.from] : undefined;
  if (!query.success || !table) return rest;
  const made = flows(table, query.data);
  const taken = takenBeside(doc, []);
  const ids = new Map(made.nodes.map((node) => [node.id, takeId(node.title, taken)]));
  const own = new Map(objects(doc.nodes).map((node) => [str(node.id), node]));
  return {
    ...rest,
    nodes: made.nodes.map((node) => {
      const { title, color } = own.get(node.title) ?? {};
      return { id: ids.get(node.id) ?? node.id, title: str(title) || node.title, ...(color === undefined ? {} : { color }) };
    }),
    links: made.links.map((link) => ({ from: ids.get(link.from) ?? link.from, to: ids.get(link.to) ?? link.to, value: link.value })),
  };
}

function apply(doc: JsonObject, args: SankeyArgs, ctx: CommandCtx): { doc: JsonObject; summary: string; path?: string } | { refused: string } {
  const t = sankeyTexts().edit;
  const links = objects(doc.links);
  const written = args.action === 'data' || args.action === 'unit' || args.action === 'set_node';
  if (!written && doc.data !== undefined) return { refused: t.fromData };
  switch (args.action) {
    case 'add_node': {
      const id = args.id ?? freshNodeId(doc, args.title);
      if (sankeyNodes(doc).some((node) => node.id === id)) return { refused: sankeyTexts().repeatedNode(id) };
      const node = set(set({ id }, 'title', args.title === id ? undefined : args.title), 'color', args.color);
      const nodes = [...objects(doc.nodes), node];
      return { doc: { ...doc, nodes }, summary: t.addedNode(args.title), path: `nodes.${nodes.length - 1}` };
    }
    case 'set_node': {
      const id = doc.data === undefined ? nodeFor(doc, args.id) : args.id;
      if (id === undefined) return { refused: t.noNode(args.id) };
      const nodes = writtenNodes(doc, id).map((node) => {
        if (node.id !== id) return node;
        const titled = args.title === undefined ? node : set(node, 'title', args.title);
        return args.color === undefined ? titled : set(titled, 'color', args.color);
      });
      return { doc: { ...doc, nodes }, summary: t.changed, path: `nodes.${nodes.findIndex((node) => node.id === id)}` };
    }
    case 'delete_node': {
      const id = nodeFor(doc, args.id);
      if (id === undefined) return { refused: t.noNode(args.id) };
      return { doc: withoutNodes(doc, new Set([id])), summary: t.removed(args.id) };
    }
    case 'add_link': {
      const from = ensureNode(doc, args.from);
      const to = ensureNode(from.doc, args.to);
      return { doc: { ...to.doc, links: [...links, { from: from.id, to: to.id, value: args.value }] }, summary: t.changed };
    }
    case 'set_link': {
      const link = links[args.index];
      if (!link) return { refused: t.noLink(args.index) };
      const from = args.from === undefined ? { doc, id: str(link.from) } : ensureNode(doc, args.from);
      const to = args.to === undefined ? { doc: from.doc, id: str(link.to) } : ensureNode(from.doc, args.to);
      const next = { ...link, from: from.id, to: to.id, value: args.value ?? link.value ?? 1 };
      return { doc: { ...to.doc, links: links.map((other, i) => (i === args.index ? next : other)) }, summary: t.changed };
    }
    case 'delete_link':
      return links[args.index] ? { doc: { ...doc, links: links.filter((_, i) => i !== args.index) }, summary: t.changed } : { refused: t.noLink(args.index) };
    case 'unit':
      return { doc: set(doc, 'unit', args.unit), summary: t.changed };
    case 'data': {
      if (args.data === null) return { doc: unlinked(doc, ctx), summary: t.unlinked };
      const data = Object.fromEntries(Object.entries(args.data).filter(([, value]) => value !== undefined));
      const { links: _links, nodes: _nodes, ...rest } = doc;
      /* With data a written node only says the colour or the title of a value. */
      const kept = doc.data === undefined ? objects(doc.nodes).filter((node) => node.color !== undefined || (str(node.title) || node.id) !== node.id) : objects(doc.nodes);
      return { doc: { ...rest, ...(kept.length > 0 ? { nodes: kept } : {}), data }, summary: t.changed };
    }
  }
}

function run(doc: JsonObject, args: SankeyArgs, ctx: CommandCtx): CommandResult {
  const made = apply(doc, args, ctx);
  if ('refused' in made) return refuse(`sankey_edit: ${made.refused}`);
  const wrong = firstWrong(Form, doc, made.doc);
  if (wrong !== undefined) return refuse(`sankey_edit: ${wrong}`);
  return edited(doc, made.doc, made.path ? [made.path] : [], made.summary, made.path ? { kind: 'node', ids: [made.path] } : undefined);
}

const sankeyEditCommand = defineCommand({
  name: 'sankey_edit',
  title: 'Editar flujo (Sankey)',
  description:
    'Edita un Sankey (type "sankey"), un cambio por paso: add_node {title, id?, color?}; set_node {id, title?, color?}; delete_node {id} (se lleva sus enlaces); add_link {from, to, value} (un nombre nuevo crea el nodo); set_link {index, from?, to?, value?}; delete_link {index}; unit {unit}; data {data} lo une a una tabla ({from, steps: [columna, columna, …], sum?, count?, color?}) y data: null deja escritos los nodos y enlaces que se ven. Los valores son mayores que 0 y el flujo no puede volver atrás.',
  args: SankeyArgsSchema,
  toolShape: {
    action: z.enum(['add_node', 'set_node', 'delete_node', 'add_link', 'set_link', 'delete_link', 'unit', 'data']).describe('Qué hacer.'),
    id: Name.optional(),
    title: z.string().optional(),
    color: Color,
    from: Name.optional(),
    to: Name.optional(),
    value: Value.optional(),
    index: Index.optional().describe('Enlace, contando desde 0.'),
    unit: z.string().optional(),
    data: JsonObjectSchema.nullable().optional(),
  },
  scope: 'diagram',
  types: ['sankey'],
  run,
});

export const SANKEY_COMMANDS: readonly Command[] = [sankeyEditCommand];
