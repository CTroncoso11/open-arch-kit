import { useLayoutEffect, type ReactNode, type Ref } from 'react';
import type { Menu, MenuItem } from 'oak-format/engine/analysis/types.js';
import { codePartsTexts } from '../../../../../src/i18n/code-parts.ts';
import { collabTexts } from '../../../../../src/i18n/collab.ts';
import { Glyph } from '../../ui/Glyph';
import { KEEPS_FOCUS } from './keep-focus';
import { menuGroups } from './menu-rows';
import { MenuWords, OpensMark } from './MenuWords';
import { SuggestionPicture } from './SuggestionPicture';

export const optionId = (id: string, index: number): string => `${id}-${index}`;

interface WaysProps {
  item: MenuItem;
  way: number;
  onPick: (way: number) => void;
}

/** The ways to do the same thing, with the name of the one that Enter takes. */
const Ways = ({ item: { ways = [] }, way, onPick }: WaysProps) => (
  <span className="flex flex-none items-center gap-px">
    <span className="pr-1.5 text-[12px] text-brand-dark">{ways[way]?.label}</span>
    {ways.map(({ label, picture }, i) => (
      <span
        key={label}
        title={label}
        data-way={label}
        onClick={(e) => {
          e.stopPropagation();
          onPick(i);
        }}
        className={`grid size-6 place-items-center rounded-md [&_svg]:size-4 ${i === way ? 'bg-white ring-1 ring-line' : 'hover:bg-ink/8'}`}
      >
        <SuggestionPicture picture={picture} />
      </span>
    ))}
  </span>
);

const Hint = ({ keys, children }: { keys: string; children: ReactNode }) => (
  <span>
    <kbd className="mr-1 font-mono text-[11px]">{keys}</kbd>
    {children}
  </span>
);

interface SuggestionPopupProps {
  /** Of the list, for the text that controls it. */
  id: string;
  menu: Menu;
  active: number;
  way: number;
  /** Something of it is open, and there is a way back. */
  isDeep: boolean;
  /** Of the whole card, which its holder puts beside the word. */
  listRef: Ref<HTMLDivElement>;
  onPick: (index: number, way?: number) => void;
  onPoint: (index: number) => void;
  onBack: () => void;
}

/** The list of what can be done at the caret, on a desktop. */
export function SuggestionPopup({ id, menu, active, way, isDeep, listRef, onPick, onPoint, onBack }: SuggestionPopupProps) {
  const texts = codePartsTexts();
  const { items, action } = menu;
  const chosen = items[active];
  useLayoutEffect(() => {
    // The first one goes with the title of its group.
    if (active === 0) document.getElementById(id)?.scrollTo?.(0, 0);
    else document.getElementById(optionId(id, active))?.scrollIntoView({ block: 'nearest' });
  }, [id, active, items]);
  return (
    <div
      ref={listRef}
      {...KEEPS_FOCUS}
      className="absolute top-0 left-0 z-[3] flex w-[364px] max-w-[calc(100%-8px)] animate-drop flex-col overflow-hidden rounded-[6px_16px_16px_16px] border border-line bg-white text-[13.5px] text-ink shadow-isle"
    >
      {isDeep && (
        <button type="button" tabIndex={-1} onClick={onBack} className="flex h-9 flex-none cursor-pointer items-center gap-1.5 border-b border-line px-2.5 text-left font-bold hover:bg-ink/4">
          <Glyph name="chevron" className="size-4 rotate-90 text-muted" />
          {action?.title ?? texts.back}
        </button>
      )}
      <div id={id} role="listbox" aria-label={collabTexts().code.suggestions} className="max-h-[348px] min-h-0 flex-1 scroll-pt-7 overflow-y-auto overscroll-contain p-1 [scrollbar-width:thin]">
        {menuGroups(items).map(({ title, rows }, at) => (
          <div key={`${title} ${rows[0]?.index}`} role={title ? 'group' : 'presentation'} aria-label={title || undefined} className={at > 0 ? 'mt-1 border-t border-line pt-1' : ''}>
            {title && (
              <div aria-hidden className="sticky -top-1 z-[1] bg-white px-2.5 pt-1 pb-0.5 text-[11.5px] text-muted">
                {title}
              </div>
            )}
            {rows.map(({ item, index }) => {
              const isActive = index === active;
              const hasWays = isActive && item.ways !== undefined;
              return (
                <div
                  key={index}
                  id={optionId(id, index)}
                  role="option"
                  aria-selected={isActive}
                  onPointerMove={() => onPoint(index)}
                  onClick={() => onPick(index)}
                  className="flex h-[30px] cursor-pointer items-center gap-2.5 rounded-lg pr-2 pl-2.5 aria-selected:bg-ember/16"
                >
                  <SuggestionPicture picture={item.picture} />
                  <MenuWords item={item} isBare={hasWays} />
                  {hasWays && <Ways item={item} way={way} onPick={(i) => onPick(index, i)} />}
                  {item.into && <OpensMark />}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <p className="flex flex-none gap-3.5 border-t border-line px-3 py-1.5 text-[11.5px] text-muted">
        <Hint keys="↑↓">{texts.choose}</Hint>
        <Hint keys="Tab">{chosen?.into ? texts.open : texts.accept}</Hint>
        {chosen?.ways && <Hint keys="←→">{texts.ways}</Hint>}
        {isDeep && <Hint keys="Esc">{texts.back.toLowerCase()}</Hint>}
      </p>
    </div>
  );
}
