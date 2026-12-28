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
import { techCatalogText } from 'oak-format/engine/tech.js';
import { TEMPLATES, findTemplate, type Template } from '../templates.js';
import { DIAGRAM_TYPES } from 'oak-format/engine/types.js';
import { loadDoc, serialize } from '../doc-text.js';
import { describeIconMatches, findIconsFor, iconHitRow } from './find-icons.js';
import { READS } from './annotations.js';
import { attempt, ok } from './result.js';
import { guideAnswer } from '../guide.js';
import { FEW_TOOLS, type ToolMode } from './tool-mode.js';

export const EditableFormatSchema = z.enum(['oak', 'json']);
export type EditableFormat = z.infer<typeof EditableFormatSchema>;

export function template(id: string): Template {
  const found = findTemplate(id);
  if (!found) throw new Error(`No existe la plantilla "${id}". Plantillas: ${TEMPLATES.map((t) => t.id).join(', ')}.`);
  return found;
}

/** The template's text in the wanted format (.oak or JSON). */
export function templateText(t: Template, format: EditableFormat = t.format): string {
  if (format === t.format) return t.content;
  return serialize(toJson(loadDoc(t.content, `${t.id}.${t.format}`, t.format).data), format);
}

/** How an agent makes a diagram out of the text of a template. */
const makeWith = (isOnline: boolean): string => (isOnline ? 'cloud_create_doc para crear el diagrama con él' : 'diagram_create para crear el archivo');

export function templateList(type?: string, isOnline = false): string {
  const list = TEMPLATES.filter((t) => type === undefined || t.type === type);
  if (list.length === 0) return `No hay plantillas${type ? ` de tipo ${type}` : ''}.`;
  return [`${list.length} plantillas (get_starter_template para el texto, ${makeWith(isOnline)}):`, ...list.map((t) => `- ${t.id} · ${t.type} · ${t.title}: ${t.description}`)].join('\n');
}

export function shapeList(type?: string, filter?: string, family?: string): string {
  const offered = type === undefined ? CATALOG : catalogOffered(type as PaletteKind);
  const rows = offered.filter((entry) => {
    if (family !== undefined && !familiesOf(entry).includes(family as ShapeFamily)) return false;
    return matchesSearch(`${entry.id} ${entry.label} ${FAMILY_LABEL[entry.family]} ${entry.family} ${entry.keywords.join(' ')}`, filter ?? '');
  });
  if (rows.length === 0) return '(sin resultados)';
  const lines = rows.map((entry) => {
    const scope = entry.kind === 'free' ? 'libre' : entry.kind;
    return `${entry.id} · ${entry.label} · ${FAMILY_LABEL[entry.family]} · ${scope} · ${entry.size.w}×${entry.size.h}`;
  });
  const presets = type === undefined ? [] : edgePresetsFor(type as PaletteKind);
  if (presets.length > 0) lines.push(`Conectores: ${presets.map((p) => `${p.id} · ${p.label}`).join(' · ')}`);
  return lines.join('\n');
}

export function iconList(filter?: string, lib?: IconLibId, limit = 40): string {
  const local = `Locales: ${LOCAL_ICONS.join(', ')}`;
  if (filter === undefined || filter.trim() === '') {
    const libs = iconManifest().libs.filter((meta) => lib === undefined || meta.id === lib);
    const rows = libs.map((meta) => {
      const base = `${meta.id} · ${meta.label} · ${meta.count} · ${meta.status} · ${meta.licence.holder}`;
      if (meta.status !== 'blocked') return base;
      const reason = meta.reason ? ` — ${meta.reason}` : '';
      const substitutes = meta.substitutes && meta.substitutes.length > 0 ? ` Alternativas: ${meta.substitutes.join(', ')}.` : '';
      return `${base}${reason}.${substitutes}`;
    });
    const libraries = rows.length > 0 ? ['Bibliotecas:', ...rows] : ['Bibliotecas: (ninguna)'];
    return [local, ...libraries, 'Logos de marca: usa filter para buscar (ej. "postgres").'].join('\n');
  }
  const libHits = searchIconLibs(filter, limit, lib).map((hit) => iconHitRow(hit));
  const found = searchBrands(filter, limit);
  return [
    local,
    '',
    `Bibliotecas para "${filter}":`,
    ...(libHits.length > 0 ? libHits : ['(ninguno)']),
    `Logos para "${filter}":`,
    ...(found.length > 0 ? found.map((f) => `${f.slug}  ${f.title}`) : ['(ninguno)']),
  ].join('\n');
}

