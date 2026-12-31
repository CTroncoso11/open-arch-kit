import { useLayoutEffect, useRef, useState, type DragEvent } from 'react';
import { FileKindSchema } from '../../../api/schemas';
import { activePage, pagesOf, type PageInfo } from 'oak-format/engine/model/pages.js';
import { runUi } from '../../../commands/run';
import { diagramLocked, useDoc, useFileDoc } from '../../../store/doc';
import { useLayout } from '../../../store/ui';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Glyph } from '../../ui/Glyph';
import { controlClass } from '../../ui/Isle';
import { scrollSideways } from '../../ui/scroll-sideways';
import { InNotices, noticeClass } from '../isles/places';
import { blurOnKeys, INPUT } from '../../ui/TextInput';
import { KIND_LABEL } from '../kinds';
import { AddPageDialog } from './AddPageDialog';
import { OpenPageFile } from './PageFileNote';
import { asPages } from '../../../../../src/model/one-page.ts';
import { shellTexts } from '../../../../../src/i18n/shell.ts';

const PAGE_MIME = 'application/x-oak-page';

function kindLabel(type: string | undefined): string {
  const kind = FileKindSchema.safeParse(type);
  return kind.success ? KIND_LABEL[kind.data] : '';
}

function RenameInput({ page, done }: { page: PageInfo; done: () => void }) {
  const [name, setName] = useState(page.name);
  const commit = (): void => {
    if (name.trim() !== '' && name !== page.name) runUi('page_rename', { id: page.id, name });
    done();
  };
  return (
    <input
      autoFocus
      aria-label={shellTexts().pages.nameOf(page.name)}
      value={name}
      onChange={(e) => setName(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={commit}
      onKeyDown={(e) =>
        blurOnKeys(e, () => {
          setName(page.name);
          done();
        })
      }
      className={`${INPUT} h-10 w-36 flex-none rounded-xl py-0.5 text-xs pointer-coarse:h-11`}
    />
  );
}

interface TabProps {
  page: PageInfo;
  active: boolean;
  onDelete: (() => void) | undefined;
}

function Tab({ page, active, onDelete }: TabProps) {
  const [renaming, setRenaming] = useState(false);
  const drop = (e: DragEvent): void => {
    const id = e.dataTransfer.getData(PAGE_MIME);
    if (!id) return;
    e.preventDefault();
    runUi('page_move', { id, to: page.index });
  };
  if (renaming) return <RenameInput page={page} done={() => setRenaming(false)} />;
  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(PAGE_MIME, page.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(PAGE_MIME)) e.preventDefault();
      }}
      onDrop={drop}
      data-active={active || undefined}
      className="group relative flex h-10 flex-none items-center rounded-xl transition-colors duration-[260ms] hover:bg-ink/6 pointer-coarse:h-11"
    >
      <button
        type="button"
        role="tab"
        aria-selected={active}
        data-tip={shellTexts().pages.tabHint(page.file ? shellTexts().pages.fileOf(page.file) : kindLabel(page.type))}
        onClick={() => useDoc.getState().setPage(page.id)}
        onDoubleClick={() => setRenaming(true)}
        className={`h-full min-w-10 cursor-pointer rounded-xl text-[13px] whitespace-nowrap focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand pointer-coarse:min-w-11 ${onDelete ? 'px-[18px]' : 'px-3'} ${onDelete && active ? 'pointer-coarse:pr-11' : ''} ${active ? 'font-bold text-ink' : 'text-muted'}`}
      >
        {page.name}
        {page.file && <span className="ml-1 inline-block align-[-1px] text-muted"><Glyph name="newtab" className="size-3" /></span>}
      </button>
      {onDelete && <button
        type="button"
        aria-label={shellTexts().pages.removeNamed(page.name)}
        data-tip={shellTexts().pages.removeTitle}
        onClick={onDelete}
        className={`absolute right-0 hidden size-4 cursor-pointer items-center justify-center rounded-md text-muted group-hover:flex hover:bg-risk-soft hover:text-risk focus-visible:flex pointer-coarse:size-11 pointer-coarse:group-hover:hidden ${active ? 'pointer-coarse:!flex' : ''}`}
      >
        <Glyph name="remove" className="size-3.5" />
      </button>}
    </div>
  );
}

interface Mark {
  left: number;
  width: number;
}

/** Where the open tab is, for the mark that slides to it. */
function useMark(active: string | undefined) {
  const list = useRef<HTMLDivElement>(null);
  const [mark, setMark] = useState<Mark>();
  const measure = (): void => {
    const tab = list.current?.querySelector<HTMLElement>('[data-active]');
    const next = tab ? { left: tab.offsetLeft, width: tab.offsetWidth } : undefined;
    setMark((was) => (was?.left === next?.left && was?.width === next?.width ? was : next));
  };
  useLayoutEffect(measure);
  useLayoutEffect(() => {
    const el = list.current;
    const show = (): void => el?.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    show();
    if (!el || typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(() => {
      measure();
      show();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [active]);
  return { list, mark };
}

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

/** Beside the tabs; narrower than a desktop there is no width for it there and it is one more notice. */
function FilePageNote({ page }: { page: PageInfo }) {
  const { device } = useLayout();
  const content = (
    <>
      <span>{shellTexts().pages.readOnly}</span>
      <OpenPageFile page={page} />
    </>
  );
  if (device === 'desktop') return <div className="flex flex-none items-center gap-2 pr-1 pl-2 text-xs whitespace-nowrap text-muted">{content}</div>;
  return (
    <InNotices>
      <div className={noticeClass('note', 'order-4')}>{content}</div>
    </InNotices>
  );
}

/** The pages of the document, one or more: switch, add, rename (double-click), delete (with confirmation) and reorder (drag). */
export function PageTabs() {
  const doc = useFileDoc();
  const current = useDoc((s) => s.page);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<PageInfo | undefined>(undefined);
  const isLocked = useDoc(diagramLocked);
  const file = doc && asPages(doc);
  const active = file && activePage(file, current);
  const { list, mark } = useMark(active?.id);
  if (!file) return null;
  const pages = pagesOf(file);
  const t = shellTexts().pages;
  return (
    <nav aria-label={t.label} className="flex max-w-full min-w-0 items-center gap-0.5">
      <div ref={list} role="tablist" aria-label={t.documentPages} onWheel={scrollSideways} className="relative flex min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]">
        {mark && (
          <span aria-hidden style={mark} className="pointer-events-none absolute inset-y-0 rounded-xl bg-ink/6 transition-[left,width] duration-500 ease-grow after:absolute after:inset-x-3 after:bottom-1 after:h-0.5 after:rounded-full after:bg-ember" />
        )}
        {pages.map((p) => (
          <Tab key={p.id} page={p} active={p.id === active?.id} onDelete={pages.length > 1 && !isLocked ? () => setDeleting(p) : undefined} />
        ))}
      </div>
      {!isLocked && (
        <button type="button" aria-label={t.add} data-tip={t.add} onClick={() => setAdding(true)} className={controlClass('isle', false, 'text-muted')}>
          <Glyph name="add" />
        </button>
      )}
      {active?.file !== undefined && <FilePageNote page={active} />}
      <AddPageDialog open={adding} onClose={() => setAdding(false)} />
      <ConfirmDelete page={deleting} onClose={() => setDeleting(undefined)} />
    </nav>
  );
}
