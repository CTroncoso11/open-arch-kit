import type { JsonObject } from 'oak-format/engine/model/model.js';
import { gives, hasDefinition, isPackaged, levelsOf, listIn, usesLeftBy, withoutEntry, withoutUses, type DefinitionUse } from './edit.js';
import { namesOf, namesSaid, type SaidName } from './uses.js';

/* What a file loses with a package. */

/** What only a package of the file gives, of all that the file says. */
function onlyFrom(file: JsonObject, pack: string): SaidName[] {
  const copy = listIn(file, 'packages')[pack];
  const without = withoutEntry(file, '', 'packages', pack);
  const said = new Map(levelsOf(file).flatMap(({ owner }) => namesSaid(owner).flatMap(namesOf)).map((one) => [JSON.stringify(one), one]));
  return [...said.values()].filter(({ kind, name }) => gives(pack, copy, kind, name) && !hasDefinition(file, kind, name) && !isPackaged(without, kind, name));
}

/** The uses that would be left without a definition if the file did not have the package. */
export const usesOfPackage = (file: JsonObject, pack: string): DefinitionUse[] => {
  const without = withoutEntry(file, '', 'packages', pack);
  return onlyFrom(file, pack).flatMap(({ kind, name }) => usesLeftBy(without, '', kind, name));
};

/** Takes a package out of the file, with those uses. */
export const removePackage = (file: JsonObject, pack: string): JsonObject => onlyFrom(file, pack).reduce((next, { kind, name }) => withoutUses(next, '', kind, name), withoutEntry(file, '', 'packages', pack));
