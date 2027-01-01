import { z } from 'zod';
import { suggest } from 'oak-format/engine/suggest.js';
import { docKind, iconProblem, isObject, isPagesDoc, joinPath, objectAt, viewOf, type Json, type JsonObject } from '../model/index.js';
import { OWN_PREFIX } from 'oak-format/engine/model/icons/own.js';
import { effectProblems, templateProblems, transitionProblems, valueProblems } from 'oak-format/engine/model/four/rules.js';
import { NO_DEFINITIONS, definitionsIn, joinDefinitions } from 'oak-format/engine/model/look/definitions.js';
import { hasDefinition, isPackaged, levelsOf, removeDefinition, renameDefinition, usesLeftBy, usesOf, type DefinitionLevel, type DefinitionUse, type NamedKind } from '../model/look/edit.js';
import { withPackaged } from '../model/look/packaged.js';
import { paintIssue } from 'oak-format/engine/model/look/names.js';
import { PAINT_KEYS } from 'oak-format/engine/model/look/resolve.js';
import { colorProblems, styleProblems, type LookProblem } from 'oak-format/engine/model/look/rules.js';
import { isNameRef, isOwnMotion, isPackageRef } from 'oak-format/engine/model/look/table.js';
import { MOTION_MIN_MS } from 'oak-format/engine/model/limits.js';
import { iconProblems, motionProblems, packetProblems } from 'oak-format/engine/model/scene/rules.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { commandsTexts } from '../i18n/commands.js';
import { lookTexts } from 'oak-format/engine/i18n/look.js';
import { sceneTexts } from 'oak-format/engine/i18n/scene.js';
import { isRefusal, type Refusal } from './refs.js';
import { edited, refuse, type CommandCtx, type CommandResult } from './types.js';
import { droppedActions, newProblem } from './wrongs.js';
import type { CaseKey } from '../model/animation.js';

/* What the commands of the definitions share: the level they work on, and how a definition is renamed and removed. */

const PLACES_SHOWN = 8;

export const nameText = (): z.ZodString => z.string({ error: () => commandsTexts().schema.text }).min(1, { error: () => commandsTexts().schema.notEmpty });
export const LevelSchema = z
  .enum(['file', 'page'], { error: () => commandsTexts().look.badLevel })
  .describe('file: what is shared by all pages; page: what belongs to one page. Default: where the name already exists, and the page for a new one.');
export const ForceSchema = z.boolean().describe('true also deletes the uses.');

/** The level a command works on: the one it asks for, else the one that has the entry, else the page. */
export function levelWhere(file: JsonObject, isThere: (owner: JsonObject) => boolean, page: string | undefined, asked: z.output<typeof LevelSchema> | undefined): DefinitionLevel | Refusal {
  const root: DefinitionLevel = { at: '', owner: file, page: undefined };
  if (!isPagesDoc(file) || asked === 'file') return root;
  const view = viewOf(file, page);
  const own = view?.kind === 'inline' ? levelsOf(file).find(({ at }) => at === view.path) : undefined;
  if (own && (asked === 'page' || isThere(own.owner))) return own;
  if (asked === undefined && isThere(file)) return root;
  if (own) return own;
  return { refused: view?.kind === 'file' ? commandsTexts().run.pageInOtherFile(view.page.id, view.page.file ?? '') : commandsTexts().run.noDiagram };
}

export function levelFor(file: JsonObject, kind: NamedKind, name: string, page: string | undefined, asked: z.output<typeof LevelSchema> | undefined): DefinitionLevel | Refusal {
  const level = levelWhere(file, (owner) => hasDefinition(owner, kind, name), page, asked);
  // The `transitions` of a state diagram are its connections: its own ones go in the file that has it as a page.
  if (isRefusal(level) || !Array.isArray(level.owner[kind])) return level;
  return level.at === '' || asked === 'page' ? { refused: commandsTexts().four.stateTransitions } : { at: '', owner: file, page: undefined };
}

/** The definitions that a level sees, with those of its packages. */
export const seenFrom = (file: JsonObject, { owner }: DefinitionLevel): Definitions => withPackaged(joinDefinitions(definitionsIn(file), definitionsIn(owner)));

/** The names of a template and of those that it is based on, from the nearest one; a ring stops where it begins again. */
export function templateChain({ templates = {} }: Definitions, first: Json | undefined): string[] {
  const chain: string[] = [];
  let name = first;
  while (typeof name === 'string' && !chain.includes(name)) {
    chain.push(name);
    name = Object.hasOwn(templates, name) ? templates[name]?.as : undefined;
  }
  return chain;
}

/** A box with what its template gives it: an edit of one of its lists starts from what is seen. */
export function openBox(box: JsonObject, definitions: Definitions): JsonObject {
  const given = templateChain(definitions, box.as).flatMap((name) => (Object.hasOwn(definitions.templates ?? {}, name) ? [definitions.templates?.[name] ?? {}] : []));
  return given.reduce<JsonObject>((seen, template) => ({ ...template, ...seen }), box);
}

