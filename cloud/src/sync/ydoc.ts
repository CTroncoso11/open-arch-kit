import * as Y from 'yjs';
import { DOC_META, jsonSync, type JsonObject, type YjsLike } from '../../../src/sync/index.js';
import type { DocFormat } from '../db/schema.js';

export const yjsSync = jsonSync(Y as unknown as YjsLike);

/** A Yjs doc holding a new diagram and its settings. */
export function newDocState(content: JsonObject, format: DocFormat, title: string): Uint8Array {
  const doc = new Y.Doc();
  yjsSync.setDoc(doc, content);
  yjsSync.ensureContainers(doc);
  setMeta(doc, { format, title });
  const state = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  return state;
}

/** The diagram stored in an encoded Yjs state. */
export function contentOf(state: Uint8Array): JsonObject {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, state);
  const content = yjsSync.readDoc(doc);
  doc.destroy();
  return content;
}

export function setMeta(doc: Y.Doc, meta: { format?: DocFormat; title?: string }): void {
  doc.transact(() => {
    const map = doc.getMap(DOC_META);
    if (meta.format !== undefined) map.set('format', meta.format);
    if (meta.title !== undefined) map.set('title', meta.title);
  });
}

/** What the document draws: the diagram type, or 'diagram' when it has none. */
export function kindOf(content: JsonObject): string {
  return typeof content.type === 'string' && content.type.length > 0 ? content.type : 'diagram';
}
