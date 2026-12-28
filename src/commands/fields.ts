import { z } from 'zod';
import {
  acceptedFieldKeys,
  bindRelation,
  clearRelationKey,
  DIAGRAM_DIRECTIONS,
  DIAGRAM_TYPES,
  DRAW_LANGS,
  edgeAt,
  fieldSchema,
  fieldSetFor,
  findNode,
  findShape,
  graphKind,
  ICON_COLORS,
  isStyleField,
  keyColumnsOf,
  keyRelationOf,
  keyRole,
  labelSpec,
  patchEdge,
  patchLane,
  patchNode,
  patchRoot,
  patchShape,
  patchZone,
  renameKeyColumns,
  setLabel,
  setLocked,
  shapeFieldSchema,
  shapeKind,
  type FieldRole,
  type Json,
  type JsonObject,
  type LabelTarget,
  type Patch,
  type Selection,
  type ShapeKind,
} from '../model/index.js';
import { renameMetric } from '../model/animation.js';
import { CHART_KINDS } from 'oak-format/engine/model/parts/chart.js';
import { BoxDataShape, LineDataShape, QuerySchema, TableRowsSchema, TableShape } from 'oak-format/engine/specs/data.js';
import { TECH } from 'oak-format/engine/tech.js';
import { boxesIn } from 'oak-format/engine/model/look/elements.js';
import { definitionsSeen, missingName, pieceIconProblem } from './definitions.js';
import { hasOtherRelation } from './edges.js';
import { isRefusal, resolveRef, resolveRefs, targetRef, type Refusal, type Target } from './refs.js';
import { RefListSchema, RefSchema } from './schemas.js';
import { settleDoc } from './settle.js';
import { defineCommand, edited, refuse, type Command, type CommandCtx } from './types.js';
import { newProblem, newStepProblem } from './wrongs.js';
import { commandsTexts } from '../i18n/commands.js';
import { sceneTexts } from 'oak-format/engine/i18n/scene.js';

export const JsonValueSchema: z.ZodType<Json> = z.lazy(() =>
  z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(JsonValueSchema), z.record(z.string(), JsonValueSchema)]),
);

const isRedirectStyleKey = (key: string): boolean => isStyleField(key) || ['fromCard', 'toCard', 'fromRole', 'toRole', 'preset', 'relation'].includes(key);

type RedirectKey = keyof ReturnType<typeof commandsTexts>['fields']['redirects'];

/** The commands that write the fields that `set_fields` does not. */
const REDIRECTS: Readonly<Record<RedirectKey, readonly string[]>> = {
  id: ['rename'],
  label: ['set_text'],
  title: ['set_text', 'diagram_settings'],
  text: ['set_text'],
  from: ['reconnect_edge {end: from, node}'],
  to: ['reconnect_edge {end: to, node}'],
  rotate: ['rotate'],
  x: ['move'],
  y: ['move'],
  positions: ['move'],
  width: ['resize'],
  height: ['resize'],
  fromColumns: ['relation_key'],
  toColumns: ['relation_key'],
};
const isRedirect = (key: string): key is RedirectKey => Object.hasOwn(REDIRECTS, key);

const RAW_SET = 'canvas_edit {op: set}';
const NO_TEXT_OF_ITS_OWN = ['part_rename', RAW_SET];

function redirectFor(key: string): Refusal | undefined {
  const { notWritten, redirects, styleHint } = commandsTexts().fields;
  if (isRedirect(key)) return { refused: notWritten(key, redirects[key]), instead: REDIRECTS[key] };
  return isRedirectStyleKey(key) ? { refused: notWritten(key, styleHint), instead: ['style'] } : undefined;
}

