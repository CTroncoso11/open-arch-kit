import { viewOf, type JsonObject } from '../model/index.js';
import { definitionsFor } from 'oak-format/engine/model/look/definitions.js';
import { readDiagram } from 'oak-format/engine/read-diagram.js';
import { boxesFromSvg, type Box } from 'oak-format/engine/render/boxes.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { assertDrawable } from './draw-limit.js';

/** Canvas boxes of the page `page` of `file` (default: the first), as the editor panel would measure them. */
export type BoxesProvider = (file: JsonObject, page: string | undefined) => Promise<Record<string, Box>>;

/** Nodes and groups of a rendered SVG in one map, like the web editor's `allBoxes()`. */
export function svgBoxes(svg: string): Record<string, Box> {
  const { nodes, groups } = boxesFromSvg(svg);
  return { ...groups, ...nodes };
}

/** Boxes of one diagram view: the same render the panel draws with (editor on), read back from its SVG. `shared` are the definitions of the file of a page. */
export async function renderBoxes(view: JsonObject, shared?: Definitions): Promise<Record<string, Box>> {
  assertDrawable(view);
  const { svg } = await renderDiagram(readDiagram(view, shared).spec, { editor: true });
  return svgBoxes(svg);
}

export const viewBoxes: BoxesProvider = async (file, page) => {
  const view = viewOf(file, page);
  if (!view || view.kind === 'file') return {};
  return renderBoxes(view.doc, view.kind === 'inline' ? definitionsFor(file, page) : undefined);
};
