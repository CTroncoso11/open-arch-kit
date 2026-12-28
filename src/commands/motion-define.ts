import { z } from 'zod';
import { isObject, type Json, type JsonObject } from '../model/index.js';
import { setDefinition, type DefinitionLevel } from '../model/look/edit.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import { BURST_FIGURES, RIPPLE_MAX, RIPPLE_MIN } from 'oak-format/engine/model/four/limits.js';
import { motionProblems } from 'oak-format/engine/model/scene/rules.js';
import { commandsTexts } from '../i18n/commands.js';
import { ForceSchema, LevelSchema, nameProblem, nameText, onDefinitions, problemText, runDefinition, seenFrom, withChanges } from './definitions.js';
import type { Refusal } from './refs.js';
import { JsonObjectSchema } from './schemas.js';
import { defineCommand, type Command } from './types.js';

const ACTIONS = ['set', 'rename', 'remove'] as const;

const Name = nameText().describe('Nombre de la animación (minúsculas, números y -).');
const Duration = z.number({ error: () => commandsTexts().schema.number }).describe('Cuánto dura una repetición, en ms (100 a 60000).');
const Frames = z
  .array(JsonObjectSchema, { error: () => commandsTexts().look.notFrames })
  .describe('Los puntos en orden, hasta 20: { at (0 a 100), ease?, y lo que vale ahí cada propiedad }. Reemplaza todos los que haya.');
const Burst = z.number({ error: () => commandsTexts().schema.number }).describe('Chispas que salen del centro de la pieza, de 4 a 40; null las quita.');
const BurstColor = z.string({ error: () => commandsTexts().schema.text }).describe('Un solo color para todas las chispas (format 4); null lo quita.');
const BurstFigure = z.enum(BURST_FIGURES).describe('Figura de las chispas (format 4); null la quita.');
const Ripple = z.number({ error: () => commandsTexts().schema.number }).describe(`Aros que salen de la pieza en cada vuelta, de ${RIPPLE_MIN} a ${RIPPLE_MAX} (format 4); null los quita.`);
const Shine = z.boolean().describe('Una banda de luz que cruza la pieza en cada vuelta (format 4); null la quita.');
const LIGHTS = { burst: Burst.nullable().optional(), burstColor: BurstColor.nullable().optional(), burstFigure: BurstFigure.nullable().optional(), ripple: Ripple.nullable().optional(), shine: Shine.nullable().optional() };
const Rename = nameText().describe('Nombre nuevo.');

const MotionArgsSchema = z.discriminatedUnion(
  'action',
  [
    z.object({ action: z.literal('set'), name: Name, durationMs: Duration.optional(), frames: Frames.optional(), ...LIGHTS, level: LevelSchema.optional() }),
    z.object({ action: z.literal('rename'), name: Name, to: Rename, level: LevelSchema.optional() }),
    z.object({ action: z.literal('remove'), name: Name, level: LevelSchema.optional(), force: ForceSchema.optional() }),
  ],
  { error: () => commandsTexts().look.badAction(ACTIONS.join(', ')) },
);

const DESCRIPTION =
  'Crea, cambia, renombra y borra las animaciones propias del archivo, hechas de puntos. Una animación se usa siempre, con motion en un elemento o en un estilo (style, style_rule), o en un momento, con la acción play de un paso (animation_edit). Acciones (campo action): ' +
  'set {name, durationMs?, frames?, burst?, burstColor?, burstFigure?, ripple?, shine?}: la crea (una nueva necesita durationMs, y frames o una luz: burst chispas, ripple aros, shine una banda de luz) o cambia solo lo que se da. Cada punto lleva at (0 a 100, en orden y sin repetir), ease? (cómo se llega: linear, in, out, smooth, back o cuatro números [x1, y1, x2, y2]) y propiedades: en cajas y formas scale (0 a 4), scaleX y scaleY (-4 a 4, solo un lado), rotate (grados), x, y (px), opacity, weight, radius, shadowColor, shadowX, shadowY, shadowBlur, shadowOpacity; en cajas también fill, stroke, textColor; en cajas y formas, con format 4, blur (0 a 12) y glow (0 a 24); en formas y conexiones color; en conexiones opacity y weight. Ejemplo de latido: [{"at": 0, "scale": 1}, {"at": 50, "scale": 1.1, "ease": "out"}, {"at": 100, "scale": 1}]. ' +
  'rename {name, to}: cambia el nombre y todos sus usos. ' +
  'remove {name, force?}: se niega si algo la usa y dice dónde; force: true quita también esos usos. ' +
  'En un archivo de varias páginas, level elige file (común) o page. Un solo paso deshacible.';

/** The file with the animation as the call leaves it, or what is wrong with it. */
function written(file: JsonObject, level: DefinitionLevel, name: string, given: Readonly<Record<string, Json | undefined>>): { doc: JsonObject; summary: string } | Refusal {
  const { motions } = level.owner;
  const old = isObject(motions) && Object.hasOwn(motions, name) ? motions[name] : typeof given.burst === 'number' || typeof given.ripple === 'number' || given.shine === true ? { frames: [] } : undefined;
  const next = withChanges(old, given);
  const definitions = seenFrom(file, level);
  const wrong = problemText(motionProblems(name, next)) ?? [next, ...objects(next.frames)].map((look) => nameProblem(look, definitions)).find((problem) => problem !== undefined);
  return wrong === undefined ? { doc: setDefinition(file, level.at, 'motions', name, next), summary: commandsTexts().look.setMotion(name) } : { refused: wrong };
}

export const motionDefineCommand = defineCommand({
  name: 'motion_define',
  title: 'Animaciones propias',
  description: DESCRIPTION,
  args: MotionArgsSchema,
  toolShape: {
    action: z.enum(ACTIONS).describe('Qué hacer con la animación.'),
    name: Name,
    durationMs: Duration.optional(),
    frames: Frames.optional(),
    ...LIGHTS,
    to: Rename.optional(),
    level: LevelSchema.optional(),
    force: ForceSchema.optional(),
  },
  scope: 'file',
  onPage: true,
  run(file, args, ctx) {
    const definition = { kind: 'motions', name: args.name, level: args.level } as const;
    return onDefinitions('motion_define', file, () => {
      if (args.action === 'rename') return runDefinition(file, definition, ctx, { do: 'rename', to: args.to });
      if (args.action === 'remove') return runDefinition(file, definition, ctx, { do: 'remove', force: args.force });
      const { action: _action, name: _name, level: _level, ...given } = args;
      return runDefinition(file, definition, ctx, { do: 'set', write: (level) => written(file, level, args.name, given) });
    });
  },
});

export const MOTION_COMMANDS: readonly Command[] = [motionDefineCommand];
