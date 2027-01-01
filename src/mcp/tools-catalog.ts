import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { toJson } from '../canvas-ops.js';
import { LOCAL_ICONS } from 'oak-format/engine/icons.js';
import { searchBrands, searchIconLibs } from '../icon-search.js';
import { iconManifest } from 'oak-format/engine/icon-libs.js';
import {
  CATALOG,
  FAMILY_LABEL,
  FAMILY_ORDER,
  ICON_LIB_IDS,
  catalogOffered,
  edgePresetsFor,
  familiesOf,
  matchesSearch,
  type IconLibId,
  type PaletteKind,
  type ShapeFamily,
} from '../model/index.js';
import { TECH, type Tech } from 'oak-format/engine/tech.js';
import { findTemplate, localTemplates, type Template } from '../templates.js';
import { DIAGRAM_TYPES } from 'oak-format/engine/types.js';
import { loadDoc, serialize } from '../doc-text.js';
import { findIconsFor, iconMatchesData, libIconData, techData } from './find-icons.js';
import { READS } from './annotations.js';
import { attempt, ok, type Data } from './result.js';
import { guideAnswer } from '../guide.js';
import { FEW_TOOLS, type ToolMode } from './tool-mode.js';

export const EditableFormatSchema = z.enum(['oak', 'json']);
export type EditableFormat = z.infer<typeof EditableFormatSchema>;

export function template(id: string): Template {
  const found = findTemplate(id);
  if (!found) throw new Error(`There is no template "${id}". Templates: ${localTemplates().map((t) => t.id).join(', ')}.`);
  return found;
}

/** The template's text in the wanted format (.oak or JSON). */
export function templateText(t: Template, format: EditableFormat = t.format): string {
  if (format === t.format) return t.content;
  return serialize(toJson(loadDoc(t.content, `${t.id}.${t.format}`, t.format).data), format);
}

/** How an agent makes a diagram out of the text of a template. */
const makeWith = (isOnline: boolean): string => (isOnline ? 'cloud_create_doc to create the diagram with it' : 'diagram_create to create the file');

export function templateList(type?: string): Data {
  const list = localTemplates().filter((t) => type === undefined || t.type === type);
  return { templates: list.map(({ id, type, title, description }) => ({ id, type, title, description })) };
}

function shapeRows(type?: string, filter?: string, family?: string): typeof CATALOG {
  const offered = type === undefined ? CATALOG : catalogOffered(type as PaletteKind);
  return offered.filter((entry) => {
    if (family !== undefined && !familiesOf(entry).includes(family as ShapeFamily)) return false;
    return matchesSearch(`${entry.id} ${entry.label} ${FAMILY_LABEL[entry.family]} ${entry.family} ${entry.keywords.join(' ')}`, filter ?? '');
  });
}

export function shapeList(type?: string, filter?: string, family?: string): Data {
  const shapes = shapeRows(type, filter, family).map(({ id, label, family, kind, size }) => ({ id, label, family, scope: kind, w: size.w, h: size.h }));
  const presets = type === undefined || shapes.length === 0 ? [] : edgePresetsFor(type as PaletteKind);
  return { shapes, ...(presets.length > 0 ? { connectors: presets.map(({ id, label }) => ({ id, label })) } : {}) };
}

/** The technologies by category, which is also searched. */
export function techList(filter?: string): Data {
  const q = filter?.toLowerCase();
  const found = [...TECH.values()].filter((t) => !q || `${t.key} ${t.title} ${t.stereotype} ${t.category}`.toLowerCase().includes(q));
  const categories = new Map<string, Tech[]>();
  for (const tech of found) categories.set(tech.category, [...(categories.get(tech.category) ?? []), tech]);
  return { categories: [...categories].map(([name, rows]) => ({ name, tech: rows.map(techData) })) };
}

function libraryList(lib?: IconLibId): Data[] {
  const libs = iconManifest().libs.filter((meta) => lib === undefined || meta.id === lib);
  return libs.map(({ id, label, count, status, licence, reason, substitutes }) => ({
    id,
    label,
    count,
    status,
    licence: licence.holder,
    ...(status === 'blocked' && reason ? { reason } : {}),
    ...(status === 'blocked' && substitutes && substitutes.length > 0 ? { substitutes } : {}),
  }));
}

export function iconList(filter?: string, lib?: IconLibId, limit = 40): Data {
  if (filter === undefined || filter.trim() === '') return { local: LOCAL_ICONS, libraries: libraryList(lib) };
  return {
    local: LOCAL_ICONS,
    icons: searchIconLibs(filter, limit, lib).map(libIconData),
    logos: searchBrands(filter, limit).map(({ slug, title }) => ({ slug, title })),
  };
}

