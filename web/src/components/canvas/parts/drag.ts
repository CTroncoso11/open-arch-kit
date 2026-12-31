import type { Point } from 'oak-format/engine/model/model.js';
import { groups, idOf, smallestAt } from '../dom';
import { layer } from '../overlay';
import { seenBox } from '../turn';
import { CLS } from '../svg-names';
import { resetTransform, shifted } from '../shifted';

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
    for (const it of this.items) it.el.classList.add(CLS.moving);
  }

  shift(dx: number, dy: number): void {
    for (const it of this.items) it.el.setAttribute('transform', shifted(it.transform, dx, dy));
    layer(this.svg, 'sel').setAttribute('transform', shifted(null, dx, dy));
  }

  /** Ends the drag look; the transforms stay until the re-rendered sheet replaces them. */
  drop(): void {
    for (const it of this.items) it.el.classList.remove(CLS.moving);
  }

  restore(): void {
    for (const it of this.items) {
      it.el.classList.remove(CLS.moving);
      resetTransform(it.el, it.transform);
    }
    layer(this.svg, 'sel').removeAttribute('transform');
  }
}

/** Smallest part group seen under `p` whose path passes `accept`. */
export function partAt(svg: SVGSVGElement, p: Point, accept: (path: string) => boolean): SVGGElement | undefined {
  return smallestAt(groups(svg, CLS.node), p, (g) => accept(idOf(g)), seenBox);
}

/** Index where a dragged item lands among sibling boxes laid out along one axis (by their centres). */
export function slotAmong(centres: readonly number[], v: number): number {
  const i = centres.findIndex((c) => v < c);
  return i < 0 ? centres.length : i;
}
