import { useCallback, useRef, type RefObject } from 'react';

type Layer = RefObject<HTMLDivElement | null>;

export interface ScrollLayers {
  letters: RefObject<HTMLPreElement | null>;
  gutter: Layer;
  bands: Layer;
  carets: Layer;
}

/** The text area is what scrolls: everything that is drawn for it goes with it. */
export function useScrollLayers(area: RefObject<HTMLTextAreaElement | null>): { layers: ScrollLayers; follow: () => void } {
  const letters = useRef<HTMLPreElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const bands = useRef<HTMLDivElement>(null);
  const carets = useRef<HTMLDivElement>(null);
  const follow = useCallback((): void => {
    if (!area.current) return;
    const { scrollTop, scrollLeft } = area.current;
    if (letters.current) {
      letters.current.scrollTop = scrollTop;
      letters.current.scrollLeft = scrollLeft;
    }
    for (const layer of [gutter, bands]) if (layer.current) layer.current.style.transform = `translateY(${-scrollTop}px)`;
    if (carets.current) carets.current.style.transform = `translate(${-scrollLeft}px, ${-scrollTop}px)`;
  }, [area]);
  return { layers: { letters, gutter, bands, carets }, follow };
}
