/* Runs in the page and in its drawing: what a person would see wrong. Without imports, to go in as a script. */

export interface Problem {
  /** The same for every place that has it. */
  what: string;
  expected: string;
  got: string;
}

export interface Measures {
  /** The page of `el`. */
  panels(el: Element, isTouch: boolean): Problem[];
  /** A drawing, that is an `svg`. */
  drawing(el: Element): Problem[];
  hasFocus(): boolean;
}

const CONTROLS = 'button,[role=button],[role=tab],[role=radio],[role=checkbox],[role=menuitem],[role=slider],select,input,textarea,summary,a[href]';
const LAYERS = '[role=dialog],[role=menu],[role=listbox],[role=toolbar],[role=status],[role=alert],[role=region],[role=tabpanel],aside,section,header,nav,body';
const TARGET_MIN = 24;
const TOUCH_SLACK = 0.5;
const TEXT_SLACK = 1;
const OVERLAP_MIN = 3;

const quoted = (text: string): string => `«${text.trim().replace(/\s+/g, ' ').slice(0, 60)}»`;
const labelOf = (el: Element): Element | null => el.closest('label') ?? ('labels' in el && el.labels instanceof NodeList && el.labels[0] instanceof Element ? el.labels[0] : null);
const nameOf = (el: Element): string => quoted(el.getAttribute('aria-label') ?? labelOf(el)?.textContent ?? (el.textContent || el.getAttribute('title') || el.tagName));
const px = (n: number): string => `${Math.round(n * 10) / 10}`;
const placeOf = ({ x, y, width, height }: DOMRect): string => `${px(width)}×${px(height)} px at ${px(x)}, ${px(y)}`;
const isShown = (el: Element): boolean => el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true });

/** The part of a rectangle that `holder` and what is around it let see. */
function seenPart(holder: Element | null, rect: DOMRect): DOMRect {
  let [left, top, right, bottom] = [Math.max(0, rect.left), Math.max(0, rect.top), Math.min(innerWidth, rect.right), Math.min(innerHeight, rect.bottom)];
  for (let parent = holder; parent; parent = parent.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(parent);
    if (overflowX === 'visible' && overflowY === 'visible') continue;
    const box = parent.getBoundingClientRect();
    [left, top, right, bottom] = [Math.max(left, box.left), Math.max(top, box.top), Math.min(right, box.right), Math.min(bottom, box.bottom)];
  }
  return new DOMRect(left, top, Math.max(0, right - left), Math.max(0, bottom - top));
}

/** Whether a finger in the middle of `el` finds it. */
function isReached(el: Element, rect: DOMRect): boolean {
  const found = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
  return found !== null && (el.contains(found) || found.contains(el) || found.closest('label')?.contains(el) === true);
}

interface Written {
  el: Element;
  text: string;
  /** One for each line. */
  lines: DOMRect[];
}

function writtenIn(root: Element): Written[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const found: Written[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement;
    const text = node.textContent ?? '';
    if (!el || text.trim() === '' || el.closest('script,style,option,svg') || !isShown(el)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const lines = [...range.getClientRects()].map((line) => seenPart(el, line)).filter((line) => line.width > 1 && line.height > 1 && isReached(el, line));
    if (lines.length > 0) found.push({ el, text, lines });
  }
  return found;
}

const sharedSize = (a: DOMRect, b: DOMRect): [number, number] => [Math.min(a.right, b.right) - Math.max(a.left, b.left), Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)];
const isOver = (a: DOMRect, b: DOMRect): boolean => sharedSize(a, b).every((size) => size > OVERLAP_MIN);

function overlaps(written: readonly Written[], where: string, areApart: (a: Written, b: Written) => boolean): Problem[] {
  return written.flatMap((one, i) =>
    written.slice(i + 1).flatMap((other) => {
      const shared = areApart(one, other) ? one.lines.flatMap((a) => other.lines.filter((b) => isOver(a, b)).map((b) => [a, b] as const))[0] : undefined;
      return shared ? [{ what: `two texts are one over the other in ${where}`, expected: 'each text in its own place', got: `${quoted(one.text)} ${placeOf(shared[0])} and ${quoted(other.text)} ${placeOf(shared[1])}` }] : [];
    }),
  );
}