export function registerCatalogTools(server: McpServer, { isOnline }: ToolMode = FEW_TOOLS): void {
  server.registerTool(
    'guide',
    {
      title: 'Spec guide',
      description: `How to write a diagram (${DIAGRAM_TYPES.join(', ')}). Returns {topic, chapter?, text, chapters?: [{id, teaches}]}. Without chapter, text has what every diagram needs and chapters is the index of the chapters; with chapter, text is that chapter. Before you draw, read the first and then only the chapter of what you draw. topic "dsl" is the .oak text language, shorter than JSON.`,
      inputSchema: {
        topic: z.enum(['json', 'dsl']).optional().describe('json (default): JSON specs and style · dsl: .oak text language.'),
        chapter: z.string().min(1).optional().describe('Id of a chapter, as the index gives it (each topic has its own); "all" gives the whole guide.'),
      },
      annotations: READS,
    },
    ({ topic, chapter }) => attempt(() => ok({ ...guideAnswer(topic, chapter) })),
  );

  server.registerTool(
    'list_icons',
    {
      title: 'Icons',
      description:
        'Without filter: {local: icons in the report style, libraries: [{id, label, count, status, licence, reason?, substitutes?}]} (aws4, gcp, azure, cisco19, cisco-safe, ibm, salesforce, android, ios, active-directory; atlassian is blocked). With filter: searches the icon libraries ("aws4:lambda"), cloud products ("cloud:<name>") and Simple Icons logos ("si:<slug>"), and returns {local, icons: [{name, title, library, category?}], logos: [{slug, title}]}. To search by concept ("message queue", "payment") use find_icons_for.',
      inputSchema: {
        filter: z.string().optional().describe('Searches icons by text or concept, e.g. "database", "lambda", "redis".'),
        query: z.string().optional().describe('Alias of filter (compatibility).'),
        lib: z.enum(ICON_LIB_IDS).optional().describe('Limits the search or the list to one library.'),
        limit: z.number().int().min(1).max(200).optional().describe('Maximum results per section (default 40).'),
      },
      annotations: READS,
    },
    ({ filter, query, lib, limit }) => attempt(() => ok(iconList(filter ?? query, lib, limit))),
  );

  server.registerTool(
    'find_icons_for',
    {
      title: 'Icons for a concept',
      description:
        'Searches icons by concept, in Spanish or English ("base de datos", "message queue", "payment", "usuario", "database"). Returns {concept, matched, icons: local icons, tech: [{key, title, stereotype, icon}] (catalogue keys, which set title, stereotype and icon), libraryIcons, logos: brand logos}. In a node set "icon": "<icon>" or "tech": "<key>" (tech brings its icon). If all lists are empty, try another word (Spanish or English) or use list_icons / list_tech.',
      inputSchema: { concept: z.string().min(1).describe('Concept or word, e.g. "message queue".') },
      annotations: READS,
    },
    ({ concept }) => attempt(() => ok(iconMatchesData(findIconsFor(concept)))),
  );

  server.registerTool(
    'list_tech',
    {
      title: 'Technology catalogue',
      description:
        'Ready technologies for nodes: "tech": "<key>" sets title, stereotype and icon (GCP, AWS, Azure, databases, messaging, frameworks, infrastructure, generic). Returns {categories: [{name, tech: [{key, title, stereotype, icon}]}]}.',
      inputSchema: { filter: z.string().optional().describe('Filters by text, e.g. "gcp", "cache", "kafka".') },
      annotations: READS,
    },
    ({ filter }) => attempt(() => ok(techList(filter))),
  );

  server.registerTool(
    'list_shapes',
    {
      title: 'Shape catalogue',
      description:
        'Ready shapes (ISO 5807, UML, C4, ER, BPMN and general) that create nodes, zones or free shapes: use their id in the command add_node, with shape. Returns {shapes: [{id, label, family, scope (free or a diagram type), w, h}], connectors?: [{id, label}] (the connector presets of the type)}.',
      inputSchema: {
        type: z.enum(DIAGRAM_TYPES).optional().describe('Only the shapes available in this diagram type (free ones appear in all).'),
        filter: z.string().optional().describe('Filters by text, e.g. "decision", "actor", "database".'),
        family: z.enum(FAMILY_ORDER).optional().describe('Only this catalogue family (basic, general, flowchart, uml-structure, c4, er, bpmn...).'),
      },
      annotations: READS,
    },
    ({ type, filter, family }) => attempt(() => ok(shapeList(type, filter, family))),
  );

  server.registerTool(
    'list_starter_templates',
    {
      title: 'Starter templates',
      description: `Ready templates (flows, architectures, sequence, states, ER, classes, gantt, mind map, git) with realistic content to start a diagram. Returns {templates: [{id, type, title, description}]}. Use get_starter_template for the text, then ${makeWith(isOnline)}.`,
      inputSchema: { type: z.enum(DIAGRAM_TYPES).optional().describe('Only those of this diagram type.') },
      annotations: READS,
    },
    ({ type }) => attempt(() => ok(templateList(type))),
  );

  server.registerTool(
    'get_starter_template',
    {
      title: 'Template text',
      description: `Returns {id, title, type, description, format, text}: the text of a template (.oak by default, or JSON) to adapt. Use ${makeWith(isOnline)}.`,
      inputSchema: {
        id: z.string().min(1).describe('Id of the template (list_starter_templates).'),
        format: EditableFormatSchema.optional().describe('oak (default of the template) or json.'),
      },
      annotations: READS,
    },
    ({ id, format }) =>
      attempt(() => {
        const t = template(id);
        const { title, type, description } = t;
        return ok({ id: t.id, title, type, description, format: format ?? t.format, text: templateText(t, format) });
      }),
  );
}
