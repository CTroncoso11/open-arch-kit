import type { Vocab } from '../../../api/schemas';
import { animationTexts } from 'oak-format/engine/i18n/animation.js';
import { AnimateSchema, type AnimateSpec, type AnimateStep, type TimelineStep } from 'oak-format/engine/motion/types.js';
import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import { docKind, findLane, zoneMembers } from 'oak-format/engine/model/ops.js';
import { isPartKind, PARTS } from '../../../spec/parts';
import { strings } from '../../../spec/parts/common';
import { refNamer, type Values } from '../../inspector/refs';
import { idOf, shape } from '../dom';
import { edgeLine } from '../edge-geometry';
import { clearLayer } from '../overlay';
import { refElements } from '../presence-layer';
import { traceOutline } from '../trace';
import { type Selection, selectionParts } from '../../../store/selected';
import { linesOf } from './targets';
import { CLS } from '../svg-names';

const { panel, actions } = animationTexts();

export type StepElements = Pick<AnimateStep, 'ids' | 'edges'>;

/** The `animate` block of a diagram; empty when there is none or its code is wrong. */
export function animateOf(block: Json | undefined): AnimateSpec {
  const parsed = AnimateSchema.safeParse(block);
  return parsed.success ? parsed.data : {};
}

const drawnNode = (svg: SVGSVGElement | undefined, key: string): Element | undefined => svg && refElements(svg, key).find((el) => el.classList.contains(CLS.node));

/** What a new step made from the canvas selection holds: its nodes (those of a zone or lane too), and its connections with the boxes that they join. */
export function elementsOf(doc: JsonObject, sel: Selection): StepElements | undefined {
  if (sel.kind === 'lane') {
    const ids = strings(findLane(doc, sel.id)?.nodes);
    return ids.length > 0 ? { ids } : undefined;
  }
  const { nodes, zones, edges } = selectionParts(sel);
  const lines = linesOf(doc, edges);
  const ids = [...new Set([...nodes, ...zones.flatMap((id) => zoneMembers(doc, id)?.nodes ?? []), ...lines.flatMap(({ from, to }) => [from, to])])];
  return ids.length > 0 ? { ids, ...(lines.length > 0 ? { edges: lines } : {}) } : undefined;
}

/** The selection that shows a step on the canvas. */
export function selectionOfStep(step: StepElements, svg: SVGSVGElement | undefined): Selection {
  return {
    kind: 'node',
    ids: (step.ids ?? []).map((key) => {
      const el = drawnNode(svg, key);
      return el ? idOf(el) : key;
    }),
  };
}

export interface StepName {
  text: string;
  missing: boolean;
}

export function stepNames(step: AnimateStep, nameOf: (key: string) => string | undefined): StepName[] {
  const name = (id: string): string => nameOf(id) ?? panel.missing(id);
  const known = (id: string): boolean => nameOf(id) !== undefined;
  const edges = step.edges ?? [];
  const ends = new Set(edges.flatMap((e) => [e.from, e.to]));
  return [
    ...(step.ids ?? []).filter((id) => !ends.has(id)).map((id) => ({ text: name(id), missing: !known(id) })),
    ...edges.map((e) => ({ text: panel.link(name(e.from), name(e.to)), missing: !known(e.from) || !known(e.to) })),
  ];
}

/** The elements of a step in words, or its text when it has none; its place when it has nothing. */
export const stepTitle = (step: AnimateStep, n: number, names: readonly { text: string }[]): string => names.map((e) => e.text).join(', ') || step.label || actions.newStepLabel(n);

/** Names the elements of the steps as the diagram shows them; undefined for one that is not in it any more. */
export function elementNamer(doc: JsonObject, vocab: Vocab | undefined, svg: SVGSVGElement | undefined, values?: Values): (key: string) => string | undefined {
  const kind = docKind(doc);
  if (!isPartKind(kind)) {
    const known = refNamer(doc, vocab, values);
    return (key) => known(key) ?? (drawnNode(svg, key) ? key : undefined);
  }
  return (key) => {
    const el = drawnNode(svg, key);
    return el && (PARTS[kind].name(doc, idOf(el)) || key);
  };
}

/** Outlines on the canvas what a step shows; `undefined` takes the outlines away. */
export function outlineStep(svg: SVGSVGElement, step: TimelineStep | undefined): void {
  const l = clearLayer(svg, 'drop');
  if (!step) return;
  for (const key of step.nodes) {
    const el = drawnNode(svg, key);
    if (el) traceOutline(l, svg, el, 'tgt');
  }
  for (const index of step.edges) {
    const d = edgeLine(svg, index)?.getAttribute('d');
    if (d) shape(l, 'path', { d, class: 'tgt' });
  }
}
