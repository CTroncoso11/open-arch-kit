import { dslTexts } from 'oak-format/engine/i18n/dsl.js';
import { platform } from 'oak-format/engine/platform/index.js';
import { readSource } from './read-source.js';
import { SourceError } from './source.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import type { DiagramRefValue, DiagramSpec, RenderedDiagram } from 'oak-format/engine/types.js';

export interface LoadedDiagram {
  spec: DiagramSpec;
  rendered: RenderedDiagram;
}

/** Turns the `file` of a `{ file }` reference into the path to read; it throws when that file may not be read. */
export type RefResolver = (file: string) => string;

/** The folder references are read from (the user's own files: CLI, MCP) or a resolver that confines them (servers). */
export type RefBase = string | RefResolver;

export const resolverOf = (base: RefBase): RefResolver => (typeof base === 'string' ? (file) => platform.files.resolve(base, file) : base);

/** A `{ file }` reference where there are no files to read. */
export class RefError extends Error {}

/** For documents that live on the server: they cannot point at files. */
export const noFileRefs: RefResolver = () => {
  throw new RefError(dslTexts().files.noCloudRefs);
};

/** Renders an inline diagram or a `{ file }` reference; file errors name that file and line. */
export async function loadDiagram(ref: DiagramRefValue, base: RefBase): Promise<LoadedDiagram> {
  if (!('file' in ref)) return { spec: ref, rendered: await renderDiagram(ref) };
  const file = resolverOf(base)(ref.file);
  let source: ReturnType<typeof readSource>;
  try {
    source = readSource(file);
  } catch (err) {
    if (err instanceof SourceError) throw err;
    throw new Error(dslTexts().files.unreadable(file, err instanceof Error ? err.message : String(err)));
  }
  const spec = source.check(parseDiagram);
  try {
    return { spec, rendered: await renderDiagram(spec) };
  } catch (err) {
    throw source.fail(err);
  }
}
