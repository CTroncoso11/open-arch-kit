import { stepsOf, withSteps } from '../animation.js';
import { detachOrphans, onlyCommentsChanged } from 'oak-format/engine/model/comments.js';
import { valueAt } from 'oak-format/engine/model/four/places.js';
import { definitionRefs, type Ref } from 'oak-format/engine/model/four/refs.js';
import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import { applyPatch, objectAt, produce, put, setAt } from 'oak-format/engine/model/path.js';
import { actionsOf, dropActions, dropFromSteps } from 'oak-format/engine/model/scene/edit.js';
import { removeShapes } from 'oak-format/engine/model/shapes.js';
import type { DefinitionKey } from 'oak-format/engine/model/look/definitions.js';
import { inlinePages, lookElements } from 'oak-format/engine/model/look/elements.js';
import { raiseFormat, withFormat } from 'oak-format/engine/model/look/format.js';
import { definitionsMap, editDefinitions, editLevel, levelsOf, numberStyles, selectorsOf, type DefinitionLevel, type Holder } from './levels.js';
import { DEFINITION_LIMITS, type DefinitionLimit } from 'oak-format/engine/model/look/limits.js';
import { lookTexts } from 'oak-format/engine/i18n/look.js';
import { LOOK_LIMIT } from 'oak-format/engine/model/look/rules.js';
import { ACTION_ROOTS, FOUR_KINDS, fieldsThatSay, holderOf, namesOf, saidAs, type FourKind, type NamedKind } from './uses.js';

export type { DefinitionKind } from 'oak-format/engine/model/look/definitions.js';
export { addDefinitions, levelsOf, type DefinitionLevel } from './levels.js';
export { definitionsUsed, type NamedKind } from './uses.js';

/* Every edit of what a file defines: its colours, styles, animations, packets, icons, values, templates, transitions and effects. */

/** A field that names a definition: in an element, in an action, or in another definition. */
export interface DefinitionUse extends Holder {
  key: string;
  page: string | undefined;
}

export const listIn = (owner: JsonObject, kind: DefinitionKey): JsonObject => {
  const found = owner[kind];
  return isObject(found) ? found : {};
};

export const hasDefinition = (owner: JsonObject, kind: DefinitionKey, name: string): boolean => Object.hasOwn(listIn(owner, kind), name);

const TOO_MANY = (): Record<FourKind, (max: number) => string> => {
  const { tooManyValues, tooManyTemplates, tooManyTransitions, tooManyEffects } = lookTexts();
  return { values: tooManyValues, templates: tooManyTemplates, transitions: tooManyTransitions, effects: tooManyEffects };
};
const LIMITS: readonly DefinitionLimit[] = [...DEFINITION_LIMITS, ...FOUR_KINDS.map((kind) => ({ kind, max: LOOK_LIMIT, message: () => TOO_MANY()[kind](LOOK_LIMIT), sizeOf: () => 1 }))];

/** The limit that an edit passes, or undefined. A file that was over it can still get smaller. */
export function passedLimit(before: JsonObject, after: JsonObject): string | undefined {
  const size = (file: JsonObject, { kind, sizeOf }: DefinitionLimit): number =>
    levelsOf(file).reduce((sum, { owner }) => Object.values(listIn(owner, kind)).reduce((n: number, value) => n + sizeOf(value), sum), 0);
  return LIMITS.find((limit) => {
    const now = size(after, limit);
    return now > limit.max && now > size(before, limit);
  })?.message();
}

const isNamed = (ref: Ref, kind: NamedKind, name: string): boolean => namesOf(ref).some((said) => said.kind === kind && said.name === name);

/** The fields of a level that name a definition, each one once. */
function usesIn({ owner, page }: DefinitionLevel, kind: NamedKind, name: string, isDraft: boolean): DefinitionUse[] {
  return fieldsThatSay(owner, { kind, name }, isDraft).flatMap((field) => {
    const { holder: path, key } = holderOf(field);
    const holder = valueAt(owner, path);
    return isObject(holder) ? [{ holder, key, page, path }] : [];
  });
}

/** The levels that see the definition of another one: itself, and for one of the file also the pages that do not have their own with that name. */
const levelsThatSee = (file: JsonObject, at: string, kind: NamedKind, name: string): DefinitionLevel[] =>
  levelsOf(file).filter((level) => level.at === at || (at === '' && !hasDefinition(level.owner, kind, name)));

const usesSeen = (file: JsonObject, at: string, kind: NamedKind, name: string, isDraft: boolean): DefinitionUse[] => levelsThatSee(file, at, kind, name).flatMap((level) => usesIn(level, kind, name, isDraft));

/** What uses a definition of a level. */
export const usesOf = (file: JsonObject, at: string, kind: NamedKind, name: string): DefinitionUse[] => usesSeen(file, at, kind, name, false);

