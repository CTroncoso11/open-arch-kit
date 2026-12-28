import { useLayoutEffect, useRef, useState, type FocusEvent, type ReactNode, type Ref } from 'react';
import type { Menu, MenuItem } from 'oak-format/engine/analysis/types.js';
import { codePartsTexts } from '../../../../../src/i18n/code-parts.ts';
import { collabTexts } from '../../../../../src/i18n/collab.ts';
import { Glyph } from '../../ui/Glyph';
import { KEEPS_FOCUS } from './keep-focus';
import { menuGroups, type MenuRow } from './menu-rows';
import { MenuWords, OpensMark } from './MenuWords';
import { SuggestionPicture } from './SuggestionPicture';

const PRESS = 'cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand';
/** From this many actions together they are buttons side by side. */
const GRID_FROM = 3;

export interface TraySearch {
  query: string;
  /** The words of the search are being written. */
  isOn: boolean;
  field: Ref<HTMLInputElement>;
  onSeek: (query: string) => void;
  onFocus: () => void;
  onBlur: (e: FocusEvent<HTMLInputElement>) => void;
  /** Back to the text. */
  onDone: () => void;
  /** The keys that go beside it. */
  tools: ReactNode;
}

interface BackProps {
  title: string | undefined;
  onBack: () => void;
}

function BackButton({ title, onBack }: BackProps) {
  const texts = codePartsTexts();
  return (
    <button type="button" {...KEEPS_FOCUS} onClick={onBack} aria-label={title ? `${texts.back}: ${title}` : texts.back} className={`flex h-11 min-w-0 flex-none items-center gap-1.5 rounded-[13px] px-2 text-[15.5px] font-bold ${PRESS}`}>
      <Glyph name="chevron" className="size-4 rotate-90 text-muted" />
      {title ?? texts.back}
    </button>
  );
}

interface SearchFieldProps extends TraySearch {
  onFirst: () => void;
  /** The way back, before the field. */
  back: ReactNode;
}

function SearchField({ query, isOn, field, onSeek, onFocus, onBlur, onDone, tools, onFirst, back }: SearchFieldProps) {
  const texts = codePartsTexts();
  return (
    <div className="flex flex-none items-center gap-1.5 px-2.5 pt-2 pb-1">
      {back}
      <label className="flex h-11 min-w-0 flex-[3] items-center gap-2 rounded-[13px] bg-ink/6 pl-3 text-muted focus-within:ring-2 focus-within:ring-brand focus-within:ring-inset">
        <Glyph name="find" className="size-4 flex-none" />
        <input
          ref={field}
          type="text"
          enterKeyHint="go"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          aria-label={texts.search}
          placeholder={isOn ? texts.searchHint : texts.search}
          value={query}
          onChange={(e) => onSeek(e.currentTarget.value)}
          onFocus={onFocus}
          onBlur={onBlur}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
            e.preventDefault();
            e.stopPropagation();
            if (e.key === 'Enter') onFirst();
            else onDone();
          }}
          className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-ink outline-none placeholder:text-muted"
        />
      </label>
      {isOn ? (
        <button type="button" {...KEEPS_FOCUS} onClick={onDone} className={`h-11 flex-none rounded-[13px] px-3 text-[15px] font-bold text-brand-dark ${PRESS}`}>
          {texts.toText}
        </button>
      ) : (
        !back && <div className="flex min-w-0 flex-[3] gap-1.5">{tools}</div>
      )}
    </div>
  );
}

interface TrayRowProps {
  item: MenuItem;
  isOpen: boolean;
  onOpen: () => void;
  onPick: (way?: number) => void;
}

