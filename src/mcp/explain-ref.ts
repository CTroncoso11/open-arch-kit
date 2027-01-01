import { ZodError } from 'zod';
import { isJsonObject, type JsonObject, type JsonValue } from '../canvas-ops.js';
import type { Doc } from '../doc-text.js';
import { Out } from 'oak-format/engine/dsl/context.js';
import { writableDefinitions, writeDefinitions } from 'oak-format/engine/dsl/look.js';
import { iconBytes, OWN_PREFIX } from 'oak-format/engine/model/icons/own.js';
import { readBody } from '../model/data/body/index.js';
import type { Body, Dataset } from 'oak-format/engine/model/data/types.js';
import { bodyUses, tableUses } from 'oak-format/engine/model/data/uses.js';
import { hasDefinition, isPackaged, levelsOf, usesOf, type DefinitionUse, type NamedKind } from '../model/look/edit.js';
import { withPackaged } from '../model/look/packaged.js';
import { usesOfPackage } from '../model/look/packages.js';
import { isChangedByHand } from 'oak-format/engine/model/four/pack.js';
import { PACKAGE_CONTENT_KEYS, type PackageCopy } from 'oak-format/engine/model/four/types.js';
import { FORMAT_FOUR } from 'oak-format/engine/model/look/rules.js';
import { joinPath, parsePath } from 'oak-format/engine/model/path.js';
import { readDiagram } from 'oak-format/engine/read-diagram.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { suggest } from 'oak-format/engine/suggest.js';
import { assertDrawable } from './draw-limit.js';
import { explainElement, holdsId, scopeOf, type Scope } from './explain.js';
import { warningsOf, type Data } from './result.js';
import { explainCases, explainPlayed, lineIn, playedBy, playedNotices, type LineAt } from './scene-text.js';

/** What `explain_element` takes besides an element: the whole animation, and what the file defines, by the words of the .oak language. */
const ANIMATION_REF = 'animate';
const KINDS = {
  color: 'colors',
  style: 'styles',
  motion: 'motions',
  packet: 'packets',
  icon: 'icons',
  value: 'values',
  template: 'templates',
  transition: 'transitions',
  effect: 'effects',
  package: 'packages',
} as const satisfies Record<string, NamedKind | 'packages'>;
type Word = keyof typeof KINDS;
const WORDS = Object.keys(KINDS).join('|');
const DEFINITION_REF = new RegExp(`^(${WORDS})\\s+(\\S+)$`);
/** The data of the file; the name of a table can have spaces. */
const DATA_REF = /^(dataset|body)\s+(.+?)\s*$/;
export const EXPLAIN_REF_HELP = `"${ANIMATION_REF}" for the whole animation (what happens and at which millisecond; an action deeper in actionPath starts when the one above it ends; animation_edit changes one with its step and actionPath, plus scenario for a case, or tap and step 0 for a tap; scenario_edit and tap_edit change the case and the tap), or ${Object.keys(KINDS)
  .map((word) => `"${word} <name>"`)
  .join(', ')}, "dataset <name>", "body <name>" for something that the file defines (of two styles, the higher order wins)`;

const isWord = (word: string | undefined): word is Word => word !== undefined && Object.hasOwn(KINDS, word);

/** Where a text writes a field; the first line is what a text answers for a field that it does not have. */
function lineOf(doc: Doc, path: readonly (string | number)[]): number | undefined {
  if (doc.format !== 'oak' && doc.format !== 'json') return undefined;
  const line = doc.fail(new ZodError([{ code: 'custom', path: [...path], message: '' }])).diagnostics[0]?.line;
  return line === 1 ? undefined : line;
}

/** Path of the diagram of a scope in its file. */
const scopeAt = ({ prefix }: Scope): string => prefix.replace(/\.$/, '');

type RefKind = (typeof KINDS)[Word];

const packageData = (copy: PackageCopy): Data => {
  const { version, title, author, license } = copy;
  return {
    version,
    ...(title === undefined ? {} : { title }),
    ...(author === undefined ? {} : { author }),
    ...(license === undefined ? {} : { license }),
    ...(isChangedByHand(copy) ? { changedByHand: true } : {}),
    holds: Object.fromEntries(PACKAGE_CONTENT_KEYS.flatMap((key) => (copy[key] === undefined ? [] : [[key, Object.keys(copy[key])]]))),
  };
};

