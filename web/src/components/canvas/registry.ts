import type { Box, Point } from 'oak-format/engine/model/model.js';

export interface CanvasHandle {
  /** The visually editable drawing (flow, architecture, ER, class, state in .json/.oak) currently shown, if any. */
  svg: () => SVGSVGElement | undefined;
  /** SVG point under the centre of the visible stage. */
  centerPoint: () => Point | undefined;
  /** Optional members are left out by test doubles. Last pointer position over the drawing (file coordinates); undefined once it left the canvas. */
  pointer?: () => Point | undefined;
  /** Aborts a running drag/connect gesture; false when none was running. */
  cancelGesture: () => boolean;
  /** Gives the keyboard to the drawing, so canvas keys act on the selection. */
  focus?: () => void;
  /** Moves the view by screen pixels. */
  panBy?: (dx: number, dy: number) => void;
  /** Brings a box (file coordinates) into view. */
  reveal: (box: Box) => void;
  /** Pans and zooms so the box fills the view with a margin, never above 100%. */
  fitBox?: (box: Box) => void;
  /** After the render that shows `ids`: pans to them if they are off screen, then runs `then`. */
  follow?: (ids: string[], then?: (svg: SVGSVGElement) => void) => void;
  /** Grows the visible editor page around a ghost box in file coordinates; undefined restores it unless kept for a create. */
  holdPage?: (ghost: Box | undefined, keep?: boolean) => void;
  /** Fits the whole drawing after the next render (auto-layout). */
  fitAfterRender?: () => void;
}

let active: CanvasHandle | undefined;

export const activeCanvas = (): CanvasHandle | undefined => active;

export function setActiveCanvas(handle: CanvasHandle | undefined): void {
  active = handle;
}
