import { DOC_ROOT, type JsonObject, type JsonSync, type YDocLike } from './json-yjs.js';

/** `doc` with what changed from `before` to `after`, merged the way the shared diagram merges it. */
export function rebaseDoc<D extends YDocLike>(sync: JsonSync<D>, doc: JsonObject, before: JsonObject, after: JsonObject): JsonObject {
  const scratch = sync.docFromJson(doc);
  scratch.transact(() => sync.applyChanges(scratch.getMap(DOC_ROOT), before, after));
  return sync.readDoc(scratch);
}
