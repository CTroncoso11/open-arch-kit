import type { Definitions } from 'oak-format/engine/specs/look.js';
import { bodiesUsed, tablesUsed } from 'oak-format/engine/model/data/uses.js';
import { needsOf, type Need } from 'oak-format/engine/model/four/needs.js';
import { definitionRefs, diagramRefs, placeholdersIn, refsIn, withValues, type Ref } from 'oak-format/engine/model/four/refs.js';
import { shelvesOf, type Shelves } from 'oak-format/engine/model/four/shelves.js';
import type { FourPath } from 'oak-format/engine/model/four/types.js';
import { OWN_PREFIX } from 'oak-format/engine/model/icons/own.js';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { joinPath } from 'oak-format/engine/model/path.js';
import { NO_DEFINITIONS, type DefinitionKind } from 'oak-format/engine/model/look/definitions.js';
import { boxesIn, lookElements } from 'oak-format/engine/model/look/elements.js';
import { isPackageRef, takesLook } from 'oak-format/engine/model/look/table.js';

/* Where a diagram and its definitions say the name of a definition. The shared documents of the server use this, so nothing here may load code that draws. */

export const FOUR_KINDS = ['values', 'templates', 'transitions', 'effects'] as const;
export type FourKind = (typeof FOUR_KINDS)[number];
/** The definitions that something of a file says by their name. */
export type NamedKind = DefinitionKind | FourKind;

const KIND_OF: Readonly<Record<Ref['kind'], NamedKind>> = {
  paint: 'colors',
  styles: 'styles',
  motions: 'motions',
  packets: 'packets',
  icons: 'icons',
  templates: 'templates',
  transitions: 'transitions',
  effects: 'effects',
  text: 'values',
};

/** The names that a text says, as the list of its kind writes them. */
function namesIn(text: string, kind: NamedKind): string[] {
  if (kind === 'values') return placeholdersIn(text);
  if (kind === 'styles') return [`.${text}`];
  if (kind !== 'icons') return [text];
  if (text.startsWith(OWN_PREFIX)) return [text.slice(OWN_PREFIX.length)];
  return isPackageRef(text) ? [text] : [];
}

export interface SaidName {
  kind: NamedKind;
  name: string;
}
export const namesOf = ({ kind, value }: Ref): SaidName[] => namesIn(value, KIND_OF[kind]).map((name) => ({ kind: KIND_OF[kind], name }));

/** What a text says once the definition has another name; undefined when it is left with nothing to say. */
export function saidAs(text: string, kind: NamedKind, name: string, to: string | undefined): string | undefined {
  if (!namesIn(text, kind).includes(name)) return text;
  if (kind === 'values') return withValues(text, (found) => (found === name ? (to === undefined ? '' : `{{${to}}}`) : undefined));
  if (to === undefined) return undefined;
  if (kind === 'styles') return to.slice(1);
  return kind === 'icons' ? `${OWN_PREFIX}${to}` : to;
}

/** The object that has a name, and its field; `class` and the lines of a text can have several. */
export function holderOf(path: FourPath): { holder: FourPath; key: string } {
  const field = typeof path.at(-1) === 'number' ? path.slice(0, -1) : path;
  return { holder: field.slice(0, -1), key: String(field.at(-1)) };
}

export const ACTION_ROOTS: readonly (string | number | undefined)[] = ['animate', 'scenarios', 'taps'];

/** Whether the drawing looks at a name of a diagram: in a field that is not for its piece, it does nothing. */
function isRead(diagram: JsonObject): (ref: Ref) => boolean {
  const pieces = new Map(lookElements(diagram).map((item) => [joinPath(...item.path), item]));
  const boxes = new Set(boxesIn(diagram).map(({ path }) => joinPath(...path)));
  return ({ kind, path }) => {
    if (kind === 'text' || kind === 'icons' || kind === 'transitions' || kind === 'effects') return true;
    const { holder, key } = holderOf(path);
    if (kind === 'templates') return boxes.has(joinPath(...holder));
    if (ACTION_ROOTS.includes(path[0])) return true;
    const piece = pieces.get(joinPath(...holder));
    return piece !== undefined && (key === 'class' || takesLook(piece.role, key, piece.element[key]));
  };
}

/** The names that a diagram, or the root of a pages file, says in its definitions, its pieces and its actions. */
export function namesSaid(owner: JsonObject): Ref[] {
  const place = ({ path }: Ref): number => ACTION_ROOTS.indexOf(path[0]);
  return [...definitionRefs(owner), ...diagramRefs(owner).filter(isRead(owner)).sort((a, b) => place(a) - place(b))];
}

