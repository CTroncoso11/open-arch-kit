import { z } from 'zod';
import { objectAt, type JsonObject } from '../model/index.js';
import { BACK_MOTIONS, FIGURES, PATTERNS, TITLE_CASES, TITLE_PLACES } from 'oak-format/engine/model/kinds.js';
import { classValue, hasDefinition, moveStyle, removeDefinition, setDefinition, setStyle, type DefinitionKind, type DefinitionLevel } from '../model/look/edit.js';
import { READY_LOOKS, READY_SELECTORS, readyStyles } from '../model/look/ready-looks.js';
import { inlinePages } from 'oak-format/engine/model/look/elements.js';
import { styleIssues } from 'oak-format/engine/model/look/names.js';
import { colorProblems } from 'oak-format/engine/model/look/rules.js';
import { LOOK_NAME, StylesSchema, isStyleSelector } from 'oak-format/engine/specs/look.js';
import { commandsTexts } from '../i18n/commands.js';
import { lookTexts } from 'oak-format/engine/i18n/look.js';
import { ForceSchema as Force, LevelSchema as Level, levelFor, missingName, nameProblem, nameText, onDefinitions, runDefinition, seenFrom, type Written } from './definitions.js';
import { isRefusal, type Refusal } from './refs.js';
import { defineCommand, edited, type Command, type CommandCtx, type CommandResult } from './types.js';

const ACTIONS = ['set_style', 'rename_style', 'move_style', 'remove_style', 'set_color', 'rename_color', 'remove_color', 'set_base'] as const;
const StyleName = nameText().describe('Style: page, zone, node, edge, shape or .name.');
const ColorName = nameText().describe('Color name (lowercase, digits and -).');
const Look = z
  .record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.array(z.number()), z.array(z.string()), z.null()], { error: () => lookTexts().value }), { error: () => commandsTexts().look.notLook })
  .describe('Style properties; null removes one. The rest stay as they are.');
const Place = z
  .number({ error: () => commandsTexts().schema.integer })
  .int({ error: () => commandsTexts().schema.integer })
  .min(0, { error: () => commandsTexts().schema.nonNegative })
  .describe('New place of the style, counting from 0: a later one wins over the earlier ones.');
const ColorValue = nameText().describe('Color #rrggbb.');
const Base = z.union([nameText(), z.array(nameText()).min(1), z.null()]).describe('Style it is based on, or a list of them: the last one wins. null leaves it without a base.');

const LookArgsSchema = z.discriminatedUnion(
  'action',
  [
    z.object({ action: z.literal('set_style'), name: StyleName, look: Look, level: Level.optional() }),
    z.object({ action: z.literal('rename_style'), name: StyleName, to: StyleName, level: Level.optional() }),
    z.object({ action: z.literal('move_style'), name: StyleName, to: Place, level: Level.optional() }),
    z.object({ action: z.literal('remove_style'), name: StyleName, level: Level.optional(), force: Force.optional() }),
    z.object({ action: z.literal('set_color'), name: ColorName, value: ColorValue, level: Level.optional() }),
    z.object({ action: z.literal('rename_color'), name: ColorName, to: ColorName, level: Level.optional() }),
    z.object({ action: z.literal('remove_color'), name: ColorName, level: Level.optional(), force: Force.optional() }),
    z.object({ action: z.literal('set_base'), name: StyleName, base: Base, level: Level.optional() }),
  ],
  { error: () => commandsTexts().look.badAction(ACTIONS.join(', ')) },
);
type LookArgs = z.output<typeof LookArgsSchema>;

const LookToolShape = {
  action: z.enum(ACTIONS).describe('What to do with the style or the color.'),
  name: nameText().describe('Style (page, zone, node, edge, shape or .name) or color.'),
  look: Look.optional(),
  to: z.union([nameText(), Place]).optional().describe('New name (rename_style, rename_color) or place from 0 (move_style).'),
  value: ColorValue.optional(),
  base: Base.optional(),
  level: Level.optional(),
  force: Force.optional(),
};

