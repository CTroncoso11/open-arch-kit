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
const Id = z.string().min(1).describe('Scenario id (lowercase letters, numbers and -).');
const Title = z.string().min(1).describe('Name shown in the list of scenarios.');
const Expect = z.union([z.string().min(1), z.number()]).describe('Expected result, such as 200 or "rejected".');
const Data = JsonObjectSchema.describe('Input data: { name: value }.');
const Seen = z.record(z.string(), JsonObjectSchema).describe('Where each datum is shown: { name: { on: box } }, or { name: { travels: true } } if it goes in the packet. A datum without a place is not drawn.');
const Datum = z.string().min(1).describe('Datum to rename.');
const Place = z.number().int().min(0).describe('Place in the list, counting from 0 (default: at the end).');
const Rename = z.string().min(1).describe('New id.');
const Steps = z.array(JsonObjectSchema).describe('Steps, like those of animate (default: none; add them later with animation_edit and scenario).');
const Of = z.string().min(1).describe('Scenario to copy (default: the animation).');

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

const scenarioEditCommand = defineCommand({
  name: 'scenario_edit',
  title: 'Scenarios',
  description:
    'Creates and changes the scenarios of the diagram: cases with their own steps, which are chosen and played apart from the animation. Actions (action field): ' +
    'add {id, title?, expect?, data?, seen?, steps?, at?}; copy {id, of?, title?, expect?, data?, seen?, at?}: with the steps of the animation, or the steps and data of the scenario of; ' +
    'set {id, title?, expect?, data?, seen?}: null removes the field; rename {id, to}; rename_datum {id, name, to}: with its place and its changes, also those of the taps if no other scenario has that datum; move {id, at}; delete {id}. ' +
    'data is the starting values, such as { stock: 3 }, and seen says in which box each one is shown, or whether it travels in the packet. Write data and seen in full: a datum no longer in data is removed with its place and its changes, and, if no scenario has it any more, with those of the taps too. ' +
    'A datum changes in a step with the value {data, to} action of animation_edit. ' +
    'Edit its steps and actions with animation_edit and scenario: id. One undoable step.',
  args: ScenarioArgsSchema,
  toolShape: {
    action: z.enum(SCENARIO_ACTIONS).describe('What to do with the scenario.'),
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
const On = z.string().min(1).describe('Piece that is tapped: id of a box or a shape, or box.row of an endpoint.');
const Hint = z.enum(TAP_HINTS).describe('Sign that it can be tapped: ring (default), hand or none.');
const Actions = z.array(JsonObjectSchema).describe('The actions: the same ones that animation_edit takes in do.');
const TapTo = z.string().min(1).describe('Another piece for the same tap.');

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

const tapEditCommand = defineCommand({
  name: 'tap_edit',
  title: 'When a piece is tapped',
  description:
    'Defines what happens when the person taps a piece of the diagram: a list of actions that plays at that moment. Each piece has only one tap. Actions (action field): ' +
    'add {on, hint?, actions}; set {on, hint?, actions?, to?}: changes the sign (null returns to ring), all the actions or the piece; delete {on}. ' +
    'The actions are those of animation_edit; with tap: piece and step: 0 they can also be edited one at a time. One undoable step.',
  args: TapArgsSchema,
  toolShape: {
    action: z.enum(TAP_ACTIONS).describe('What to do with the tap.'),
    on: On,
    hint: Hint.nullable().optional(),
    actions: Actions.optional(),
    to: TapTo.optional(),
  },
  scope: 'diagram',
  run: (doc, args, { shared }) => checkedEdit('tap_edit', doc, editTap(doc, args), shared),
});

export const SCENARIO_COMMANDS: readonly Command[] = [scenarioEditCommand, tapEditCommand];
