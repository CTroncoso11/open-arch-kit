import { stillCamera } from './still-camera';

const FADE_MS = 260;

/** The time of what moves in a drawing: all of it goes to the same one. */
const timeOf = (svg: SVGSVGElement): CSSNumberish | null | undefined => svg.getAnimations?.({ subtree: true })[0]?.currentTime;

/** A copy of the drawing, stopped where it is. Its rules stay in a shadow root, where the colours of the theme go on the host. */
function still(svg: SVGSVGElement, box: HTMLElement): void {
  const at = timeOf(svg);
  const copy = box.ownerDocument.importNode(svg, true);
  for (const style of copy.querySelectorAll('style')) style.textContent = (style.textContent ?? '').replaceAll(':root', ':host');
  copy.setAttribute('style', `${copy.getAttribute('style') ?? ''};display:block;width:100%;height:100%`);
  const root = box.attachShadow({ mode: 'open' });
  root.append(copy);
  stillCamera(root);
  if (at == null) return;
  for (const animation of root.getAnimations()) {
    animation.pause();
    animation.currentTime = at;
  }
}

export interface Shown {
  /** The paper, with its dots and the box of the drawing. */
  layer: HTMLElement;
  dots: HTMLElement;
  box: HTMLElement;
  svg: SVGSVGElement | undefined;
}

/** What was playing goes away little by little over the canvas, after React took it out: before `region`, so that what floats stays over it. */
export function fadeAway({ layer, dots, box, svg }: Shown, region: Element): void {
  if (!svg || typeof layer.animate !== 'function') return;
  const ghost = layer.cloneNode(false);
  const paper = dots.cloneNode(false);
  const drawing = box.cloneNode(false);
  if (!(ghost instanceof HTMLElement) || !(paper instanceof HTMLElement) || !(drawing instanceof HTMLElement)) return;
  ghost.setAttribute('aria-hidden', 'true');
  ghost.className += ' z-30 pointer-events-none';
  ghost.append(paper, drawing);
  region.before(ghost);
  still(svg, drawing);
  const fade = ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, easing: 'ease-out', fill: 'forwards' });
  fade.onfinish = () => ghost.remove();
  fade.oncancel = () => ghost.remove();
}
