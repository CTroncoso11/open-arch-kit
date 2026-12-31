import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { useKeyboardHeight } from '../../hooks/useKeyboardHeight';
import { useShareDraft } from '../../hooks/useShareDraft';
import type { Box, Point } from 'oak-format/engine/model/model.js';
import type { TextVAlign } from 'oak-format/engine/specs/style.js';
import { currentInsets, EDGE, isCoarse, useLayout, type Insets } from '../../store/ui';
import { ConstantList, constantOption, useConstants } from './ConstantList';
import type { Inplace } from './inplace';
import { activeCanvas } from './registry';
import type { Size } from 'oak-format/engine/model/edit/placement.js';

export interface ScreenRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** How far to move the drawing so that no control covers `rect`; its start goes first when it is larger than the free part. */
export function intoFree(rect: ScreenRect, stage: Size, insets: Insets): Point {
  const shift = (from: number, size: number, min: number, max: number): number => (from < min || size > max - min ? min - from : Math.min(0, max - from - size));
  return { x: shift(rect.left, rect.width, insets.left, stage.w - insets.right), y: shift(rect.top, rect.height, insets.top, stage.h - insets.bottom) };
}

/** Size of a text that can be read, in px of the screen. An iPhone zooms the page by itself for a smaller one that is being written. */
const READABLE = 10;
const READABLE_BY_TOUCH = 16;

/** Whether a text is too small to write in its place: then it is written in a card over it, and the drawing stays as it is. */
export const isTooSmall = (size: number, zoom: number, isTouch: boolean): boolean => size * zoom < (isTouch ? READABLE_BY_TOUCH : Math.min(READABLE, size * 0.88));

const CARD = { width: 240, height: 112, padding: 12, text: 16, line: 22 } as const;

const between = (at: number, min: number, max: number): number => Math.max(min, Math.min(at, max));

/** The card stands on the middle of the element, inside the free part. */
export function cardPlace(rect: ScreenRect, stage: Size, insets: Insets): { left: number; top: number; width: number } {
  const width = Math.min(Math.max(CARD.width, rect.width), stage.w - insets.left - insets.right);
  return {
    width,
    left: between(rect.left + (rect.width - width) / 2, insets.left, stage.w - insets.right - width),
    top: between(rect.top + rect.height / 2 - (CARD.line / 2 + CARD.padding), insets.top, stage.h - insets.bottom - CARD.height),
  };
}

const overKeyboard = (insets: Insets, keyboard: number): Insets => (keyboard > 0 ? { ...insets, bottom: Math.max(insets.bottom, keyboard + EDGE) } : insets);

function moveIntoFree(el: HTMLElement | null, rect: ScreenRect, keyboard: number): void {
  const stage = el?.offsetParent;
  if (!stage) return;
  const { x, y } = intoFree(rect, { w: stage.clientWidth, h: stage.clientHeight }, overKeyboard(currentInsets(), keyboard));
  if (x !== 0 || y !== 0) activeCanvas()?.panBy?.(x, y);
}

/** The drawing is still when its last move was this long ago. */
const STILL_MS = 120;

interface Props {
  text: string;
  /** The element's exact box on screen and the look of its text: the editor draws no frame of its own. */
  place: Inplace;
  label: string;
  /** Shift+Enter inserts a line break; otherwise it saves like Enter. */
  multiline: boolean;
  /** Where the edited element sits (file coordinates): the others see the text there as it is typed. */
  box?: Box;
  /** The final text, or undefined when cancelled (Esc). Called once. */
  onDone: (text: string | undefined) => void;
}

/** A `px` length (computed styles give lengths in px) times the zoom; keywords such as `normal` as they are. */
const scaled = (length: string, zoom: number): string => (length.endsWith('px') ? `${Number.parseFloat(length) * zoom}px` : length);

const JUSTIFY: Record<TextVAlign, CSSProperties['justifyContent']> = { top: 'flex-start', middle: 'center', bottom: 'flex-end' };

/**
 * Text typed in place over a canvas element, in the element's own font, colour and alignment: Enter saves, Esc cancels,
 * leaving the field saves. The field grows with its lines up to the element's height (or `maxHeight`), then scrolls inside it.
 */
