import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { frameTimes, type FrameLoop } from 'oak-format/engine/motion-encode/loop.js';
import { fontFaceCss } from './fonts';
import { flattenPrintGrey } from './print-grey';
import { cleanSheetHtml, createSheetFrame, loadImage, scopeSvgStyles, svgDataUrl } from './sheet-image';

export interface FrameOptions {
  scale: 1 | 2 | 3;
  transparent: boolean;
}

export interface AnimationBinding {
  target: Element;
  /** Animation names in the order of the element's animation-name list. */
  names: string[];
  /** Own delay of each animation, in the same order as `names`. */
  delays: number[];
}

const REDUCED_MOTION = /prefers-reduced-motion\s*:\s*(no-preference|reduce)/;

function mediaEnd(css: string, open: number): number {
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    const char = css[i];
    if (char === '{') depth++;
    else if (char === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return css.length - 1;
}

/** Unwraps no-preference rules and drops reduce blocks, so frame exports move even with reduced motion active. */
export function stripReducedMotionCss(css: string): string {
  let out = '';
  let at = 0;
  for (;;) {
    const media = css.indexOf('@media', at);
    if (media < 0) {
      out += css.slice(at);
      return out;
    }
    out += css.slice(at, media);
    const open = css.indexOf('{', media);
    if (open < 0) {
      out += css.slice(media);
      return out;
    }
    const prelude = css.slice(media, open);
    const end = mediaEnd(css, open);
    const body = css.slice(open + 1, end);
    const match = REDUCED_MOTION.exec(prelude);
    if (match?.[1] === 'no-preference') out += stripReducedMotionCss(body);
    else if (match?.[1] !== 'reduce') out += css.slice(media, end + 1);
    at = end + 1;
  }
}

/** The document with its style blocks free of prefers-reduced-motion conditions and reduce rules. */
export function stripReducedMotion(html: string): string {
  return html.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (_match, open: string, css: string, close: string) => `${open}${stripReducedMotionCss(css)}${close}`);
}

function hasTarget(effect: AnimationEffect | null): effect is KeyframeEffect {
  return effect !== null && 'target' in effect && 'getTiming' in effect;
}

function animationOrder(doc: Document, target: Element): string[] {
  const view = doc.defaultView;
  if (!view) return [];
  return view
    .getComputedStyle(target)
    .animationName.split(',')
    .map((name) => name.trim())
    .filter((name) => name.length > 0);
}

/** CSS animations of the document grouped by element, each in animation-name order. */
export function animationBindings(doc: Document): AnimationBinding[] {
  const animations = typeof doc.getAnimations === 'function' ? doc.getAnimations() : [];
  const groups = new Map<Element, Array<{ name: string; delay: number }>>();
  for (const animation of animations) {
    if (!('animationName' in animation) || typeof animation.animationName !== 'string') continue;
    const effect = animation.effect;
    if (!hasTarget(effect)) continue;
    const target = effect.target;
    if (!target) continue;
    const timing = effect.getTiming();
    const delay = typeof timing.delay === 'number' ? timing.delay : 0;
    const list = groups.get(target) ?? [];
    list.push({ name: animation.animationName, delay });
    groups.set(target, list);
  }
  const out: AnimationBinding[] = [];
  for (const [target, list] of groups) {
    const order = animationOrder(doc, target);
    const rank = (name: string): number => {
      const index = order.indexOf(name);
      return index < 0 ? Number.MAX_SAFE_INTEGER : index;
    };
    const ordered = order.length > 0 ? [...list].sort((a, b) => rank(a.name) - rank(b.name)) : list;
    out.push({ target, names: ordered.map((item) => item.name), delays: ordered.map((item) => item.delay) });
  }
  return out;
}

/** Pauses each element's animations and shifts its own delays by `timeMs`. */
export function applyFrameTime(bindings: readonly AnimationBinding[], timeMs: number): void {
  for (const binding of bindings) {
    const style = (binding.target as HTMLElement | SVGElement).style;
    style.setProperty('animation-play-state', 'paused');
    style.setProperty('animation-delay', binding.delays.map((delay) => `${delay - timeMs}ms`).join(', '));
  }
}

function abortError(): Error {
  return new DOMException('The operation was aborted.', 'AbortError');
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw abortError();
}

/**
 * Samples the sheet's CSS animations at each frame time as ImageData. The iframe is a persistent hidden
 * document so each frame only serializes the current animation delays into an SVG image.
 */
export async function* frames(
  html: string,
  loop: FrameLoop,
  options: FrameOptions,
  signal?: AbortSignal,
): AsyncGenerator<ImageData> {
  throwIfAborted(signal);
  const css = await fontFaceCss();
  throwIfAborted(signal);
  const prepared = stripReducedMotion(cleanSheetHtml(html, css));
  const frame = createSheetFrame(prepared);
  let canvas: HTMLCanvasElement | undefined;
  try {
    flattenPrintGrey(frame.doc);
    scopeSvgStyles(frame.doc);
    await frame.doc.fonts?.ready;
    throwIfAborted(signal);
    const sheet = frame.doc.querySelector('.oak-sheet');
    if (!sheet) throw new Error(panelTexts().export.sheetMissing);
    const box = sheet.getBoundingClientRect();
    const width = Math.ceil(box.width);
    const height = Math.ceil(box.height);
    if (width <= 0 || height <= 0) throw new Error(panelTexts().export.sheetNoSize);
    const bindings = animationBindings(frame.doc);
    const canvasWidth = width * options.scale;
    const canvasHeight = height * options.scale;
    canvas = document.createElement('canvas');
    canvas.width = canvasWidth;
    canvas.height = canvasHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error(panelTexts().export.canvasNoContext);
    for (const timeMs of frameTimes(loop)) {
      throwIfAborted(signal);
      applyFrameTime(bindings, timeMs);
      const xml = new XMLSerializer().serializeToString(frame.doc.documentElement);
      const image = await loadImage(svgDataUrl(xml, width, height));
      throwIfAborted(signal);
      ctx.clearRect(0, 0, canvasWidth, canvasHeight);
      if (!options.transparent) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvasWidth, canvasHeight);
      }
      ctx.drawImage(image, 0, 0, canvasWidth, canvasHeight);
      yield ctx.getImageData(0, 0, canvasWidth, canvasHeight);
    }
  } finally {
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    frame.remove();
  }
}
