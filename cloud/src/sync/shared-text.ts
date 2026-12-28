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
