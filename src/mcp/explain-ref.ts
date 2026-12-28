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
import { noticeNote } from './result.js';
import { explainCases, explainPlayed, lineNote, playedBy, playedNotices, type LineAt } from './scene-text.js';

/** What `explain_element` takes besides an element: the whole animation, and what the file defines, by the words of the .oak language. */
export const ANIMATION_REF = 'animate';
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
export const EXPLAIN_REF_HELP = `"${ANIMATION_REF}" para toda la animación (qué pasa y en qué milisegundo), o ${Object.keys(KINDS)
  .map((word) => `"${word} <nombre>"`)
  .join(', ')}, "dataset <nombre>", "body <nombre>" para algo que el archivo define`;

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

function packageText(name: string, copy: PackageCopy): string {
  const { version, title, author, license } = copy;
  const holds = PACKAGE_CONTENT_KEYS.flatMap((key) => (copy[key] === undefined ? [] : [`${key}: ${Object.keys(copy[key]).join(', ')}`]));
  const about = [title === undefined ? '' : `"${title}"`, author ?? '', license ?? '', isChangedByHand(copy) ? 'cambiado a mano' : ''].filter(Boolean);
  return [[`package ${name} ${version}`, ...about].join(' · '), ...holds].join('\n');
}

/** A definition as the .oak text writes it; of an icon, which is long, only its size, and of a package what it holds. */
function definitionText(definitions: Definitions, kind: RefKind, name: string): string | undefined {
  if (!Object.hasOwn(definitions[kind] ?? {}, name)) return undefined;
  const icon = definitions.icons?.[name];
  if (kind === 'icons') return icon === undefined ? undefined : `icon ${name} · ${iconBytes(icon)} bytes · se usa como ${OWN_PREFIX}${name}`;
  const copy = definitions.packages?.[name];
  if (kind === 'packages') return copy && packageText(name, copy);
  const rule = definitions.styles[name];
  const value = kind === 'styles' ? rule && { ...rule, order: 1 } : definitions[kind]?.[name];
  const out = new Out(FORMAT_FOUR);
  writeDefinitions(out, writableDefinitions({ [kind]: { [name]: value } }, FORMAT_FOUR));
  return `${out.toString().trim()}${kind === 'styles' && rule ? `\nOrden: ${rule.order} (gana el mayor)` : ''}`;
}

/** Where a definition is: in the page, in what all the pages share, or in a package of one of them. */
function homeOf(root: JsonObject, scope: Scope, kind: RefKind, name: string): { at: string; place: string[] } {
  const own = scopeAt(scope);
  if (hasDefinition(scope.spec, kind, name)) return { at: own, place: [kind, name] };
  if (hasDefinition(root, kind, name)) return { at: '', place: [kind, name] };
  return { at: isPackaged(scope.spec, kind, name) ? own : '', place: ['packages'] };
}

/** A definition: what it says, where it is and what uses it. `at` of its level is '' for what all the pages share. */
function explainDefinition(root: JsonObject, scope: Scope, word: Word, given: string, lineAt: LineAt): string {
  const kind = KINDS[word];
  const definitions = withPackaged(scope.definitions);
  const known = Object.keys(definitions[kind] ?? {});
  const name = word === 'style' && !known.includes(given) && known.includes(`.${given}`) ? `.${given}` : given;
  const text = definitionText(definitions, kind, name);
  if (text === undefined) throw new Error(`No existe ${word} "${name}".${suggest(name, known)} ${known.length > 0 ? `El archivo tiene: ${known.join(', ')}.` : 'El archivo no define ninguno.'}`);
  const own = scopeAt(scope);
  const home = homeOf(root, scope, kind, name);
  const levels = levelsOf(root);
  const found: DefinitionUse[] = kind === 'packages' ? usesOfPackage(root, name) : usesOf(root, home.at, kind, name);
  const uses = found.map(({ holder, path, key, page }) => {
    const place = [...parsePath(levels.find((level) => level.page === page)?.at ?? ''), ...path, key];
    return `- ${typeof holder.id === 'string' ? `${holder.id} · ` : ''}${joinPath(...place)}${lineNote(lineAt(place))}`;
  });
  const level = own === '' ? '' : home.at === '' ? ' · común a todas las páginas' : ' · de esta página';
  const place = [...parsePath(home.at), ...home.place];
  return [
    text,
    `Definido en: ${joinPath(...place)}${lineNote(lineAt(place))}${level}`,
    ...(uses.length > 0 ? [`Lo usan (${uses.length}):`, ...uses] : ['Nadie lo usa.']),
  ].join('\n');
}

const ROWS_SHOWN = 10;
const TEXT_SHOWN = 2000;