export function registerCatalogTools(server: McpServer, { isOnline }: ToolMode = FEW_TOOLS): void {
  server.registerTool(
    'guide',
    {
      title: 'Guía de specs',
      description: `Cómo se escribe un diagrama (${DIAGRAM_TYPES.join(', ')}). Sin chapter da lo que todo diagrama necesita y el índice de los capítulos; con chapter, ese capítulo. Antes de dibujar lee lo primero y después solo el capítulo de lo que dibujas. topic "dsl" es el lenguaje de texto .oak, más corto que el JSON.`,
      inputSchema: {
        topic: z.enum(['json', 'dsl']).optional().describe('json (default): specs JSON y estilo · dsl: lenguaje de texto .oak.'),
        chapter: z.string().min(1).optional().describe('Id de un capítulo, como lo da el índice (cada topic tiene los suyos).'),
      },
      annotations: READS,
    },
    ({ topic, chapter }) => attempt(() => ok(guideAnswer(topic, chapter))),
  );

  server.registerTool(
    'list_icons',
    {
      title: 'Íconos',
      description:
        'Sin filtro: íconos locales (estilo del informe) y una línea por biblioteca (aws4, gcp, azure, cisco19, cisco-safe, ibm, salesforce, android, ios, active-directory; atlassian bloqueada). Con filter: busca en las bibliotecas de íconos ("aws4:lambda"), productos cloud ("cloud:<nombre>") y logos de Simple Icons ("si:<slug>"). Para buscar por concepto ("cola de mensajes", "pago") usa find_icons_for.',
      inputSchema: {
        filter: z.string().optional().describe('Busca íconos por texto o concepto, ej. "base de datos", "lambda", "redis".'),
        query: z.string().optional().describe('Alias de filter (compatibilidad).'),
        lib: z.enum(ICON_LIB_IDS).optional().describe('Limita la búsqueda o el listado a una biblioteca.'),
        limit: z.number().int().min(1).max(200).optional().describe('Máximo de resultados por sección (default 40).'),
      },
      annotations: READS,
    },
    ({ filter, query, lib, limit }) => attempt(() => ok(iconList(filter ?? query, lib, limit))),
  );

  server.registerTool(
    'find_icons_for',
    {
      title: 'Íconos para un concepto',
      description:
        'Busca íconos por concepto, en español o inglés ("base de datos", "cola de mensajes", "pago", "usuario", "database"): devuelve íconos locales, claves tech del catálogo (ponen título, estereotipo e ícono) y logos de marca.',
      inputSchema: { concept: z.string().min(1).describe('Concepto o palabra, ej. "cola de mensajes".') },
      annotations: READS,
    },
    ({ concept }) => attempt(() => ok(describeIconMatches(findIconsFor(concept)))),
  );

  server.registerTool(
    'list_tech',
    {
      title: 'Catálogo de tecnologías',
      description:
        'Tecnologías listas para nodos: "tech": "<clave>" pone título, estereotipo e ícono (GCP, AWS, Azure, bases de datos, mensajería, frameworks, infraestructura, genéricos).',
      inputSchema: { filter: z.string().optional().describe('Filtra por texto, ej. "gcp", "cache", "kafka".') },
      annotations: READS,
    },
    ({ filter }) => attempt(() => ok(techCatalogText(filter) || '(sin resultados)')),
  );

  server.registerTool(
    'list_shapes',
    {
      title: 'Catálogo de formas',
      description:
        'Formas listas (ISO 5807, UML, C4, ER, BPMN y generales) que crean nodos, zonas o formas libres: usa su id en el comando add_node, con shape. Una línea por forma: id · etiqueta · familia · ámbito (libre o tipo) · w×h. Incluye una línea final con los conectores (presets) del tipo.',
      inputSchema: {
        type: z.enum(DIAGRAM_TYPES).optional().describe('Solo las formas disponibles en este tipo de diagrama (las libres salen en todos).'),
        filter: z.string().optional().describe('Filtra por texto, ej. "decisión", "actor", "base de datos".'),
        family: z.enum(FAMILY_ORDER).optional().describe('Solo esta familia del catálogo (basic, general, flowchart, uml-structure, c4, er, bpmn...).'),
      },
      annotations: READS,
    },
    ({ type, filter, family }) => attempt(() => ok(shapeList(type, filter, family))),
  );

  server.registerTool(
    'list_starter_templates',
    {
      title: 'Plantillas de inicio',
      description: 'Plantillas listas (flujos, arquitecturas, secuencia, estados, ER, clases, gantt, mapa mental, git) con contenido realista para empezar un diagrama.',
      inputSchema: { type: z.enum(DIAGRAM_TYPES).optional().describe('Solo las de este tipo de diagrama.') },
      annotations: READS,
    },
    ({ type }) => attempt(() => ok(templateList(type, isOnline))),
  );

  server.registerTool(
    'get_starter_template',
    {
      title: 'Texto de una plantilla',
      description: `Devuelve el texto de una plantilla (.oak por defecto, o JSON) para adaptarlo. Usa ${makeWith(isOnline)}.`,
      inputSchema: {
        id: z.string().min(1).describe('Id de la plantilla (list_starter_templates).'),
        format: EditableFormatSchema.optional().describe('oak (default de la plantilla) o json.'),
      },
      annotations: READS,
    },
    ({ id, format }) =>
      attempt(() => {
        const t = template(id);
        return ok(`${t.title} · ${t.type}\n${t.description}\n\n${templateText(t, format)}`);
      }),
  );
}
