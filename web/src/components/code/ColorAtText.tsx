import { useCallback, useEffect, useLayoutEffect, type RefObject } from 'react';
import { isCoarse } from '../../store/ui';
import { caretPoint, revealLine, type TextMetrics } from './caret';
import { ColorCard } from './parts/ColorCard';
import { placeCard } from './place-card';
import { lineAt, lineStarts } from './text-lines';
import type { ColorAtCaret } from './useColorAt';

/** The card starts a little before the word. */
const LEAD = 14;
const HEIGHT_MIN = 120;

interface ColorAtTextProps {
  color: ColorAtCaret;
  area: RefObject<HTMLTextAreaElement | null>;
  mirror: RefObject<HTMLDivElement | null>;
  metrics: TextMetrics;
}

/** The card of a colour: by its word on a desktop, over or under its line; on a phone, under the code. */
export function ColorAtText({ color, area, mirror, metrics }: ColorAtTextProps) {
  const { open, card, close } = color;
  const isFinger = isCoarse();
  const from = open?.at.from;
  const id = open?.id;

  const place = useCallback((): void => {
    if (isFinger || from === undefined || !area.current || !mirror.current || !card.current) return;
    if (!placeCard(card.current, { area: area.current, mirror: mirror.current, metrics, from, lead: LEAD, heightMin: HEIGHT_MIN })) close();
  }, [isFinger, from, area, mirror, metrics, card, close]);
  useLayoutEffect(place, [place, id]);
  useEffect(() => {
    const ta = area.current;
    if (!ta || typeof ResizeObserver !== 'function') return;
    const sizes = new ResizeObserver(place);
    sizes.observe(ta);
    ta.addEventListener('scroll', place);
    return () => {
      sizes.disconnect();
      ta.removeEventListener('scroll', place);
    };
  }, [area, place]);

  // The card leaves less height to the code, and the colour has to be in it.
  useLayoutEffect(() => {
    const ta = area.current;
    if (!isFinger || id === undefined || from === undefined || !ta || !mirror.current) return;
    revealLine(ta, lineAt(lineStarts(ta.value), from), metrics);
    const { x } = caretPoint(mirror.current, ta, from, metrics);
    if (x < 0 || x > ta.clientWidth * 0.6) ta.scrollLeft = Math.max(0, ta.scrollLeft + x - ta.clientWidth / 3);
    // Only when a card opens: a change of the colour moves nothing.
  }, [isFinger, id, area, mirror, metrics]);

  if (!open) return null;
  const { at, named, isAll, beforeHex, text } = open;
  const isForAll = named !== undefined && isAll;
  return (
    <div onPointerEnter={color.onCardEnter} onPointerLeave={color.onCardLeave} onPointerDownCapture={color.onCardPress} onKeyDownCapture={color.onCardPress} className={isFinger ? 'contents' : undefined}>
      <ColorCard
        key={open.id}
        cardRef={card}
        value={isForAll ? text.slice(named.at.from, named.at.to) : text.slice(at.from, at.to)}
        hex={at.hex}
        before={beforeHex}
        colors={at.defines === undefined ? at.colors : {}}
        takesAlpha={at.takesAlpha}
        takesNames={at.takesNames}
        {...(named ? { scope: { name: named.name, uses: named.uses, isAll } } : {})}
        onScope={color.setAll}
        onChange={(value) => color.change(open.id, value)}
        onBack={color.back}
        {...(at.canName ? { onSave: color.save } : {})}
        onDone={close}
        className={
          isFinger
            ? 'max-h-[78%] flex-none animate-rise overflow-y-auto overscroll-contain border-t border-line'
            : 'absolute top-0 left-0 z-[3] w-[304px] max-w-[calc(100%-12px)] animate-drop overflow-y-auto overscroll-contain rounded-[7px_18px_18px_18px] border border-line shadow-isle [scrollbar-width:thin]'
        }
      />
    </div>
  );
}
