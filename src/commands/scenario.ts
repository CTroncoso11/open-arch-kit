import { z } from 'zod';
import { stepsOf, type Json, type JsonObject } from '../model/index.js';
import { datumNames, renameDatum, settleTapData, type CaseKey } from '../model/animation.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import { TAP_HINTS } from 'oak-format/engine/model/data/types.js';
import { commandsTexts } from '../i18n/commands.js';
import { checkedEdit, listOf, movedTo, placed, spliced, withList, type ListEdit } from './lists.js';
import { withChanges } from './definitions.js';
import { isRefusal, type Refusal } from './refs.js';
import { JsonObjectSchema } from './schemas.js';
import { defineCommand, type Command } from './types.js';
import { droppedActions } from './wrongs.js';

/* The cases of a diagram and what a touch does. Their steps and their actions are edited with `animation_edit`. */

const indexIn = (list: readonly Json[], field: CaseKey, name: string): number => list.findIndex((item) => objects([item])[0]?.[field] === name);

const SCENARIO_ACTIONS = ['add', 'copy', 'set', 'rename', 'rename_datum', 'move', 'delete'] as const;
const Id = z.string().min(1).describe('Id del escenario (minúsculas, números y -).');
const Title = z.string().min(1).describe('Nombre que se ve en la lista de escenarios.');
const Expect = z.union([z.string().min(1), z.number()]).describe('Resultado esperado, como 200 o "rechazado".');
const Data = JsonObjectSchema.describe('Datos de entrada: { nombre: valor }.');
const Seen = z.record(z.string(), JsonObjectSchema).describe('Dónde se ve cada dato: { nombre: { on: caja } }, o { nombre: { travels: true } } si va en el paquete. Un dato sin lugar no se dibuja.');
const Datum = z.string().min(1).describe('Dato al que se le cambia el nombre.');
const Place = z.number().int().min(0).describe('Lugar en la lista, contando desde 0 (default: al final).');
const Rename = z.string().min(1).describe('Id nuevo.');
const Steps = z.array(JsonObjectSchema).describe('Pasos, como los de animate (default: ninguno; después se agregan con animation_edit y scenario).');
const Of = z.string().min(1).describe('Escenario que se copia (default: la animación).');

const ScenarioArgsSchema = z.discriminatedUnion(
  'action',
  [
    z.object({ action: z.literal('add'), id: Id, title: Title.optional(), expect: Expect.optional(), data: Data.optional(), seen: Seen.optional(), steps: Steps.optional(), at: Place.optional() }),
    z.object({ action: z.literal('copy'), id: Id, of: Of.optional(), title: Title.optional(), expect: Expect.optional(), data: Data.optional(), seen: Seen.optional(), at: Place.optional() }),
    z.object({ action: z.literal('set'), id: Id, title: Title.nullable().optional(), expect: Expect.nullable().optional(), data: Data.nullable().optional(), seen: Seen.nullable().optional() }),
    z.object({ action: z.literal('rename'), id: Id, to: Rename }),
    z.object({ action: z.literal('rename_datum'), id: Id, name: Datum, to: Rename }),
    z.object({ action: z.literal('move'), id: Id, at: Place }),
    z.object({ action: z.literal('delete'), id: Id }),
  ],
  { error: () => commandsTexts().look.badAction(SCENARIO_ACTIONS.join(', ')) },
);
type ScenarioArgs = z.output<typeof ScenarioArgsSchema>;

const NO_FIELDS: JsonObject = { title: null, expect: null, data: null, seen: null };

/** The scenario with its fields in the order in which the text writes them. A field with null is not there. */
function scenario(id: string, fields: JsonObject, steps: Json): JsonObject {
  const { title, expect, data, seen, ...rest } = { ...NO_FIELDS, ...fields };
  const written = Object.entries({ title, expect, data, seen }).filter(([, value]) => value !== null && value !== undefined);
  return { id, ...Object.fromEntries(written), ...rest, steps };
}

const given = ({ title, expect, data, seen }: { title?: Json | undefined; expect?: Json | undefined; data?: Json | undefined; seen?: Json | undefined }): Record<string, Json | undefined> => ({ title, expect, data, seen });

