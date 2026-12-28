import type { JsonValue } from './canvas-ops.js';
import { parseOak, toOak } from 'oak-format/engine/dsl/index.js';
import { readDiagram } from 'oak-format/engine/read-diagram.js';
import { SourceError, loadSource, sourceFormat, type SourceFormat } from './source.js';
import { writeSource } from './write-source.js';

export interface Doc {
  /** Name used in error messages (a path, a panel file or "texto"). */
  name: string;
  format: SourceFormat;
  text: string;
  data: unknown;
  losses: string[];
  /** Runs validation and places any error on the right line of the text. */
  check: <T>(work: (data: unknown) => T) => T;
  /** Places an error raised later (while rendering) on the right line of the text. */
  fail: (err: unknown) => SourceError;
}

export function loadDoc(text: string, name: string, format: SourceFormat = sourceFormat(text, name)): Doc {
  const loaded = loadSource(text, format);
  if (loaded.errors.length > 0) throw new SourceError(name, loaded.errors);
  const fail = (err: unknown): SourceError => (err instanceof SourceError ? err : new SourceError(name, loaded.diagnose(err)));
  return {
    name,
    format,
    text,
    data: loaded.data,
    losses: loaded.losses,
    check: (work) => {
      try {
        return work(loaded.data);
      } catch (err) {
        throw fail(err);
      }
    },
    fail,
  };
}

/** `writeSource`, with the error of the schema when the data cannot be written because it is not a valid diagram. */
export function serialize(data: JsonValue, format: SourceFormat, previous?: string): string {
  try {
    return writeSource(data, format, previous);
  } catch (err) {
    if (format === 'oak') readDiagram(data);
    throw err;
  }
}

/** What the reader says first against the text that a document is written as; undefined when it reads. */
export function unreadable(data: unknown): string | undefined {
  try {
    return parseOak(toOak(data)).errors[0]?.message;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}
