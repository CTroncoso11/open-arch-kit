import { expect } from 'vitest';
import * as Y from 'yjs';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { DOC_ROOT, jsonSync } from '../sync/json-yjs.js';

/* Several people with the same document, each with a copy of their own. */

export const sync = jsonSync(Y);

export const change = (doc: Y.Doc, base: JsonObject, next: JsonObject): void => doc.transact(() => sync.applyChanges(doc.getMap(DOC_ROOT), base, next));

/** `count` people with the same document. */
export function people(count: number, start: JsonObject): Y.Doc[] {
  const first = Y.encodeStateAsUpdate(sync.docFromJson(start));
  return Array.from({ length: count }, (_x, i) => {
    const doc = new Y.Doc();
    doc.clientID = i + 1;
    Y.applyUpdate(doc, first);
    return doc;
  });
}

/** Everyone gets the updates of everyone else, each person in a different order. */
export function exchange(docs: Y.Doc[]): void {
  const updates = docs.map((doc) => Y.encodeStateAsUpdate(doc));
  docs.forEach((doc, i) => {
    const order = updates.map((_u, n) => updates[(n + i) % updates.length]);
    for (const update of i % 2 === 0 ? order : order.reverse()) if (update) Y.applyUpdate(doc, update);
  });
}

/** As the panel does: after the changes of others arrive, each person puts back what they lost, until nobody has anything to. */
export function meet(docs: Y.Doc[]): void {
  for (let round = 0; round < 5; round++) {
    exchange(docs);
    if (!docs.map((doc) => sync.restoreLost(doc)).includes(true)) return;
  }
  throw new Error('people never agree');
}

export function agreed(docs: Y.Doc[]): JsonObject {
  const [first, ...rest] = docs.map((doc) => sync.readDoc(doc));
  for (const other of rest) expect(other).toEqual(first);
  return first ?? {};
}

type Merge = (start: JsonObject, ...versions: JsonObject[]) => JsonObject;

/** Each person turns `start` into a version of their own without seeing the others; what all of them end with. */
export const apartBy =
  (join: (docs: Y.Doc[]) => void): Merge =>
  (start, ...versions) => {
    const docs = people(versions.length, start);
    docs.forEach((doc, i) => change(doc, start, versions[i] ?? start));
    join(docs);
    return agreed(docs);
  };

/** As `apartBy`, but each person's change is applied when the changes of the people before are already in their document. */
export const lateBy =
  (join: (docs: Y.Doc[]) => void): Merge =>
  (start, ...versions) => {
    const docs = people(versions.length, start);
    docs.forEach((doc, i) => {
      change(doc, start, versions[i] ?? start);
      join(docs);
    });
    return agreed(docs);
  };
