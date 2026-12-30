import type { Box, JsonObject } from 'oak-format/engine/model/model.js';
import { joinPath, objectAt } from 'oak-format/engine/model/path.js';
import type { Evidence, Finding } from 'oak-format/engine/visual-lint/types.js';
import { currentDoc, currentView } from '../../store/doc';
import { selectionOfParts, type SelectedParts } from '../../store/selected';
import { useSelection } from '../../store/selection';
import { groupOf, shape } from '../canvas/dom';
import { edgeLine } from '../canvas/edge-geometry';
import { clearLayer } from '../canvas/overlay';
import { activeCanvas } from '../canvas/registry';
import { shapeEl } from '../canvas/shape-dom';
import { seenBox } from '../canvas/turn';

/** Room around the place of a finding when it comes into view, in units of the drawing. */
const AROUND = 60;

/** A mark on each place at fault, and a stronger one on the finding that was chosen. While something is dragged the places are others, so there are none. */
export function drawFindings(svg: SVGSVGElement, findings: readonly Finding[], focus: string | undefined): void {
  const layer = clearLayer(svg, 'review');
  if (svg.querySelector('.oak-moving')) return;
  for (const { key, severity, evidence } of [...findings].sort((a, b) => Number(a.key === focus) - Number(b.key === focus))) {
    const look = { class: `rv rv-${severity}${key === focus ? ' rv-on' : ''}`, 'data-key': key };
    const { point, box, line } = evidence;
    if (line && line.length > 1) shape(layer, 'path', { ...look, d: line.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x} ${y}`).join('') });
    if (box) shape(layer, 'rect', { ...look, x: box[0], y: box[1], width: box[2], height: box[3], rx: 2 });
    if (point && !box) shape(layer, 'circle', { ...look, cx: point[0], cy: point[1], style: `r:calc(var(--u)*${key === focus ? 12 : 8}px)` });
  }
}

function boundsOf(boxes: readonly Box[]): Box | undefined {
  if (boxes.length === 0) return undefined;
  const [x, y] = [Math.min(...boxes.map((b) => b.x)), Math.min(...boxes.map((b) => b.y))];
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

/** All that the evidence says of the place. */
export function placeOf({ point, box, line }: Evidence): Box | undefined {
  const points = [...(line ?? []), ...(point ? [point] : [])].map(([x, y]) => ({ x, y, w: 0, h: 0 }));
  return boundsOf([...points, ...(box ? [{ x: box[0], y: box[1], w: box[2], h: box[3] }] : [])]);
}

/** The path inside the diagram on the canvas of a path of the whole file; undefined when it is of another page. */
function localPath(path: readonly (string | number)[]): string | undefined {
  const view = currentView();
  if (view?.kind !== 'inline') return joinPath(...path);
  const whole = joinPath(...path);
  return whole.startsWith(`${view.path}.`) ? whole.slice(view.path.length + 1) : undefined;
}

interface Drawn {
  part: Partial<SelectedParts>;
  box: Box | undefined;
}

/** What a path of the file is on the canvas. */
function drawnAt(svg: SVGSVGElement, doc: JsonObject, path: string): Drawn | undefined {
  const data = objectAt(doc, path);
  const id = typeof data?.id === 'string' ? data.id : undefined;
  if (path.startsWith('shapes.') && id !== undefined) {
    const el = shapeEl(svg, id);
    return el && { part: { shapes: [id] }, box: seenBox(el) };
  }
  if (typeof data?.from === 'string' && typeof data.to === 'string') {
    const index = Number(path.split('.').at(-1));
    if (Number.isInteger(index) && edgeLine(svg, index)) return { part: { edges: [index] }, box: undefined };
  }
  // The pieces of a drawing that is not a graph go by their path, and the others by their id.
  for (const key of [path, id]) {
    if (key === undefined) continue;
    const node = groupOf(svg, 'oak-node', key);
    if (node) return { part: { nodes: [key] }, box: seenBox(node) };
    const zone = groupOf(svg, 'oak-zone', key);
    if (zone) return { part: { zones: [key] }, box: seenBox(zone) };
  }
  return undefined;
}

/** Selects the elements of a finding and brings its place into view. */
export function showFinding({ paths, evidence }: Finding): void {
  const canvas = activeCanvas();
  const [svg, doc] = [canvas?.svg(), currentDoc()];
  if (!canvas || !svg || !doc) return;
  const drawn = paths.flatMap((path) => {
    const own = localPath(path);
    return (own !== undefined && drawnAt(svg, doc, own)) || [];
  });
  const all = (kind: 'nodes' | 'shapes' | 'zones'): string[] => [...new Set(drawn.flatMap(({ part }) => part[kind] ?? []))];
  useSelection.getState().select(selectionOfParts({ nodes: all('nodes'), shapes: all('shapes'), zones: all('zones'), edges: [...new Set(drawn.flatMap(({ part }) => part.edges ?? []))] }));
  const place = placeOf(evidence) ?? boundsOf(drawn.flatMap(({ box }) => box ?? []));
  if (place) canvas.reveal({ x: place.x - AROUND, y: place.y - AROUND, w: place.w + 2 * AROUND, h: place.h + 2 * AROUND });
}