export function InlineTextEditor({ text, place, label, multiline, box, onDone }: Props) {
  const [value, setValue] = useState(text);
  useShareDraft(value, box);
  const done = useRef(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const picked = useRef<number>(undefined);
  const constants = useConstants(value, (next) => {
    picked.current = next.caret;
    setValue(next.text);
  });
  const isOffering = constants.names.length > 0;
  useLayoutEffect(() => {
    if (picked.current === undefined) return;
    field.current?.setSelectionRange(picked.current, picked.current);
    picked.current = undefined;
  });
  const { rect, zoom, turn, look, maxHeight } = place;
  const { insets } = useLayout();
  const [isCard] = useState(() => isTooSmall(look.size, zoom, isCoarse()));
  const [stage, setStage] = useState({ w: window.innerWidth, h: window.innerHeight });
  const keyboard = useKeyboardHeight();
  /** The keyboard that the place of the drawing already counts. */
  const counted = useRef<number>(undefined);
  const close = (save: boolean): void => {
    if (done.current) return;
    done.current = true;
    onDone(save ? value : undefined);
  };

  const { inset } = look;
  const room = isCard ? CARD.height - 2 * CARD.padding : (maxHeight ?? rect.height) - (inset.top + inset.bottom) * zoom;

  useLayoutEffect(() => {
    const el = root.current?.offsetParent;
    if (el) setStage({ w: el.clientWidth, h: el.clientHeight });
  }, []);

  useEffect(() => {
    if (isCard || counted.current !== undefined) return;
    counted.current = 0;
    moveIntoFree(root.current, rect, 0);
  }, []);

  useEffect(() => {
    if (isCard || counted.current === keyboard) return;
    const still = setTimeout(() => {
      counted.current = keyboard;
      moveIntoFree(root.current, rect, keyboard);
    }, STILL_MS);
    return () => clearTimeout(still);
  }, [keyboard, rect]);

  useLayoutEffect(() => {
    const ta = field.current;
    if (!ta) return;
    ta.style.height = '0px';
    const full = ta.scrollHeight;
    ta.style.height = full > 0 ? `${Math.min(full, room)}px` : '';
  }, [value, rect.width, room, zoom, look]);

  return (
    <div
      ref={root}
      data-inplace=""
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) e.preventDefault();
      }}
      style={
        isCard
          ? { ...cardPlace(rect, stage, overKeyboard(insets, keyboard)), padding: CARD.padding }
          : {
              left: rect.left,
              width: rect.width,
              ...(maxHeight === undefined
                ? { top: rect.top, height: rect.height, ...(turn ? { transform: `rotate(${turn}deg)` } : {}) }
                : { top: rect.top + rect.height / 2, minHeight: rect.height, maxHeight, transform: 'translateY(-50%)' }),
              padding: `${inset.top * zoom}px ${inset.right * zoom}px ${inset.bottom * zoom}px ${inset.left * zoom}px`,
              justifyContent: JUSTIFY[look.valign],
            }
      }
      className={`absolute box-border flex flex-col overflow-hidden ${isCard ? 'z-[35] animate-grow rounded-[18px] bg-white text-ink shadow-isle outline-2 outline-ember' : 'z-20'}`}
    >
      <textarea
        ref={field}
        autoFocus
        rows={1}
        aria-label={label}
        value={value}
        spellCheck={false}
        aria-autocomplete="list"
        aria-controls={isOffering ? constants.listId : undefined}
        aria-activedescendant={isOffering ? constantOption(constants.listId, constants.active) : undefined}
        onChange={(e) => {
          setValue(e.target.value);
          constants.follow(e.target.selectionStart);
        }}
        onSelect={(e) => constants.follow(e.currentTarget.selectionStart)}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={() => close(true)}
        onKeyDown={(e) => {
          if (constants.onKey(e)) return;
          if (e.key === 'Enter' && !(e.shiftKey && multiline)) {
            e.preventDefault();
            close(true);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            close(false);
          }
        }}
        style={isCard ? { fontSize: CARD.text, lineHeight: `${CARD.line}px` } : {
          fontFamily: look.family,
          fontSize: look.size * zoom,
          fontWeight: look.weight,
          fontStyle: look.italic ? 'italic' : 'normal',
          letterSpacing: scaled(look.letterSpacing, zoom),
          textTransform: look.transform,
          lineHeight: `${look.lineHeight * zoom}px`,
          color: look.color,
          caretColor: look.color,
          ...(look.halo ? { WebkitTextStroke: `${look.halo.width * zoom}px ${look.halo.color}`, paintOrder: 'stroke fill' } : {}),
          textAlign: look.align,
        }}
        className="m-0 block w-full shrink-0 resize-none overflow-y-auto border-0 bg-transparent selection:bg-ember/30 selection:text-inherit p-0 break-words shadow-none outline-none [scrollbar-width:none] focus:outline-none [&::-webkit-scrollbar]:hidden"
      />
      {isOffering && <ConstantList constants={constants} field={field} />}
    </div>
  );
}
