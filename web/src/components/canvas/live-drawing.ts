import { drawing } from '../../drawing/index';
import { useDoc } from '../../store/doc';
import { visualSvg } from './dom';
import { CLS } from './svg-names';

/*
 * What a drag would leave, drawn for real while the hand moves: the worker draws the text of that moment, and its pieces
 * go one by one into the drawing on screen, which stays the same one for the gesture.
 */

/** Of the sheet and not of the diagram: the page changes at the end, so that what the hand holds does not move under it. */
const SHEET = `style, .oak-page-back, .${CLS.overlay}`;
/** What the canvas writes by itself in a piece: its marks, and the place that its connection has now. */
const OWN: ReadonlySet<string> = new Set(['class', 'data-index']);

const piecesOf = (svg: Element): Element[] => [...svg.children].filter((el) => !el.matches(SHEET));

const PIECE = [CLS.node, CLS.zone, CLS.lane, CLS.edge, CLS.label, CLS.end, CLS.card, CLS.shape].map((name) => `.${name}`).join(', ');
const NONE: ReadonlySet<string> = new Set();

function matchAttributes(old: Element, next: Element): void {
  const kept = old.matches(PIECE) ? OWN : NONE;
  for (const { name } of [...old.attributes]) if (!kept.has(name) && !next.hasAttribute(name)) old.removeAttribute(name);
  for (const { name, value } of next.attributes) if (!kept.has(name) && old.getAttribute(name) !== value) old.setAttribute(name, value);
}

/** Makes `old` look like `next`. What has the same shape stays in place, so that its animations go on. */
function match(old: Element, next: Element): void {
  matchAttributes(old, next);
  const pieces = [...next.children];
  if (pieces.length === 0 && old.children.length === 0) {
    if (old.textContent !== next.textContent) old.textContent = next.textContent;
    return;
  }
  const isAlike = old.children.length === pieces.length && pieces.every((el, i) => el.localName === old.children[i]?.localName);
  if (!isAlike) return old.replaceChildren(...[...next.childNodes].map((node) => old.ownerDocument.importNode(node, true)));
  for (const [i, el] of pieces.entries()) {
    const own = old.children[i];
    if (own && !own.isEqualNode(el)) match(own, el);
  }
}

/** What a piece is of, to find it again in another drawing of the same diagram. */
const nameOf = (el: Element): string => [el.localName, el.classList[0], ...['data-id', 'data-path'].map((name) => el.getAttribute(name))].join(' ');

/** Puts the pieces of another drawing of the same diagram in this one, in its order. */
export function matchDrawing(svg: Element, next: Element): void {
  const left = new Map<string, Element[]>();
  const old = piecesOf(svg);
  for (const el of old) left.set(nameOf(el), [...(left.get(nameOf(el)) ?? []), el]);
  const now = piecesOf(next).map((el) => {
    const own = left.get(nameOf(el))?.shift();
    if (!own) return svg.ownerDocument.importNode(el, true);
    match(own, el);
    return own;
  });
  for (const el of [...left.values()].flat()) el.remove();
  if (now.length === old.length && now.every((el, i) => el === old[i])) return;
  const over = svg.querySelector(`:scope > .${CLS.overlay}`);
  for (const el of now) svg.insertBefore(el, over);
}

/** The drawing of a text that is not in the document, made by the worker; undefined when it cannot be drawn now. */
export async function drawLive(text: string, signal: AbortSignal): Promise<SVGSVGElement | undefined> {
  const { file, page } = useDoc.getState();
  if (!file) return undefined;
  try {
    const { html, isPartial } = await drawing.preview(file, text, page, signal, 'live');
    if (isPartial || signal.aborted) return undefined;
    return visualSvg(new DOMParser().parseFromString(html, 'text/html')) ?? undefined;
  } catch {
    return undefined;
  }
}

export class LiveDrawing {
  private readonly before: Element;
  private readonly abort = new AbortController();
  private next: (() => string | undefined) | undefined;
  private isBusy = false;
  private isShown = false;

  /** `onDrawn`: the drawing on screen has changed. `onLost`: it cannot be drawn now, and nothing follows the hand. */
  constructor(
    private readonly svg: SVGSVGElement,
    private readonly onDrawn: () => void,
    private readonly onLost: () => void,
  ) {
    this.before = svg.ownerDocument.importNode(svg, true);
  }

  /** Draws the last text asked for. One drawing at a time: those that the hand has left behind are skipped. */
  show(text: () => string | undefined): void {
    this.next = text;
    if (!this.isBusy) void this.run();
  }

  private async run(): Promise<void> {
    this.isBusy = true;
    while (this.next && !this.abort.signal.aborted) {
      const { next } = this;
      this.next = undefined;
      const isDrawn = await this.draw(next);
      if (this.abort.signal.aborted) return;
      if (isDrawn) this.onDrawn();
      else this.onLost();
    }
    this.isBusy = false;
  }

  private async draw(textNow: () => string | undefined): Promise<boolean> {
    try {
      const text = textNow();
      const next = text === undefined ? undefined : await drawLive(text, this.abort.signal);
      if (!next) return false;
      matchDrawing(this.svg, next);
      this.isShown = true;
      return true;
    } catch {
      return false;
    }
  }

  /** Nothing more is drawn; what is on screen stays until the drawing of the document comes. */
  stop(): void {
    this.next = undefined;
    this.abort.abort();
  }

  restore(): void {
    this.stop();
    if (this.isShown) matchDrawing(this.svg, this.before);
  }
}
