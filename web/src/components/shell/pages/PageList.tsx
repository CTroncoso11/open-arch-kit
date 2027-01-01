import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { PageInfo } from 'oak-format/engine/model/pages.js';
import { runUi } from '../../../commands/run';
import { atPage } from '../../../store/page-address';
import { isCollab } from '../../../sync/mode';
import { copyWithNotice } from '../../cloud/copy';
import { isCoarse } from '../../../store/ui';
import { Glyph, type GlyphName } from '../../ui/Glyph';
import { DropLine, SortHandle } from '../../ui/SortParts';
import { INPUT } from '../../ui/TextInput';
import { useSortRows } from '../../ui/useSortRows';
import { kindOfPage, searchPages } from './page-search';
import { shellTexts } from '../../../../../src/i18n/shell.ts';

/** With fewer pages than these, all of them are seen at once and there is nothing to search. */
const SEARCH_FROM = 8;

const ROW_BUTTON =
  'flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl px-2 text-left text-[13px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand pointer-coarse:min-h-11';

interface RenameInputProps {
  page: PageInfo;
  /** `byKeys` when it was left with Enter or Escape: the focus goes back to the row. */
  done: (byKeys: boolean) => void;
}

function RenameInput({ page, done }: RenameInputProps) {
  const [name, setName] = useState(page.name);
  const isOver = useRef(false);
  const leave = (isKept: boolean, byKeys: boolean): void => {
    if (isOver.current) return;
    isOver.current = true;
    if (isKept && name.trim() !== '' && name !== page.name) runUi('page_rename', { id: page.id, name });
    done(byKeys);
  };
  return (
    <input
      autoFocus
      aria-label={shellTexts().pages.nameOf(page.name)}
      value={name}
      onChange={(e) => setName(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={() => leave(true, false)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
        // Escape was for the field, not for the list too.
        e.preventDefault();
        leave(e.key === 'Enter', true);
      }}
      className={`${INPUT} my-0.5 h-9 flex-1`}
    />
  );
}

function RowAction({ label, tip, glyph, danger = false, active, onClick }: { label: string; tip: string; glyph: GlyphName; danger?: boolean; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      data-tip={tip}
      onClick={onClick}
      className={`size-8 flex-none cursor-pointer place-items-center rounded-lg text-muted focus-visible:outline-2 focus-visible:outline-brand pointer-coarse:size-11 ${active ? 'hidden pointer-coarse:grid' : 'hidden'} pointer-fine:group-focus-within:grid pointer-fine:group-hover:grid ${danger ? 'hover:bg-risk-soft hover:text-risk' : 'hover:bg-ink/8 hover:text-ink'}`}
    >
      <Glyph name={glyph} className="size-4" />
    </button>
  );
}

interface PageListProps {
  id: string;
  pages: readonly PageInfo[];
  activeId: string | undefined;
  isLocked: boolean;
  onPick: (page: PageInfo) => void;
  onAdd: () => void;
  onDelete: (page: PageInfo) => void;
}

/** Every page of the document, over its button: go to one, find it by name, rename, delete, reorder and add. */
export function PageList({ id, pages, activeId, isLocked, onPick, onAdd, onDelete }: PageListProps) {
  const t = shellTexts().pages;
  const [typed, setTyped] = useState('');
  const [renaming, setRenaming] = useState<string>();
  const [said, setSaid] = useState('');
  const field = useRef<HTMLInputElement>(null);
  /** The page whose row takes the focus once it is drawn. */
  const next = useRef<string>(undefined);
  const hasSearch = pages.length >= SEARCH_FROM;
  const seen = hasSearch ? searchPages(pages, typed) : pages;
  const canSort = !isLocked && pages.length > 1 && seen.length === pages.length;

  const move = (from: number, to: number): boolean => {
    const page = pages[from];
    if (!page || to < 0 || to >= pages.length || !runUi('page_move', { id: page.id, to }).changed) return false;
    setSaid(t.moved(page.name, to + 1));
    return true;
  };
  const sort = useSortRows<HTMLUListElement>(seen.map((page) => page.id), pages, move);

  const rows = (): HTMLElement[] => [...(sort.list.current?.querySelectorAll<HTMLElement>('[data-page]') ?? [])];
  const rowOf = (page: string | undefined): HTMLElement | undefined => rows().find((row) => row.dataset.page === page);

  useLayoutEffect(() => {
    const row = rowOf(activeId);
    row?.scrollIntoView?.({ block: 'center' });
    // On a touch screen the field would bring up the keyboard over the list.
    (hasSearch && !isCoarse() ? field.current : row)?.focus({ preventScroll: true });
  }, []);

  useLayoutEffect(() => {
    if (next.current === undefined) return;
    rowOf(next.current)?.focus();
    next.current = undefined;
  });

  const onKeyDown = (e: KeyboardEvent<HTMLElement>): void => {
    if (e.nativeEvent.isComposing || e.defaultPrevented || renaming !== undefined) return;
    const inField = e.target === field.current;
    const all = rows();
    const at = all.findIndex((row) => row === e.target);
    const page = seen[at];
    if (inField && e.key === 'Enter') {
      if (typed.trim() !== '' && seen[0]) onPick(seen[0]);
    } else if (e.altKey && page && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      if (canSort && move(at, at + (e.key === 'ArrowUp' ? -1 : 1))) next.current = page.id;
    } else if (page && !isLocked && e.key === 'F2') setRenaming(page.id);
    else if (page && !isLocked && pages.length > 1 && e.key === 'Delete') onDelete(page);
    else if (e.key === 'ArrowDown') all[at + 1]?.focus();
    else if (e.key === 'ArrowUp') (at === 0 ? field.current : all[at < 0 ? all.length - 1 : at - 1])?.focus();
    else if (!inField && e.key === 'Home') all[0]?.focus();
    else if (!inField && e.key === 'End') all.at(-1)?.focus();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div
      id={id}
      role="dialog"
      aria-label={t.documentPages}
      onKeyDown={onKeyDown}
      className="pointer-events-auto absolute bottom-[calc(100%+12px)] left-0 z-40 flex max-h-[min(70dvh,560px)] w-[min(340px,calc(100vw-24px))] origin-bottom-left animate-grow flex-col overflow-hidden rounded-[18px] bg-white text-ink shadow-isle"
    >
      {hasSearch && (
        <label className="flex flex-none items-center gap-2.5 border-b border-line px-4 has-focus-visible:border-brand">
          <Glyph name="find" className="size-4.5 text-muted" />
          <input
            ref={field}
            type="text"
            aria-label={t.search}
            placeholder={t.search}
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="go"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            className="h-11 min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-muted pointer-coarse:text-base"
          />
        </label>
      )}
      <ul ref={sort.list} aria-label={t.documentPages} className={`m-0 min-h-0 list-none overflow-y-auto overscroll-contain p-1.5 ${sort.dragging === undefined ? '' : 'select-none'}`}>
        {seen.map((page, i) => {
          const isActive = page.id === activeId;
          const kind = kindOfPage(page);
          return (
            <li
              key={page.id}
              className={`group relative flex items-center rounded-xl transition-colors duration-150 ${isActive ? 'bg-ink/8' : 'hover:bg-ink/5'} ${sort.dragging === i ? 'opacity-50' : ''}`}
            >
              <DropLine mark={sort.markOf(i)} />
              {canSort && <SortHandle sort={sort} index={i} title={t.drag} />}
              {renaming === page.id ? (
                <RenameInput
                  page={page}
                  done={(byKeys) => {
                    if (byKeys) next.current = page.id;
                    setRenaming(undefined);
                  }}
                />
              ) : (
                <>
                  <button type="button" data-page={page.id} aria-current={isActive ? 'page' : undefined} onClick={() => onPick(page)} className={ROW_BUTTON}>
                    <span className="w-5 flex-none text-right font-mono text-[11px] text-muted tabular-nums">{page.index + 1}</span>
                    <span title={page.name} className={`min-w-0 flex-1 truncate ${isActive ? 'font-bold' : ''}`}>
                      {page.name}
                    </span>
                    <span title={page.file} className="flex max-w-28 flex-none items-center gap-1 text-[11px] text-muted">
                      {page.file !== undefined && <Glyph name="newtab" className="size-3" />}
                      <span className={`block truncate ${page.file === undefined ? 'first-letter:uppercase' : ''}`}>{page.file ?? kind}</span>
                    </span>
                  </button>
                  {isCollab() && <RowAction label={t.copyLinkOf(page.name)} tip={t.copyLink} glyph="link" active={isActive} onClick={() => void copyWithNotice(atPage(location.href, page.id), t.linkCopied)} />}
                  {!isLocked && <RowAction label={t.renameNamed(page.name)} tip={t.rename} glyph="rename" active={isActive} onClick={() => setRenaming(page.id)} />}
                  {!isLocked && pages.length > 1 && <RowAction danger label={t.removeNamed(page.name)} tip={t.removeTitle} glyph="remove" active={isActive} onClick={() => onDelete(page)} />}
                </>
              )}
            </li>
          );
        })}
      </ul>
      {seen.length === 0 && (
        <p role="status" className="m-0 px-4 pb-4 text-[13px] text-muted">
          {t.noneFound(typed.trim())}
        </p>
      )}
      {!isLocked && (
        <div className="flex-none border-t border-line p-1.5">
          <button type="button" onClick={onAdd} className={`${ROW_BUTTON} w-full font-bold hover:bg-ink/6`}>
            <Glyph name="add" />
            {t.add}
          </button>
        </div>
      )}
      <p role="status" className="sr-only">
        {said}
      </p>
    </div>
  );
}
