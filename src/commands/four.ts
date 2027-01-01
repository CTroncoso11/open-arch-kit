import { z } from 'zod';
import { nodeSize } from 'oak-format/engine/size/node.js';
import { definitionsIn } from 'oak-format/engine/model/look/definitions.js';
import { resolveLook } from 'oak-format/engine/model/look/resolve.js';
import { effectProblems, templateProblems, transitionProblems, valueProblems } from 'oak-format/engine/model/four/rules.js';
import { boxesIn } from 'oak-format/engine/model/look/elements.js';
import type { LookProblem } from 'oak-format/engine/model/look/rules.js';
import { isElement, partsOfBox } from '../elements/element.js';
import { isObject, objectAt, produce, type Json, type JsonObject } from '../model/index.js';
import { listIn, setDefinition, type DefinitionLevel } from '../model/look/edit.js';
import type { FourKind } from '../model/look/uses.js';
import { commandsTexts } from '../i18n/commands.js';
import { ForceSchema, LevelSchema, isTaken, levelWhere, nameText, onDefinitions, problemText, runDefinition, seenFrom, templateChain, withChanges, type Written } from './definitions.js';
import { isRefusal } from './refs.js';
import { JsonObjectSchema } from './schemas.js';
import { defineCommand, type Command, type CommandCtx, type CommandResult } from './types.js';

/* The definitions of format 4 that a person writes: values, templates, transitions and effects. */

const ACTIONS = ['set', 'rename', 'remove'] as const;
const TEMPLATE_ACTIONS = ['set', 'from_box', 'rename', 'remove'] as const;

const Name = nameText().describe('Definition name (lowercase, digits and -).');
const To = nameText().describe('New name.');
const Value = z.string({ error: () => commandsTexts().schema.text }).describe('Text of the constant.');
const TemplateFields = JsonObjectSchema.describe('Template fields: those of a box, except id, x, y and locked. Replaces all the existing ones.');
const Duration = z.number({ error: () => commandsTexts().schema.number }).describe('How long the entrance lasts, in ms (100 to 60000).');
const Frames = z
  .array(JsonObjectSchema, { error: () => commandsTexts().look.notFrames })
  .describe('The frames in order, up to 20: { at (0 to 100), ease?, and the value of each property there }. What a frame does not say at 100 is the piece itself. Replaces all the existing ones.');
const Actions = z.array(JsonObjectSchema).describe('The actions, like the ones animation_edit takes in do, with on: "target" (or ["target"] in show and hide). run is not valid inside an effect. Replaces all the existing ones.');
const BoxId = nameText().describe('Id of the box the template comes from.');

const AsElement = z.boolean().describe('In from_box: true makes an element, with parts (title, sub, icon) and ports (in, out) that you change later with set.');

const Level = { level: LevelSchema.optional() };
const Rename = z.object({ action: z.literal('rename'), name: Name, to: To, ...Level });
const Remove = z.object({ action: z.literal('remove'), name: Name, force: ForceSchema.optional(), ...Level });
const badAction = (actions: readonly string[]) => ({ error: () => commandsTexts().look.badAction(actions.join(', ')) });

const ValueArgsSchema = z.discriminatedUnion('action', [z.object({ action: z.literal('set'), name: Name, value: Value, ...Level }), Rename, Remove], badAction(ACTIONS));
const TemplateArgsSchema = z.discriminatedUnion(
  'action',
  [z.object({ action: z.literal('set'), name: Name, template: TemplateFields, ...Level }), z.object({ action: z.literal('from_box'), id: BoxId, name: Name, element: AsElement.optional(), ...Level }), Rename, Remove],
  badAction(TEMPLATE_ACTIONS),
);
const TransitionArgsSchema = z.discriminatedUnion('action', [z.object({ action: z.literal('set'), name: Name, durationMs: Duration.optional(), frames: Frames.optional(), ...Level }), Rename, Remove], badAction(ACTIONS));
const EffectArgsSchema = z.discriminatedUnion('action', [z.object({ action: z.literal('set'), name: Name, actions: Actions, ...Level }), Rename, Remove], badAction(ACTIONS));

/** The fields that rename and remove have in every tool. */
const COMMON_SHAPE = { to: To.optional(), level: LevelSchema.optional(), force: ForceSchema.optional() };

type Changed = z.output<typeof Rename> | z.output<typeof Remove>;
type Made = { action: 'set' | 'from_box'; name: string; level?: z.output<typeof LevelSchema> | undefined };

