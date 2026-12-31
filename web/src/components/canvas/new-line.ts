import { z } from 'zod';
import { GRAPH_KEYS } from 'oak-format/engine/model/graph-keys.js';
import { lookAlone } from 'oak-format/engine/model/look/resolve.js';
import { findNode, graphKind } from 'oak-format/engine/model/ops.js';
import { opacityAttr } from 'oak-format/engine/render/effects.js';
import { roundedPathData, type Point } from 'oak-format/engine/render/geometry.js';
import { aheadGlyph, shortenLine, underHead } from 'oak-format/engine/render/line-ends.js';
import { openHead, openMarker } from 'oak-format/engine/render/open-head.js';
import { FORMAT_FIVE } from 'oak-format/engine/model/look/rules.js';
import { drawnMarkerId, markerDef, markerGlyph } from 'oak-format/engine/render/markers.js';
import { HEAD, KIND_COLOR, SHAPE_WIDTH, WEIGHT_WIDTH, edgeLook, headScale, isWide, paintHex, weightPx } from 'oak-format/engine/render/paint.js';
import { arrowStroke, shapeLook } from 'oak-format/engine/render/nodes/shape.js';
import { border } from 'oak-format/engine/size/read.js';
import { DashSchema, EdgeLineSchema, EdgeMarkerSchema, EdgeRouteSchema, EdgeWeightSchema, HeadSizeSchema, OpacitySchema, PaintSchema } from 'oak-format/engine/specs/style.js';
import { currentDefinitions, currentDoc, currentResolved } from '../../store/doc';
import type { ArrowEnd } from './shape-dom';
import { CLS } from './svg-names';

const LineLookSchema = z.object({
  route: EdgeRouteSchema.optional(),
  line: EdgeLineSchema.optional(),
  dash: DashSchema.optional(),
  weight: EdgeWeightSchema.optional(),
  opacity: OpacitySchema.optional(),
  color: PaintSchema.optional(),
  start: EdgeMarkerSchema.optional(),
  end: EdgeMarkerSchema.optional(),
  headSize: HeadSizeSchema.optional(),
});
type LineLook = z.infer<typeof LineLookSchema>;

/** What the styles of the file give to a connection, or to a free arrow, that is not in it yet. */
export function newLineLook(free: boolean): LineLook {
  const doc = currentDoc();
  const kind = doc && graphKind(doc);
  const list = free ? 'shapes' : kind && GRAPH_KEYS[kind].edges;
  if (!doc || !list) return {};
  const made = lookAlone(doc, list, free ? { kind: 'arrow', route: 'ortho' } : {}, currentDefinitions())[list];
  const look = LineLookSchema.safeParse(Array.isArray(made) ? made[0] : undefined);
  return look.success ? look.data : {};
}

/** The new line as path data, as the drawing writes it. */
export const linePath = (points: Point[], free: boolean): string => (free ? roundedPathData(points, 0) : roundedPathData(points));

/** The width that a wide border takes outside its box, where the lines stop. */
function borderOf(id: string): number {
  const doc = currentResolved();
  const weight = border((doc && findNode(doc, id)) ?? {}).weight;
  return isWide(weight) ? weight / 2 : 0;
}

type Ends = Pick<LineLook, ArrowEnd>;

/** Whether an end is the open head that the drawing has from format 5. */
const isOpen = (marker: string | undefined): boolean => marker === 'open' && Number(currentDoc()?.format) >= FORMAT_FIVE;
const underOf = (head: Parameters<typeof underHead>[0], look: LineLook, width: number): number =>
  isOpen(head) ? openHead(width, look.headSize).under : underHead(head, look.weight, look.headSize);

