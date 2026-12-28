import type { ExportTheme } from 'oak-format/engine/theme.js';
import type { DiagramSpec, RenderedDiagram } from 'oak-format/engine/types.js';
import { noFileRefs } from '../diagram-ref.js';
import { diagramOf } from '../draw-source.js';
import { isObject, isPagesDoc, viewOf, type JsonObject } from '../model/index.js';
import { assertDrawable } from './draw-limit.js';
import { cropTo } from './look-crop.js';
import { noticeNote } from './result.js';

export interface LookOptions {
  page?: string;
  /** The case whose end is shown. */
  scenario?: string;
  theme?: ExportTheme;
  /** The boxes to see closer, in place of the whole drawing. */
  part?: string[];
}

export interface Look {
  png: Buffer;
  text: string;
}

const idsOf = (list: unknown): string[] => (Array.isArray(list) ? list.flatMap((item) => (isObject(item) && typeof item.id === 'string' ? [item.id] : [])) : []);

function needsPage(doc: JsonObject, page: string | undefined): void {
  const ids = isPagesDoc(doc) ? idsOf(doc.pages) : [];
  if (page !== undefined && !ids.includes(page)) throw new Error(ids.length > 0 ? `No existe la página "${page}". Páginas: ${ids.join(', ')}.` : 'Este documento no tiene páginas: no pases page.');
}

function needsCase({ scenarios = [] }: DiagramSpec, scenario: string): void {
  const ids = scenarios.map(({ id }) => id);
  if (!ids.includes(scenario)) throw new Error(`No existe el escenario "${scenario}". ${ids.length > 0 ? `Escenarios: ${ids.join(', ')}.` : 'El diagrama no tiene.'}`);
}

const sizeOf = ({ width, height }: RenderedDiagram): string => `${Math.round(width)}×${Math.round(height)} px`;

/** Under this part of its size, the small texts of a drawing cannot be read. */
const READABLE = 0.6;

/** What an agent has to know of an image that is much smaller than its drawing, so it does not judge what it cannot see. */
export function smallNote(scale: number): string {
  if (scale >= READABLE) return '';
  return `\n\nOJO: la imagen va reducida al ${Math.max(1, Math.round(scale * 100))} % y los textos no se leen. Sirve para ver la forma, no para revisar los textos. Para leerlos, pide una parte: cloud_look con part y los ids de unas pocas cajas vecinas. O lee el documento con cloud_read_doc.`;
}

export interface LookDrawing {
  spec: DiagramSpec;
  rendered: RenderedDiagram;
  /** What the drawing is, its size and its warnings. */
  text: string;
}

/** The drawing of a document that lives in no file, before it is an image. */
export async function drawingFor(doc: JsonObject, name: string, { page, scenario, part }: LookOptions): Promise<LookDrawing> {
  needsPage(doc, page);
  const view = viewOf(doc, page);
  if (view && view.kind !== 'file') assertDrawable(view.doc, doc);
  const { spec, rendered: whole, notices } = await diagramOf(noFileRefs, name, doc, page, false);
  if (scenario !== undefined) needsCase(spec, scenario);
  const rendered = part === undefined ? whole : cropTo(whole, part);
  const shown = [spec.type, ...(spec.title ? [`"${spec.title}"`] : []), ...(page === undefined ? [] : [`página ${page}`]), ...(scenario === undefined ? [] : [`final del escenario ${scenario}`])];
  const size = `${sizeOf(rendered)}${part === undefined ? '' : `, la parte de ${part.join(', ')} de un dibujo de ${sizeOf(whole)}`}`;
  return { spec, rendered, text: `${shown.join(' · ')} · ${size}${noticeNote(notices, whole.warnings)}` };
}
