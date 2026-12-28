import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { usesLeftBy, type DefinitionUse } from '../../../../src/model/look/edit.ts';
import { actionsIn, levelsOf } from '../../../../src/model/look/levels.ts';
import type { CaseDatum } from 'oak-format/engine/model/data/case-data.js';
import { bodyUses, tableUses } from 'oak-format/engine/model/data/uses.js';
import { definitionsIn } from 'oak-format/engine/model/look/definitions.js';
import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';
import { useWorkspace } from '../../store/workspace';
import { casesOf } from '../cases/case-edit';
import { definitionsNow, placesOf, type PieceNamer } from '../styles/look';
import type { DEFINED_LISTS } from './commands';
import { namedPieces } from './data-rows';

/* Where each kind of datum is in use, for the question that comes before it goes away. */

type Path = (string | number)[];
type Defined = (typeof DEFINED_LISTS)[keyof typeof DEFINED_LISTS];

/** The names that the drawing shows; the rows of the boxes have theirs. Nothing is read until one is asked for. */
function namesIn(diagram: JsonObject): PieceNamer {
  let read: ReturnType<typeof namedPieces> | undefined;
  return (id) => {
    read ??= namedPieces(diagram, useWorkspace.getState().vocab, definitionsNow().values);
    return read.index.piece(id) ? read.names.piece(id) : id;
  };
}

const hasName = (owner: JsonObject, list: Defined, name: string): boolean => Object.hasOwn(definitionsIn(owner)[list] ?? {}, name);

function bodiesNamed(owner: JsonObject, name: string): Pick<DefinitionUse, 'holder' | 'path'>[] {
  const packets = isObject(owner.packets) ? Object.entries(owner.packets) : [];
  return [
    ...bodyUses(owner).flatMap(({ owner: holder, path }) => (holder.body === name ? [{ holder, path }] : [])),
    ...packets.flatMap(([packet, holder]) => (isObject(holder) && holder.body === name ? [{ holder, path: ['packets', packet] }] : [])),
  ];
}

function tablesNamed(owner: JsonObject, name: string): Pick<DefinitionUse, 'holder' | 'path'>[] {
  const uses = tableUses(owner).flatMap(({ owner: holder, key, path }) => (holder[key] === name ? [{ holder, path }] : []));
  // An action does not say its place there.
  const holders = new Set(uses.map(({ holder }) => holder));
  return [...uses.filter(({ path }) => path.length > 0), ...actionsIn(owner).filter(({ holder }) => holders.has(holder))];
}

/** What a definition of a level would leave without it: nothing when a page drops a name that its file has too. */
function usesLeft(file: JsonObject, at: string, list: Defined, name: string): DefinitionUse[] {
  if (list === 'packets') return usesLeftBy(file, at, list, name);
  if (at !== '' && hasName(file, list, name)) return [];
  const [named, key] = list === 'bodies' ? [bodiesNamed, 'body'] : [tablesNamed, 'table'];
  return levelsOf(file)
    .filter(({ at: other, owner }) => other === at || (at === '' && !hasName(owner, list, name)))
    .flatMap(({ owner, page }) => named(owner, name).map((use) => ({ ...use, key, page })));
}

/** Where a packet, a body or a table is in use. */
export const definedPlaces = (file: JsonObject, at: string, list: Defined, name: string): string[] => placesOf(file, usesLeft(file, at, list, name), namesIn);

/** Every place of a diagram with this text, and the object that has it. */
function textIn(value: Json | undefined, wanted: string, path: Path, holder: JsonObject): DefinitionUse[] {
  if (value === wanted) return [{ holder, path, key: String(path.at(-1)), page: undefined }];
  if (Array.isArray(value)) return value.flatMap((item, i) => textIn(item, wanted, [...path, i], holder));
  return isObject(value) ? Object.entries(value).flatMap(([key, item]) => textIn(item, wanted, [...path, key], value)) : [];
}

/** What names the row of a box: connections, steps, cases, taps, traces. */
export const endpointPlaces = (doc: JsonObject, box: string, id: string): string[] => placesOf(doc, textIn(doc, `${box}.${id}`, [], doc), namesIn);

/** The steps where a value of a case changes, and the taps that change it. */
export function valuePlaces(doc: JsonObject, caseId: string, { name, changes }: CaseDatum): string[] {
  const cases = casesOf(doc);
  const { title = caseId } = cases.find(({ id }) => id === caseId) ?? {};
  const steps = changes.map(({ step }) => inspectorTexts().styles.caseStepUse(title, step + 1));
  // A tap changes the value of whichever case was played: it stays while another one has that name.
  const isLast = !cases.some(({ id, data }) => id !== caseId && Object.hasOwn(data, name));
  const taps = isLast ? actionsIn(doc).filter(({ holder, path }) => path[0] === 'taps' && holder.do === 'value' && holder.data === name) : [];
  const tapped = placesOf(doc, taps.map((use) => ({ ...use, key: 'data', page: undefined })), namesIn);
  return [...new Set([...steps, ...tapped])];
}
