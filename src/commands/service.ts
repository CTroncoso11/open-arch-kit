import { z } from 'zod';
import { findNode, patchNode, retargetRefs, type Json, type JsonObject } from '../model/index.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import { HTTP_METHODS } from 'oak-format/engine/model/data/types.js';
import { commandsTexts } from '../i18n/commands.js';
import { checkedEdit, listOf, movedTo, placed, spliced, withList, type ListEdit } from './lists.js';
import { definitionsSeen, openBox, withChanges } from './definitions.js';
import { isRefusal, type Refusal } from './refs.js';
import { JsonObjectSchema } from './schemas.js';
import { defineCommand, refuse, type Command, type CommandCtx } from './types.js';

/* The rows of a box that receives calls, the traces of a call through several boxes, and the heat map. */

const ENDPOINT_ACTIONS = ['add', 'set', 'rename', 'move', 'delete'] as const;
const Box = z.string().min(1).describe('Id de la caja.');
const Id = z.string().min(1).describe('Id del endpoint en su caja (minúsculas, números y -). Desde afuera se nombra caja.id.');
const Method = z.enum(HTTP_METHODS).describe(`Método: ${HTTP_METHODS.join(', ')}.`);
const PathText = z.string().min(1).describe('Ruta, tema o nombre: /pedidos/{id}.');
const Status = z.number().int().describe('Respuesta normal, de 100 a 599.');
const BodyName = z.string().min(1).describe('Nombre de un cuerpo del archivo (body_edit).');
const Note = z.string().min(1).describe('Nota corta.');
const At = z.number().int().min(0).describe('Lugar en la lista, contando desde 0 (default: al final).');
const To = z.string().min(1).describe('Id nuevo.');

const EndpointArgsSchema = z.discriminatedUnion(
  'action',
  [
    z.object({ action: z.literal('add'), box: Box, id: Id, method: Method, url: PathText, status: Status.optional(), body: BodyName.optional(), note: Note.optional(), at: At.optional() }),
    z.object({ action: z.literal('set'), box: Box, id: Id, method: Method.optional(), url: PathText.optional(), status: Status.nullable().optional(), body: BodyName.nullable().optional(), note: Note.nullable().optional() }),
    z.object({ action: z.literal('rename'), box: Box, id: Id, to: To }),
    z.object({ action: z.literal('move'), box: Box, id: Id, at: At }),
    z.object({ action: z.literal('delete'), box: Box, id: Id }),
  ],
  { error: () => commandsTexts().look.badAction(ENDPOINT_ACTIONS.join(', ')) },
);
type EndpointArgs = z.output<typeof EndpointArgsSchema>;

function editEndpoint(doc: JsonObject, args: EndpointArgs, shared: CommandCtx['shared']): ListEdit | Refusal {
  const t = commandsTexts().endpoints;
  const { box, id } = args;
  const node = findNode(doc, box);
  if (!node) return { refused: commandsTexts().common.noElement(box) };
  const list = listOf(openBox(node, definitionsSeen(doc, shared)), 'endpoints');
  const name = `${box}.${id}`;
  const done = (next: Json[] | Refusal, summary: string): ListEdit | Refusal => (isRefusal(next) ? next : { doc: patchNode(doc, box, { endpoints: next }), touched: [box], summary });
  if (args.action === 'add') {
    const { method, url: path, status, body, note } = args;
    return done(placed(list, withChanges({ id, method, path }, { status, body, note }), args.at), t.added(name));
  }
  const at = list.findIndex((row) => objects([row])[0]?.id === id);
  const old = objects([list[at] ?? null])[0];
  if (!old) return { refused: t.none(id, box) };
  switch (args.action) {
    case 'set': {
      const { method, url: path, status, body, note } = args;
      if ([method, path, status, body, note].every((field) => field === undefined)) return { refused: t.needsField };
      return done(spliced(list, at, 1, withChanges(old, { method, path, status, body, note })), t.changed(name));
    }
    case 'rename': {
      if (args.to !== id && list.some((row) => objects([row])[0]?.id === args.to)) return { refused: t.taken(args.to, box) };
      const renamed = done(spliced(list, at, 1, { ...old, id: args.to }), t.renamed(name, `${box}.${args.to}`));
      return isRefusal(renamed) ? renamed : { ...renamed, doc: retargetRefs(renamed.doc, name, `${box}.${args.to}`) };
    }
    case 'move':
      return done(movedTo(list, at, args.at), t.moved(name, args.at));
    case 'delete':
      return done(spliced(list, at, 1), commandsTexts().common.removed(name));
  }
}

export const endpointEditCommand = defineCommand({
  name: 'endpoint_edit',
  title: 'Endpoints de una caja',
  description:
    'Crea y cambia los endpoints de una caja de architecture: las filas con método y ruta que se ven dentro de ella. Una conexión, un paquete o un toque los nombra como caja.id. Acciones (campo action): ' +
    'add {box, id, method, url, status?, body?, note?, at?}; set {box, id, method?, url?, status?, body?, note?}: null quita status, body o note; ' +
    'rename {box, id, to}: las conexiones y las acciones lo siguen; move {box, id, at}; delete {box, id}: sus conexiones pasan a la caja. Un solo paso deshacible.',
  args: EndpointArgsSchema,
  toolShape: {
    action: z.enum(ENDPOINT_ACTIONS).describe('Qué hacer con el endpoint.'),
    box: Box,
    id: Id,
    method: Method.optional(),
    url: PathText.optional(),
    status: Status.nullable().optional(),
    body: BodyName.nullable().optional(),
    note: Note.nullable().optional(),
    to: To.optional(),
    at: At.optional(),
  },
  scope: 'diagram',
  types: ['architecture'],
  run: (doc, args, { shared }) => checkedEdit('endpoint_edit', doc, editEndpoint(doc, args, shared), shared),
});

