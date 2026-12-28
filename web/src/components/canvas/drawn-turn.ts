import { catalogEntryOfShape } from 'oak-format/engine/model/catalog.js';
import { BOXY_SHAPES } from 'oak-format/engine/model/kinds.js';
import type { ResolvedDoc } from 'oak-format/engine/model/look/resolve.js';
import type { Box } from 'oak-format/engine/model/model.js';
import { findNode } from 'oak-format/engine/model/ops.js';
import { findShape, shapeKind } from 'oak-format/engine/model/shapes.js';
import { geometryParams } from 'oak-format/engine/render/shape-geometry.js';
import type { Turn } from 'oak-format/engine/render/turn.js';
import { turnOf, type TurnedFigure } from 'oak-format/engine/render/turned.js';
import { docKind, langOf, measureNode } from 'oak-format/engine/size/node.js';
import { readShape, shapeMetrics } from 'oak-format/engine/size/shape.js';
import { wordsIn } from 'oak-format/engine/words.js';
import { currentResolved } from '../../store/doc';
import { idOf } from './dom';
import { rectOf, turnedOf, type Turned } from './turn';

/** What draws the outline of an element, measured as the renderers do; none when its lines touch its box. */
function figureOf(doc: ResolvedDoc, id: string): TurnedFigure | undefined {
  const shape = findShape(doc, id);
  if (shape) {
    const kind = shapeKind(shape);
    const entry = BOXY_SHAPES.has(kind) && kind !== 'icon' ? undefined : catalogEntryOfShape(shape);
    if (!entry) return undefined;
    const params = geometryParams(entry, shape);
    return { geom: entry.geometry, params, fit: shapeMetrics(entry, readShape(kind, shape), params).fit };
  }
  const node = findNode(doc, id);
  const kind = docKind(doc);
  if (!node || !kind) return undefined;
  const it = wordsIn(langOf(doc), () => measureNode(kind, doc, node));
  if (it.kind === 'er') return it.metrics.chen ?? it.metrics;
  return it.kind === 'class' ? (it.metrics.label ?? it.metrics) : it.metrics;
}

/** How the router sees an element whose upright box is `box`, turned `angle` degrees: what the server will send for it. */
export const turnFor = (doc: ResolvedDoc, id: string, box: Box, angle: number): Turn | undefined => turnOf({ rotate: angle }, rectOf(box), figureOf(doc, id));

let measured: { doc: ResolvedDoc; outlines: Map<string, Turn['outline']> } | undefined;

/** An element as its connections see it: its box, its turn and the outline they touch once turned. */
export function bodyOf(el: Element): Turned {
  const box = turnedOf(el);
  const doc = currentResolved();
  if (!box.turn || !doc) return box;
  if (measured?.doc !== doc) measured = { doc, outlines: new Map() };
  const id = idOf(el);
  if (!measured.outlines.has(id)) measured.outlines.set(id, turnFor(doc, id, box, box.turn)?.outline);
  const outline = measured.outlines.get(id);
  return outline ? { ...box, outline } : box;
}
