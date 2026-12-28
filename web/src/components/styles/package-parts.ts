import { PACKAGE_CONTENT_KEYS, type PackageCopy } from 'oak-format/engine/model/four/types.js';
import { definitionsIn } from 'oak-format/engine/model/look/definitions.js';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { sameJson } from '../../../../src/model/list-pairs.ts';

/* What a package of the file has, and what another version of it changes. */

export type ContentKey = (typeof PACKAGE_CONTENT_KEYS)[number];

export interface KindNames {
  kind: ContentKey;
  names: string[];
}

export const packagesIn = (file: JsonObject): Readonly<Record<string, PackageCopy>> => definitionsIn(file).packages ?? {};

type Holder = Readonly<Partial<Record<ContentKey, unknown>>>;

const listOf = (holder: Holder, kind: ContentKey): Readonly<Record<string, unknown>> => {
  const list = holder[kind];
  return isObject(list) ? list : {};
};

/** The definitions of a file or of a package, by kind, without the kinds that it does not have. */
export const contentOf = (holder: Holder): KindNames[] =>
  PACKAGE_CONTENT_KEYS.flatMap((kind) => {
    const names = Object.keys(listOf(holder, kind));
    return names.length === 0 ? [] : [{ kind, names }];
  });

export interface PackageChanges {
  added: KindNames[];
  removed: KindNames[];
  changed: KindNames[];
}

const only = (kind: ContentKey, names: string[]): KindNames[] => (names.length === 0 ? [] : [{ kind, names }]);

export function packageChanges(now: PackageCopy, next: PackageCopy): PackageChanges {
  const by = (choose: (before: Readonly<Record<string, unknown>>, after: Readonly<Record<string, unknown>>) => string[]): KindNames[] =>
    PACKAGE_CONTENT_KEYS.flatMap((kind) => only(kind, choose(listOf(now, kind), listOf(next, kind))));
  return {
    added: by((before, after) => Object.keys(after).filter((name) => !Object.hasOwn(before, name))),
    removed: by((before, after) => Object.keys(before).filter((name) => !Object.hasOwn(after, name))),
    changed: by((before, after) => Object.keys(after).filter((name) => Object.hasOwn(before, name) && !sameJson(before[name], after[name]))),
  };
}
