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
const Box = z.string().min(1).describe('Box id.');
const Id = z.string().min(1).describe('Id of the endpoint in its box (lowercase letters, numbers and -). From outside it is named box.id.');
const Method = z.enum(HTTP_METHODS).describe(`Method: ${HTTP_METHODS.join(', ')}.`);
const PathText = z.string().min(1).describe('Path, topic or name: /orders/{id}.');
const Status = z.number().int().describe('Normal response, from 100 to 599.');
const BodyName = z.string().min(1).describe('Name of a body of the file (body_edit).');
const Note = z.string().min(1).describe('Short note.');
const At = z.number().int().min(0).describe('Place in the list, counting from 0 (default: at the end).');
const To = z.string().min(1).describe('New id.');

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

const endpointEditCommand = defineCommand({
  name: 'endpoint_edit',
  title: 'Endpoints of a box',
  description:
    'Creates and changes the endpoints of an architecture box: the rows with method and path shown inside it. A connection, a packet or a tap names them as box.id. Actions (action field): ' +
    'add {box, id, method, url, status?, body?, note?, at?}; set {box, id, method?, url?, status?, body?, note?}: null removes status, body or note; ' +
    'rename {box, id, to}: connections and actions follow it; move {box, id, at}; delete {box, id}: its connections move to the box. One undoable step.',
  args: EndpointArgsSchema,
  toolShape: {
    action: z.enum(ENDPOINT_ACTIONS).describe('What to do with the endpoint.'),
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
const Trace = z.number().int().min(0).describe('Trace, counting from 0.');
const Title = z.string().min(1).describe('Trace name.');
const Limit = z.number().int().describe('Maximum time it should take, in ms: what goes over it is marked.');
const Calls = z.array(JsonObjectSchema).describe('Calls: [{ from, to, calls? }]. calls are the ones that to makes before it responds. Each one goes along a connection of the diagram, and takes its latencyMs (set_fields).');
const TracePlace = z.number().int().min(0).describe('Place in the list, counting from 0.');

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

const traceEditCommand = defineCommand({
  name: 'trace_edit',
  title: 'Traces',
  description:
    'Creates and changes the traces of an architecture or flow diagram: the path of a call through several boxes and how long each leg takes. Actions (action field): ' +
    'add {title, limitMs?, calls, to?}; set {at, title?, limitMs?, calls?}: null removes limitMs and calls replaces all of them; move {at, to}; delete {at}. One undoable step.',
  args: TraceArgsSchema,
  toolShape: {
    action: z.enum(TRACE_ACTIONS).describe('What to do with the trace.'),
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

const heatSetCommand = defineCommand({
  name: 'heat_set',
  title: 'Heat map',
  description:
    'Colors the boxes of an architecture or flow diagram by a metric of a data table (dataset_edit). metric, data and on are required the first time; after that only what is given changes. null removes time or max. off: true removes the map. One undoable step.',
  args: z.object({
    metric: z.string().min(1).optional().describe('Column of numbers that gives the color.'),
    data: z.string().min(1).optional().describe('Data table.'),
    on: z.string().min(1).optional().describe('Column with the box id.'),
    time: z.string().min(1).nullable().optional().describe('Column of the moment, to move through it in time.'),
    max: z.number().nullable().optional().describe('Value of the strongest color (default: the largest in the column).'),
    off: z.boolean().optional().describe('true removes the heat map.'),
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