/** An object with the changes of a call: null takes a field out, and what is not given stays. */
export function withChanges(old: Json | undefined, changes: Readonly<Record<string, Json | undefined>>): JsonObject {
  const next = isObject(old) ? { ...old } : {};
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) delete next[key];
    else if (value !== undefined) next[key] = value;
  }
  return next;
}

const endOf = (v: unknown): string => (typeof v === 'string' ? v : '?');

/** How a person finds the element, the step or the definition that uses a name in a file. */
function placeOf(file: JsonObject, { holder, key, path, page }: DefinitionUse): string {
  const [list, name, at] = path;
  const owner = (key: CaseKey): string => endOf(objectAt(levelsOf(file).find((level) => level.page === page)?.owner ?? {}, joinPath(...path.slice(0, 2)))?.[key]);
  const inDefinition: Readonly<Record<string, string>> = { styles: `style ${name}`, motions: `motion ${name}`, packets: `packet ${name}`, templates: `template ${name}`, transitions: `transition ${name}`, effects: `effect ${name}`, animate: commandsTexts().look.step(Number(at)), scenarios: commandsTexts().scenarios.place(owner('id')), taps: commandsTexts().taps.place(owner('on')) };
  const place = (typeof name === 'number' && list === 'transitions' ? undefined : inDefinition[String(list)]) ?? (typeof holder.id === 'string' ? holder.id : 'from' in holder ? `${endOf(holder.from)} -> ${endOf(holder.to)}` : joinPath(...path) || key);
  return page === undefined ? place : `${page}: ${place}`;
}

const NOT_ELEMENTS: readonly unknown[] = [undefined, 'styles', 'motions', 'packets', 'templates', 'effects', 'animate', 'scenarios', 'taps'];
const isElement = ({ path: [list, name] }: DefinitionUse): boolean => !NOT_ELEMENTS.includes(list) && (list !== 'transitions' || typeof name === 'number');
export const touchedBy = (uses: readonly DefinitionUse[]): string[] => [...new Set(uses.filter(isElement).map(({ holder, path }) => (typeof holder.id === 'string' ? holder.id : joinPath(...path))))];

/** The first places of some uses, and how many more there are. */
export function placesText(file: JsonObject, uses: readonly DefinitionUse[]): string {
  const places = [...new Set(uses.map((use) => placeOf(file, use)))];
  return `${places.slice(0, PLACES_SHOWN).join(', ')}${commandsTexts().look.morePlaces(Math.max(0, places.length - PLACES_SHOWN))}`;
}

/** The definitions that a diagram sees: its own ones, those of its file in `shared` and those of their packages. */
export const definitionsSeen = (diagram: JsonObject, shared: Definitions | undefined): Definitions => withPackaged(joinDefinitions(shared ?? NO_DEFINITIONS, definitionsIn(diagram)));

/** What is said of a name that is not defined. */
export function missingName(kind: NamedKind, name: string, definitions: Definitions): string {
  const hint = suggest(name, Object.keys(definitions[kind] ?? {}).filter((other) => other !== name));
  switch (kind) {
    case 'colors':
      return lookTexts().missingColor(name, hint);
    case 'styles':
      return name.startsWith('.') ? lookTexts().missingClass(name.slice(1), hint) : commandsTexts().look.noBaseStyle(name);
    case 'motions':
      return sceneTexts().missingMotion(name, hint);
    case 'packets':
      return sceneTexts().missingPacket(name, hint);
    case 'icons':
      return sceneTexts().missingIcon(name, hint);
    case 'values':
      return lookTexts().unknownValue(name);
    case 'templates':
      return lookTexts().unknownTemplate(name);
    case 'transitions':
      return sceneTexts().missingTransition(name, hint);
    case 'effects':
      return sceneTexts().missingEffect(name, hint);
  }
}

/** The name that an own icon has in its file or in a package: `own:logo`, `own:brand.logo`. */
function ownIconName(icon: Json | undefined): string | undefined {
  const name = typeof icon === 'string' && icon.startsWith(OWN_PREFIX) ? icon.slice(OWN_PREFIX.length) : undefined;
  return isNameRef(name) ? name : undefined;
}

/** The first name that a look, a point of an animation or a packet gives and that is not defined, with its field. */
export function nameProblem(look: Readonly<Record<string, Json | undefined>>, definitions: Definitions): string | undefined {
  for (const key of [...PAINT_KEYS, 'burstColor']) {
    const wrong = paintIssue(key, look[key] ?? null, definitions.colors);
    if (wrong) return `${key}: ${wrong}`;
  }
  const names = [
    ['motions', 'motion', isOwnMotion(look.motion) || isPackageRef(look.motion) ? look.motion : undefined],
    ['packets', 'carry', look.carry],
    ['icons', 'icon', ownIconName(look.icon)],
  ] as const;
  for (const [kind, key, name] of names) if (typeof name === 'string' && !Object.hasOwn(definitions[kind] ?? {}, name)) return `${key}: ${missingName(kind, name, definitions)}`;
  return undefined;
}

