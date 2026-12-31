import type { Point } from 'oak-format/engine/model/model.js';
import { CLS } from './svg-names';

/** Where SVG user point (0,0) lands in the frame, and how many screen pixels one user unit takes. */
export interface ScreenOrigin {
  x: number;
  y: number;
  s: number;
}

export function originOnScreen(doc: Document): ScreenOrigin | undefined {
  const svg = doc.querySelector<SVGSVGElement>(`.${CLS.sheet} svg[viewBox]`);
  const vb = svg?.viewBox.baseVal;
  const rect = svg?.getBoundingClientRect();
  if (!vb || !rect || vb.width === 0 || rect.width === 0) return undefined;
  const s = rect.width / vb.width;
  return { x: rect.left - vb.x * s, y: rect.top - vb.y * s, s };
}

const SCALE_EPSILON = 1e-6;

/** Zoom factor that brings one user unit back to its previous on-screen size (1 when unchanged). */
export const keepScale = (before: ScreenOrigin, now: ScreenOrigin): number => (Math.abs(now.s - before.s) > SCALE_EPSILON ? before.s / now.s : 1);

/** Pan that puts user point (0,0) back where it was on screen. */
export const keepOrigin = (before: ScreenOrigin, now: ScreenOrigin): Point => ({ x: before.x - now.x, y: before.y - now.y });
