import { useEffect, useLayoutEffect, useRef, useState } from 'react';

const WAIT_MS = 380;
const GAP = 8;

interface Tip {
  text: string;
  keys: string | undefined;
  on: DOMRect;
}

const holderOf = (target: EventTarget | null): HTMLElement | undefined => (target instanceof Element ? (target.closest<HTMLElement>('[data-tip]') ?? undefined) : undefined);

/** The hint of any control with `data-tip` (and `data-tip-keys`, its shortcut), for the mouse and for the keyboard. One for the whole editor, over everything that could cut it. */
export function TipLayer() {
  const [tip, setTip] = useState<Tip>();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let holder: HTMLElement | undefined;
    /** Only the focus of who walks with the keyboard asks for a hint: not the one that moves by itself after a panel closes. */
    let isWalking = false;
    /** A button that leaves the page takes its hint with it: WebKit sends no event for that. */
    const leaving = new MutationObserver(() => {
      if (holder && !holder.isConnected) hide();
    });
    const hide = (): void => {
      leaving.disconnect();
      clearTimeout(timer);
      holder = undefined;
      setTip(undefined);
    };
    const show = (next: HTMLElement | undefined): void => {
      if (next === holder) return;
      hide();
      holder = next;
      if (!next) return;
      leaving.observe(document.body, { childList: true, subtree: true });
      timer = setTimeout(() => {
        const text = next.dataset.tip;
        if (text && next.isConnected && next.getAttribute('aria-expanded') !== 'true') setTip({ text, keys: next.dataset.tipKeys, on: next.getBoundingClientRect() });
      }, WAIT_MS);
    };
    const over = (e: PointerEvent): void => show(e.pointerType === 'mouse' ? holderOf(e.target) : undefined);
    const focus = (e: FocusEvent): void => show(isWalking && e.target instanceof Element && e.target.matches(':focus-visible') ? holderOf(e.target) : undefined);
    const press = (): void => {
      isWalking = false;
      hide();
    };
    const key = (e: KeyboardEvent): void => {
      isWalking = e.key === 'Tab' || e.key.startsWith('Arrow');
    };
    document.addEventListener('pointerover', over);
    document.addEventListener('focusin', focus);
    document.addEventListener('focusout', hide);
    document.addEventListener('pointerdown', press, true);
    document.addEventListener('keydown', key, true);
    document.documentElement.addEventListener('pointerleave', hide);
    return () => {
      hide();
      document.removeEventListener('pointerover', over);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('focusout', hide);
      document.removeEventListener('pointerdown', press, true);
      document.removeEventListener('keydown', key, true);
      document.documentElement.removeEventListener('pointerleave', hide);
    };
  }, []);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !tip) return;
    const { on } = tip;
    const { offsetWidth: w, offsetHeight: h } = el;
    const isSide = on.height > 0 && (on.left < 90 || on.right > innerWidth - 90) && on.top > 90 && on.bottom < innerHeight - 90;
    const left = isSide ? (on.left < 90 ? on.right + GAP * 2 : on.left - w - GAP * 2) : on.left + on.width / 2 - w / 2;
    const top = isSide ? on.top + on.height / 2 - h / 2 : on.top > innerHeight / 2 ? on.top - h - GAP * 2 : on.bottom + GAP * 2;
    el.style.left = `${Math.max(GAP, Math.min(left, innerWidth - w - GAP))}px`;
    el.style.top = `${Math.max(GAP, top)}px`;
  }, [tip]);

  if (!tip) return null;
  return (
    <div ref={box} aria-hidden className="pointer-events-none fixed z-[60] flex animate-grow items-center gap-2 rounded-lg bg-bar px-2.5 py-1.5 text-xs font-bold whitespace-nowrap text-on-bar shadow-isle">
      {tip.text}
      {tip.keys && <kbd className="font-mono text-[11px] font-normal opacity-70">{tip.keys}</kbd>}
    </div>
  );
}
