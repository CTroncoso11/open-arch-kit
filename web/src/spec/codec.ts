import type { EditableFormat, SourceFormat } from '../api/schemas';
import type { PackTools } from '../../../src/commands/types.ts';
import { patchJson, type PatchOptions } from '../../../src/json-patch.ts';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { parseDoc, serialize } from 'oak-format/engine/model/ops.js';

/** Text format of a spec file, chosen by its extension; visual edits write the document back with the same codec. */
export interface Codec {
  format: SourceFormat;
  editable: boolean;
  parse: (text: string) => JsonObject | undefined;
  /** The text of `doc`; given the `previous` text, JSON writes only what changed and keeps the rest as a person wrote it. */
  serialize: (doc: JsonObject, previous?: string, options?: PatchOptions) => string | undefined;
}

const FORMAT_BY_EXT: Readonly<Record<string, SourceFormat>> = {
  json: 'json',
  oak: 'oak',
  mmd: 'mermaid',
  mermaid: 'mermaid',
  d2: 'd2',
  dsl: 'structurizr',
};

export const EXTENSION: Readonly<Record<EditableFormat, string>> = { json: '.json', oak: '.oak' };

const EXT = /\.([A-Za-z0-9]+)$/;
const SUPPORTED = new RegExp(`\\.(${Object.keys(FORMAT_BY_EXT).join('|')})$`, 'i');

export const formatOf = (path: string | undefined): SourceFormat => FORMAT_BY_EXT[EXT.exec(path ?? '')?.[1]?.toLowerCase() ?? ''] ?? 'json';

export const stripExtension = (name: string): string => name.replace(SUPPORTED, '');

export const isEditableFormat = (f: SourceFormat): f is EditableFormat => f === 'json' || f === 'oak';

let codecText: typeof import('./codec-text') | undefined;
let loading: Promise<void> | undefined;

/**
 * Fetches the .oak language (its own chunk) once. Until it resolves .oak text parses and writes nothing. Never rejects: a failed fetch is tried again on the next call.
 */
export function loadCodecs(): Promise<void> {
  loading ??= import('./codec-text').then(
    (loaded) => {
      codecText = loaded;
    },
    () => {
      loading = undefined;
    },
  );
  return loading;
}

function parseOakDoc(source: string): JsonObject | undefined {
  if (!codecText) return undefined;
  try {
    const r = codecText.parseOak(source);
    return r.errors.length === 0 && isObject(r.data) ? r.data : undefined;
  } catch {
    return undefined;
  }
}

function writeOak(doc: JsonObject): string | undefined {
  if (!codecText) return undefined;
  try {
    const written = codecText.toOak(doc);
    return written.endsWith('\n') ? written : `${written}\n`;
  } catch {
    return undefined;
  }
}

const CODECS: Record<EditableFormat, Codec> = {
  json: { format: 'json', editable: true, parse: parseDoc, serialize: (doc, previous, options) => (previous === undefined ? serialize(doc) : patchJson(previous, doc, options)) },
  oak: { format: 'oak', editable: true, parse: parseOakDoc, serialize: writeOak },
};

const readOnly = (format: SourceFormat): Codec => ({ format, editable: false, parse: () => undefined, serialize: () => undefined });

/** A .oak codec parses and writes nothing until loadCodecs resolves. */
export function codecFor(path: string | undefined): Codec {
  const format = formatOf(path);
  return isEditableFormat(format) ? CODECS[format] : readOnly(format);
}

let oakWorks: boolean | undefined;

/** False when the loaded .oak language cannot write a document; every build ships it, so true before it loads. */
export function oakAvailable(): boolean {
  if (!codecText) return true;
  oakWorks ??= writeOak({ type: 'flow', nodes: [{ id: 'a' }], edges: [] }) !== undefined;
  return oakWorks;
}

/** What reads a package and puts it in a file, once loadCodecs resolved. */
export const packTools = (): PackTools | undefined => codecText;

/** Canonical .oak text for a document, or undefined when it cannot be written. */
export const oakText = writeOak;