/** Runs a call on a definition of this kind; `write` is for the calls that make or change it. */
function runFour<T extends Made>(command: string, file: JsonObject, kind: FourKind, args: Changed | T, ctx: CommandCtx, write: (level: DefinitionLevel, args: T) => Written): CommandResult {
  const definition = { kind, name: args.name, level: args.level };
  return onDefinitions(command, file, () => {
    if (isRename(args)) return runDefinition(file, definition, ctx, { do: 'rename', to: args.to });
    if (isRemove(args)) return runDefinition(file, definition, ctx, { do: 'remove', force: args.force });
    return runDefinition(file, definition, ctx, { do: 'set', write: (level) => write(level, args) });
  });
}
const isRename = (args: Changed | Made): args is z.output<typeof Rename> => args.action === 'rename';
const isRemove = (args: Changed | Made): args is z.output<typeof Remove> => args.action === 'remove';

const PROBLEMS: Readonly<Record<FourKind, (name: string, value: unknown) => LookProblem[]>> = { values: valueProblems, templates: templateProblems, transitions: transitionProblems, effects: effectProblems };

/** The file with the definition written, or what is wrong with it. */
function written(file: JsonObject, { at }: DefinitionLevel, kind: FourKind, name: string, value: Json): Written {
  const wrong = problemText(PROBLEMS[kind](name, value));
  return wrong === undefined ? { doc: setDefinition(file, at, kind, name, value), summary: commandsTexts().four.set(kind, name) } : { refused: wrong };
}

function writtenTemplate(file: JsonObject, level: DefinitionLevel, name: string, template: JsonObject): Written {
  const isRing = templateChain(seenFrom(file, level), template.as).includes(name);
  return isRing ? { refused: commandsTexts().four.templateRing(name) } : written(file, level, 'templates', name, template);
}

const IN_PAGES = 'In a file with several pages, level picks file (shared) or page. One undoable step.';

const valueDefineCommand = defineCommand({
  name: 'value_define',
  title: 'Constants',
  description:
    'Create, change, rename and delete the constants of the file: a named text written {{name}} in titles and in the labels of boxes, zones, connections, messages and steps. Change it in one place and it changes everywhere. Not valid in ids, bodies, icons or names. Actions (field action): ' +
    'set {name, value}: creates or changes it. ' +
    'rename {name, to}: changes the name and all its {{name}}. ' +
    'remove {name, force?}: refuses if something uses it and says where; force: true also removes its {{name}}. ' +
    IN_PAGES,
  args: ValueArgsSchema,
  toolShape: { action: z.enum(ACTIONS).describe('What to do with the constant.'), name: Name, value: Value.optional(), ...COMMON_SHAPE },
  scope: 'file',
  onPage: true,
  run: (file, args, ctx) => runFour('value_define', file, 'values', args, ctx, (level, { name, value }: Extract<typeof args, { action: 'set' }>) => written(file, level, 'values', name, value)),
});

/** What is of the box alone: its place, what it is called and the pieces that it has inside. */
const OWN_FIELDS: readonly string[] = ['id', 'x', 'y', 'locked', 'label', 'title', 'name', 'attributes', 'methods'];
const isShared = ([key, value]: [string, Json]): boolean => !OWN_FIELDS.includes(key) && !(Array.isArray(value) ? value : [value]).some(isObject);

/** The size and the parts of a box, when it is not one of an element yet. */
function elementFields(file: JsonObject, diagram: JsonObject, box: JsonObject): JsonObject {
  const base = typeof box.as === 'string' ? definitionsIn(file).templates?.[box.as] : undefined;
  const size = typeof box.id === 'string' ? nodeSize(resolveLook(diagram, file === diagram ? undefined : definitionsIn(file)), box.id) : undefined;
  return { ...(size ? { w: size.w, h: size.h } : {}), ...(isElement(base) ? {} : { parts: partsOfBox({ ...base, ...box }) }) };
}

/** The template takes the fields of the box that others can share, and the box asks for it. */
function fromBox(file: JsonObject, level: DefinitionLevel, { id, name, element: asElement = false }: { id: string; name: string; element?: boolean | undefined }, page: string | undefined): Written {
  const t = commandsTexts();
  if (isTaken(file, level, 'templates', name)) return { refused: t.look.taken(name) };
  const home = levelWhere(file, () => true, page, undefined);
  if (isRefusal(home)) return home;
  const box = boxesIn(home.owner).find(({ element }) => element.id === id);
  if (!box) return { refused: t.common.noElement(id) };
  const shared = Object.entries(box.element).filter(isShared);
  if (shared.length === 0 && !asElement) return { refused: t.four.nothingToShare(id) };
  const made = writtenTemplate(file, level, name, { ...Object.fromEntries(shared), ...(asElement ? elementFields(file, home.owner, box.element) : {}) });
  if (isRefusal(made)) return made;
  const doc = produce(made.doc, (draft) => {
    const owner = objectAt(draft, home.at);
    const own = owner && boxesIn(owner).find(({ element }) => element.id === id)?.element;
    if (!own) return;
    for (const [key] of shared) delete own[key];
    own.as = name;
  });
  return { doc, summary: t.four.templateFromBox(name, id) };
}

