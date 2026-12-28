import type { Point } from 'oak-format/engine/model/model.js';
import { shape } from './dom';

/** Ends are circles, bends diamonds, slidable segments pills along the segment, "add a bend" points small dots. */
export type MarkKind = 'end' | 'via' | 'seg' | 'mid';

/**
 * Visible mark of a route handle, drawn in screen pixels (scaled by `--u`) and deaf to the pointer: the hit target
 * drawn just before it takes the events, and CSS styles the mark while that target is hovered.
 */
export function drawMark(target: SVGGElement, kind: MarkKind, p: Point, vertical = false): void {
  const k = shape(shape(target, 'g', { class: `rm rm-${kind}`, transform: `translate(${p.x} ${p.y})` }), 'g', { class: 'rk' });
  switch (kind) {
    case 'end':
      shape(k, 'circle', { r: 6 });
      return;
    case 'mid':
      shape(k, 'circle', { r: 3.5 });
      return;
    case 'via':
      shape(k, 'rect', { x: -4.5, y: -4.5, width: 9, height: 9, rx: 1.5, transform: 'rotate(45)' });
      return;
    case 'seg':
      shape(k, 'rect', { x: -8, y: -3.5, width: 16, height: 7, rx: 3.5, ...(vertical ? { transform: 'rotate(90)' } : {}) });
  }
}

/** Route handle: an invisible hit target (class `cls`, 24 screen px wide, 44 on touch) under its visible mark. */
export function drawGrip(
  target: SVGGElement,
  grip: { cls: string; kind: MarkKind; at: Point; title: string; data: Record<string, string | number>; vertical?: boolean },
): SVGElement {
  const hit = shape(target, 'circle', { cx: grip.at.x, cy: grip.at.y, class: grip.cls, ...grip.data });
  shape(hit, 'title', {}).textContent = grip.title;
  drawMark(target, grip.kind, grip.at, grip.vertical);
  return hit;
}