const TRACE_ACTIONS = ['add', 'set', 'move', 'delete'] as const;
const Trace = z.number().int().min(0).describe('Traza, contando desde 0.');
const Title = z.string().min(1).describe('Nombre de la traza.');
const Limit = z.number().int().describe('Tiempo máximo que debería tardar, en ms: lo que se pasa se marca.');
const Calls = z.array(JsonObjectSchema).describe('Llamadas: [{ from, to, calls? }]. calls son las que hace to antes de responder. Cada una va por una conexión del diagrama, y tarda su latencyMs (set_fields).');
const TracePlace = z.number().int().min(0).describe('Lugar en la lista, contando desde 0.');

const TraceArgsSchema = z.discriminatedUnion(
  'action',
  [
    z.object({ action: z.literal('add'), title: Title, limitMs: Limit.optional(), calls: Calls, to: TracePlace.optional() }),
    z.object({ action: z.literal('set'), at: Trace, title: Title.optional(), limitMs: Limit.nullable().optional(), calls: Calls.optional() }),
    z.object({ action: z.literal('move'), at: Trace, to: TracePlace }),
    z.object({ action: z.literal('delete'), at: Trace }),
  ],
  { error: () => commandsTexts().look.badAction(TRACE_ACTIONS.join(', ')) },
);
type TraceArgs = z.output<typeof TraceArgsSchema>;

function editTrace(doc: JsonObject, args: TraceArgs): ListEdit | Refusal {
  const t = commandsTexts().traces;
  const list = listOf(doc, 'traces');
  const done = (next: Json[] | Refusal, summary: string): ListEdit | Refusal => (isRefusal(next) ? next : { doc: withList(doc, 'traces', next), touched: [], summary });
  if (args.action === 'add') {
    const { title, limitMs, calls } = args;
    return done(placed(list, { title, ...(limitMs === undefined ? {} : { limitMs }), calls }, args.to), t.added(title));
  }
  const old = objects([list[args.at] ?? null])[0];
  if (!old) return { refused: t.none(args.at, list.length) };
  switch (args.action) {
    case 'set': {
      const { title, limitMs, calls } = args;
      if (title === undefined && limitMs === undefined && calls === undefined) return { refused: t.needsField };
      return done(spliced(list, args.at, 1, withChanges(old, { title, limitMs, calls })), t.changed(args.at));
    }
    case 'move':
      return done(movedTo(list, args.at, args.to), t.moved(args.at, args.to));
    case 'delete':
      return done(spliced(list, args.at, 1), t.removed(args.at));
  }
}

export const traceEditCommand = defineCommand({
  name: 'trace_edit',
  title: 'Trazas',
  description:
    'Crea y cambia las trazas de un diagrama de architecture o flow: el camino de una llamada por varias cajas y cuánto tarda cada tramo. Acciones (campo action): ' +
    'add {title, limitMs?, calls, to?}; set {at, title?, limitMs?, calls?}: null quita limitMs y calls reemplaza todas; move {at, to}; delete {at}. Un solo paso deshacible.',
  args: TraceArgsSchema,
  toolShape: {
    action: z.enum(TRACE_ACTIONS).describe('Qué hacer con la traza.'),
    at: Trace.optional(),
    title: Title.optional(),
    limitMs: Limit.nullable().optional(),
    calls: Calls.optional(),
    to: TracePlace.optional(),
  },
  scope: 'diagram',
  types: ['architecture', 'flow'],
  run: (doc, args, { shared }) => checkedEdit('trace_edit', doc, editTrace(doc, args), shared),
});

export const heatSetCommand = defineCommand({
  name: 'heat_set',
  title: 'Mapa de calor',
  description:
    'Pinta las cajas de un diagrama de architecture o flow según una medida de una tabla de datos (dataset_edit). metric, data y on hacen falta la primera vez; después cambia solo lo que se da. null quita time o max. off: true quita el mapa. Un solo paso deshacible.',
  args: z.object({
    metric: z.string().min(1).optional().describe('Columna de números que da el color.'),
    data: z.string().min(1).optional().describe('Tabla de datos.'),
    on: z.string().min(1).optional().describe('Columna con el id de la caja.'),
    time: z.string().min(1).nullable().optional().describe('Columna del momento, para recorrerlo en el tiempo.'),
    max: z.number().nullable().optional().describe('Valor del color más fuerte (default: el mayor de la columna).'),
    off: z.boolean().optional().describe('true quita el mapa de calor.'),
  }),
  scope: 'diagram',
  types: ['architecture', 'flow'],
  run(doc, { off = false, ...changes }, { shared }) {
    const t = commandsTexts().heat;
    const isEmpty = Object.values(changes).every((value) => value === undefined);
    if (off !== isEmpty) return refuse(`heat_set: ${off ? t.offAlone : t.needsField}`);
    const { heat, ...rest } = doc;
    const edit: ListEdit = off ? { doc: heat === undefined ? doc : rest, touched: [], summary: t.removed } : { doc: { ...doc, heat: withChanges(heat, changes) }, touched: [], summary: t.set };
    return checkedEdit('heat_set', doc, edit, shared);
  },
});

export const SERVICE_COMMANDS: readonly Command[] = [endpointEditCommand, traceEditCommand, heatSetCommand];