/** A text with an ellipsis is right only where a hint has the whole one. A finger sees no hints, and a tab must be read at a glance. */
function cutText({ el, text }: Written, isTouch: boolean): Problem[] {
  if (el.matches('input,textarea,select')) return [];
  const holder = getComputedStyle(el).display === 'inline' ? (el.parentElement ?? el) : el;
  const { overflowX, overflowY } = getComputedStyle(holder);
  const isCut = (overflowX !== 'visible' && holder.scrollWidth > holder.clientWidth + TEXT_SLACK && !/auto|scroll/.test(overflowX)) || (/hidden|clip/.test(overflowY) && holder.scrollHeight > holder.clientHeight + 4);
  const control = el.closest(CONTROLS);
  const hint = el.closest('[title], [data-tip]');
  const told = hint?.getAttribute('title') ?? hint?.getAttribute('data-tip') ?? '';
  const isHintEnough = !control || (!isTouch && !control.matches('[role=tab]'));
  if (!isCut || (isHintEnough && told.includes(text.trim()))) return [];
  return [{ what: control ? 'the name of a control is cut' : 'a text of a panel is cut', expected: 'the whole text, or a hint that has it', got: `${quoted(text)}: it needs ${holder.scrollWidth}×${holder.scrollHeight} px and has ${holder.clientWidth}×${holder.clientHeight} px` }];
}

function smallTargets(): Problem[] {
  return [...document.querySelectorAll(CONTROLS)].flatMap((el) => {
    const own = el.getBoundingClientRect();
    const label = labelOf(el)?.getBoundingClientRect();
    const [width, height] = [Math.max(own.width, label?.width ?? 0), Math.max(own.height, label?.height ?? 0)];
    const isSmall = Math.min(width, height) < TARGET_MIN - TOUCH_SLACK;
    if (!isSmall || own.width <= 1 || el.matches(':disabled') || !isShown(el)) return [];
    const seen = seenPart(el.parentElement, own);
    if (seen.width < own.width - 1 || seen.height < own.height - 1 || !isReached(el, own)) return [];
    return [{ what: `a control is too small for a finger (${[el.tagName.toLowerCase(), el.getAttribute('type')].filter(Boolean).join(' ')})`, expected: `${TARGET_MIN} px or more on each side`, got: `${nameOf(el)}: ${px(width)}×${px(height)} px with its label, at ${px(own.x)}, ${px(own.y)}` }];
  });
}

function wideThings(): Problem[] {
  const { scrollWidth } = document.documentElement;
  if (scrollWidth <= innerWidth + 1) return [];
  const widest = [...document.body.querySelectorAll('*')].filter((el) => isShown(el) && el.getBoundingClientRect().right > innerWidth + 1).at(-1);
  return [{ what: 'the page scrolls to the side', expected: `${innerWidth} px at most`, got: `${scrollWidth} px${widest ? `, for ${nameOf(widest)}` : ''}` }];
}

function panels(_: Element, isTouch: boolean): Problem[] {
  const written = writtenIn(document.body);
  const layerOf = (el: Element): Element | null => el.closest(LAYERS);
  return [...wideThings(), ...written.flatMap((one) => cutText(one, isTouch)), ...overlaps(written, 'a panel', (a, b) => a.el !== b.el && layerOf(a.el) === layerOf(b.el)), ...(isTouch ? smallTargets() : [])];
}

function opacityOf(el: Element | null): number {
  let all = 1;
  for (let at = el; at; at = at.parentElement) all *= Number(getComputedStyle(at).opacity);
  return all;
}

/** The drawing of a document: its texts go apart, and inside the picture. */
function drawing(svg: Element): Problem[] {
  const picture = svg.getBoundingClientRect();
  const written = [...svg.querySelectorAll('text')].flatMap((el): Written[] => {
    const rect = el.getBoundingClientRect();
    const text = el.textContent ?? '';
    return text.trim() !== '' && rect.width > 0 && isShown(el) && opacityOf(el) > 0.2 ? [{ el, text, lines: [rect] }] : [];
  });
  const isOutside = (rect: DOMRect): boolean => rect.left < picture.left - 2 || rect.right > picture.right + 2 || rect.top < picture.top - 2 || rect.bottom > picture.bottom + 2;
  return [
    ...written.flatMap(({ text, lines }) => lines.filter(isOutside).map((rect) => ({ what: 'a text of the drawing is cut by the edge of the picture', expected: `inside ${placeOf(picture)}`, got: `${quoted(text)}: ${placeOf(rect)}` }))),
    ...overlaps(written, 'the drawing', (a, b) => a.text !== b.text || Math.abs((a.lines[0]?.x ?? 0) - (b.lines[0]?.x ?? 0)) > 1),
  ];
}

const measures: Measures = { panels, drawing, hasFocus: () => document.activeElement !== null && document.activeElement !== document.body };
Object.assign(globalThis, { oakMeasures: measures });