/** What a copy takes: the steps and, of another scenario, also its data, which its steps change. */
function copied(doc: JsonObject, list: readonly Json[], of: string | undefined): JsonObject | Refusal {
  const t = commandsTexts().scenarios;
  if (of === undefined) {
    const steps = stepsOf(doc);
    return steps.length > 0 ? { steps: structuredClone(steps) } : { refused: t.nothingToCopy };
  }
  const source = objects([list[indexIn(list, 'id', of)] ?? null])[0];
  if (!source) return { refused: t.none(of) };
  const { data, seen, steps } = structuredClone(source);
  return withChanges({ steps: steps ?? [] }, { data, seen });
}

/** The scenario with the changes of a call. The data that the new ones leave out go with their place and their changes; a place given in the call is left for the check. */
function withFields(old: JsonObject, changes: Record<string, Json | undefined>): JsonObject {
  const left = datumNames(changes.data);
  const gone = changes.data === undefined ? [] : datumNames(old.data).filter((name) => !left.includes(name));
  const { id, steps, ...fields } = gone.reduce((next, name) => renameDatum(next, name), old);
  return scenario(String(id), withChanges(fields, changes), steps ?? []);
}

function editScenario(doc: JsonObject, args: ScenarioArgs): ListEdit | Refusal {
  const t = commandsTexts().scenarios;
  const list = listOf(doc, 'scenarios');
  const { id } = args;
  /** `to`: the new name of a datum, for the taps that change it. */
  const done = (next: Json[] | Refusal, summary: string, to?: string): ListEdit | Refusal => (isRefusal(next) ? next : { doc: settleTapData(doc, withList(doc, 'scenarios', next), to), touched: [id], summary });
  /** Says too how many actions went away with the data, besides those of a scenario that goes. */
  const dropping = (next: Json[], summary: string, from: JsonObject = doc): ListEdit | Refusal => {
    const edit = done(next, summary);
    return isRefusal(edit) ? edit : { ...edit, summary: `${summary}${droppedActions(from, edit.doc)}` };
  };
  if (args.action === 'add' || args.action === 'copy') {
    const base = args.action === 'copy' ? copied(doc, list, args.of) : { steps: structuredClone(args.steps ?? []) };
    return isRefusal(base) ? base : done(placed(list, withFields({ id, ...base }, given(args)), args.at), t.added(id));
  }
  const at = indexIn(list, 'id', id);
  const old = objects([list[at] ?? null])[0];
  if (!old) return { refused: t.none(id) };
  switch (args.action) {
    case 'set': {
      const changes = given(args);
      if (Object.values(changes).every((value) => value === undefined)) return { refused: t.needsField };
      return dropping(spliced(list, at, 1, withFields(old, changes)), t.changed(id));
    }
    case 'rename_datum': {
      const { name, to } = args;
      const names = datumNames(old.data);
      if (!names.includes(name)) return { refused: t.noDatum(name) };
      if (name !== to && names.includes(to)) return { refused: t.datumTaken(to) };
      return done(spliced(list, at, 1, renameDatum(old, name, to)), t.datumRenamed(id, name, to), to);
    }
    case 'rename':
      return done(spliced(list, at, 1, { ...old, id: args.to }), t.renamed(id, args.to));
    case 'move':
      return done(movedTo(list, at, args.at), t.moved(id, args.at));
    case 'delete': {
      const next = spliced(list, at, 1);
      return dropping(next, commandsTexts().common.removed(id), withList(doc, 'scenarios', next));
    }
  }
}

export const scenarioEditCommand = defineCommand({
  name: 'scenario_edit',
  title: 'Escenarios',
  description:
    'Crea y cambia los escenarios del diagrama: casos con sus propios pasos, que se eligen y se reproducen aparte de la animación. Acciones (campo action): ' +
    'add {id, title?, expect?, data?, seen?, steps?, at?}; copy {id, of?, title?, expect?, data?, seen?, at?}: con los pasos de la animación, o los pasos y los datos del escenario of; ' +
    'set {id, title?, expect?, data?, seen?}: null quita el campo; rename {id, to}; rename_datum {id, name, to}: con su lugar y sus cambios, también los de los toques si ningún otro escenario tiene ese dato; move {id, at}; delete {id}. ' +
    'data son los valores con los que empieza, como { stock: 3 }, y seen dice en qué caja se ve cada uno, o si viaja en el paquete. data y seen se escriben completos: un dato que ya no está en data se va con su lugar y sus cambios, y si ningún escenario lo tiene ya, también con los de los toques. ' +
    'Un dato cambia en un paso con la acción value {data, to} de animation_edit. ' +
    'Sus pasos y acciones se editan con animation_edit y scenario: id. Un solo paso deshacible.',
  args: ScenarioArgsSchema,
  toolShape: {
    action: z.enum(SCENARIO_ACTIONS).describe('Qué hacer con el escenario.'),
    id: Id,
    title: Title.nullable().optional(),
    expect: Expect.nullable().optional(),
    data: Data.nullable().optional(),
    seen: Seen.nullable().optional(),
    steps: Steps.optional(),
    of: Of.optional(),
    name: Datum.optional(),
    to: Rename.optional(),
    at: Place.optional(),
  },
  scope: 'diagram',
  run: (doc, args, { shared }) => checkedEdit('scenario_edit', doc, editScenario(doc, args), shared),
});