/** A definition as the .oak text writes it; of an icon, which is long, only its size, and of a package what it holds. */
function definitionData(definitions: Definitions, kind: RefKind, name: string): Data | undefined {
  if (!Object.hasOwn(definitions[kind] ?? {}, name)) return undefined;
  const icon = definitions.icons?.[name];
  if (kind === 'icons') return icon === undefined ? undefined : { bytes: iconBytes(icon), use: `${OWN_PREFIX}${name}` };
  const copy = definitions.packages?.[name];
  if (kind === 'packages') return copy && packageData(copy);
  const rule = definitions.styles[name];
  const value = kind === 'styles' ? rule && { ...rule, order: 1 } : definitions[kind]?.[name];
  const out = new Out(FORMAT_FOUR);
  writeDefinitions(out, writableDefinitions({ [kind]: { [name]: value } }, FORMAT_FOUR));
  return { text: out.toString().trim(), ...(kind === 'styles' && rule ? { order: rule.order } : {}) };
}

const missing = (word: string, name: string, known: readonly string[]): Error =>
  new Error(`There is no ${word} "${name}".${suggest(name, known)} ${known.length > 0 ? `The file has: ${known.join(', ')}.` : 'The file defines none.'}`);

/** Where a definition is: in the page, in what all the pages share, or in a package of one of them. */
function homeOf(root: JsonObject, scope: Scope, kind: RefKind, name: string): { at: string; place: string[] } {
  const own = scopeAt(scope);
  if (hasDefinition(scope.spec, kind, name)) return { at: own, place: [kind, name] };
  if (hasDefinition(root, kind, name)) return { at: '', place: [kind, name] };
  return { at: isPackaged(scope.spec, kind, name) ? own : '', place: ['packages'] };
}

const idOf = ({ id }: JsonObject): { id?: string } => (typeof id === 'string' ? { id } : {});

/** A definition: what it says, where it is and what uses it. `at` of its level is '' for what all the pages share. */
function explainDefinition(root: JsonObject, scope: Scope, word: Word, given: string, lineAt: LineAt): Data {
  const kind = KINDS[word];
  const definitions = withPackaged(scope.definitions);
  const known = Object.keys(definitions[kind] ?? {});
  const name = word === 'style' && !known.includes(given) && known.includes(`.${given}`) ? `.${given}` : given;
  const told = definitionData(definitions, kind, name);
  if (told === undefined) throw missing(word, name, known);
  const own = scopeAt(scope);
  const home = homeOf(root, scope, kind, name);
  const levels = levelsOf(root);
  const found: DefinitionUse[] = kind === 'packages' ? usesOfPackage(root, name) : usesOf(root, home.at, kind, name);
  const usedBy = found.map(({ holder, path, key, page }) => {
    const place = [...parsePath(levels.find((level) => level.page === page)?.at ?? ''), ...path, key];
    return { ...idOf(holder), path: joinPath(...place), ...lineIn(lineAt(place)) };
  });
  const place = [...parsePath(home.at), ...home.place];
  return {
    kind: word,
    name,
    ...told,
    path: joinPath(...place),
    ...lineIn(lineAt(place)),
    ...(own === '' ? {} : { sharedBy: home.at === '' ? 'allPages' : 'thisPage' }),
    usedBy,
  };
}

const ROWS_SHOWN = 10;
const TEXT_SHOWN = 2000;

const titleIn = ({ title }: { title?: string }): { title?: string } => (title === undefined ? {} : { title });

/** The first column is the key; `more` is how many rows are not here. */
function datasetData({ columns, rows, ...set }: Dataset): Data {
  return {
    ...titleIn(set),
    rowCount: rows.length,
    ...(columns[0] ? { key: columns[0].name } : {}),
    columns: columns.map(({ name, type }) => ({ name, type })),
    rows: rows.slice(0, ROWS_SHOWN),
    ...(rows.length > ROWS_SHOWN ? { more: rows.length - ROWS_SHOWN } : {}),
  };
}

