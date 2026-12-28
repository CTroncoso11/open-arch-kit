import { heatMoments, heatSpecAt, type Moment } from 'oak-format/engine/render/heat-paint.js';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { asCase } from 'oak-format/engine/player/programs.js';
import type { DiagramSpec } from 'oak-format/engine/types.js';
import { stripExtension } from '../spec/codec';

/* The open file as if it had something else in one of its pages, to draw it without a change in it. */

export interface SourceText {
  file: string;
  text: string;
}

/** The file with one diagram changed: the only one, or that of a page (the first one when it is missing). */
export function fileWith(file: string, content: JsonObject, page: string | undefined, change: (diagram: JsonObject) => JsonObject): SourceText {
  const { pages } = content;
  let next: JsonObject;
  if (content.type === 'pages' && Array.isArray(pages)) {
    const at = page === undefined ? 0 : pages.findIndex((item) => isObject(item) && item.id === page);
    next = { ...content, pages: pages.map((item, i) => (i === at && isObject(item) && isObject(item.diagram) ? { ...item, diagram: change(item.diagram) } : item)) };
  } else next = change(content);
  return { file: `${stripExtension(file)}.json`, text: JSON.stringify(next) };
}

export const withCase = (file: string, content: JsonObject, page: string | undefined, id: string): SourceText => fileWith(file, content, page, (diagram) => asCase(diagram, id));

const hasHeat = (doc: object): doc is DiagramSpec => 'heat' in doc && isObject(doc.heat) && 'datasets' in doc && isObject(doc.datasets);

export interface HeatTimes {
  column: string;
  moments: readonly Moment[];
}

/** The instants that a heat map can show; undefined when there is nothing to choose. */
export function heatTimesOf(doc: object | undefined): HeatTimes | undefined {
  if (!doc || !hasHeat(doc)) return undefined;
  const moments = heatMoments(doc);
  return moments.length > 1 ? { column: doc.heat?.time ?? '', moments } : undefined;
}

/** `doc` is the diagram of the page with its final look, which has the tables of the whole file. */
export function withMoment(file: string, content: JsonObject, page: string | undefined, doc: object, moment: Moment): SourceText {
  if (!hasHeat(doc)) return fileWith(file, content, page, (diagram) => diagram);
  const { heat, datasets } = heatSpecAt(doc, moment);
  const seen: unknown = JSON.parse(JSON.stringify({ heat, datasets }));
  return fileWith(file, content, page, (diagram) => (isObject(seen) ? { ...diagram, ...seen } : diagram));
}
