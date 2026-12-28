import { convertTexts } from '../../i18n/convert.js';
import type { EdgeMarker } from 'oak-format/engine/model/kinds.js';
import { takeId } from 'oak-format/engine/model/ids.js';
import { paintHex, weightPx } from 'oak-format/engine/render/paint.js';
import type { EdgeKind, EdgeMotion, EdgeStyle, EdgeWeightName } from 'oak-format/engine/types.js';
import { MERMAID_DASH, type Losses } from '../shared.js';
import { type LookMode, type MermaidIds, quote, routeLoss } from './common.js';

/* The connections of a flowchart: their arrow, and the statements that dress it. */

export interface FlowchartEdge extends EdgeStyle, EdgeMotion {
  from: string;
  to: string;
  kind: EdgeKind;
  label?: string | undefined;
}

const ARROWS: Record<EdgeKind, { arrow: string; loss?: 'proposed' | 'risk' | 'async' | 'message' }> = {
  flow: { arrow: '-->' },
  sync: { arrow: '-->' },
  both: { arrow: '<-->' },
  ret: { arrow: '-.->' },
  plain: { arrow: '---' },
  prop: { arrow: '-.->', loss: 'proposed' },
  risk: { arrow: '==>', loss: 'risk' },
  async: { arrow: '-->', loss: 'async' },
  message: { arrow: '-.->', loss: 'message' },
  association: { arrow: '---' },
};

interface Ends {
  start: EdgeMarker;
  end: EdgeMarker;
}
type Written = { [key in keyof Ends]?: EdgeMarker | undefined } & { kind: EdgeKind };

const HEADS: Partial<Record<EdgeMarker, [start: string, end: string]>> = { none: ['', ''], arrow: ['<', '>'], 'circle-filled': ['o', 'o'], cross: ['x', 'x'] };

const kindEnds = (kind: EdgeKind): Ends => ({ start: kind === 'both' ? 'arrow' : 'none', end: kind === 'plain' || kind === 'association' ? 'none' : 'arrow' });
/** Mermaid has a head at the end, or the same one at both ends. */
const hasArrow = ({ start, end }: Ends): boolean => HEADS[start] !== undefined && HEADS[end] !== undefined && (start === 'none' || start === end);

/** The ends of the arrow that Mermaid gets, which are those of the connection when it has them. */
export function linkEnds({ kind, start, end }: Written): Ends {
  const usual = kindEnds(kind);
  const wanted: Ends = { start: start ?? usual.start, end: end ?? usual.end };
  return [wanted, { ...wanted, start: 'none' as const }].find(hasArrow) ?? usual;
}

type Stroke = 'solid' | 'dashed' | 'thick';

const STROKES: Record<Stroke, { bare: string; headed: string }> = {
  solid: { bare: '---', headed: '--' },
  dashed: { bare: '-.-', headed: '-.-' },
  thick: { bare: '===', headed: '==' },
};

const WIDTH_PX: Record<EdgeWeightName, number> = { thin: 1, normal: 1.5, thick: 3 };

/** Its own dash wins over the line, so that one does not count. */
const lineOf = (e: EdgeStyle): EdgeStyle['line'] => (e.dash ? undefined : e.line);

function styledArrow(e: FlowchartEdge, losses: Losses): string {
  const line = lineOf(e) ?? (e.kind === 'ret' || e.kind === 'prop' ? 'dashed' : 'solid');
  const stroke: Stroke = line !== 'solid' ? 'dashed' : e.weight === 'thick' ? 'thick' : 'solid';
  if (e.kind === 'async') losses.add(convertTexts().toFlow.async);
  if ((e.kind === 'prop' || e.kind === 'risk') && e.color === undefined) losses.add(convertTexts().toFlow.ownColor(e.kind));
  const { start, end } = linkEnds(e);
  const { bare, headed } = STROKES[stroke];
  return end === 'none' ? bare : `${HEADS[start]?.[0] ?? ''}${headed}${HEADS[end]?.[1] ?? ''}`;
}

function arrowOf(e: FlowchartEdge, losses: Losses): string {
  if (lineOf(e) !== undefined || e.weight !== undefined || e.start !== undefined || e.end !== undefined) return styledArrow(e, losses);
  const base = ARROWS[e.kind];
  if (base.loss) losses.add(convertTexts().toFlow[base.loss]);
  return base.arrow;
}

const losesEnds = (e: FlowchartEdge): boolean => {
  const { start, end } = linkEnds(e);
  return (e.start ?? start) !== start || (e.end ?? end) !== end;
};

function linkCss(e: EdgeStyle): string {
  const hex = paintHex(e.color);
  const dash = e.dash?.join(' ') ?? (e.line === 'dotted' ? MERMAID_DASH.dotted : undefined);
  return [hex && `stroke:${hex}`, e.weight && `stroke-width:${weightPx(e.weight, WIDTH_PX)}px`, dash && `stroke-dasharray:${dash}`, e.opacity !== undefined && `opacity:${e.opacity}`].filter(Boolean).join(',');
}

/** The dashes that move are the only movement of a connection in Mermaid, and need a name for it. */
export const movesDashes = ({ motion }: { motion?: unknown }): boolean => motion === 'dashes';

export interface FlowchartLinks {
  links: string[];
  /** They go after the styles of the boxes. */
  styles: string[];
}

/** A connection as its statement, and `linkStyle n …` with what its arrow does not say (n = its order among the links). */
export function flowchartLinks(edges: readonly FlowchartEdge[], ids: MermaidIds, losses: Losses, mode: LookMode): FlowchartLinks {
  const used = new Set(ids.all());
  const moves: string[] = [];
  const links = edges.map((e) => {
    const arrow = arrowOf(e, losses);
    routeLoss(e.route, losses, mode);
    if (mode !== 'styles' && losesEnds(e)) losses.add(convertTexts().toMermaid.ends);
    let name = '';
    if (mode === 'styles' && movesDashes(e)) {
      name = takeId('e', used, '_');
      moves.push(`${name}@{ ${e.speed === 'fast' || e.speed === 'slow' ? `animation: ${e.speed}` : 'animate: true'} }`);
    }
    return `${ids.get(e.from)} ${name && `${name}@`}${arrow}${e.label ? `|${quote(e.label)}|` : ''} ${ids.get(e.to)}`;
  });
  const styles = edges.flatMap((e, i) => {
    const css = linkCss(e);
    return css === '' ? [] : [`linkStyle ${i} ${css}`];
  });
  return { links, styles: [...styles, ...moves] };
}
