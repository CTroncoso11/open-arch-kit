import { SVGNS } from '../dom';
import { playableSvg } from './stage';
import { CLS } from '../svg-names';

/* The animated drawing over the one of the canvas, stopped at any instant. It is the same file that the export writes, so what is seen is what comes out. */

/** While it is there the drawing of the canvas is not painted, but it stays: it is the one that is pressed, and what goes over it (the selection) is seen. */
export const PLAYED_CLASS = 'oak-played';
const HOST_CLASS = 'oak-scene';

export const SCENE_CSS =
  `.${CLS.sheet}:has(>.${HOST_CLASS}){position:relative}.${HOST_CLASS}{position:absolute;z-index:0;pointer-events:none}` +
  `svg.${PLAYED_CLASS}{position:relative;z-index:1}svg.${PLAYED_CLASS}>:not(.${CLS.overlay},defs,style){opacity:0!important}` +
  // The drawing that plays has the data of its case already.
  `svg.${PLAYED_CLASS} .ov-data{display:none}`;

export interface SceneStage {
  seek: (atMs: number) => void;
  remove: () => void;
}

interface Frame {
  x: number;
  y: number;
  width: number;
}

function frameOf(svg: Element): Frame | undefined {
  const [x, y, width] = (svg.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  return x !== undefined && y !== undefined && width !== undefined && [x, y, width].every(Number.isFinite) && width > 0 ? { x, y, width } : undefined;
}

/** Lays `host` so that a unit of the animated drawing falls on the same unit of the one of the canvas, also when their frames are different. */
function place(host: HTMLElement, canvas: SVGSVGElement, sheet: HTMLElement, moving: Element): void {
  const still = frameOf(canvas);
  const frame = frameOf(moving);
  const box = canvas.getBoundingClientRect();
  const page = sheet.getBoundingClientRect();
  if (!still || !frame || box.width === 0 || canvas.clientWidth === 0) return;
  const zoom = box.width / canvas.clientWidth;
  const unit = canvas.clientWidth / still.width;
  host.style.left = `${(box.left - page.left) / zoom - sheet.clientLeft + (frame.x - still.x) * unit}px`;
  host.style.top = `${(box.top - page.top) / zoom - sheet.clientTop + (frame.y - still.y) * unit}px`;
  host.style.width = `${frame.width * unit}px`;
}

/** Puts the animated drawing in place of `canvas`. Its rules stay inside a shadow root: they name the same pieces as those of the canvas. */
export function mountScene(canvas: SVGSVGElement, animated: string): SceneStage | undefined {
  const sheet = canvas.parentElement;
  const doc = canvas.ownerDocument;
  const read = new DOMParser().parseFromString(playableSvg(animated, 'full'), 'image/svg+xml').documentElement;
  if (!sheet || read.namespaceURI !== SVGNS || read.localName !== 'svg') return undefined;
  const moving = doc.importNode(read, true);
  // The height follows the frame: a percentage would need one in the sheet.
  moving.removeAttribute('height');
  moving.setAttribute('style', 'display:block;width:100%;height:auto;overflow:visible');
  const host = doc.createElement('div');
  host.className = HOST_CLASS;
  host.setAttribute('aria-hidden', 'true');
  const root = host.attachShadow({ mode: 'open' });
  root.append(moving);
  canvas.after(host);
  canvas.classList.add(PLAYED_CLASS);
  place(host, canvas, sheet, moving);
  // Read only once: an animation that has ended is not in the list any more, and the cursor may come back to it.
  const animations = root.getAnimations();
  for (const animation of animations) animation.pause();
  return {
    seek: (atMs) => {
      for (const animation of animations) animation.currentTime = atMs;
    },
    remove: () => {
      host.remove();
      canvas.classList.remove(PLAYED_CLASS);
    },
  };
}