/** Whether a copy of a package has a definition, by its own name or by the one with the package: `critical` of `acme/brand` is also `brand.critical`. */
export function gives(pack: string, copy: Json | undefined, kind: DefinitionKey, name: string): boolean {
  if (!isObject(copy)) return false;
  const dot = kind === 'styles' ? '.' : '';
  const start = `${dot}${pack.slice(pack.indexOf('/') + 1)}.`;
  return hasDefinition(copy, kind, name) || (name.startsWith(start) && hasDefinition(copy, kind, `${dot}${name.slice(start.length)}`));
}

/** Whether a package of this level gives a definition with this name. */
export const isPackaged = (owner: JsonObject, kind: DefinitionKey, name: string): boolean => Object.entries(listIn(owner, 'packages')).some(([pack, copy]) => gives(pack, copy, kind, name));

const usesLeft = (file: JsonObject, at: string, kind: NamedKind, name: string, isDraft: boolean): DefinitionUse[] =>
  isPackaged(file, kind, name) || (at !== '' && hasDefinition(file, kind, name)) ? [] : levelsThatSee(file, at, kind, name).flatMap((level) => (isPackaged(level.owner, kind, name) ? [] : usesIn(level, kind, name, isDraft)));

/** The uses that would be left without a definition: none when a page drops a name that its file has too, or that a package gives. */
export const usesLeftBy = (file: JsonObject, at: string, kind: NamedKind, name: string): DefinitionUse[] => usesLeft(file, at, kind, name, false);

/** Changes the properties of a style (null takes one out), or makes it after the others of its level. */
export const setStyle = (file: JsonObject, at: string, selector: string, look: Readonly<Record<string, Json>>): JsonObject =>
  editDefinitions(file, at, (owner) => {
    const before = selectorsOf(owner);
    const styles = definitionsMap(owner, 'styles');
    const found = Object.hasOwn(styles, selector) ? styles[selector] : undefined;
    const rule: JsonObject = isObject(found) ? found : { order: 0 };
    applyPatch(rule, Object.fromEntries(Object.entries(look).map(([key, value]) => [key, value ?? undefined])));
    styles[selector] = rule;
    numberStyles(owner, [...new Set([...before, selector])]);
  });

/** Writes a whole definition; the styles have their own order, so they go through `setStyle`. */
export const setDefinition = (file: JsonObject, at: string, kind: Exclude<NamedKind, 'styles'>, name: string, value: Json): JsonObject =>
  editDefinitions(file, at, (owner) => {
    put(definitionsMap(owner, kind), name, value);
  });

/** Puts a style in the place `to` (from 0) of its level. */
export const moveStyle = (file: JsonObject, at: string, selector: string, to: number): JsonObject =>
  editDefinitions(file, at, (owner) => {
    const others = selectorsOf(owner).filter((other) => other !== selector);
    others.splice(to, 0, selector);
    numberStyles(owner, others);
  });

/** One class is a name; several, a list. */
export function classValue<T extends Json>(names: readonly T[]): T | T[] | undefined {
  const [first, ...rest] = [...new Set(names)];
  return first === undefined || rest.length === 0 ? first : [first, ...rest];
}

/** Changes the name in a use of it, or takes it out when `to` is missing. */
function replaceUse({ holder, key }: DefinitionUse, kind: NamedKind, name: string, to?: string): void {
  const value = holder[key];
  const said = (text: Json | undefined): Json | undefined => (typeof text === 'string' ? saidAs(text, kind, name, to) : text);
  const next = Array.isArray(value) ? value.flatMap((item) => said(item) ?? []) : said(value);
  applyPatch(holder, { [key]: key === 'class' && Array.isArray(next) ? classValue(next) : next });
}

/** The definitions `name` of pages that also reach another definition of the file, one that names it and that the page does not replace. */
const overShared = (file: JsonObject, kind: NamedKind, name: string): { at: string; value: Json }[] => {
  const naming = definitionRefs(file).filter((ref) => isNamed(ref, kind, name));
  return levelsOf(file).flatMap(({ at, owner }) => {
    const value = at !== '' && hasDefinition(owner, kind, name) ? listIn(owner, kind)[name] : undefined;
    return value !== undefined && naming.some(({ path }) => valueAt(owner, path.slice(0, 2)) === undefined) ? [{ at, value }] : [];
  });
};

/**
 * Gives another name to a definition, in its place and in everything that uses it. A page whose definition replaces the
 * one of the file inside a shared one (a colour in a style) keeps it with both names, or that one would change in the page.
 */
export const renameDefinition = (file: JsonObject, at: string, kind: NamedKind, name: string, to: string): JsonObject =>
  editLevel(file, at, (owner, draft) => {
    const over = overShared(file, kind, name).filter((page) => at === '' || page.at === at);
    const order = selectorsOf(owner).map((selector) => (selector === name ? to : selector));
    for (const use of usesSeen(draft, at, kind, name, true)) replaceUse(use, kind, name, to);
    owner[kind] = Object.fromEntries(Object.entries(definitionsMap(owner, kind)).map(([key, value]) => [key === name ? to : key, value]));
    for (const page of over) {
      const diagram = objectAt(draft, page.at);
      if (diagram) put(definitionsMap(diagram, kind), at === '' ? to : name, page.value);
    }
    if (kind === 'styles') numberStyles(owner, order);
  });