export const setTextCommand = defineCommand({
  name: 'set_text',
  title: 'Cambiar texto',
  description:
    'Cambia el texto visible de un elemento: etiqueta o título de nodo, título de zona o carril, etiqueta de conexión, texto de una forma libre o texto de una idea de mapa mental. Vacío borra la etiqueta. Con followId en un nodo, el id pasa a derivarse del texto nuevo y las conexiones, posiciones y comentarios lo siguen. Usa rename solo para cambiar el id; para el título, antetítulo o bajada del diagrama usa diagram_settings; para campos de otros dibujos usa canvas_edit.',
  args: z.object({
    id: RefSchema,
    text: z.string().describe('Texto nuevo; vacío lo borra. Saltos de línea solo donde el elemento los admite.'),
    followId: z.boolean().optional().describe('En un nodo, cambia también su id a uno derivado del texto (conexiones, posiciones y comentarios lo siguen).'),
  }),
  scope: 'diagram',
  run(doc, { id, text, followId }, ctx) {
    const t = resolveRef(doc, id);
    if (isRefusal(t)) return refuse(`set_text: ${t.refused}`);
    const texts = commandsTexts().fields;
    if (t.kind === 'shape') {
      const next = patchShape(doc, t.id, { text: text === '' ? undefined : text });
      return edited(doc, next, [t.id], texts.changedText(t.id), { kind: 'shape', ids: [t.id] });
    }
    if (t.kind === 'comment') {
      return refuse(`set_text: ${texts.commentText(id)}`, ['reply_comment', RAW_SET]);
    }
    let target: LabelTarget;
    if (t.kind === 'node' || t.kind === 'note') target = { kind: 'node', id: t.id };
    else if (t.kind === 'zone' || t.kind === 'lane') target = { kind: t.kind, id: t.id };
    else if (t.kind === 'edge') target = { kind: 'edge', index: t.index };
    else {
      if (t.path === '') return refuse(`set_text: ${texts.rootText}`, ['diagram_settings']);
      if (t.container === 'endpoints') return refuse(`set_text: ${texts.rowText(id)}`, ['endpoint_edit']);
      if (!labelSpec(doc, { kind: 'part', path: t.path })) {
        return refuse(`set_text: ${texts.noEditableText(id)}`, NO_TEXT_OF_ITS_OWN);
      }
      target = { kind: 'part', path: t.path };
    }
    const r = setLabel(doc, target, text, followId);
    const wrong = t.kind === 'part' ? newStepProblem(doc, r.doc, ctx.shared) : undefined;
    if (wrong !== undefined) return refuse(`set_text: ${wrong}`);
    let selection: Selection | undefined;
    if (t.kind === 'node' || t.kind === 'note') selection = { kind: 'node', ids: [r.id ?? t.id] };
    else if (t.kind === 'zone' || t.kind === 'lane') selection = { kind: t.kind, id: r.id ?? t.id };
    else if (t.kind === 'edge') selection = { kind: 'edge', index: t.index };
    else if (t.kind === 'part') selection = { kind: 'node', ids: [t.path] };
    const touched = t.kind === 'part' ? [t.path] : [r.id ?? targetRef(doc, t)];
    const summary = t.kind === 'node' && r.id !== undefined && r.id !== t.id ? texts.changedTextAndId(t.id, r.id) : texts.changedText(targetRef(doc, t));
    return edited(doc, r.doc, touched, summary, selection);
  },
});

type FieldTarget =
  | { kind: 'root' }
  | { kind: 'node'; id: string }
  | { kind: 'zone'; id: string }
  | { kind: 'lane'; id: string }
  | { kind: 'edge'; index: number }
  | { kind: 'shape'; id: string; shapeKind: ShapeKind };

function fieldTargetFor(doc: JsonObject, t: Target): FieldTarget | Refusal {
  switch (t.kind) {
    case 'node':
      return { kind: 'node', id: t.id };
    case 'note':
      return { kind: 'node', id: t.owner };
    case 'zone':
      return { kind: 'zone', id: t.id };
    case 'lane':
      return { kind: 'lane', id: t.id };
    case 'edge':
      return { kind: 'edge', index: t.index };
    case 'shape': {
      const shape = findShape(doc, t.id);
      return { kind: 'shape', id: t.id, shapeKind: shape ? shapeKind(shape) : 'rect' };
    }
    case 'part':
      if (t.path === '') return { kind: 'root' };
      return { refused: commandsTexts().fields.notInspectable(targetRef(doc, t)), instead: NO_TEXT_OF_ITS_OWN };
    default:
      return { refused: commandsTexts().fields.noEditableFields(targetRef(doc, t)), instead: [RAW_SET] };
  }
}

function roleOf(doc: JsonObject, target: FieldTarget): FieldRole | Refusal {
  if (target.kind === 'root') return 'root';
  if (target.kind === 'shape') return 'shape';
  const kind = graphKind(doc);
  if (!kind) return { refused: commandsTexts().fields.noGraphFields, instead: [RAW_SET] };
  return fieldSetFor(kind, target.kind);
}