const DESCRIPTION =
  'Create, change, order, rename and delete the styles and named colors of the file: define a look once and many elements use it. A node, edge, zone or shape style applies to all boxes and pieces, connections, zones or free shapes, in all 13 types; page dresses the whole page; a .name one applies only to those that carry it in class (set it with style). What is written on the element itself wins, then the last style in the list. Actions (field action): ' +
  'set_style {name, look}: creates the style or changes only those properties; null removes one. Properties: fill, stroke, color, textColor (palette, #rrggbb or a color of the file), fillTo and fillAngle (gradient from fill), radius (0 to 64), font, fontSize, align, valign, shadow, shadowColor, shadowX, shadowY (-64 to 64), shadowBlur (0 to 64), shadowOpacity (0 to 1), line, dash (list [dash, gap, …]; wins over line), weight (thin, normal, thick or 0.5 to 24), opacity (0 to 1), route, start, end, headSize (0.5 to 4), motion (none, dashes, dot, glow or an animation of the file), speed, travel (forward, back, both), carry (a packet of the file that always moves through) and every (how many ms between each one). ' +
  `On boxes, pieces and zones, also figure (${FIGURES.join(', ')}), subColor, iconColor, iconFill, titleFill, titleCase (${TITLE_CASES.join(', ')}) and titlePlace (${TITLE_PLACES.join(', ')}) (title of a zone), glow (0 to 40), glowColor, rotate, scale (0.25 to 4), shiftX and shiftY. On connections, corner (0 to 64), labelFill, labelStroke, labelColor, labelFont and labelSize. ` +
  `On page: fill, fillTo and fillAngle (background), pattern (${PATTERNS.join(', ')}), patternColor, patternSize (6 to 200), aura and auraTo (background lights), patternMotion and auraMotion (${BACK_MOTIONS.join(', ')}; they move the pattern and the lights) with speed, pad (0 to 200, space around), textColor, subColor, font, accent (main color), surface (background of the pieces), stroke (soft lines) and series (list of up to 8 colors for branches, bars and flows). Apply a complete ready look with look_apply. ` +
  'rename_style {name, to} and rename_color {name, to}: change the name and all its uses. ' +
  'move_style {name, to}: puts it at place to, from 0. ' +
  'remove_style {name, force?} and remove_color {name, force?}: refuse if something uses it and say where; force: true also removes those uses. ' +
  'set_color {name, value}: creates or changes a #rrggbb color. ' +
  'set_base {name, base}: the .name style takes what another one says (up to 4 levels) and its own wins; base null leaves it without a base. ' +
  'In a file with several pages, level picks file (shared) or page. One undoable step.';

/** A class may come without its dot: `critico` is `.critico`. */
const selectorOf = (name: string): string => (!isStyleSelector(name) && LOOK_NAME.test(name) ? `.${name}` : name);

/** The look with the names of its base styles as a style writes them, without their dot. */
function withBase(look: JsonObject): JsonObject {
  const { class: base } = look;
  if (base === undefined || base === null) return look;
  const names = [base].flat().map((name) => (typeof name === 'string' ? name.replace(/^\./, '') : name));
  return { ...look, class: classValue(names) ?? null };
}

/** What is wrong with the properties of a style: only those of this call count, not what was wrong before. */
function lookProblem(file: JsonObject, level: DefinitionLevel, selector: string, look: JsonObject): string | undefined {
  if (Object.hasOwn(look, 'order')) return lookTexts().unknownProperty('order', '');
  const styles = { [selector]: { order: 1, ...look } };
  const seen = seenFrom(file, level);
  const [issue] = StylesSchema.safeParse(styles).error?.issues ?? styleIssues({ type: level.owner.type ?? '', styles }, seen.colors).map(({ path, message }) => ({ path: path.slice(1), message }));
  if (!issue) return nameProblem(look, seen);
  const key = issue.path[1];
  return key === undefined ? issue.message : `${String(key)}: ${issue.message}`;
}

/** The file with these properties in the style, or what is wrong with them. */
function writtenStyle(file: JsonObject, level: DefinitionLevel, selector: string, given: JsonObject, summary: string): Written {
  const look = withBase(given);
  const wrong = lookProblem(file, level, selector, Object.fromEntries(Object.entries(look).filter(([, value]) => value !== null)));
  return wrong === undefined ? { doc: setStyle(file, level.at, selector, look), summary } : { refused: wrong };
}

