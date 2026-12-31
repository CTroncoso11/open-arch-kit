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
const StyleName = nameText().describe('Estilo: page, zone, node, edge, shape o .nombre.');
const ColorName = nameText().describe('Nombre del color (minúsculas, números y -).');
const Look = z
  .record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.array(z.number()), z.array(z.string()), z.null()], { error: () => lookTexts().value }), { error: () => commandsTexts().look.notLook })
  .describe('Propiedades del estilo; null quita una. Las demás quedan como están.');
const Place = z
  .number({ error: () => commandsTexts().schema.integer })
  .int({ error: () => commandsTexts().schema.integer })
  .min(0, { error: () => commandsTexts().schema.nonNegative })
  .describe('Lugar nuevo del estilo, contando desde 0: uno posterior gana a los anteriores.');
const ColorValue = nameText().describe('Color #rrggbb.');
const Base = z.union([nameText(), z.array(nameText()).min(1), z.null()]).describe('Estilo en el que se basa, o una lista de ellos: el último gana. null lo deja sin base.');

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
  action: z.enum(ACTIONS).describe('Qué hacer con el estilo o el color.'),
  name: nameText().describe('Estilo (page, zone, node, edge, shape o .nombre) o color.'),
  look: Look.optional(),
  to: z.union([nameText(), Place]).optional().describe('Nombre nuevo (rename_style, rename_color) o lugar desde 0 (move_style).'),
  value: ColorValue.optional(),
  base: Base.optional(),
  level: Level.optional(),
  force: Force.optional(),
};

const DESCRIPTION =
  'Crea, cambia, ordena, renombra y borra los estilos y los colores con nombre del archivo: un aspecto se define una vez y lo usan muchos elementos. Un estilo node, edge, zone o shape vale para todas las cajas y piezas, conexiones, zonas o formas libres, en los 13 tipos; page viste la página entera; uno .nombre, solo para los que lo llevan en class (se pone con style). Gana lo escrito en el propio elemento, después el último estilo de la lista. Acciones (campo action): ' +
  'set_style {name, look}: crea el estilo o cambia solo esas propiedades; null quita una. Propiedades: fill, stroke, color, textColor (paleta, #rrggbb o un color del archivo), fillTo y fillAngle (degradado desde fill), radius (0 a 64), font, fontSize, align, valign, shadow, shadowColor, shadowX, shadowY (-64 a 64), shadowBlur (0 a 64), shadowOpacity (0 a 1), line, dash (lista [raya, hueco, …]; gana a line), weight (thin, normal, thick o 0.5 a 24), opacity (0 a 1), route, start, end, headSize (0.5 a 4), motion (none, dashes, dot, glow o una animación del archivo), speed, travel (forward, back, both), carry (un paquete del archivo que pasa siempre) y every (cada cuántos ms sale). ' +
  `En cajas, piezas y zonas, también figure (${FIGURES.join(', ')}), subColor, iconColor, iconFill, titleFill, titleCase (${TITLE_CASES.join(', ')}) y titlePlace (${TITLE_PLACES.join(', ')}) (título de una zona), glow (0 a 40), glowColor, rotate, scale (0.25 a 4), shiftX y shiftY. En conexiones, corner (0 a 64), labelFill, labelStroke, labelColor, labelFont y labelSize. ` +
  `En page: fill, fillTo y fillAngle (fondo), pattern (${PATTERNS.join(', ')}), patternColor, patternSize (6 a 200), aura y auraTo (luces del fondo), patternMotion y auraMotion (${BACK_MOTIONS.join(', ')}; mueven el dibujo y las luces) con speed, pad (0 a 200, aire alrededor), textColor, subColor, font, accent (color principal), surface (fondo de las piezas), stroke (líneas suaves) y series (lista de hasta 8 colores para ramas, barras y flujos). Un aspecto completo listo se pone con look_apply. ` +
  'rename_style {name, to} y rename_color {name, to}: cambian el nombre y todos sus usos. ' +
  'move_style {name, to}: lo pone en el lugar to, desde 0. ' +
  'remove_style {name, force?} y remove_color {name, force?}: se niegan si algo lo usa y dicen dónde; force: true quita también esos usos. ' +
  'set_color {name, value}: crea o cambia un color #rrggbb. ' +
  'set_base {name, base}: el estilo .nombre toma lo que dice otro (hasta 4 niveles) y lo suyo gana; base null lo deja sin base. ' +
  'En un archivo de varias páginas, level elige file (común) o page. Un solo paso deshacible.';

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
  title: 'Estilos y colores',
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
  title: 'Aspecto listo',
  description:
    'Pone un aspecto completo al diagrama, de cualquier tipo: fondo, zonas, cajas y líneas a la vez. look: signal (oscuro con luces cian y morado, cuadrícula y brillo), blueprint (plano azul), terminal (verde sobre negro), paper (papel con letra a mano), pastel (claro y suave), ink (blanco y negro) o none, que lo quita. ' +
    'Escribe los estilos page, zone, node y edge del archivo y reemplaza los que había; las clases, los colores con nombre y lo escrito en cada elemento no cambian. Después cada parte se ajusta con style_rule. En chart y sankey las piezas conservan los colores de su serie. En un archivo de varias páginas, level elige file (todas) o page. Un solo paso deshacible.',
  args: z.object({
    look: z.enum(['none', ...READY_LOOKS]).describe('El aspecto, o none para quitarlo.'),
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
