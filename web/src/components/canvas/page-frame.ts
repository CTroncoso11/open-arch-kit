import type { Box } from 'oak-format/engine/model/model.js';
import { pageBounds, sheetWidth } from 'oak-format/engine/render/page.js';
import { CLS } from './svg-names';

const SAME = 0.5;

/** The frame of the visible drawing: viewBox origin and size in file coordinates. */
export function frameOf(svg: SVGSVGElement): Box | undefined {
  const parts = (svg.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  const [x, y, w, h] = parts;
  if (parts.length !== 4 || x === undefined || y === undefined || w === undefined || h === undefined) return undefined;
  if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return undefined;
  return { x, y, w, h };
}

/** Resizes the visible drawing and its white sheet as the renderer would for that frame. */
export function setFrame(svg: SVGSVGElement, frame: Box): void {
  svg.setAttribute('viewBox', `${frame.x} ${frame.y} ${frame.w} ${frame.h}`);
  svg.setAttribute('width', String(frame.w));
  svg.setAttribute('height', String(frame.h));
  const sheet = svg.closest<HTMLElement>(`.${CLS.sheet}`);
  if (sheet) sheet.style.width = `${sheetWidth(frame.w)}px`;
}

const sameFrame = (a: Box, b: Box): boolean =>
  Math.abs(a.x - b.x) < SAME && Math.abs(a.y - b.y) < SAME && Math.abs(a.w - b.w) < SAME && Math.abs(a.h - b.h) < SAME;

interface Held {
  /** The page bounds the rendered document had before growing for a ghost. */
  base: Box;
  /** The page bounds currently shown on screen. */
  frame: Box;
  /** Ghost the page is holding room for; undefined once the menu closed to create its node. */
  ghost: Box | undefined;
}

/**
 * On-screen only page growth for the "what comes next" ghost: grows the visible frame to hold it, restores it when the
 * menu closes, and keeps the shown frame when the created node's render arrives so the page does not resize twice.
 */
export class PageFrameHold {
  private held: Held | undefined;

  constructor(
    private readonly pageSvg: () => SVGSVGElement | undefined,
    private readonly apply: (svg: SVGSVGElement, frame: Box) => void,
  ) {}

  hold(ghost: Box | undefined, keep = false): void {
    const svg = this.pageSvg();
    if (!svg) return;
    const held = this.held;
    if (ghost === undefined) {
      if (!held) return;
      if (keep) {
        held.ghost = undefined;
        return;
      }
      this.held = undefined;
      const current = frameOf(svg);
      if (current && !sameFrame(current, held.base)) this.apply(svg, held.base);
      return;
    }
    const current = frameOf(svg);
    if (!current) return;
    const base = held?.ghost !== undefined ? held.base : current;
    const frame = pageBounds(base, ghost);
    this.held = { base, frame, ghost };
    if (!sameFrame(current, frame)) this.apply(svg, frame);
  }

  /**
   * A fresh render replaces the sheet: show the already-held page first (or the new ghost's). Returns the natural frame
   * to slide to with `settle` when the created node's render has a different page size.
   */
  adopt(svg: SVGSVGElement): Box | undefined {
    const held = this.held;
    if (!held) return undefined;
    const natural = frameOf(svg);
    if (!natural) {
      this.held = undefined;
      return undefined;
    }
    if (held.ghost !== undefined) {
      const frame = pageBounds(natural, held.ghost);
      this.held = { base: natural, frame, ghost: held.ghost };
      if (!sameFrame(natural, frame)) setFrame(svg, frame);
      return undefined;
    }
    this.held = undefined;
    if (sameFrame(natural, held.frame)) return undefined;
    setFrame(svg, held.frame);
    return natural;
  }

  /** Slides the sheet from the held frame `adopt` showed first to the created node's natural frame. */
  settle(svg: SVGSVGElement, frame: Box): void {
    this.apply(svg, frame);
  }

  get frame(): Box | undefined {
    return this.held?.frame;
  }

  clear(): void {
    this.held = undefined;
  }
}