function writeTarget(doc: JsonObject, target: FieldTarget, patch: Patch): JsonObject {
  switch (target.kind) {
    case 'root':
      return patchRoot(doc, patch);
    case 'node':
      return patchNode(doc, target.id, patch);
    case 'zone':
      return patchZone(doc, target.id, patch);
    case 'lane':
      return patchLane(doc, target.id, patch);
    case 'edge':
      return patchEdge(doc, target.index, patch);
    case 'shape':
      return patchShape(doc, target.id, patch);
  }
}

/** A box that only shows the name of its technology keeps that name as its title when the technology goes: it does not draw without both. */
function withTitle(box: JsonObject | undefined, patch: Patch): Patch {
  if (!('tech' in patch) || patch.tech !== undefined || typeof box?.tech !== 'string' || box.title !== undefined) return patch;
  return { ...patch, title: TECH.get(box.tech)?.title ?? box.tech };
}

/** `as` is of every box, so no role has it: why this one cannot take the template. */
function templateProblem(doc: JsonObject, target: FieldTarget, name: Json, shared: CommandCtx['shared']): string | undefined {
  if (target.kind !== 'node' || !boxesIn(doc).some(({ element }) => element.id === target.id)) return commandsTexts().fields.onlyBoxes;
  if (name === null) return undefined;
  const definitions = definitionsSeen(doc, shared);
  return typeof name === 'string' && Object.hasOwn(definitions.templates ?? {}, name) ? undefined : missingName('templates', String(name), definitions);
}

const issueLine = (key: string, err: z.ZodError): string => {
  const issue = err.issues[0];
  if (!issue) return commandsTexts().fields.badValue(key);
  const path = issue.path.length > 0 ? `${key}.${issue.path.map(String).join('.')}` : key;
  return `${path}: ${issue.message}`;
};

type Schemas = Readonly<Record<string, z.ZodType>>;

/** What a box, a connection or a free shape says about the data of the file. */
const DATA_FIELDS: Partial<Record<FieldRole, Schemas>> = { archNode: BoxDataShape, edge: LineDataShape, transition: LineDataShape };
const SHAPE_DATA_FIELDS: Partial<Record<ShapeKind, Schemas>> = {
  table: { ...TableShape, tableRows: TableRowsSchema },
  chart: { chart: z.enum(CHART_KINDS, { error: () => commandsTexts().chart.badKind(CHART_KINDS.join(', ')) }), data: QuerySchema },
};
const dataFieldsOf = (role: FieldRole, kind: ShapeKind = 'rect'): Schemas => (role === 'shape' ? SHAPE_DATA_FIELDS[kind] : DATA_FIELDS[role]) ?? {};

function roleSignature(relation: JsonObject): string {
  const role = keyRole(keyRelationOf(relation));
  return role === undefined ? 'many-to-many' : `${role.parent}:${role.child}:${role.unique ? 'unique' : 'many'}`;
}

