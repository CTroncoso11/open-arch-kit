import { useEffect, useState } from 'react';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { errorText } from '../../api/errors';
import { drawing } from '../../drawing/index';
import { CLS } from '../canvas/svg-names';

/* The drawing of one element, made by the engine that draws the diagrams. */

/** More than the elements that are offered at once, the ready ones and those of a file: with fewer, each look at the palette would draw all of them again. */
const KEPT = 400;
const kept = new Map<string, Promise<string>>();

function draw(text: string): Promise<string> {
  const known = kept.get(text);
  if (known) {
    // The last one used is the last one to go.
    kept.delete(text);
    kept.set(text, known);
    return known;
  }
  const asked = drawing.sheet({ file: 'element.json', text, format: 'svg', options: { background: 'transparent' } }).then(({ svg }) => svg);
  kept.set(text, asked);
  asked.catch(() => kept.delete(text));
  const [oldest] = kept.keys();
  if (kept.size > KEPT && oldest !== undefined) kept.delete(oldest);
  return asked;
}

export interface ElementDrawing {
  svg?: string;
  error?: string;
}

/** The last good drawing stays until the next one is ready. */
export function useElementSvg(doc: JsonObject): ElementDrawing {
  const [drawn, setDrawn] = useState<ElementDrawing>({});
  const text = JSON.stringify(doc);
  useEffect(() => {
    let isHere = true;
    draw(text).then(
      (svg) => isHere && setDrawn({ svg }),
      (err: unknown) => isHere && setDrawn(({ svg }) => ({ ...(svg === undefined ? {} : { svg }), error: errorText(err) })),
    );
    return () => {
      isHere = false;
    };
  }, [text]);
  return drawn;
}

export interface SvgBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const FIRST_BOX = new RegExp(`<g [^>]*\\bclass="[^"]*\\b${CLS.node}\\b[^>]*>`);

/** Where the box of the element is in its drawing. */
export function boxIn(svg: string): SvgBox | undefined {
  const tag = FIRST_BOX.exec(svg)?.[0];
  const read = (key: string): number => Number(new RegExp(`\\bdata-${key}="(-?[\\d.]+)"`).exec(tag ?? '')?.[1] ?? NaN);
  const box = { x: read('x'), y: read('y'), w: read('w'), h: read('h') };
  return Object.values(box).every(Number.isFinite) ? box : undefined;
}

/** The same drawing, looking only at a piece of it and as big as what holds it. */
export function framed(svg: string, view: SvgBox): string {
  return svg.replace(/<svg\b[^>]*>/, (tag) => `${tag.replace(/\s(?:viewBox|width|height|style|preserveAspectRatio)="[^"]*"/g, '').slice(0, -1)} viewBox="${view.x} ${view.y} ${view.w} ${view.h}" width="100%" height="100%">`);
}
