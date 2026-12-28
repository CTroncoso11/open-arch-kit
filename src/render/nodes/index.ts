import type { Point } from 'oak-format/engine/model/model.js';
import { isObject, type Box, type JsonObject } from 'oak-format/engine/model/model.js';
import { catalogEntryOfShape, fallbackEntry } from 'oak-format/engine/model/catalog.js';
import { definitionsIn } from 'oak-format/engine/model/look/definitions.js';
import type { ResolvedDoc } from 'oak-format/engine/model/look/resolve.js';
import { findNode } from 'oak-format/engine/model/ops.js';
import { findShape, shapeBox, shapeKind } from 'oak-format/engine/model/shapes.js';
import { docKind, langOf, measureNode, sizeOf, type Measured } from 'oak-format/engine/size/node.js';
import { border, num, str } from 'oak-format/engine/size/read.js';
import { readShape, shapeMetrics, shapeSize, textShapeMetrics } from 'oak-format/engine/size/shape.js';
import { usedPaint } from 'oak-format/engine/render/body-paint.js';
import { angleOf, effectsOf, withEffects } from 'oak-format/engine/render/effects.js';
import type { Box as Frame } from 'oak-format/engine/render/geometry.js';
import type { NodeLook } from 'oak-format/engine/render/paint.js';
import { NO_ICONS } from 'oak-format/engine/render/pen.js';
import { geometryParams } from 'oak-format/engine/render/shape-geometry.js';
import { drawTableShape } from 'oak-format/engine/render/table-shape.js';
import { drawChartShape } from 'oak-format/engine/render/chart-shape.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import type { Effects } from 'oak-format/engine/specs/style.js';
import { wordsIn } from 'oak-format/engine/words.js';
import { archPaint, drawArchNode } from 'oak-format/engine/render/nodes/arch.js';
import { classPaint, drawClass } from 'oak-format/engine/render/nodes/class.js';
import { drawEntity, entityPaint } from 'oak-format/engine/render/nodes/er.js';
import { drawFlowNode, flowPaint } from 'oak-format/engine/render/nodes/flow.js';
import { drawFittedShape, drawTextShape, lineParams, shapeLook, type ShapeLook } from 'oak-format/engine/render/nodes/shape.js';
import { drawState, statePaint } from 'oak-format/engine/render/nodes/state.js';

/* One element of a document drawn alone, with the same code as the whole drawing, for whoever cannot wait for it. */

export interface Drawn {
  box: Box;
  markup: string;
  /** `data-rotate` of its group, when it is turned. */
  rotate?: number;
}

export interface DrawnShape extends Drawn {
  look: ShapeLook;
}

function drawn(effects: Effects, box: Box, drawing: string): Drawn {
  const rotate = angleOf(effects);
  return { box, markup: withEffects(effects, frame(box), drawing), ...(rotate === 0 ? {} : { rotate }) };
}

const frame = (b: Box): Frame => ({ x: b.x, y: b.y, width: b.w, height: b.h });

function partsOf(it: Measured, b: Frame, brand: boolean, datasets: Definitions['datasets']): [look: NodeLook, markup: string] {
  switch (it.kind) {
    case 'flow':
      return [flowPaint(it.node, it.metrics.geom), drawFlowNode(it.node, it.metrics, b, NO_ICONS, brand)];
    case 'architecture':
      return [archPaint(it.node), drawArchNode(it.node, it.metrics, b, NO_ICONS, brand, datasets)];
    case 'er':
      return [entityPaint(it.node, it.metrics), drawEntity(it.node, it.metrics, b)];
    case 'class':
      return [classPaint(it.node, it.metrics), drawClass(it.node, it.metrics, b)];
    case 'state':
      return [statePaint(it.node, it.metrics.geom), drawState(it.node, it.metrics, b)];
  }
}

const pinOf = (doc: JsonObject, id: string): Point | undefined => {
  const at = isObject(doc.positions) ? doc.positions[id] : undefined;
  return isObject(at) && typeof at.x === 'number' && typeof at.y === 'number' ? { x: at.x, y: at.y } : undefined;
};

/** A node where the document puts it; none when it has no position yet. Its icon is left out. */
export function drawNodeAlone(doc: ResolvedDoc, id: string): Drawn | undefined {
  const kind = docKind(doc);
  const at = pinOf(doc, id);
  const obj = kind && findNode(doc, id);
  if (!at || !obj) return undefined;
  return wordsIn(langOf(doc), () => {
    const it = measureNode(kind, doc, obj);
    const box = { ...at, ...sizeOf(it.metrics) };
    const [look, markup] = partsOf(it, frame(box), doc.iconColor === 'brand', definitionsIn(doc).datasets);
    const { attrs, defs } = usedPaint(look, markup);
    return drawn(it.node, box, attrs ? `<g${attrs}>${markup}${defs}</g>` : markup);
  });
}

/** A free shape that is neither an arrow nor an icon; none when the document does not have it. */
export function drawShapeAlone(doc: ResolvedDoc, id: string): DrawnShape | undefined {
  const obj = findShape(doc, id);
  if (!obj) return undefined;
  const kind = shapeKind(obj);
  const { x, y } = shapeBox(obj);
  const box = { x, y, ...shapeSize(kind, obj) };
  const effects = effectsOf(obj);
  const s = readShape(kind, obj);
  const stroke = border(obj);
  const entry = catalogEntryOfShape(obj) ?? fallbackEntry('free', kind);
  const params = lineParams(geometryParams(entry, obj), stroke.line);
  const done = (drawing: string): DrawnShape => ({ ...drawn(effects, box, drawing), look: shapeLook({ ...s, ...stroke, color: str(obj.color) }, kind === 'text' ? undefined : params) });
  if (kind === 'table' || kind === 'list') return done(drawTableShape(obj, frame(box), definitionsIn(doc).datasets));
  if (kind === 'chart') return done(drawChartShape(doc, obj, frame(box)).svg);
  if (kind === 'text') return done(drawTextShape({ ...s, radius: num(obj.radius) }, textShapeMetrics(s).lines, frame(box)));
  const { fit, blocks } = shapeMetrics(entry, s, params);
  return done(drawFittedShape(s, { fit, blocks, geom: entry.geometry, params }, frame(box)));
}
