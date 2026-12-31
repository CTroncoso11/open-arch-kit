import { useState } from 'react';
import { activePage, pagesOf, type PageInfo } from 'oak-format/engine/model/pages.js';
import { runUi } from '../../../commands/run';
import { diagramLocked, useDoc, useFileDoc } from '../../../store/doc';
import type { Popup } from '../../../store/popup';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Glyph } from '../../ui/Glyph';
import { controlClass } from '../../ui/Isle';
import { InNotices, noticeClass } from '../isles/places';
import { AddPageDialog } from './AddPageDialog';
import { OpenPageFile } from './PageFileNote';
import { PageList } from './PageList';
import { asPages } from '../../../../../src/model/one-page.ts';
import { shellTexts } from '../../../../../src/i18n/shell.ts';

function ConfirmDelete({ page, onClose }: { page: PageInfo | undefined; onClose: () => void }) {
  const remove = (): void => {
    if (page) runUi('page_delete', { id: page.id });
    onClose();
  };
  return (
    <Dialog open={page !== undefined} onClose={onClose} labelledBy="delpagettl">
      <div className="flex flex-col gap-3 px-5 pt-[18px] pb-4">
        <h2 id="delpagettl" className="text-[15px] font-bold text-navy">
          {shellTexts().pages.confirmRemove(page?.name ?? '')}
        </h2>
        <p className="text-xs text-muted">{shellTexts().pages.removeHint}</p>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{shellTexts().common.cancel}</Button>
          <Button variant="danger" onClick={remove}>
            {shellTexts().common.remove}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** The page on the canvas is the drawing of another file: how to open it to edit it. */
function FilePageNote({ page }: { page: PageInfo }) {
  return (
    <InNotices>
      <div className={noticeClass('note', 'order-4')}>
        <span>{shellTexts().pages.readOnly}</span>
        <OpenPageFile page={page} />
      </div>
    </InNotices>
  );
}

/** The pages of the open document, and the one on the canvas. */
function usePages(): { pages: PageInfo[]; active: PageInfo | undefined } {
  const doc = useFileDoc();
  const current = useDoc((s) => s.page);
  if (!doc) return { pages: [], active: undefined };
  const file = asPages(doc);
  return { pages: pagesOf(file), active: activePage(file, current) };
}

interface PageSwitchProps {
  popup: Popup<HTMLDivElement>;
  listId: string;
  /** With no width for more, the name of the page is left: the rest is in the list. */
  narrow: boolean;
  onAdd: () => void;
}

/** The page on the canvas and its place among the others: opens the list of all of them, goes to the one before or after, or adds one. It takes the same width with any number of pages. */
export function PageSwitch({ popup, listId, narrow, onAdd }: PageSwitchProps) {
  const { pages, active } = usePages();
  const isLocked = useDoc(diagramLocked);
  if (!active) return null;
  const t = shellTexts().pages;
  const hasMany = pages.length > 1;
  const step = (by: -1 | 1) => {
    const page = pages[active.index + by];
    const label = by < 0 ? t.previous : t.next;
    return (
      <button type="button" aria-label={label} data-tip={page ? `${label}: ${page.name}` : label} disabled={!page} onClick={() => useDoc.getState().setPage(page?.id)} className={controlClass('isle', false, 'px-0')}>
        <Glyph name="chevron" className={`size-5 ${by < 0 ? 'rotate-90' : '-rotate-90'}`} />
      </button>
    );
  };
  return (
    <nav aria-label={t.label} className="flex max-w-full min-w-0 items-center gap-0.5">
      {hasMany && !narrow && step(-1)}
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={popup.open}
        aria-controls={popup.open ? listId : undefined}
        aria-label={hasMany ? t.current(active.name, active.index + 1, pages.length) : active.name}
        data-tip={hasMany ? `${active.name} · ${t.seeAll}` : t.seeAll}
        onClick={popup.toggle}
        className={controlClass('isle', popup.open, `min-w-0! shrink! ${hasMany ? 'w-52' : 'max-w-52'}`)}
      >
        <span className="min-w-0 flex-1 truncate text-left">{active.name}</span>
        {hasMany && (
          <span className="flex-none font-mono text-[11px] font-normal text-muted tabular-nums">
            {active.index + 1}/{pages.length}
          </span>
        )}
        <Glyph name="chevron" className="-mx-1 size-4 rotate-180 text-muted" />
      </button>
      {hasMany && !narrow && step(1)}
      {!isLocked && !(hasMany && narrow) && (
        <button type="button" aria-label={t.add} data-tip={t.add} onClick={onAdd} className={controlClass('isle', false, 'text-muted')}>
          <Glyph name="add" />
        </button>
      )}
    </nav>
  );
}

interface PagePopupsProps {
  popup: Popup<HTMLDivElement>;
  listId: string;
  adding: boolean;
  setAdding: (adding: boolean) => void;
}

/** What the switch opens: the list, a new page and the question before one is deleted. */
export function PagePopups({ popup, listId, adding, setAdding }: PagePopupsProps) {
  const { pages, active } = usePages();
  const [deleting, setDeleting] = useState<PageInfo>();
  const isLocked = useDoc(diagramLocked);
  return (
    <>
      {popup.open && active && (
        <PageList
          id={listId}
          pages={pages}
          activeId={active.id}
          isLocked={isLocked}
          onPick={(page) => {
            useDoc.getState().setPage(page.id);
            popup.root.current?.querySelector<HTMLElement>('[aria-expanded="true"]')?.focus();
            popup.close();
          }}
          onAdd={() => {
            popup.close();
            setAdding(true);
          }}
          onDelete={(page) => {
            popup.close();
            setDeleting(page);
          }}
        />
      )}
      {active?.file !== undefined && <FilePageNote page={active} />}
      <AddPageDialog open={adding} onClose={() => setAdding(false)} />
      <ConfirmDelete page={deleting} onClose={() => setDeleting(undefined)} />
    </>
  );
}
