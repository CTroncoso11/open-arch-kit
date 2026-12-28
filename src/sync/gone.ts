import { ALL_DEFINITION_KEYS, definitionsIn, isEmpty, joinDefinitions, type DefinitionKey } from 'oak-format/engine/model/look/definitions.js';
import { addDefinitions, levelsOf } from '../model/look/levels.js';
import { definitionsUsed } from '../model/look/uses.js';
import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';
import { setAt } from 'oak-format/engine/model/path.js';
import { own } from './places.js';
import { keyParts } from './rows.js';

/*
 * One person deletes or renames a table, an animation, a template or a package while another one starts to use it: the file
 * would name something that is not there. So who takes a definition out leaves it noted beside the shared
 * document, and it is read again while something names it.
 */

const MARK = 'gone';
const FILE = '';

/** What was taken out of each level: the file, or a page by its id. */
export type GoneDefinitions = ReadonlyMap<string, JsonObject>;

const levelName = (page: string | undefined): string => page ?? FILE;
const listOf = (owner: JsonObject, kind: DefinitionKey): JsonObject => {
  const found = own(owner, kind);
  return isObject(found) ? found : {};
};

function withGone(gone: Map<string, JsonObject>, level: string, kind: DefinitionKey, name: string, value: Json): void {
  const owner = gone.get(level) ?? {};
  gone.set(level, { ...owner, [kind]: { ...listOf(owner, kind), [name]: value } });
}

/** What was taken out and `owner` does not have again: badly written, it is still what somebody is writing now. */
const stillGone = (lost: JsonObject, owner: JsonObject): JsonObject =>
  Object.fromEntries(ALL_DEFINITION_KEYS.map((kind) => [kind, Object.fromEntries(Object.entries(listOf(lost, kind)).filter(([name]) => !Object.hasOwn(listOf(owner, kind), name)))]));

/** The document with the definitions that were taken out and that something in it names. The same object when there is none. */
export function withDefinitionsBack(doc: JsonObject, gone: GoneDefinitions): JsonObject {
  if (gone.size === 0) return doc;
  const putBack = (file: JsonObject, at: string, level: string, readers: readonly JsonObject[]): JsonObject => {
    const lost = gone.get(level);
    if (!lost) return file;
    return readers.reduce((next, reader) => {
      const owner = levelsOf(next).find((other) => other.at === at)?.owner ?? {};
      const all = joinDefinitions(definitionsIn(next), joinDefinitions(definitionsIn(owner), definitionsIn(reader)));
      const used = definitionsUsed(reader, joinDefinitions(definitionsIn(stillGone(lost, owner)), all), all);
      if (isEmpty(used)) return next;
      const healed = addDefinitions(owner, used);
      return at === FILE ? healed : setAt(next, at, healed);
    }, file);
  };
  const levels = levelsOf(doc);
  const paged = levels.reduce((next, { at, owner, page }) => (page === undefined ? next : putBack(next, at, page, [owner])), doc);
  return putBack(paged, FILE, FILE, levelsOf(paged).map(({ owner }) => owner));
}

/** What `next` takes out of `base`, to note beside the shared document. A name that its own author still uses is a mistake for them to see. */
export function goneEntries(base: JsonObject, next: JsonObject): [string, Json][] {
  const after = new Map(levelsOf(next).map(({ page, owner }) => [levelName(page), owner]));
  const found = levelsOf(base).flatMap(({ page, owner }) => {
    const level = levelName(page);
    const now = after.get(level);
    if (!now) return [];
    return ALL_DEFINITION_KEYS.flatMap((kind) =>
      Object.entries(listOf(owner, kind)).flatMap(([name, value]) => (Object.hasOwn(listOf(now, kind), name) ? [] : [{ level, kind, name, value }])),
    );
  });
  const gone = new Map<string, JsonObject>();
  for (const { level, kind, name, value } of found) withGone(gone, level, kind, name, value);
  const back = new Map(levelsOf(withDefinitionsBack(next, gone)).map(({ page, owner }) => [levelName(page), owner]));
  return found
    .filter(({ level, kind, name }) => !Object.hasOwn(listOf(back.get(level) ?? {}, kind), name))
    .map(({ level, kind, name, value }) => [JSON.stringify([MARK, level, kind, name]), value]);
}

export function parseGone(meta: JsonObject): GoneDefinitions {
  const gone = new Map<string, JsonObject>();
  for (const [key, value] of Object.entries(meta)) {
    const [mark, level, kindName, name] = keyParts(key) ?? [];
    const kind = ALL_DEFINITION_KEYS.find((known) => known === kindName);
    if (mark === MARK && kind && level !== undefined && name !== undefined) withGone(gone, level, kind, name, value);
  }
  return gone;
}