const templateDefineCommand = defineCommand({
  name: 'template_define',
  title: 'Templates and elements',
  description:
    'Create, change, rename and delete the templates of the file: the fields of a box that other boxes take with as. What the box says wins over its template. Actions (field action): ' +
    'set {name, template}: creates or changes the whole template; it can carry any box field (tech, icon, class, sub, w…) except id, x, y and locked, and as to base it on another one. With parts it is an element: it says what goes inside the box and where, by name: {"title": {"kind": "text", "at": "top-left", "x": 52}, "version": {"kind": "text", "at": "top-right", "sample": "v2.1"}, "health": {"kind": "status", "at": "bottom-right"}, "sql": {"kind": "port", "side": "right"}}. kind is text, icon, figure, line, status or port; at is one of 9 places (top-left … bottom-right). title, sub and icon write what is of the box. The box fills the others with parts: {"version": "v3", "health": "warn"} and a connection reaches a port with box.port (connect from "payments.sql"). ' +
    'from_box {id, name, element?}: makes it from the fields of a box, which keeps its name, its place and as; element: true gives it parts and ports. ' +
    'rename {name, to}: changes the name and every as that uses it. ' +
    'remove {name, force?}: refuses if something uses it and says where; force: true also removes those as. ' +
    'To give a box a template: set_fields with {"as": "name"}. ' +
    IN_PAGES,
  args: TemplateArgsSchema,
  toolShape: { action: z.enum(TEMPLATE_ACTIONS).describe('What to do with the template.'), name: Name, template: TemplateFields.optional(), id: BoxId.optional(), element: AsElement.optional(), ...COMMON_SHAPE },
  scope: 'file',
  onPage: true,
  run: (file, args, ctx) =>
    runFour('template_define', file, 'templates', args, ctx, (level, made: Extract<typeof args, { action: 'set' | 'from_box' }>) =>
      made.action === 'from_box' ? fromBox(file, level, made, ctx.page) : writtenTemplate(file, level, made.name, made.template),
    ),
});

const transitionDefineCommand = defineCommand({
  name: 'transition_define',
  title: 'Custom transitions',
  description:
    'Create, change, rename and delete the custom transitions of the file: how a piece enters, made of frames. Use them in with of the show and hide actions (hide plays it backwards). Actions (field action): ' +
    'set {name, durationMs?, frames?}: creates it (a new one needs durationMs and frames) or changes only what you give. The frames carry the properties of motion_define. Example of a drop: [{"at": 0, "y": -60, "opacity": 0}, {"at": 70, "y": 6, "opacity": 1, "ease": "in"}, {"at": 100, "y": 0}]. ' +
    'rename {name, to}: changes the name and every with that uses it. ' +
    'remove {name, force?}: refuses if something uses it and says where; force: true also removes those with. ' +
    IN_PAGES,
  args: TransitionArgsSchema,
  toolShape: { action: z.enum(ACTIONS).describe('What to do with the transition.'), name: Name, durationMs: Duration.optional(), frames: Frames.optional(), ...COMMON_SHAPE },
  scope: 'file',
  onPage: true,
  run: (file, args, ctx) =>
    runFour('transition_define', file, 'transitions', args, ctx, (level, { name, durationMs, frames }: Extract<typeof args, { action: 'set' }>) => {
      const list = listIn(level.owner, 'transitions');
      return written(file, level, 'transitions', name, withChanges(Object.hasOwn(list, name) ? list[name] : undefined, { durationMs, frames }));
    }),
});

const effectDefineCommand = defineCommand({
  name: 'effect_define',
  title: 'Effects',
  description:
    'Create, change, rename and delete the effects of the file: named actions that a step, a scenario or a tap does on a piece with the run action (animation_edit: do "run", effect, on). Actions (field action): ' +
    'set {name, actions}: creates it or changes all its actions; write the piece as target. ' +
    'rename {name, to}: changes the name and every run that uses it. ' +
    'remove {name, force?}: refuses if something uses it and says where; force: true also removes those run, and what waited for each one moves up a level. ' +
    IN_PAGES,
  args: EffectArgsSchema,
  toolShape: { action: z.enum(ACTIONS).describe('What to do with the effect.'), name: Name, actions: Actions.optional(), ...COMMON_SHAPE },
  scope: 'file',
  onPage: true,
  run: (file, args, ctx) => runFour('effect_define', file, 'effects', args, ctx, (level, { name, actions }: Extract<typeof args, { action: 'set' }>) => written(file, level, 'effects', name, { actions })),
});

export const FOUR_COMMANDS: readonly Command[] = [valueDefineCommand, templateDefineCommand, transitionDefineCommand, effectDefineCommand];
