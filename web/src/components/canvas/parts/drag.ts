import type { Point } from 'oak-format/engine/model/model.js';
import { groups, idOf, inBox } from '../dom';
import { layer } from '../overlay';
import { seenBox } from '../turn';

export interface Lifted {
  el: SVGGElement;
  transform: string | null;
}

/** Elements that follow the pointer during a drag (with the selection outline); restore puts them back. */
export class Lift {
  private readonly items: Lifted[];

  constructor(
    private readonly svg: SVGSVGElement,
    els: readonly SVGGElement[],
  ) {
    this.items = els.map((el) => ({ el, transform: el.getAttribute('transform') }));
    for (const it of this.items) it.el.classList.add('oak-moving');
  }

  shift(dx: number, dy: number): void {
    const tr = `translate(${dx} ${dy})`;
    for (const it of this.items) it.el.setAttribute('transform', it.transform ? `${it.transform} ${tr}` : tr);
    layer(this.svg, 'sel').setAttribute('transform', tr);
  }

  /** Ends the drag look; the transforms stay until the re-rendered sheet replaces them. */
  drop(): void {
    for (const it of this.items) it.el.classList.remove('oak-moving');
  }

  restore(): void {
    for (const it of this.items) {
      it.el.classList.remove('oak-moving');
      if (it.transform) it.el.setAttribute('transform', it.transform);
      else it.el.removeAttribute('transform');
    }
    layer(this.svg, 'sel').removeAttribute('transform');
  }
}

/** Smallest part group seen under `p` whose path passes `accept`. */
export function partAt(svg: SVGSVGElement, p: Point, accept: (path: string) => boolean): SVGGElement | undefined {
  let best: SVGGElement | undefined;
  let area = Infinity;
  for (const g of groups(svg, 'oak-node')) {
    const b = seenBox(g);
    if (inBox(p, b) && b.w * b.h < area && accept(idOf(g))) {
      best = g;
      area = b.w * b.h;
    }
  }
  return best;
}

/** Index where a dragged item lands among sibling boxes laid out along one axis (by their centres). */
export function slotAmong(centres: readonly number[], v: number): number {
  const i = centres.findIndex((c) => v < c);
  return i < 0 ? centres.length : i;
}
