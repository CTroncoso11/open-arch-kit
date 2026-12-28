import type { CatalogEntry } from '../../../../src/model/index.ts';
import type { Box } from 'oak-format/engine/render/geometry.js';
import { drawGeometry, geometryParams, type ShapePart } from 'oak-format/engine/render/shape-geometry.js';

const CLASS_HEAD = 26;

const line = (d: string): ShapePart => ({ tag: 'path', d, role: 'detail' });

/** Tables and lists are drawn from their cells, not from a geometry: the thumb shows the grid, the header and the marks. */
function tableParts(entry: CatalogEntry, { width: w, height: h }: Box): readonly ShapePart[] | undefined {
  if (entry.geometry !== 'table' && entry.geometry !== 'list') return undefined;
  const fields = entry.create?.fields;
  const rows = Array.isArray(fields?.rows) ? fields.rows.length : 0;
  if (rows === 0) return undefined;
  const first: unknown = Array.isArray(fields?.rows) ? fields.rows[0] : undefined;
  const columns = Array.isArray(first) ? first.length : 1;
  const header = fields?.header === true;
  const rowH = h / rows;
  const parts: ShapePart[] = [{ tag: 'rect', x: 0, y: 0, w, h, rx: 0, role: 'body' }];
  if (header) parts.push({ tag: 'rect', x: 0, y: 0, w, h: rowH, rx: 0, role: 'shade' });
  if (entry.geometry === 'table') {
    for (let i = 1; i < rows; i++) parts.push(line(`M0 ${i * rowH}H${w}`));
    for (let i = 1; i < columns; i++) parts.push(line(`M${(i * w) / columns} 0V${h}`));
    return parts;
  }
  const marked = fields?.listStyle === 'bullet' || fields?.listStyle === 'number';
  for (let i = header ? 1 : 0; i < rows; i++) {
    const y = (i + 0.5) * rowH;
    if (fields?.listStyle === 'number') parts.push({ tag: 'glyph', x: 12, y, size: rowH * 0.8, text: String(i + 1), bold: true, role: 'solid' });
    else if (marked) parts.push({ tag: 'ellipse', cx: 12, cy: y, rx: 3.5, ry: 3.5, role: 'solid' });
    parts.push(line(`M${marked ? 28 : 12} ${y}H${w - 12}`));
  }
  if (header) parts.push(line(`M0 ${rowH}H${w}`));
  return parts;
}

/** What the canvas draws for the entry: its geometry, plus what the renderers add to it or leave out. */
export function entryParts(entry: CatalogEntry, box: Box): readonly ShapePart[] {
  if (entry.geometry === 'text') {
    return [{ tag: 'glyph', x: box.width / 2, y: box.height / 2, size: box.height, text: entry.label, role: 'solid' }];
  }
  const table = tableParts(entry, box);
  if (table) return table;
  const params = geometryParams(entry, entry.create?.fields ?? entry.match);
  const { parts } = drawGeometry(entry.geometry, box, { params: entry.geometry === 'bar' ? { ...params, orient: 'v' } : params });
  if (entry.geometry === 'annotation') return parts.filter((part) => part.role !== 'body');
  if (entry.geometry === 'class-box') return [...parts, { tag: 'rect', x: box.x, y: box.y, w: box.width, h: Math.min(CLASS_HEAD, box.height), rx: 0, role: 'solid' }];
  return parts;
}