function runLook(file: JsonObject, args: LookArgs, ctx: CommandCtx): CommandResult | Refusal {
  const t = commandsTexts().look;
  const kind: DefinitionKind = args.action.endsWith('_color') ? 'colors' : 'styles';
  const name = kind === 'styles' ? selectorOf(args.name) : args.name;
  const definition = { kind, name, level: args.level };
  switch (args.action) {
    case 'set_style':
      return runDefinition(file, definition, ctx, { do: 'set', write: (level) => writtenStyle(file, level, name, args.look, t.setStyle(name)) });
    case 'set_base': {
      const { base } = args;
      const summary = base === null ? t.noBase(name) : t.setBase(name, [base].flat().join(', '));
      return runDefinition(file, definition, ctx, {
        do: 'set',
        write: (level) => (hasDefinition(level.owner, kind, name) ? writtenStyle(file, level, name, { class: base }, summary) : { refused: missingName(kind, name, seenFrom(file, level)) }),
      });
    }
    case 'set_color': {
      const { value } = args;
      const [problem] = colorProblems(name, value);
      if (problem) return { refused: problem.message };
      return runDefinition(file, definition, ctx, { do: 'set', write: ({ at }) => ({ doc: setDefinition(file, at, 'colors', name, value), summary: t.setColor(name, value) }) });
    }
    case 'move_style': {
      const level = levelFor(file, kind, name, ctx.page, args.level);
      if (isRefusal(level)) return level;
      if (!hasDefinition(level.owner, kind, name)) return { refused: missingName(kind, name, seenFrom(file, level)) };
      return edited(file, moveStyle(file, level.at, name, args.to), [], commandsTexts().common.movedTo(name, t.place(args.to)));
    }
    case 'rename_style':
    case 'rename_color': {
      const to = kind === 'styles' ? selectorOf(args.to) : args.to;
      if (kind === 'styles' && !(name.startsWith('.') && to.startsWith('.'))) return { refused: t.baseNotRenamed };
      return runDefinition(file, definition, ctx, { do: 'rename', to });
    }
    default:
      return runDefinition(file, definition, ctx, { do: 'remove', force: args.force });
  }
}

const styleRuleCommand = defineCommand({
  name: 'style_rule',
  title: 'Styles and colors',
  description: DESCRIPTION,
  args: LookArgsSchema,
  toolShape: LookToolShape,
  scope: 'file',
  onPage: true,
  run(file, args, ctx) {
    return onDefinitions('style_rule', file, () => runLook(file, args, ctx));
  },
});

/** The types of the diagrams that a level reaches: a style of the file is for all its pages. */
function typesOf({ at, owner }: DefinitionLevel): string[] {
  const owners = at === '' ? [owner, ...inlinePages(owner).map(({ diagram }) => diagram)] : [owner];
  return owners.flatMap(({ type }) => (typeof type === 'string' && type !== 'pages' ? [type] : []));
}

const lookApplyCommand = defineCommand({
  name: 'look_apply',
  title: 'Ready look',
  description:
    'Give a diagram of any type a complete look: background, zones, boxes and lines at once. look: signal (dark with cyan and purple lights, grid and glow), blueprint (blueprint blue), terminal (green on black), paper (paper with handwriting), pastel (light and soft), ink (black and white) or none, which removes it. ' +
    'It writes the page, zone, node and edge styles of the file and replaces the existing ones; classes, named colors and what is written on each element do not change. Then adjust each part with style_rule. In chart and sankey the pieces keep the colors of their series. In a file with several pages, level picks file (all) or page. One undoable step.',
  args: z.object({
    look: z.enum(['none', ...READY_LOOKS]).describe('The look, or none to remove it.'),
    level: Level.optional(),
  }),
  scope: 'file',
  onPage: true,
  run(file, { look, level: asked }, ctx) {
    return onDefinitions('look_apply', file, () => {
      const t = commandsTexts().look;
      const level = levelFor(file, 'styles', 'page', ctx.page, asked);
      if (isRefusal(level)) return level;
      const bare = READY_SELECTORS.reduce((doc, selector) => removeDefinition(doc, level.at, 'styles', selector), file);
      if (look === 'none') return edited(file, bare, [], t.cleared);
      const dressed = readyStyles(look, typesOf(level)).reduce((doc, [selector, rule]) => setStyle(doc, level.at, selector, rule), bare);
      // The classes of the file go after what is for everything, or they would be hidden by it.
      const next = [...READY_SELECTORS].reverse().reduce((doc, selector) => (hasDefinition(objectAt(doc, level.at) ?? doc, 'styles', selector) ? moveStyle(doc, level.at, selector, 0) : doc), dressed);
      return edited(file, next, [], t.applied(look));
    });
  },
});

export const LOOK_COMMANDS: readonly Command[] = [styleRuleCommand, lookApplyCommand];