/** A name that is said in a place, with its fields, each one once. */
interface SaidIn extends SaidName {
  fields: ReadonlyMap<string, FourPath>;
}
const saidIn = new WeakMap<JsonObject, ReadonlyMap<string, SaidIn>>();
const keyOf = ({ kind, name }: SaidName): string => `${kind} ${name}`;

/** Every name that a diagram, or the root of a pages file, says, from a single walk of it. */
function readNames(owner: JsonObject): ReadonlyMap<string, SaidIn> {
  const found = new Map<string, SaidName & { fields: Map<string, FourPath> }>();
  for (const ref of namesSaid(owner)) {
    const field = JSON.stringify(holderOf(ref.path));
    for (const said of namesOf(ref)) {
      const known = found.get(keyOf(said));
      if (known) known.fields.set(field, ref.path);
      else found.set(keyOf(said), { ...said, fields: new Map([[field, ref.path]]) });
    }
  }
  return found;
}

/** The same, remembered for as long as the object lives: only for one that nobody changes any more. */
export function namesOfOwner(owner: JsonObject): ReadonlyMap<string, SaidIn> {
  const known = saidIn.get(owner);
  if (known) return known;
  const read = readNames(owner);
  saidIn.set(owner, read);
  return read;
}

/** The fields that say a name, in the order of the document. `isDraft`: it is being changed, so nothing of it is remembered. */
export const fieldsThatSay = (owner: JsonObject, said: SaidName, isDraft: boolean): FourPath[] => [...((isDraft ? readNames(owner) : namesOfOwner(owner)).get(keyOf(said))?.fields.values() ?? [])];

interface Found {
  value: unknown;
  /** The package that gives it, whole. */
  pack: string | undefined;
}

function foundIn(shelves: Shelves, { list, name }: Need): Found | undefined {
  const found = list === 'styles' ? shelves.styles.find(name) : shelves[list].find(name);
  return found && { value: 'rule' in found ? found.rule : found.value, pack: found.pack?.key };
}

const pick = <T>(list: Readonly<Record<string, T>> = {}, names: ReadonlySet<unknown> = new Set(), known: object = {}): Record<string, T> =>
  Object.fromEntries(Object.entries(list).filter(([name]) => names.has(name) && !Object.hasOwn(known, name)));

/** The definitions of `from` that a diagram names, with those that they name, without the names in `known`. What only a package gives brings the package. */
export function definitionsUsed(diagram: JsonObject, from: Definitions, known: Definitions = NO_DEFINITIONS): Definitions {
  const [given, seen] = [shelvesOf(from), shelvesOf(known)];
  const names = new Map<string, Set<string>>();
  const open = namesSaid(diagram);
  const take = (list: string, name: string, more: () => readonly Ref[]): void => {
    const taken = names.get(list) ?? new Set();
    if (taken.has(name)) return;
    names.set(list, taken.add(name));
    open.push(...more());
  };
  // The list grows while it is read: what a definition says is looked for too.
  for (const ref of open) {
    for (const need of needsOf(ref, given)) {
      // The colours of the palette are there without a package.
      if ((need.list === 'palette' && !isPackageRef(need.name)) || foundIn(seen, need)) continue;
      const found = foundIn(given, need);
      if (!found) continue;
      const { value, pack } = found;
      if (pack !== undefined) take('packages', pack, () => definitionRefs(from.packages?.[pack] ?? {}));
      else take(need.list, need.list === 'styles' ? `.${need.name}` : need.name, () => (isObject(value) ? refsIn(value) : []));
    }
  }
  const listed = <T>(kind: string, list: Readonly<Record<string, T>> | undefined, other: object | undefined): Record<string, T> => pick(list, names.get(kind), other);
  const packets = listed('packets', from.packets, known.packets);
  const rest = {
    motions: listed('motions', from.motions, known.motions),
    packets,
    icons: listed('icons', from.icons, known.icons),
    datasets: pick(from.datasets, tablesUsed(diagram), known.datasets),
    bodies: pick(from.bodies, bodiesUsed(diagram, Object.values(packets)), known.bodies),
    values: listed('values', from.values, known.values),
    templates: listed('templates', from.templates, known.templates),
    transitions: listed('transitions', from.transitions, known.transitions),
    effects: listed('effects', from.effects, known.effects),
    packages: listed('packages', from.packages, known.packages),
  };
  return { colors: listed('colors', from.colors, known.colors), styles: listed('styles', from.styles, known.styles), ...Object.fromEntries(Object.entries(rest).filter(([, list]) => Object.keys(list).length > 0)) };
}
