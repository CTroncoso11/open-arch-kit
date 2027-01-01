import type { ExportTheme } from 'oak-format/engine/theme.js';
import type { DiagramSpec, RenderedDiagram } from 'oak-format/engine/types.js';
import { noFileRefs } from '../diagram-ref.js';
import { diagramOf } from '../draw-source.js';
import { isObject, isPagesDoc, viewOf, type JsonObject } from '../model/index.js';
import { assertDrawable } from './draw-limit.js';
import { cropTo } from './look-crop.js';
import { warningsOf } from './result.js';

export interface LookOptions {
  page?: string;
  /** The case whose end is shown. */
  scenario?: string;
  theme?: ExportTheme;
  /** The boxes to see closer, in place of the whole drawing. */
  part?: string[];
}

interface Size {
  width: number;
  height: number;
}

/** What the drawing of an image is, in pixels of the drawing. */
export interface LookData extends Size, ReturnType<typeof warningsOf> {
  type: string;
  title?: string;
  page?: string;
  /** The case whose end is shown. */
  scenario?: string;
  /** The boxes that are shown, when the image is not of the whole drawing, and the size of all of it. */
  part?: string[];
  whole?: Size;
  /** How much smaller the image is than its drawing, when its texts cannot be read. */
  scale?: number;
  textReadable?: false;
}

export interface Look {
  png: Buffer;
  data: LookData;
}

const idsOf = (list: unknown): string[] => (Array.isArray(list) ? list.flatMap((item) => (isObject(item) && typeof item.id === 'string' ? [item.id] : [])) : []);

function needsPage(doc: JsonObject, page: string | undefined): void {
  const ids = isPagesDoc(doc) ? idsOf(doc.pages) : [];
  if (page !== undefined && !ids.includes(page)) throw new Error(ids.length > 0 ? `There is no page "${page}". Pages: ${ids.join(', ')}.` : 'This document has no pages: do not pass page.');
}

function needsCase({ scenarios = [] }: DiagramSpec, scenario: string): void {
  const ids = scenarios.map(({ id }) => id);
  if (!ids.includes(scenario)) throw new Error(`There is no scenario "${scenario}". ${ids.length > 0 ? `Scenarios: ${ids.join(', ')}.` : 'The diagram has none.'}`);
}

const sizeOf = ({ width, height }: RenderedDiagram): Size => ({ width: Math.round(width), height: Math.round(height) });

/** Under this part of its size, the small texts of a drawing cannot be read. */
const READABLE = 0.6;

/** What an agent has to know of an image that is much smaller than its drawing, so it does not judge what it cannot see. */
export const smallNote = (scale: number): Pick<LookData, 'scale' | 'textReadable'> =>
  scale >= READABLE ? {} : { scale: Math.max(0.01, Math.round(scale * 100) / 100), textReadable: false };

interface LookDrawing {
  spec: DiagramSpec;
  rendered: RenderedDiagram;
  data: LookData;
}

/** The drawing of a document that lives in no file, before it is an image. */
export async function drawingFor(doc: JsonObject, name: string, { page, scenario, part }: LookOptions): Promise<LookDrawing> {
  needsPage(doc, page);
  const view = viewOf(doc, page);
  if (view && view.kind !== 'file') assertDrawable(view.doc, doc);
  const { spec, rendered: whole, notices } = await diagramOf(noFileRefs, name, doc, page, false);
  if (scenario !== undefined) needsCase(spec, scenario);
  const rendered = part === undefined ? whole : cropTo(whole, part);
  const data: LookData = {
    type: spec.type,
    ...(spec.title ? { title: spec.title } : {}),
    ...(page === undefined ? {} : { page }),
    ...(scenario === undefined ? {} : { scenario }),
    ...sizeOf(rendered),
    ...(part === undefined ? {} : { part, whole: sizeOf(whole) }),
    ...warningsOf(notices, whole.warnings),
  };
  return { spec, rendered, data };
}
