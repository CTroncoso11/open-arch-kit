import { contentKey, pairItems, sameJson } from '../model/list-pairs.js';
import { isObject } from 'oak-format/engine/model/model.js';
import type { Json, JsonObject } from './json-yjs.js';
import { isWhole, own, placeAt, type Place } from './places.js';

/** What this copy changed in something that someone else can move at the same time: what it said without the change and with it. */
export interface Change {
  before: JsonObject;
  after: JsonObject;
}

/** What `edit` did to a list that someone else changed too, without what the list already has of it. */
function owedItems(before: Json[], after: Json[], live: Json[]): [Json[], Json[]] {
  const has = new Set(live.map(contentKey));
  const { to } = pairItems(before, after);
  const kept = new Set(to);
  // Whoever moved it took out all that it had, so only what is new is owed.
  if (live.length === 0) return [[], after.filter((_item, i) => !kept.has(i))];
  const done = before.map((item, i) => {
    const now = after[to[i] ?? -1];
    return now !== undefined && has.has(contentKey(now)) ? now : item;
  });
  return [done, after.filter((item, i) => kept.has(i) || !has.has(contentKey(item)))];
}

/** What changed from `before` to `after` that `live` still lacks. Of a field that whoever moved it changed too, theirs stays. */
export function owed(before: JsonObject, after: JsonObject, live: JsonObject, place: Place): [JsonObject, JsonObject] | undefined {
  const from: JsonObject = {};
  const to: JsonObject = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const [old, now, there] = [own(before, key), own(after, key), own(live, key)];
    if (sameJson(old, now) || sameJson(there, now)) continue;
    const isMerged = !isWhole(place, key, now ?? old);
    const [oldList, nowList, thereList] = [old ?? [], now ?? [], there ?? []];
    const [oldMap, nowMap, thereMap] = [old ?? {}, now ?? {}, there ?? {}];
    if (isMerged && Array.isArray(oldList) && Array.isArray(nowList) && Array.isArray(thereList)) {
      const [fromItems, toItems] = owedItems(oldList, nowList, thereList);
      if (!sameJson(fromItems, toItems)) [from[key], to[key]] = [fromItems, toItems];
    } else if (isMerged && isObject(oldMap) && isObject(nowMap) && isObject(thereMap)) {
      const inside = owed(oldMap, nowMap, thereMap, placeAt(place, key, nowMap));
      if (inside) [from[key], to[key]] = inside;
    } else if (sameJson(old, there)) {
      if (old !== undefined) from[key] = old;
      if (now !== undefined) to[key] = now;
    }
  }
  return sameJson(from, to) ? undefined : [from, to];
}

/** `now` without the edit: what others changed since stays, and what they changed over it is no longer of the edit. */
export function without({ before, after }: Change, now: JsonObject): JsonObject {
  const out: JsonObject = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(now)])) {
    const value = own(sameJson(own(now, key), own(after, key)) ? before : now, key);
    if (value !== undefined) out[key] = value;
  }
  return out;
}