/** The document with these content fields in each element, or why it cannot have them. */
export function writeFields(doc: JsonObject, ids: readonly string[], fields: Readonly<Record<string, Json>>, ctx: CommandCtx): JsonObject | Refusal {
  const texts = commandsTexts().fields;
  const entries = Object.entries(fields);
  if (entries.length === 0) return { refused: texts.noFields };
  const targets = resolveRefs(doc, ids);
  if (isRefusal(targets)) return targets;
  let next = doc;
  let hasData = false;
  for (const t of targets) {
    const target = fieldTargetFor(doc, t);
    if (isRefusal(target)) return target;
    const role = roleOf(doc, target);
    if (isRefusal(role)) return role;
    const kind = target.kind === 'shape' ? target.shapeKind : undefined;
    const data = dataFieldsOf(role, kind);
    const allowed = [...acceptedFieldKeys(role, kind), ...Object.keys(data)];
    const patch: Patch = {};
    for (const [key, value] of entries) {
      if (key === 'as') {
        const problem = templateProblem(doc, target, value, ctx.shared);
        if (problem) return { refused: `as: ${problem}` };
        patch.as = value ?? undefined;
        continue;
      }
      if (!allowed.includes(key)) {
        const redirect = redirectFor(key);
        if (redirect) return redirect;
        return { refused: texts.unknownField(key, texts.roles[role], allowed.join(', ') || commandsTexts().common.noneMasculine) };
      }
      if (value === null && kind === 'chart' && Object.hasOwn(data, key)) return { refused: sceneTexts().data.chartData };
      if (value !== null) {
        const schema = Object.hasOwn(data, key) ? data[key] : role === 'shape' ? shapeFieldSchema(key) : fieldSchema(role, key);
        if (!schema) return { refused: texts.unknownField(key, texts.roles[role], allowed.join(', ') || commandsTexts().common.noneMasculine) };
        const parsed = schema.safeParse(value);
        if (!parsed.success) return { refused: issueLine(key, parsed.error) };
        if (key === 'icon' && typeof value === 'string') {
          const problem = pieceIconProblem(doc, value, ctx);
          if (problem) return { refused: `${key}: ${problem}` };
        }
      }
      patch[key] = value === null ? undefined : value;
    }
    const previous = target.kind === 'edge' ? edgeAt(next, target.index) : target.kind === 'node' ? findNode(next, target.id) : undefined;
    let patched = writeTarget(next, target, role === 'archNode' ? withTitle(previous, patch) : patch);
    if (role === 'erEntity' && target.kind === 'node' && 'columns' in patch) {
      const after = findNode(patched, target.id);
      patched = renameKeyColumns(patched, target.id, keyColumnsOf(previous), keyColumnsOf(after));
    }
    if (role === 'erRelation' && target.kind === 'edge' && previous && ('fromCard' in patch || 'toCard' in patch)) {
      const wasBound = previous.fromColumns !== undefined && previous.toColumns !== undefined;
      const after = edgeAt(patched, target.index);
      if (wasBound && after && roleSignature(previous) !== roleSignature(after)) {
        const from = typeof after.from === 'string' ? after.from : '';
        const to = typeof after.to === 'string' ? after.to : '';
        const cleared = clearRelationKey(patched, target.index);
        const create = !hasOtherRelation(cleared, target.index, from, to);
        const bound = bindRelation(cleared, target.index, { create });
        patched = 'refused' in bound ? cleared : bound.doc;
      }
    }
    if (role === 'archNode' && target.kind === 'node' && 'meter' in patch && typeof previous?.meter === 'string') {
      patched = renameMetric(patched, target.id, previous.meter, typeof patch.meter === 'string' ? patch.meter : undefined);
    }
    hasData ||= Object.keys(patch).some((key) => Object.hasOwn(data, key));
    next = patched;
  }
  const wrong = hasData ? newProblem(doc, settleDoc(doc, next), ctx.shared) : undefined;
  return wrong === undefined ? next : { refused: wrong };
}

export const setFieldsCommand = defineCommand({
  name: 'set_fields',
  title: 'Editar campos',
  description:
    'Escribe campos de contenido del inspector en nodos, zonas, carriles, conexiones, formas libres o la raíz del diagrama, validados con el esquema de su tipo; null borra el campo. Acepta kind, tech, icon, sub, stereotype, lines, columns, attributes, methods, entry, do, exit, note, width, variant, box3d, identifying, fromCard/toCard/fromRole/toRole y en formas libres rows/header/listStyle/icon. Con datos: en un nodo de architecture, tabla viva (table: tabla de datos, show: columnas, rows: filas a la vista), medidor (meter: nombre, meterAs: bar, dial, line o number, value, warn, crit, max, unit) y endpoints (la lista completa; de a uno con endpoint_edit); en cualquier caja, as (el nombre de una plantilla del archivo, format 4); en una conexión, latencyMs y body; en una forma table, table, show y tableRows; en una forma chart, chart (tipo) y data ({from, by, sum, avg, count, split, x, y, color, size, steps, sort, top}). Para las columnas de clave de una relación ER usa relation_key; para el texto usa set_text; para id usa rename; para colores, líneas o estado usa style; para extremos usa reconnect_edge; para posición usa move; para el título del diagrama usa diagram_settings. Un solo paso deshacible para todos los ids.',
  args: z.object({
    ids: RefListSchema,
    fields: z.record(z.string(), JsonValueSchema.nullable(), { error: () => commandsTexts().fields.notObject }).describe('Campos a escribir; null borra el campo.'),
  }),
  scope: 'diagram',
  run(doc, { ids, fields }, ctx) {
    const next = writeFields(doc, ids, fields, ctx);
    if (isRefusal(next)) return refuse(`set_fields: ${next.refused}`, next.instead);
    return edited(doc, next, [...ids], commandsTexts().fields.changedFields(ids.join(', '), Object.keys(fields).join(', ')));
  },
});

const ROOT_SETTING_KEYS = ['title', 'kicker', 'lead', 'direction', 'iconColor', 'lang', 'legend'] as const;

