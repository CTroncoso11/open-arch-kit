import { activeCanvas } from '../components/canvas/registry';

/** What opens over something else, and gives the keyboard back to it. A bar that asks a question in the place of another one says it with `data-focus-popup`. */
const POPUP = 'dialog,[role="dialog"],[role="menu"],[data-focus-popup]';
const PLACE = `${POPUP},aside,main,header,[role="region"],[role="tabpanel"],section[aria-label],section[aria-labelledby]`;
/** Where a person writes: while its text goes away, `focus-guard` keeps the next keys. */
const FIELD = 'textarea,[contenteditable="true"],input:not([type="range"],[type="checkbox"],[type="radio"],[type="button"])';
const WATCHED = ['disabled', 'hidden', 'open'];

type Focusable = HTMLElement | SVGElement;

interface Stop {
  el: Focusable;
  /** From the nearest one: an element that was taken out has lost them. */
  around: readonly HTMLElement[];
  popup: Element | null;
  /** What had the keyboard when the popup opened. */
  opener?: Stop;
}

export const isSeen = (el: Element): boolean => el.isConnected && (typeof el.checkVisibility !== 'function' || el.checkVisibility({ visibilityProperty: true }));
const isUsable = (el: Element): boolean => isSeen(el) && !el.matches(':disabled');

function aroundOf(el: Focusable): HTMLElement[] {
  const all: HTMLElement[] = [];
  for (let at = el.parentElement; at && at !== el.ownerDocument.body; at = at.parentElement) all.push(at);
  return all;
}

function openerOf(popup: Element | null, last: Stop | undefined): Stop | undefined {
  if (!popup) return undefined;
  for (let stop = last; stop; stop = stop.opener) if (stop.popup === popup) return stop.opener;
  return last;
}

function focusPlace(el: HTMLElement): void {
  if (el.querySelector('iframe') && activeCanvas()?.focus) return activeCanvas()?.focus?.();
  if (!el.hasAttribute('tabindex')) el.tabIndex = -1;
  el.focus({ preventScroll: true });
}

/** Gives the keyboard to the nearest thing that is left: what opened the popup that is gone, or the panel around. */
function giveBack({ el, around, popup, opener }: Stop): void {
  const left = around.filter(isSeen);
  const isPopupGone = popup !== null && !isSeen(popup);
  if (el.matches(FIELD) && !(isPopupGone && opener)) return;
  const trigger = isSeen(el) ? undefined : [...(left[0]?.children ?? [])].find((child) => child.hasAttribute('aria-haspopup') && isUsable(child));
  if (trigger instanceof HTMLElement) return trigger.focus({ preventScroll: true });
  if (isPopupGone && opener) return isUsable(opener.el) ? opener.el.focus({ preventScroll: true }) : giveBack(opener);
  const place = left.find((parent) => parent.matches(PLACE));
  if (place) focusPlace(place);
}

/**
 * A browser drops the focus on the page when the focused control is taken out or disabled, and Tab starts again from the
 * top. This puts it near where it was, unless something else takes it first. Returns how to stop it.
 */
export function keepFocus(page: Document): () => void {
  const win = page.defaultView;
  if (!win) return () => undefined;
  let last: Stop | undefined;
  let asked = 0;

  const check = (): void => {
    asked = 0;
    const isNowhere = page.activeElement === null || page.activeElement === page.body;
    if (!last || !isNowhere) return;
    const lost = last;
    if (!isUsable(lost.el)) giveBack(lost);
    if (last === lost) last = undefined;
  };
  const ask = (): void => {
    if (last) asked ||= win.requestAnimationFrame(check);
  };
  const onFocusIn = ({ target, relatedTarget }: FocusEvent): void => {
    if (!(target instanceof HTMLElement || target instanceof SVGElement)) return;
    const popup = target.closest(POPUP);
    const before = last && (last.el === relatedTarget || !isUsable(last.el)) ? last : undefined;
    const opener = openerOf(popup, before);
    last = { el: target, around: aroundOf(target), popup, ...(opener ? { opener } : {}) };
  };

  const changes = new MutationObserver(ask);
  changes.observe(page.body, { subtree: true, childList: true, attributes: true, attributeFilter: WATCHED });
  page.addEventListener('focusin', onFocusIn);
  page.addEventListener('focusout', ask);
  return () => {
    changes.disconnect();
    win.cancelAnimationFrame(asked);
    page.removeEventListener('focusin', onFocusIn);
    page.removeEventListener('focusout', ask);
  };
}
