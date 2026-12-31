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

const Name = nameText().describe('Nombre de la definición (minúsculas, números y -).');
const To = nameText().describe('Nombre nuevo.');
const Value = z.string({ error: () => commandsTexts().schema.text }).describe('Texto de la constante.');
const TemplateFields = JsonObjectSchema.describe('Campos de la plantilla: los de una caja, menos id, x, y y locked. Reemplaza todos los que haya.');
const Duration = z.number({ error: () => commandsTexts().schema.number }).describe('Cuánto dura la entrada, en ms (100 a 60000).');
const Frames = z
  .array(JsonObjectSchema, { error: () => commandsTexts().look.notFrames })
  .describe('Los puntos en orden, hasta 20: { at (0 a 100), ease?, y lo que vale ahí cada propiedad }. Lo que un punto no dice en 100 es la pieza misma. Reemplaza todos los que haya.');
const Actions = z.array(JsonObjectSchema).describe('Las acciones, como las que toma animation_edit en do, con on: "target" (o ["target"] en show y hide). run no vale dentro de un efecto. Reemplaza todas las que haya.');
const BoxId = nameText().describe('Id de la caja de la que sale la plantilla.');

const AsElement = z.boolean().describe('En from_box: true hace un elemento, con partes (title, sub, icon) y puertos (in, out) que después se cambian con set.');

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

const IN_PAGES = 'En un archivo de varias páginas, level elige file (común) o page. Un solo paso deshacible.';

const valueDefineCommand = defineCommand({
  name: 'value_define',
  title: 'Constantes',
  description:
    'Crea, cambia, renombra y borra las constantes del archivo: un texto con nombre que se escribe {{nombre}} en los títulos y en las etiquetas de cajas, zonas, conexiones, mensajes y pasos. Se cambia en un lugar y cambia en todos. No sirve en ids, cuerpos, íconos ni nombres. Acciones (campo action): ' +
    'set {name, value}: la crea o la cambia. ' +
    'rename {name, to}: cambia el nombre y todos sus {{nombre}}. ' +
    'remove {name, force?}: se niega si algo la usa y dice dónde; force: true quita también sus {{nombre}}. ' +
    IN_PAGES,
  args: ValueArgsSchema,
  toolShape: { action: z.enum(ACTIONS).describe('Qué hacer con la constante.'), name: Name, value: Value.optional(), ...COMMON_SHAPE },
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
  title: 'Plantillas y elementos',
  description:
    'Crea, cambia, renombra y borra las plantillas del archivo: los campos de una caja que otras cajas toman con as. Lo que dice la caja gana a su plantilla. Acciones (campo action): ' +
    'set {name, template}: la crea o la cambia entera; puede llevar cualquier campo de una caja (tech, icon, class, sub, w…) menos id, x, y y locked, y as para basarse en otra. Con parts es un elemento: dice qué va dentro de la caja y dónde, por nombre: {"title": {"kind": "text", "at": "top-left", "x": 52}, "version": {"kind": "text", "at": "top-right", "sample": "v2.1"}, "health": {"kind": "status", "at": "bottom-right"}, "sql": {"kind": "port", "side": "right"}}. kind es text, icon, figure, line, status o port; at es uno de 9 lugares (top-left … bottom-right). title, sub e icon escriben lo de la caja. La caja llena las demás con parts: {"version": "v3", "health": "warn"} y una conexión llega a un puerto con caja.puerto (connect from "pagos.sql"). ' +
    'from_box {id, name, element?}: la hace con los campos de una caja, que se queda con su nombre, su lugar y as; element: true le pone partes y puertos. ' +
    'rename {name, to}: cambia el nombre y todos los as que la usan. ' +
    'remove {name, force?}: se niega si algo la usa y dice dónde; force: true quita también esos as. ' +
    'Para poner una plantilla a una caja: set_fields con {"as": "nombre"}. ' +
    IN_PAGES,
  args: TemplateArgsSchema,
  toolShape: { action: z.enum(TEMPLATE_ACTIONS).describe('Qué hacer con la plantilla.'), name: Name, template: TemplateFields.optional(), id: BoxId.optional(), element: AsElement.optional(), ...COMMON_SHAPE },
  scope: 'file',
  onPage: true,
  run: (file, args, ctx) =>
    runFour('template_define', file, 'templates', args, ctx, (level, made: Extract<typeof args, { action: 'set' | 'from_box' }>) =>
      made.action === 'from_box' ? fromBox(file, level, made, ctx.page) : writtenTemplate(file, level, made.name, made.template),
    ),
});

const transitionDefineCommand = defineCommand({
  name: 'transition_define',
  title: 'Transiciones propias',
  description:
    'Crea, cambia, renombra y borra las transiciones propias del archivo: cómo entra una pieza, hecha de puntos. Se usan en with de las acciones show y hide (que la hace al revés). Acciones (campo action): ' +
    'set {name, durationMs?, frames?}: la crea (una nueva necesita durationMs y frames) o cambia solo lo que se da. Los puntos llevan las propiedades de motion_define. Ejemplo de caída: [{"at": 0, "y": -60, "opacity": 0}, {"at": 70, "y": 6, "opacity": 1, "ease": "in"}, {"at": 100, "y": 0}]. ' +
    'rename {name, to}: cambia el nombre y todos los with que la usan. ' +
    'remove {name, force?}: se niega si algo la usa y dice dónde; force: true quita también esos with. ' +
    IN_PAGES,
  args: TransitionArgsSchema,
  toolShape: { action: z.enum(ACTIONS).describe('Qué hacer con la transición.'), name: Name, durationMs: Duration.optional(), frames: Frames.optional(), ...COMMON_SHAPE },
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
  title: 'Efectos',
  description:
    'Crea, cambia, renombra y borra los efectos del archivo: acciones con nombre que un paso, un caso o un toque hace sobre una pieza con la acción run (animation_edit: do "run", effect, on). Acciones (campo action): ' +
    'set {name, actions}: lo crea o cambia todas sus acciones; la pieza se escribe target. ' +
    'rename {name, to}: cambia el nombre y todos los run que lo usan. ' +
    'remove {name, force?}: se niega si algo lo usa y dice dónde; force: true quita también esos run, y lo que esperaba a cada uno sube un nivel. ' +
    IN_PAGES,
  args: EffectArgsSchema,
  toolShape: { action: z.enum(ACTIONS).describe('Qué hacer con el efecto.'), name: Name, actions: Actions.optional(), ...COMMON_SHAPE },
  scope: 'file',
  onPage: true,
  run: (file, args, ctx) => runFour('effect_define', file, 'effects', args, ctx, (level, { name, actions }: Extract<typeof args, { action: 'set' }>) => written(file, level, 'effects', name, { actions })),
});

export const FOUR_COMMANDS: readonly Command[] = [valueDefineCommand, templateDefineCommand, transitionDefineCommand, effectDefineCommand];