const SettingsArgs = z
  .strictObject(
    {
      title: z.string().nullable().optional().describe('Título del diagrama; null lo quita.'),
    kicker: z.string().nullable().optional().describe('Antetítulo sobre el título (kicker); null lo quita.'),
    lead: z.string().nullable().optional().describe('Bajada o subtítulo bajo el título (lead); null lo quita.'),
    direction: z
      .enum(DIAGRAM_DIRECTIONS, { error: () => commandsTexts().fields.badDirection })
      .nullable()
      .optional()
      .describe('Dirección del contenido: right (horizontal) o down (vertical); null vuelve a automática.'),
    iconColor: z
      .enum(ICON_COLORS, { error: () => commandsTexts().fields.badIconColor })
      .nullable()
      .optional()
      .describe('Color de los íconos: theme (del tema) o brand (de cada marca); null vuelve al tema.'),
    lang: z
      .enum(DRAW_LANGS, { error: () => commandsTexts().fields.badLang })
      .nullable()
      .optional()
      .describe('Idioma de lo que el dibujo escribe solo (leyendas, estados, encabezado de la gantt): es o en; null vuelve a español.'),
      legend: z.boolean().nullable().optional().describe('Mostrar la leyenda; null vuelve a la del tema.'),
    },
    { error: () => commandsTexts().fields.unknownSetting },
  )
  .refine((v) => ROOT_SETTING_KEYS.some((key) => v[key] !== undefined), { error: () => commandsTexts().fields.noSetting });

export const diagramSettingsCommand = defineCommand({
  name: 'diagram_settings',
  title: 'Ajustes del diagrama',
  description:
    'Cambia los ajustes de la raíz del diagrama actual: título (title), antetítulo (kicker), bajada o subtítulo (lead), dirección (direction: right o down), color de los íconos (iconColor: theme o brand), idioma de las leyendas (lang: es o en) y leyenda (legend); null quita el campo. El tema visual del editor no es parte del archivo: no lo uses para colores de nodos o conexiones (para eso usa style). Un solo paso deshacible.',
  args: SettingsArgs,
  scope: 'diagram',
  run(doc, args) {
    const type = typeof doc.type === 'string' ? doc.type : '';
    if (!(DIAGRAM_TYPES as readonly string[]).includes(type)) {
      return refuse(`diagram_settings: ${commandsTexts().fields.notDiagram(type || commandsTexts().common.untyped)}`);
    }
    const given = ROOT_SETTING_KEYS.filter((key) => args[key] !== undefined);
    const patch: Patch = {};
    for (const key of given) {
      const value = args[key];
      patch[key] = value === null ? undefined : value;
    }
    const next = patchRoot(doc, patch);
    return edited(doc, next, [], commandsTexts().fields.changedSettings(given.join(', ')));
  },
});

export const lockCommand = defineCommand({
  name: 'lock',
  title: 'Bloquear posición',
  description:
    'Bloquea o desbloquea la posición de nodos (flow, architecture, er, class, state). Al bloquear se fija primero la posición actual de cada nodo y queda inmóvil al arrastrar, alinear, distribuir y auto-organizar; desbloquear no mueve el nodo. Solo nodos: para mover usa move; para formas libres no aplica. Un solo paso deshacible.',
  args: z.object({
    ids: RefListSchema,
    locked: z.boolean().describe('true bloquea, false desbloquea.'),
  }),
  scope: 'diagram',
  needs: { boxes: true },
  run(doc, { ids, locked }, ctx) {
    const targets = resolveRefs(doc, ids);
    if (isRefusal(targets)) return refuse(`lock: ${targets.refused}`);
    const nodeIds: string[] = [];
    for (const [i, t] of targets.entries()) {
      if (t.kind !== 'node') {
        return refuse(`lock: ${commandsTexts().fields.notNode(ids[i] ?? targetRef(doc, t))}`);
      }
      nodeIds.push(t.id);
    }
    const next = setLocked(doc, nodeIds, locked, ctx.boxes);
    const selection: Selection = { kind: 'node', ids: nodeIds };
    const texts = commandsTexts().fields;
    return edited(doc, next, [...ids], locked ? texts.locked(ids.join(', ')) : texts.unlocked(ids.join(', ')), selection);
  },
});

export const FIELD_COMMANDS: readonly Command[] = [setTextCommand, setFieldsCommand, diagramSettingsCommand, lockCommand];