/** The heads written in `ends`, drawn ahead of a line that stops short of its tips. */
function heads(ends: Ends, prefix: string, color: string, look: LineLook, width: number, short: { start: number; end: number }): { defs: string; marks: string[] } {
  const scale = headScale(look.weight, look.headSize);
  const defs: string[] = [];
  const marks = (['start', 'end'] as const).flatMap((which) => {
    const marker = ends[which];
    if (marker === undefined) return [];
    if (isOpen(marker)) {
      const { id, svg } = openMarker(prefix, { width, headSize: look.headSize, color }, short[which]);
      defs.push(svg);
      return [`marker-${which}:url(#${id})`];
    }
    const glyph = markerGlyph(marker);
    if (!glyph) return [`marker-${which}:none`];
    const id = drawnMarkerId(prefix, marker, look.color, scale, short[which], look.headSize);
    defs.push(markerDef(id, aheadGlyph(glyph, short[which], scale), 'oak-mk-tone', `color:${color}`, scale, look.headSize));
    return [`marker-${which}:url(#${id})`];
  });
  return { defs: defs.join(''), marks };
}

const defsOf = (markup: string): string => (markup === '' ? '' : `<defs>${markup}</defs>`);
const styleOf = (parts: string[]): string => (parts.length === 0 ? '' : ` style="${parts.join(';')}"`);

/** The class of the line of a relation, whose ends are part of its notation. */
const RELATION_CLASS: Partial<Record<string, string>> = { er: 'er-line er-tone-base', class: 'cls-line cls-tone' };

/** Inside of the group of a new connection, as the server will draw it. The line goes first: who looks for it takes the first path. */
export function drawConnection(points: Point[], from: string, to: string, look: LineLook): string {
  const doc = currentDoc();
  const relation = RELATION_CLASS[(doc && graphKind(doc)) ?? ''];
  const kind = relation === undefined ? 'flow' : 'plain';
  const ends: Ends = relation === undefined ? look : {};
  const head = HEAD[kind];
  const width = weightPx(look.weight ?? 'normal', WEIGHT_WIDTH);
  const line = shortenLine(
    points,
    { back: borderOf(from), under: underOf(ends.start, look, width) },
    { back: borderOf(to), under: underOf(ends.end ?? (head === 'none' ? undefined : `kind-${head}`), look, width) },
  );
  const paint = edgeLook({ ...look, kind }, line.end);
  const { defs, marks } = heads(ends, 'oak-echo', paintHex(look.color) ?? KIND_COLOR[kind], look, width, line);
  const own = paint.style.replace(/^ style="|"$/g, '');
  const cls = [relation ?? 'e-flow', paint.cls].filter(Boolean).join(' ');
  return `<path class="${cls}"${styleOf([...(own ? [own] : []), ...marks])} d="${linePath(line.points, false)}"${opacityAttr(look.opacity)}/><path class="${CLS.hit}" d="${linePath(points, false)}"/>${defsOf((paint.marker?.svg ?? '') + defs)}`;
}

/** A new free arrow: the look of its group and what is inside. */
export function drawArrow(points: Point[], look: LineLook): { cls: string; style: string; markup: string } {
  const ends: Ends = { end: 'arrow', ...look };
  const width = weightPx(look.weight ?? 'normal', SHAPE_WIDTH);
  const line = shortenLine(points, { back: 0, under: underOf(ends.start, look, width) }, { back: 0, under: underOf(ends.end, look, width) });
  const { defs, marks } = heads(ends, 'oak-echo-arrow', 'var(--sh)', look, width, line);
  const stroke = arrowStroke(look, look.line === 'solid' ? undefined : look.line);
  const dash = stroke.dash ? ` stroke-dasharray="${stroke.dash}"` : '';
  const markup = `<path class="sh-body" d="${linePath(line.points, true)}" fill="none"${styleOf([...(stroke.width === undefined ? [] : [`stroke-width:${stroke.width}`]), ...stroke.style, ...marks])} stroke-linejoin="round" stroke-linecap="round"${dash}${opacityAttr(look.opacity)}/>${defsOf(defs)}`;
  return { ...shapeLook({ kind: 'arrow', color: look.color, weight: look.weight }), markup };
}