function datasetText(name: string, { title, columns, rows }: Dataset): string[] {
  const line = (row: readonly unknown[]): string => `- ${row.map((cell) => (cell === null ? 'none' : String(cell))).join(' | ')}`;
  return [
    `dataset ${name}${title === undefined ? '' : ` "${title}"`} · ${rows.length} filas · la clave es ${columns[0]?.name ?? '?'}`,
    `Columnas: ${columns.map((column) => `${column.name} (${column.type})`).join(', ')}`,
    ...rows.slice(0, ROWS_SHOWN).map(line),
    ...(rows.length > ROWS_SHOWN ? [`… y ${rows.length - ROWS_SHOWN} filas más`] : []),
  ];
}

function bodyText(name: string, body: Body): string[] {
  const { format, type, title, text } = body;
  const read = readBody(body);
  return [
    `body ${name}${title === undefined ? '' : ` "${title}"`} · ${format}${type === undefined ? '' : ` (${type})`}${'problem' in read ? ` · no se lee como ${format}${read.line === undefined ? '' : `, línea ${read.line}`}` : ''}`,
    text.length > TEXT_SHOWN ? `${text.slice(0, TEXT_SHOWN)}… (${text.length} letras)` : text,
  ];
}

/** A table or a body of the file: what it has and which page uses it where. */
function explainData(root: JsonObject, scope: Scope, word: 'dataset' | 'body', name: string, lineAt: LineAt): string {
  const key = word === 'dataset' ? 'datasets' : 'bodies';
  const list = scope.definitions[key] ?? {};
  const known = Object.keys(list);
  if (!Object.hasOwn(list, name)) throw new Error(`No existe ${word} "${name}".${suggest(name, known)} ${known.length > 0 ? `El archivo tiene: ${known.join(', ')}.` : 'El archivo no define ninguno.'}`);
  const [set, body] = [word === 'dataset' ? scope.definitions.datasets?.[name] : undefined, word === 'body' ? scope.definitions.bodies?.[name] : undefined];
  const at = scopeAt(scope);
  const own = scope.spec[key];
  const place = [...(isJsonObject(own) && Object.hasOwn(own, name) ? parsePath(at) : []), key, name];
  const uses = (word === 'dataset' ? tableUses(scope.spec) : bodyUses(scope.spec)).filter(({ owner, key: field }) => owner[field] === name);
  const packets = word === 'body' ? Object.entries(scope.definitions.packets ?? {}).flatMap(([packet, value]) => (value.body === name ? [`- packet ${packet}`] : [])) : [];
  const lines = uses.map(({ owner, path }) => (path.length === 0 ? `- una acción ${String(owner.do)}` : `- ${typeof owner.id === 'string' ? `${owner.id} · ` : ''}${joinPath(at, ...path)}`));
  return [
    ...(set ? datasetText(name, set) : []),
    ...(body ? bodyText(name, body) : []),
    `Definido en: ${joinPath(...place)}${lineNote(lineAt(place))}`,
    ...(lines.length + packets.length > 0 ? [`Lo usan (${lines.length + packets.length}):`, ...lines, ...packets] : ['Nadie lo usa aquí.']),
    word === 'dataset' ? 'Se cambia con el comando dataset_edit.' : 'Se cambia con el comando body_edit.',
  ].join('\n');
}

async function explainAnimation(doc: Doc, scope: Scope, lineAt: LineAt): Promise<string> {
  assertDrawable(scope.spec);
  const at = parsePath(scopeAt(scope));
  const { spec } = at.length === 0 ? doc.check(readDiagram) : readDiagram(scope.spec, scope.definitions);
  const { svg } = await renderDiagram(spec);
  const played = playedBy(spec, svg);
  if (!played) return 'El diagrama no tiene animación, escenarios ni toques. Para crear una animación, el comando animation_edit {action: "add_step", label} y {action: "add_action", step: 0, do}, o {action: "set", preset}.';
  const line: LineAt = (path) => lineAt([...at, ...path]);
  return `${[explainPlayed(spec, played, line), ...explainCases(spec, svg, line)].join('\n')}${noticeNote(playedNotices(played))}`;
}

/** Explains an element, something that the file defines or the whole animation. An element with that same id goes first. */
export async function explainRef({ doc, data }: { doc: Doc; data: JsonValue }, page: string | undefined, ref: string): Promise<string> {
  const scope = scopeOf(data, page);
  const lineAt: LineAt = (path) => lineOf(doc, path);
  if (!holdsId(scope, ref) && isJsonObject(data)) {
    if (ref === ANIMATION_REF) return explainAnimation(doc, scope, lineAt);
    const [, word, name] = DEFINITION_REF.exec(ref) ?? [];
    const [, table, dataName] = DATA_REF.exec(ref) ?? [];
    if ((table === 'dataset' || table === 'body') && dataName !== undefined) return explainData(data, scope, table, dataName, lineAt);
    if (isWord(word) && name !== undefined) return explainDefinition(data, scope, word, name, lineAt);
  }
  return explainElement(scope, ref, lineAt);
}
