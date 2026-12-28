import type { ScreenOrigin } from './origin';

export interface DotGrid {
  /** Screen pixels between dots. */
  gap: number;
  /** Where the point (0,0) of the drawing is; a dot always falls on it. */
  x: number;
  y: number;
}

/** Two steps of the snap grid. */
const STEP = 16;
/** Screen pixels: closer dots look like a grey sheet. */
const MIN_GAP = 12;

export function dotGrid({ x, y, s }: ScreenOrigin): DotGrid {
  const scaled = STEP * s;
  const doublings = Math.max(0, Math.ceil(Math.log2(MIN_GAP / scaled)));
  return { gap: scaled * 2 ** doublings, x, y };
}

/** Lays the dots of the stage under the drawing, so they pan and zoom with it; none without a drawing to follow. */
export function paintDots(stage: HTMLElement, origin: ScreenOrigin | undefined): void {
  stage.classList.toggle('oak-dots', origin !== undefined);
  if (!origin) return;
  const { gap, x, y } = dotGrid(origin);
  stage.style.backgroundSize = `${gap}px ${gap}px`;
  stage.style.backgroundPosition = `${x - gap / 2}px ${y - gap / 2}px`;
}
