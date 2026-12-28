import { unionBox } from 'oak-format/engine/model/edit/placement.js';
import type { RenderedDiagram } from 'oak-format/engine/types.js';
import { svgBoxes } from './boxes.js';

/** What is seen around the boxes: their neighbours and where the lines go. */
const AROUND = 60;
const IDS_TOLD = 40;

/** The place of a drawing where some boxes are, as a drawing of its own. */
export function cropTo(rendered: RenderedDiagram, part: readonly string[]): RenderedDiagram {
  const boxes = svgBoxes(rendered.svg);
  const lost = part.filter((id) => !Object.hasOwn(boxes, id));
  if (lost.length > 0) {
    const known = Object.keys(boxes);
    const more = known.length > IDS_TOLD ? `… y ${known.length - IDS_TOLD} más` : '';
    throw new Error(`En el dibujo no hay ninguna caja "${lost.join('", "')}". Hay: ${known.slice(0, IDS_TOLD).join(', ')}${more}.`);
  }
  const [open = '', view = ''] = /^<svg\b[^>]*?\sviewBox="([^"]*)"[^>]*>/.exec(rendered.svg) ?? [];
  const [x0 = 0, y0 = 0, w0 = rendered.width, h0 = rendered.height] = view.split(/[\s,]+/).filter(Boolean).map(Number);
  const chosen = unionBox(part.flatMap((id) => boxes[id] ?? []));
  if (!chosen) return rendered;
  const [x, y] = [Math.max(x0, chosen.x - AROUND), Math.max(y0, chosen.y - AROUND)];
  const width = Math.min(x0 + w0, chosen.x + chosen.w + AROUND) - x;
  const height = Math.min(y0 + h0, chosen.y + chosen.h + AROUND) - y;
  const own = open
    .replace(/\sviewBox="[^"]*"/, ` viewBox="${x} ${y} ${width} ${height}"`)
    .replace(/\swidth="[^"]*"/, ` width="${width}"`)
    .replace(/\sheight="[^"]*"/, ` height="${height}"`);
  return { ...rendered, svg: own + rendered.svg.slice(open.length), width, height };
}
