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

const Name = nameText().describe('Animation name (lowercase letters, numbers and -).');
const Duration = z.number({ error: () => commandsTexts().schema.number }).describe('How long one repetition lasts, in ms (100 to 60000).');
const Frames = z
  .array(JsonObjectSchema, { error: () => commandsTexts().look.notFrames })
  .describe('The points in order, up to 20: { at (0 to 100), ease?, and the value of each property there }. Replaces all existing ones.');
const Burst = z.number({ error: () => commandsTexts().schema.number }).describe('Sparks that come out of the center of the piece, from 4 to 40; null removes them.');
const BurstColor = z.string({ error: () => commandsTexts().schema.text }).describe('One color for all the sparks (format 4); null removes it.');
const BurstFigure = z.enum(BURST_FIGURES).describe('Figure of the sparks (format 4); null removes it.');
const Ripple = z.number({ error: () => commandsTexts().schema.number }).describe(`Rings that come out of the piece on each loop, from ${RIPPLE_MIN} to ${RIPPLE_MAX} (format 4); null removes them.`);
const Shine = z.boolean().describe('A band of light that crosses the piece on each loop (format 4); null removes it.');
const LIGHTS = { burst: Burst.nullable().optional(), burstColor: BurstColor.nullable().optional(), burstFigure: BurstFigure.nullable().optional(), ripple: Ripple.nullable().optional(), shine: Shine.nullable().optional() };
const Rename = nameText().describe('New name.');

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
  'Creates, changes, renames and deletes the file\'s own animations, made of points. An animation is used all the time, with motion on an element or in a style (style, style_rule), or at one moment, with the play action of a step (animation_edit). Actions (action field): ' +
  'set {name, durationMs?, frames?, burst?, burstColor?, burstFigure?, ripple?, shine?}: creates it (a new one needs durationMs, and frames or a light: burst sparks, ripple rings, shine a band of light) or changes only what is given. Each point has at (0 to 100, in order and without repeats), ease? (how it is reached: linear, in, out, smooth, back or four numbers [x1, y1, x2, y2]) and properties: on boxes and shapes scale (0 to 4), scaleX and scaleY (-4 to 4, one side only), rotate (degrees), x, y (px), opacity, weight, radius, shadowColor, shadowX, shadowY, shadowBlur, shadowOpacity; on boxes also fill, stroke, textColor; on boxes and shapes, with format 4, blur (0 to 12) and glow (0 to 24); on shapes and connections color; on connections opacity and weight. Heartbeat example: [{"at": 0, "scale": 1}, {"at": 50, "scale": 1.1, "ease": "out"}, {"at": 100, "scale": 1}]. ' +
  'rename {name, to}: changes the name and all its uses. ' +
  'remove {name, force?}: refuses if something uses it and says where; force: true also removes those uses. ' +
  'In a file with several pages, level picks file (shared) or page. One undoable step.';

/** The file with the animation as the call leaves it, or what is wrong with it. */
function written(file: JsonObject, level: DefinitionLevel, name: string, given: Readonly<Record<string, Json | undefined>>): { doc: JsonObject; summary: string } | Refusal {
  const { motions } = level.owner;
  const old = isObject(motions) && Object.hasOwn(motions, name) ? motions[name] : typeof given.burst === 'number' || typeof given.ripple === 'number' || given.shine === true ? { frames: [] } : undefined;
  const next = withChanges(old, given);
  const definitions = seenFrom(file, level);
  const wrong = problemText(motionProblems(name, next)) ?? [next, ...objects(next.frames)].map((look) => nameProblem(look, definitions)).find((problem) => problem !== undefined);
  return wrong === undefined ? { doc: setDefinition(file, level.at, 'motions', name, next), summary: commandsTexts().look.setMotion(name) } : { refused: wrong };
}

const motionDefineCommand = defineCommand({
  name: 'motion_define',
  title: 'Own animations',
  description: DESCRIPTION,
  args: MotionArgsSchema,
  toolShape: {
    action: z.enum(ACTIONS).describe('What to do with the animation.'),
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
