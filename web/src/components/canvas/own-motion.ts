import { liveBackCss } from 'oak-format/engine/motion/back.js';
import { liveMotionCss, movingLayer, ownMotionOf } from 'oak-format/engine/motion/own.js';
import { DENSE_CLASS } from './css';
import { VISIBLE_PATH } from './focus-motion';
import { NO_PREFERENCE } from './player/stage';
import { CLS, SEL } from './svg-names';

const LAYER = 'oak-mv';
/** From this many moving lines on, the canvas repaints all the time: the editor shows them still (the exports do not). */
export const MAX_MOVING = 120;

const SCENE_MOVES = '[class*="oaks-"]';
/** The own animations of the file and the packets that always pass come with their rules; these ones only stop them. While something is dragged its lines are in another place. */
const SCENE_STOPS =
  `@media (prefers-reduced-motion: reduce){:root:not(.motion-full) ${SCENE_MOVES}{animation:none!important}}` +
  `:is(:root.motion-reduced,body.${DENSE_CLASS}) ${SCENE_MOVES}{animation:none!important}body.${CLS.dragging} .oak-packets{visibility:hidden}`;

/** Rules of what moves by itself, for the head of the canvas page. */
export const OWN_MOTION_CSS = liveMotionCss() + liveBackCss() + `body.${DENSE_CLASS} .oak-page-back [data-layer]{animation:none!important}` + SCENE_STOPS;

/** The choice of the panel wins over the one of the system, so on the canvas the rules above decide and not those of the drawing. */
function freeSceneRules(svg: SVGSVGElement): void {
  for (const style of svg.querySelectorAll('style')) {
    const css = style.textContent;
    const free = css.replace(NO_PREFERENCE, 'all');
    if (free !== css) style.textContent = free;
  }
}

/** Lets the own animations of the drawing play and lays, over each connection and free arrow with its own motion, the layer that moves; the rules above stop it when motion is reduced. */
export function paintOwnMotion(svg: SVGSVGElement): void {
  freeSceneRules(svg);
  for (const old of svg.querySelectorAll(`.${LAYER}`)) old.remove();
  if (svg.ownerDocument.body.classList.contains(DENSE_CLASS)) return;
  const moving = [...svg.querySelectorAll(`${SEL.edge}[data-motion], ${SEL.shape}.sh-arrow[data-motion]`)].flatMap((g) => {
    const own = ownMotionOf((name) => g.getAttribute(name));
    const line = own && g.querySelector(VISIBLE_PATH);
    return own && line ? [{ line, own }] : [];
  });
  if (moving.length > MAX_MOVING) return;
  for (const { line, own } of moving) line.insertAdjacentHTML('afterend', movingLayer(line.outerHTML, own.motion));
}
