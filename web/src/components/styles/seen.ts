import { withPackaged } from '../../../../src/model/look/packaged.ts';
import { inOrder } from 'oak-format/engine/model/look/definitions.js';
import { isPackageRef } from 'oak-format/engine/model/look/table.js';
import type { Definitions, StyleRule } from 'oak-format/engine/specs/look.js';

/* What a diagram can name: the definitions of the file and those of its packages. */

const opened = new WeakMap<Definitions, Definitions>();

/** The definitions with those of the packages, by their name and as `brand.name`. The same object for the same definitions. */
export function withPackages(definitions: Definitions): Definitions {
  if (definitions.packages === undefined) return definitions;
  const known = opened.get(definitions);
  if (known) return known;
  const all = withPackaged(definitions);
  opened.set(definitions, all);
  return all;
}

const plainOf = (name: string): string => name.slice(name.indexOf('.') + 1);

/** The names of a list to choose from: what a package gives is there once, and as `brand.name` only where another one hides it or it is the name in use. */
export const offeredNames = (list: Readonly<Record<string, unknown>> = {}, inUse?: unknown): string[] => Object.keys(list).filter((name) => name === inUse || !isPackageRef(name) || list[name] !== list[plainOf(name)]);

/** The styles with a name that an element can take, without the dot, in their order. */
export function offeredStyles(styles: Definitions['styles']): [name: string, rule: StyleRule][] {
  const named = Object.fromEntries(inOrder(styles).flatMap(([selector, rule]) => (selector.startsWith('.') ? [[selector.slice(1), rule]] : [])));
  const offered = new Set(offeredNames(named));
  return Object.entries(named).filter(([name]) => offered.has(name));
}