const TAP_ACTIONS = ['add', 'set', 'delete'] as const;
const On = z.string().min(1).describe('Pieza que se toca: id de una caja o de una forma, o caja.fila de un endpoint.');
const Hint = z.enum(TAP_HINTS).describe('Señal de que se puede tocar: ring (default), hand o none.');
const Actions = z.array(JsonObjectSchema).describe('Las acciones: las mismas que toma animation_edit en do.');
const TapTo = z.string().min(1).describe('Otra pieza para el mismo toque.');

const TapArgsSchema = z.discriminatedUnion(
  'action',
  [
    z.object({ action: z.literal('add'), on: On, hint: Hint.optional(), actions: Actions }),
    z.object({ action: z.literal('set'), on: On, hint: Hint.nullable().optional(), actions: Actions.optional(), to: TapTo.optional() }),
    z.object({ action: z.literal('delete'), on: On }),
  ],
  { error: () => commandsTexts().look.badAction(TAP_ACTIONS.join(', ')) },
);
type TapArgs = z.output<typeof TapArgsSchema>;

function editTap(doc: JsonObject, args: TapArgs): ListEdit | Refusal {
  const t = commandsTexts().taps;
  const list = listOf(doc, 'taps');
  const { on } = args;
  const done = (next: Json[], summary: string, touched = [on]): ListEdit => ({ doc: withList(doc, 'taps', next), touched, summary });
  if (args.action === 'add') return done([...list, { on, ...(args.hint === undefined ? {} : { hint: args.hint }), actions: args.actions }], t.added(on));
  const at = indexIn(list, 'on', on);
  const old = objects([list[at] ?? null])[0];
  if (!old) return { refused: t.none(on) };
  if (args.action === 'delete') return done(spliced(list, at, 1), t.removed(on));
  const { hint, actions, to = on } = args;
  if (hint === undefined && actions === undefined && to === on) return { refused: t.needsField };
  const { on: _on, hint: oldHint, actions: oldActions, ...rest } = old;
  const nextHint = hint === undefined ? oldHint : (hint ?? undefined);
  return done(spliced(list, at, 1, { on: to, ...(nextHint === undefined ? {} : { hint: nextHint }), ...rest, actions: actions ?? oldActions ?? [] }), t.changed(on), [...new Set([on, to])]);
}

export const tapEditCommand = defineCommand({
  name: 'tap_edit',
  title: 'Al tocar una pieza',
  description:
    'Define qué pasa cuando la persona toca una pieza del diagrama: una lista de acciones que se reproduce en ese momento. Cada pieza tiene un solo toque. Acciones (campo action): ' +
    'add {on, hint?, actions}; set {on, hint?, actions?, to?}: cambia la señal (null vuelve a ring), todas las acciones o la pieza; delete {on}. ' +
    'Las acciones son las de animation_edit; con tap: pieza y step: 0 también se editan de a una. Un solo paso deshacible.',
  args: TapArgsSchema,
  toolShape: {
    action: z.enum(TAP_ACTIONS).describe('Qué hacer con el toque.'),
    on: On,
    hint: Hint.nullable().optional(),
    actions: Actions.optional(),
    to: TapTo.optional(),
  },
  scope: 'diagram',
  run: (doc, args, { shared }) => checkedEdit('tap_edit', doc, editTap(doc, args), shared),
});

export const SCENARIO_COMMANDS: readonly Command[] = [scenarioEditCommand, tapEditCommand];
