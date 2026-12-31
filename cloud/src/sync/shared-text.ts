import * as Y from 'yjs';
import { isJsonObject, toJson } from '../../../src/canvas-ops.js';
import { loadEditable } from 'oak-format/engine/editable-source.js';
import { DOC_FORMATS, DOC_SOURCE, rebaseDoc, sameDoc, writeText, type DocFormat, type JsonObject } from '../../../src/sync/index.js';
import { writeSource } from '../../../src/write-source.js';
import { yjsSync } from './ydoc.js';

const isDocFormat = (key: string): key is DocFormat => DOC_FORMATS.some((f) => f === key);

/** The diagram a shared text holds, or undefined while it does not parse. */
function parseText(text: string, format: DocFormat): JsonObject | undefined {
  try {
    const { data, errors } = loadEditable(text, format);
    if (errors.length > 0) return undefined;
    const json = toJson(data);
    return isJsonObject(json) ? json : undefined;
  } catch {
    return undefined;
  }
}

/**
 * `text` written again so it holds the diagram change from `before` to `after`, or undefined when it says that already
 * or does not parse. Letters typed but not yet turned into diagram changes stay: the change is merged onto them.
 */
export function followDiagram(text: string, format: DocFormat, before: JsonObject | undefined, after: JsonObject): string | undefined {
  const typed = parseText(text, format);
  if (!typed || sameDoc(typed, after)) return undefined;
  const target = before === undefined || sameDoc(typed, before) ? after : rebaseDoc(yjsSync, typed, before, after);
  try {
    const next = writeSource(target, format, text);
    return next === text ? undefined : next;
  } catch {
    return undefined;
  }
}

type AnyType = Y.AbstractType<unknown>;

const rootOf = (type: AnyType): AnyType => {
  let root = type;
  while (root._item) root = root._item.parent as AnyType;
  return root;
};

/** Whether `update` may write in the shared texts of `doc`, or in the list of them; true when it cannot be told. */
export function reachesTexts(doc: Y.Doc, update: Uint8Array): boolean {
  const { store } = doc;
  if (store.pendingStructs !== null || store.pendingDs !== null) return true;
  const texts = doc.getMap(DOC_SOURCE);
  const isKnown = ({ client, clock }: Y.ID): boolean => clock < Y.getState(store, client);
  const isInTexts = (id: Y.ID): boolean => {
    const item = Y.getItem(store, id) as Y.Item | Y.GC;
    if (!(item instanceof Y.Item)) return true;
    return rootOf(item.parent as AnyType) === texts;
  };
  const { structs, ds } = Y.decodeUpdate(update);
  for (const struct of structs) {
    if (!(struct instanceof Y.Item)) continue;
    const parent = struct.parent as string | Y.ID | null;
    if (parent === DOC_SOURCE) return true;
    // What hangs from something else of the same update goes where that one goes.
    for (const id of [struct.origin, struct.rightOrigin, typeof parent === 'string' ? null : parent]) if (id && isKnown(id) && isInTexts(id)) return true;
  }
  for (const [client, ranges] of ds.clients) {
    const known = store.clients.get(client);
    if (!known) continue;
    for (const { clock, len } of ranges) {
      if (len === 0 || clock >= Y.getState(store, client)) continue;
      for (let i = Y.findIndexSS(known, clock); i < known.length; i++) {
        const item = known[i];
        if (!item || item.id.clock >= clock + len) break;
        if (item instanceof Y.Item && !item.deleted && rootOf(item.parent as AnyType) === texts) return true;
      }
    }
  }
  return false;
}

/** Writes the change from `before` to `after` into every shared text of `doc` with the fewest edits, as one transaction tagged `origin`. */
export function followDiagramInTexts(doc: Y.Doc, before: JsonObject | undefined, after: JsonObject, origin: unknown): void {
  const writes: Array<[Y.Text, string]> = [];
  for (const [format, text] of doc.getMap(DOC_SOURCE).entries()) {
    if (!(text instanceof Y.Text) || !isDocFormat(format)) continue;
    const next = followDiagram(text.toString(), format, before, after);
    if (next !== undefined) writes.push([text, next]);
  }
  if (writes.length > 0) doc.transact(() => writes.forEach(([text, next]) => writeText(text, next)), origin);
}
