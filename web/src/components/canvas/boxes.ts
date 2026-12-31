import type { Box } from 'oak-format/engine/model/model.js';
import { useCanvas } from '../../store/canvas';
import { groupOf, groups, idOf } from './dom';
import { bodyOf } from './drawn-turn';
import { activeCanvas } from './registry';
import { shapeEl } from './shape-dom';
import { dressOf, seen, seenBox, type Turned } from './turn';
import { CLS } from './svg-names';

/** Node and zone/lane boxes of the current drawing, as the ops expect them for pinning. */
export function allBoxes(): Record<string, Box> {
  const { nodeBoxes, groupBoxes } = useCanvas.getState();
  return { ...groupBoxes, ...nodeBoxes };
}

/** Box and turn of a node or a free shape of the current drawing. */
export function elementBody(id: string): Turned | undefined {
  const svg = activeCanvas()?.svg();
  const el = svg && (shapeEl(svg, id) ?? groupOf(svg, CLS.node, id));
  return el ? bodyOf(el) : useCanvas.getState().nodeBoxes[id];
}

/** Upright box a node or a free shape takes in the current drawing, once turned. */
export function elementBox(id: string): Box | undefined {
  const body = elementBody(id);
  return body && seen(body);
}

/** The boxes of the nodes where they are seen, each with the room that it takes on the page. */
export function seenNodeBoxes(svg: SVGSVGElement): Record<string, Box> {
  const moved = groups(svg, CLS.node).filter((g) => g.hasAttribute('data-rotate') || dressOf(g));
  return { ...useCanvas.getState().nodeBoxes, ...Object.fromEntries(moved.map((g) => [idOf(g), seenBox(g)])) };
}
