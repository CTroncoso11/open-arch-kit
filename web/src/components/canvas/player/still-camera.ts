import { SVGNS } from '../dom';

/**
 * The walkthrough of a file goes near each step. Here the drawing plays where the canvas has it, all of it in sight, and it stays
 * there; the camera of the actions, which somebody wrote, still moves.
 */
export function stillCamera(root: ShadowRoot | SVGSVGElement): void {
  const style = root.ownerDocument.createElementNS(SVGNS, 'style');
  style.textContent = '.oak-cam{transform:none!important}';
  root.append(style);
}
