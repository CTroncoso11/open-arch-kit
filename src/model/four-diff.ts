import { FOUR_KEYS, PACKAGE_CONTENT_KEYS } from 'oak-format/engine/model/four/types.js';
import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';
import { fourDiffTexts } from '../i18n/four-diff.js';
import { sameJson } from './list-pairs.js';
import { listIn } from './look/edit.js';
import { levelsOf } from './look/levels.js';

export type FourChangeKind = (typeof FOUR_KEYS)[number];

const keysChanged = (old: JsonObject, now: JsonObject): string[] => [...new Set([...Object.keys(old), ...Object.keys(now)])].filter((key) => !sameJson(old[key], now[key]));

function changeOf(kind: FourChangeKind, name: string, old: Json, now: Json): string {
  const t = fourDiffTexts();
  if (kind === 'values' && typeof old === 'string' && typeof now === 'string') return t.value(name, old, now);
  if (!isObject(old) || !isObject(now)) return t.changed(kind, name);
  if (kind === 'templates') return `${t.changed(kind, name)} (${keysChanged(old, now).join(', ')})`;
  if (kind !== 'packages') return t.changed(kind, name);
  if (typeof old.version === 'number' && typeof now.version === 'number' && old.version !== now.version) return t.packageVersion(name, old.version, now.version);
  const parts = PACKAGE_CONTENT_KEYS.filter((key) => !sameJson(old[key], now[key])).map((key) => t.parts[key]);
  return `${t.changed(kind, name)}${parts.length > 0 ? ` (${parts.join(', ')})` : ''}`;
}

function changesOfLevel(before: JsonObject, after: JsonObject): string[] {
  const t = fourDiffTexts();
  return FOUR_KEYS.flatMap((kind) => {
    const [old, now] = [listIn(before, kind), listIn(after, kind)];
    return [...new Set([...Object.keys(old), ...Object.keys(now)])].flatMap((name) => {
      const [had, has] = [Object.hasOwn(old, name) ? old[name] : undefined, Object.hasOwn(now, name) ? now[name] : undefined];
      if (had === undefined) return [t.added(kind, name)];
      if (has === undefined) return [t.removed(kind, name)];
      return sameJson(had, has) ? [] : [changeOf(kind, name, had, has)];
    });
  });
}

/** What changed in the definitions of format 4 of a file and of its pages, in words. The documents go as they are written: a solved one has none. A page that is only in one of them says nothing here. */
export function fourChanges(before: JsonObject, after: JsonObject): string[] {
  const old = new Map(levelsOf(before).map(({ page, owner }) => [page, owner]));
  return levelsOf(after).flatMap(({ page, owner }) => {
    const was = old.get(page);
    if (!was) return [];
    const changes = changesOfLevel(was, owner);
    return page === undefined ? changes : changes.map((change) => fourDiffTexts().inPage(page, change));
  });
}