/** `more` is how many characters of the text are not here. */
function bodyData(body: Body): Data {
  const { format, type, text } = body;
  const read = readBody(body);
  return {
    ...titleIn(body),
    format,
    ...(type === undefined ? {} : { type }),
    ...('problem' in read ? { problem: { code: read.problem, ...lineIn(read.line) } } : {}),
    text: text.slice(0, TEXT_SHOWN),
    ...(text.length > TEXT_SHOWN ? { more: text.length - TEXT_SHOWN } : {}),
  };
}

/** A table or a body of the file: what it has and which page uses it where. */
function explainData(scope: Scope, word: 'dataset' | 'body', name: string, lineAt: LineAt): Data {
  const key = word === 'dataset' ? 'datasets' : 'bodies';
  const list = scope.definitions[key] ?? {};
  if (!Object.hasOwn(list, name)) throw missing(word, name, Object.keys(list));
  const [set, body] = [word === 'dataset' ? scope.definitions.datasets?.[name] : undefined, word === 'body' ? scope.definitions.bodies?.[name] : undefined];
  const at = scopeAt(scope);
  const own = scope.spec[key];
  const place = [...(isJsonObject(own) && Object.hasOwn(own, name) ? parsePath(at) : []), key, name];
  const uses = (word === 'dataset' ? tableUses(scope.spec) : bodyUses(scope.spec)).filter(({ owner, key: field }) => owner[field] === name);
  const packets = word === 'body' ? Object.entries(scope.definitions.packets ?? {}).flatMap(([packet, value]) => (value.body === name ? [{ packet }] : [])) : [];
  return {
    kind: word,
    name,
    ...(set ? datasetData(set) : {}),
    ...(body ? bodyData(body) : {}),
    path: joinPath(...place),
    ...lineIn(lineAt(place)),
    usedBy: [...uses.map(({ owner, path }) => (path.length === 0 ? { action: owner.do } : { ...idOf(owner), path: joinPath(at, ...path) })), ...packets],
    editWith: [word === 'dataset' ? 'dataset_edit' : 'body_edit'],
  };
}

/** How to make the first animation of a diagram. */
const FIRST_ANIMATION = ['animation_edit {action: "add_step", label}', 'animation_edit {action: "add_action", step: 0, do}', 'animation_edit {action: "set", preset}'];

async function explainAnimation(doc: Doc, scope: Scope, lineAt: LineAt): Promise<Data> {
  assertDrawable(scope.spec);
  const at = parsePath(scopeAt(scope));
  const { spec } = at.length === 0 ? doc.check(readDiagram) : readDiagram(scope.spec, scope.definitions);
  const { svg } = await renderDiagram(spec);
  const played = playedBy(spec, svg);
  if (!played) return { kind: 'animation', steps: [], scenarios: [], taps: [], editWith: FIRST_ANIMATION };
  const line: LineAt = (path) => lineAt([...at, ...path]);
  return { kind: 'animation', ...explainPlayed(spec, played, line), ...explainCases(spec, svg, line), ...warningsOf(playedNotices(played)) };
}

/** Explains an element, something that the file defines or the whole animation. An element with that same id goes first. */
export async function explainRef({ doc, data }: { doc: Doc; data: JsonValue }, page: string | undefined, ref: string): Promise<Data> {
  const scope = scopeOf(data, page);
  const lineAt: LineAt = (path) => lineOf(doc, path);
  if (!holdsId(scope, ref) && isJsonObject(data)) {
    if (ref === ANIMATION_REF) return explainAnimation(doc, scope, lineAt);
    const [, word, name] = DEFINITION_REF.exec(ref) ?? [];
    const [, table, dataName] = DATA_REF.exec(ref) ?? [];
    if ((table === 'dataset' || table === 'body') && dataName !== undefined) return explainData(scope, table, dataName, lineAt);
    if (isWord(word) && name !== undefined) return explainDefinition(data, scope, word, name, lineAt);
  }
  return explainElement(scope, ref, lineAt);
}
