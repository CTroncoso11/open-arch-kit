import { useCallback, useEffect, useLayoutEffect, useRef, type ComponentProps, type RefObject } from 'react';
import type { TextMetrics } from './caret';
import { SuggestionPopup } from './parts/SuggestionPopup';
import { placeCard } from './place-card';

/** The words of the list start over the word that they replace. */
const LEAD = 45;
const HEIGHT_MIN = 130;

interface PopupAtCaretProps extends Omit<ComponentProps<typeof SuggestionPopup>, 'listRef'> {
  area: RefObject<HTMLTextAreaElement | null>;
  mirror: RefObject<HTMLDivElement | null>;
  metrics: TextMetrics;
}

/** The list under the word that is being written, or over it when there is more room. */
export function PopupAtCaret({ area, mirror, metrics, ...list }: PopupAtCaretProps) {
  const card = useRef<HTMLDivElement>(null);
  const { menu } = list;
  const place = useCallback((): void => {
    if (area.current && mirror.current && card.current) placeCard(card.current, { area: area.current, mirror: mirror.current, metrics, from: menu.from, lead: LEAD, heightMin: HEIGHT_MIN });
  }, [area, mirror, metrics, menu]);
  useLayoutEffect(place, [place]);
  useEffect(() => {
    const ta = area.current;
    ta?.addEventListener('scroll', place);
    return () => ta?.removeEventListener('scroll', place);
  }, [area, place]);
  return <SuggestionPopup {...list} listRef={card} />;
}