/** A row that has many ways opens them under it; the others are chosen at once. */
function TrayRow({ item, isOpen, onOpen, onPick }: TrayRowProps) {
  const { ways } = item;
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (isOpen) row.current?.scrollIntoView({ block: 'nearest' });
  }, [isOpen]);
  return (
    <div ref={row} className={isOpen ? 'rounded-[14px] bg-ember/14' : ''}>
      <button
        type="button"
        {...KEEPS_FOCUS}
        {...(ways ? { 'aria-expanded': isOpen } : {})}
        onClick={() => (ways ? onOpen() : onPick())}
        className={`flex min-h-11 w-full items-center gap-3 rounded-[14px] px-2.5 text-left text-[15.5px] active:bg-ember/14 ${PRESS}`}
      >
        <SuggestionPicture picture={item.picture} />
        <MenuWords item={item} />
        {item.into && <OpensMark />}
        {ways && <Glyph name="chevron" className={`size-3.5 flex-none text-muted transition-transform duration-200 ease-grow ${isOpen ? 'rotate-180' : ''}`} />}
      </button>
      {isOpen && (
        <div className="flex flex-wrap gap-x-1 pr-2 pb-1 pl-9">
          {ways?.map(({ label, picture }, way) => (
            <button key={label} type="button" {...KEEPS_FOCUS} onClick={() => onPick(way)} className={`flex h-11 items-center gap-2 rounded-xl px-2.5 text-[14.5px] active:bg-ember/20 ${PRESS}`}>
              <SuggestionPicture picture={picture} />
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const ActionGrid = ({ rows, onPick }: { rows: readonly MenuRow[]; onPick: (index: number) => void }) => (
  <div role="group" aria-label={codePartsTexts().actions} className="grid grid-cols-3 gap-1.5 pb-1">
    {rows.map(({ item, index }) => (
      <button
        key={index}
        type="button"
        {...KEEPS_FOCUS}
        onClick={() => onPick(index)}
        className={`flex h-11 min-w-0 items-center justify-center gap-1.5 rounded-[13px_13px_13px_5px] bg-ink/6 text-[14.5px] active:bg-ember active:text-on-ember [&_svg]:size-[17px] ${PRESS}`}
      >
        <SuggestionPicture picture={item.picture} />
        <span className="truncate">{item.title ?? item.label}</span>
      </button>
    ))}
  </div>
);

interface MenuTrayProps {
  menu: Menu | undefined;
  /** Something of it is open, and there is a way back. */
  isDeep: boolean;
  /** Missing where what is written in the code is already what is looked for. */
  search?: TraySearch;
  onPick: (index: number, way?: number) => void;
  onBack: () => void;
}

/** What can be done at the caret, under the code of a phone. It only moves up and down. */
export function MenuTray({ menu, isDeep, search, onPick, onBack }: MenuTrayProps) {
  const texts = codePartsTexts();
  const back = isDeep ? <BackButton title={menu?.action?.title} onBack={onBack} /> : undefined;
  const list = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState<{ of: Menu; index: number }>();
  const isOpen = (index: number): boolean => opened?.of === menu && opened?.index === index;
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [menu]);
  return (
    <div className={`flex min-h-0 flex-none flex-col border-t border-line bg-white ${search ? 'max-h-[68%]' : 'max-h-[60%]'}`}>
      {search ? <SearchField {...search} back={back} onFirst={() => menu && onPick(0)} /> : back}
      <div ref={list} role="group" aria-label={collabTexts().code.suggestions} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-2 pt-1 pb-2 [scrollbar-width:thin]">
        {menu ? (
          menuGroups(menu.items).map(({ title, rows }) => (
            <div key={`${title} ${rows[0]?.index}`} role="group" aria-label={title || undefined}>
              {title && <p className="px-2.5 pt-2 pb-0.5 text-[13px] text-muted">{title}</p>}
              {rows.length >= GRID_FROM && rows.every(({ item }) => item.into && item.into !== 'all') ? (
                <ActionGrid rows={rows} onPick={onPick} />
              ) : (
                rows.map(({ item, index }) => (
                  <TrayRow key={index} item={item} isOpen={isOpen(index)} onOpen={() => setOpened(isOpen(index) ? undefined : { of: menu, index })} onPick={(way) => onPick(index, way)} />
                ))
              )}
            </div>
          ))
        ) : (
          <p role="status" className="px-2.5 py-3 text-[15px] text-muted">
            {texts.nothing(search?.query ?? '')}
          </p>
        )}
      </div>
    </div>
  );
}