/** What is wrong with the icon of a piece: its name, or an own icon that the file does not have. */
export function pieceIconProblem(diagram: JsonObject, icon: string, { icons, shared }: Pick<CommandCtx, 'icons' | 'shared'>): string | undefined {
  const own = ownIconName(icon);
  if (own === undefined) return iconProblem(icon, icons);
  const definitions = definitionsSeen(diagram, shared);
  return Object.hasOwn(definitions.icons ?? {}, own) ? undefined : missingName('icons', own, definitions);
}

/** Why a name cannot be used for a definition of this kind: each one has a value that is always right. */
const NAME_PROBLEMS: Record<NamedKind, (name: string) => LookProblem[]> = {
  colors: (name) => colorProblems(name, '#000000'),
  styles: (name) => styleProblems(name, { order: 1 }),
  motions: (name) => motionProblems(name, { durationMs: MOTION_MIN_MS, frames: [{ at: 0 }] }),
  packets: (name) => packetProblems(name, {}),
  icons: (name) => iconProblems(name, '<svg/>'),
  values: (name) => valueProblems(name, ''),
  templates: (name) => templateProblems(name, {}),
  transitions: (name) => transitionProblems(name, { durationMs: MOTION_MIN_MS, frames: [{ at: 0 }] }),
  effects: (name) => effectProblems(name, { actions: [] }),
};

/** Whether a name is in use in a level, or in one that sees it: a page that already has it, or its file; also when a package gives it, or its uses would be mixed. */
export const isTaken = (file: JsonObject, { at, owner }: DefinitionLevel, kind: NamedKind, name: string): boolean =>
  (at === '' ? levelsOf(file).map((level) => level.owner) : [owner, file]).some((level) => hasDefinition(level, kind, name) || isPackaged(level, kind, name));

function rename(file: JsonObject, level: DefinitionLevel, kind: NamedKind, name: string, to: string): CommandResult | Refusal {
  const t = commandsTexts().look;
  const summary = t.renamed(name, to);
  if (name === to) return edited(file, file, [], summary);
  const [problem] = NAME_PROBLEMS[kind](to);
  if (problem) return { refused: problem.message };
  if (isTaken(file, level, kind, to)) return { refused: t.taken(to) };
  return edited(file, renameDefinition(file, level.at, kind, name, to), touchedBy(usesOf(file, level.at, kind, name)), summary);
}

function remove(file: JsonObject, level: DefinitionLevel, kind: NamedKind, name: string, force = false): CommandResult | Refusal {
  const t = commandsTexts();
  const uses = usesLeftBy(file, level.at, kind, name);
  if (uses.length > 0 && !force) return { refused: t.look.inUse(name, placesText(file, uses)) };
  const next = removeDefinition(file, level.at, kind, name);
  return edited(file, next, touchedBy(uses), `${t.common.removed(name)}${droppedActions(file, next)}`);
}

interface Definition {
  kind: NamedKind;
  name: string;
  level?: z.output<typeof LevelSchema> | undefined;
}
/** The file with the definition written, or what is wrong with it. */
export type Written = { doc: JsonObject; summary: string } | Refusal;
type DefinitionEdit = { do: 'set'; write: (level: DefinitionLevel) => Written } | { do: 'rename'; to: string } | { do: 'remove'; force?: boolean | undefined };

export function runDefinition(file: JsonObject, { kind, name, level: asked }: Definition, { page }: CommandCtx, edit: DefinitionEdit): CommandResult | Refusal {
  const level = levelFor(file, kind, name, page, asked);
  if (isRefusal(level)) return level;
  if (edit.do === 'set') {
    const made = edit.write(level);
    if (isRefusal(made)) return made;
    const wrong = newProblem(file, made.doc);
    return wrong === undefined ? edited(file, made.doc, touchedBy(usesOf(made.doc, level.at, kind, name)), made.summary) : { refused: wrong };
  }
  if (!hasDefinition(level.owner, kind, name)) return { refused: missingName(kind, name, seenFrom(file, level)) };
  return edit.do === 'rename' ? rename(file, level, kind, name, edit.to) : remove(file, level, kind, name, edit.force);
}

/** Runs an edit of the definitions of a file; a refusal goes with the name of the command. */
export function onDefinitions(command: string, file: JsonObject, run: () => CommandResult | Refusal): CommandResult {
  if (docKind(file) === undefined && !isPagesDoc(file)) return refuse(`${command}: ${commandsTexts().run.noDiagram}`);
  const result = run();
  return isRefusal(result) ? refuse(`${command}: ${result.refused}`) : result;
}

/** What is wrong with a definition, with the place in it. */
export const problemText = ([wrong]: readonly LookProblem[]): string | undefined => {
  if (wrong === undefined) return undefined;
  return wrong.path.length > 1 ? `${joinPath(...wrong.path)}: ${wrong.message}` : wrong.message;
};
