import { toJson, type JsonValue } from './canvas-ops.js';
import { toOak } from 'oak-format/engine/dsl/index.js';
import { patchJson } from './json-patch.js';
import { formatOf, type SourceFormat } from './source-formats.js';
import type { DocFormat } from './sync/json-yjs.js';

/** Text for spec data in an editable format; JSON keeps what did not change of `previous` as it is written. */
export function writeSource(data: JsonValue, format: SourceFormat, previous?: string): string {
  if (format === 'json') return previous === undefined ? `${JSON.stringify(data, null, 2)}\n` : patchJson(previous, data, { keyOrder: true });
  if (format !== 'oak') throw new Error(`No se escribe en formato ${format}: usa .json o .oak.`);
  const text = toOak(data);
  return text.endsWith('\n') ? text : `${text}\n`;
}

/** What a found diagram is saved as: .oak when the file ends in .oak, JSON otherwise. */
export const foundFormat = (file?: string): DocFormat => (file !== undefined && formatOf(file) === 'oak' ? 'oak' : 'json');
export const foundText = (spec: unknown, format: DocFormat): string => writeSource(toJson(spec), format);
