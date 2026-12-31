import type { Definitions, StyleRule } from 'oak-format/engine/specs/look.js';
import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';
import { pagesOf } from 'oak-format/engine/model/pages.js';
import { joinPath, objectAt, produce } from 'oak-format/engine/model/path.js';
import { stepsWithActions } from 'oak-format/engine/model/scene/groups.js';
import { actionKeys, walkJsonActions } from 'oak-format/engine/model/scene/walk.js';
import { ALL_DEFINITION_KEYS, definitionsIn, inOrder, type DefinitionKey } from 'oak-format/engine/model/look/definitions.js';
import { inlinePages } from 'oak-format/engine/model/look/elements.js';

/* The definitions of each level of a file. The shared documents of the server use this, so nothing here may load code that draws. */

/** A place of a file that holds definitions: its root (`at` is ''), or the diagram of one of its pages. */
export interface DefinitionLevel {
  at: string;
  owner: JsonObject;
  page: string | undefined;
}

/** An object of a diagram and its path in it. */
export interface Holder {
  holder: JsonObject;
  path: (string | number)[];
}

export function levelsOf(file: JsonObject): DefinitionLevel[] {
  const pages = pagesOf(file);
  return [
    { at: '', owner: file, page: undefined },
    ...inlinePages(file).map(({ diagram, path }) => ({ at: joinPath(...path), owner: diagram, page: pages.find(({ index }) => index === path[1])?.id })),
  ];
}

/** The actions of the steps, of the scenarios and of the taps, and what each `set` changes. */
export function actionsIn(diagram: JsonObject): Holder[] {
  return stepsWithActions(diagram).flatMap(({ step, path: place }) =>
    walkJsonActions(step).flatMap(({ action, path }) => {
      const at = [...place, ...actionKeys(path)];
      return [{ holder: action, path: at }, ...(isObject(action.look) ? [{ holder: action.look, path: [...at, 'look'] }] : [])];
    }),
  );
}

export const editLevel = (file: JsonObject, at: string, fn: (owner: JsonObject, draft: JsonObject) => void): JsonObject =>
  produce(file, (draft) => {
    const owner = objectAt(draft, at);
    if (owner) fn(owner, draft);
  });

/**
 * The same for an edit of the definitions alone. Only they are copied: the rest of the file, with its other pages, is the
 * same objects as before, so what is remembered of them is still good.
 */
export function editDefinitions(file: JsonObject, at: string, fn: (owner: JsonObject) => void): JsonObject {
  const copyOf = (owner: JsonObject): JsonObject => {
    const lists = ALL_DEFINITION_KEYS.flatMap((key): [string, Json][] => (isObject(owner[key]) ? [[key, structuredClone(owner[key])]] : []));
    const copy = { ...owner, ...Object.fromEntries(lists) };
    fn(copy);
    return copy;
  };
  if (at === '') return copyOf(file);
  const page = inlinePages(file).find(({ path }) => joinPath(...path) === at);
  if (!page || !Array.isArray(file.pages)) return file;
  const [, index] = page.path;
  return { ...file, pages: file.pages.map((entry, i) => (i === index && isObject(entry) ? { ...entry, diagram: copyOf(page.diagram) } : entry)) };
}

export function definitionsMap(owner: JsonObject, kind: DefinitionKey): JsonObject {
  const found = owner[kind];
  if (isObject(found)) return found;
  const made: JsonObject = {};
  owner[kind] = made;
  return made;
}

export const selectorsOf = (owner: JsonObject): string[] => inOrder(definitionsIn(owner).styles).map(([selector]) => selector);

export function numberStyles(owner: JsonObject, selectors: readonly string[] = selectorsOf(owner)): void {
  const styles = definitionsMap(owner, 'styles');
  selectors.forEach((selector, i) => {
    const rule = styles[selector];
    if (isObject(rule)) rule.order = i + 1;
  });
}

const highestOrder = (owner: JsonObject): number => Math.max(0, ...Object.values(definitionsIn(owner).styles).map(({ order }) => order));

/** Adds definitions a diagram does not have: its styles stay as they are and the new ones go after them, in their order. */
export function addDefinitions(diagram: JsonObject, { styles, ...lists }: Definitions): JsonObject {
  const hasRoom = Number.isSafeInteger(highestOrder(diagram) + Object.keys(styles).length);
  const base = hasRoom ? diagram : editLevel(diagram, '', (owner) => numberStyles(owner));
  const last = highestOrder(base);
  const added = inOrder(styles).map(([selector, rule], i): [string, StyleRule] => [selector, { ...rule, order: last + i + 1 }]);
  const all: Definitions = { ...lists, styles: Object.fromEntries(added) };
  const joined = ALL_DEFINITION_KEYS.flatMap((key) => {
    const list = all[key] ?? {};
    // The `transitions` of a state diagram are its connections.
    return Object.keys(list).length > 0 && !Array.isArray(base[key]) ? [[key, { ...(isObject(base[key]) ? base[key] : {}), ...list }]] : [];
  });
  return { ...base, ...Object.fromEntries(joined) };
}
