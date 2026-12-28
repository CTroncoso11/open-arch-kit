import { parseOak, type OakResult } from 'oak-format/engine/dsl/index.js';
import { inlinePages } from 'oak-format/engine/model/look/elements.js';
import { resolvedView, type ResolvedDoc } from 'oak-format/engine/model/look/resolve.js';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { isPagesDoc, viewOf } from 'oak-format/engine/model/pages.js';

/* What the code says, with the line of each thing. A text with mistakes gives what can be read of it. */

export type Path = (string | number)[];
type Span = NonNullable<ReturnType<OakResult['locate']>>;

export interface ReadText {
  file: JsonObject;
  /** The diagram of the file, or those of its pages, with their paths. */
  diagrams: { diagram: JsonObject; path: Path }[];
  locate: (path: Path) => Span | undefined;
}

let last: { text: string; read: ReadText | undefined } | undefined;

/** Many ask for the same text after each key. */
export function readText(text: string): ReadText | undefined {
  if (last?.text === text) return last.read;
  const { data, locate } = parseOak(text);
  last = { text, read: isObject(data) ? { file: data, diagrams: isPagesDoc(data) ? inlinePages(data) : [{ diagram: data, path: [] }], locate } : undefined };
  return last.read;
}

export interface ShownDiagram {
  /** As it is written. */
  diagram: JsonObject;
  /** With its final look, and the definitions of the whole file. */
  seen: ResolvedDoc;
  /** The whole file, and its page. */
  file: JsonObject;
  page: string | undefined;
  /** The line of something of the diagram, from 1. */
  lineOf: (path: Path) => number | undefined;
  /** Where the animation `name` that this page sees is written: its own one wins. */
  motionPath: (name: string) => Path;
}

/** The diagram on the canvas: the only one, or that of a page (the first one when it is missing). Undefined for a page that is another file. */
export function shownDiagram(text: string, page: string | undefined): ShownDiagram | undefined {
  const read = readText(text);
  const view = read && viewOf(read.file, page);
  if (!read || !view || view.kind === 'file') return undefined;
  const seen = resolvedView(read.file, page);
  if (!seen) return undefined;
  const at: Path = view.kind === 'inline' ? ['pages', view.page.index, 'diagram'] : [];
  const isOwn = (name: string): boolean => isObject(view.doc.motions) && Object.hasOwn(view.doc.motions, name);
  return {
    diagram: view.doc,
    seen,
    file: read.file,
    page,
    lineOf: (path) => read.locate([...at, ...path])?.line,
    motionPath: (name) => [...(isOwn(name) ? at : []), 'motions', name],
  };
}

/** The line of a definition, which can be of the whole file. */
export const lineIn = (text: string, path: Path): number | undefined => readText(text)?.locate(path)?.line;