/** What an action cannot go without: with none of it, it does nothing. */
const NEEDED: readonly string[] = ['motion', 'packet', 'follow', 'effect'];

function dropActionsOf(diagram: JsonObject, isEmptied: (action: JsonObject) => boolean): void {
  const drop = (steps: readonly JsonObject[]): JsonObject[] => dropFromSteps(steps, isEmptied);
  for (const effect of objects(Object.values(listIn(diagram, 'effects')))) effect.actions = dropActions(actionsOf(effect), isEmptied);
  const steps = stepsOf(diagram);
  const left = drop(steps);
  for (const scenario of objects(diagram.scenarios)) scenario.steps = drop(objects(scenario.steps));
  if (diagram.taps !== undefined) {
    const taps = objects(diagram.taps).flatMap((tap) => drop([tap]));
    applyPatch(diagram, { taps: taps.length > 0 ? taps : undefined });
  }
  if (JSON.stringify(left) === JSON.stringify(steps)) return;
  const { animate } = withSteps(diagram, left);
  applyPatch(diagram, { animate });
}

/** Takes out the actions that are left without what they need by the uses that were taken out. */
function dropEmptied(file: JsonObject, uses: readonly DefinitionUse[]): void {
  const emptied = new Set(uses.filter(({ path, key }) => [...ACTION_ROOTS, 'effects'].includes(path[0]) && (NEEDED.includes(key) || path.at(-1) === 'look')).map(({ holder }) => holder));
  if (emptied.size === 0) return;
  const isEmptied = (action: JsonObject): boolean => emptied.has(action) || (isObject(action.look) && emptied.has(action.look) && Object.keys(action.look).length === 0);
  for (const { owner } of levelsOf(file)) dropActionsOf(owner, isEmptied);
}

/** The free shapes that are only an icon, by the path of their diagram. */
function iconShapes(file: JsonObject, at: string, name: string): { diagram: string; ids: string[] }[] {
  const uses = new Set(usesLeftBy(file, at, 'icons', name).map(({ holder }) => holder));
  return levelsOf(file).flatMap(({ at: diagram, owner }) => {
    const ids = lookElements(owner).flatMap(({ role, element }) => (role === 'shape' && element.kind === 'icon' && uses.has(element) && typeof element.id === 'string' ? [element.id] : []));
    return ids.length > 0 ? [{ diagram, ids }] : [];
  });
}

function withoutShapes(file: JsonObject, { diagram, ids }: { diagram: string; ids: string[] }): JsonObject {
  const owner = objectAt(file, diagram);
  if (!owner) return file;
  const next = detachOrphans(removeShapes(owner, ids), owner);
  return diagram === '' ? next : setAt(file, diagram, next);
}

/** The file without the uses that nothing defines once `name` is out. An action that needs it goes too, and what waited for it goes up one level; so does a free shape that is only that icon. */
export function withoutUses(file: JsonObject, at: string, kind: NamedKind, name: string): JsonObject {
  if (usesLeftBy(file, at, kind, name).length === 0) return file;
  const clean = kind === 'icons' ? iconShapes(file, at, name).reduce(withoutShapes, file) : file;
  return produce(clean, (draft) => {
    const uses = usesLeft(draft, at, kind, name, true);
    for (const use of uses) replaceUse(use, kind, name);
    dropEmptied(draft, uses);
  });
}

/** Takes only the definition out, and its list when it was the last one. */
export const withoutEntry = (file: JsonObject, at: string, kind: DefinitionKey, name: string): JsonObject =>
  editDefinitions(file, at, (owner) => {
    const left = definitionsMap(owner, kind);
    delete left[name];
    if (Object.keys(left).length === 0) delete owner[kind];
    else if (kind === 'styles') numberStyles(owner);
  });

/** Takes a definition out, with the uses that would be left without it. */
export const removeDefinition = (file: JsonObject, at: string, kind: NamedKind, name: string): JsonObject => withoutEntry(withoutUses(file, at, kind, name), at, kind, name);

const formatNumber = ({ format }: JsonObject): number => (typeof format === 'number' ? format : 0);

/** A file after an edit, with the format it needs on its root: never a smaller one than before, and none in its pages. */
export function settleFormat(before: JsonObject, after: JsonObject): JsonObject {
  const inPages = inlinePages(after).flatMap(({ diagram }) => (diagram.format === undefined ? [] : [diagram]));
  const clean =
    inPages.length === 0
      ? after
      : produce(after, (draft) => {
          for (const { diagram } of inlinePages(draft)) delete diagram.format;
        });
  const highest = Math.max(...[before, after, ...inPages].map(formatNumber));
  const settled = raiseFormat(highest === 0 || highest === clean.format ? clean : withFormat(clean, highest));
  return settled === after || onlyCommentsChanged(before, after) ? after : settled;
}
