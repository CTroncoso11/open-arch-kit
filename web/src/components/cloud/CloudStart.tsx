import { useEffect, useState, type ReactNode } from 'react';
import type { CloudDoc } from '../../api/cloud';
import { Button } from '../ui/Button';
import { INPUT } from '../ui/TextInput';
import { Glyph } from '../ui/Glyph';
import { OakLogo } from '../shell/OakLogo';
import { useTemplateStart } from '../shell/new-diagram';
import { TemplateGallery } from '../shell/start/TemplateGallery';
import { DocList } from './DocList';
import { ImportDocDialog } from './ImportDocDialog';
import { createDocFrom, NewDocDialog } from './NewDocDialog';
import { SpaceSwitcher } from './SpaceSwitcher';
import { LIST_POLL_MS, useCloud, watchLists } from './state';
import { collabTexts } from '../../../../src/i18n/collab.ts';

const HEADING = 'text-[10px] font-bold tracking-[.12em] text-muted uppercase';

type DialogKind = 'new' | 'import' | undefined;

/** The name of the team the lists show, if one is picked. */
const useSpaceName = (): string | undefined => useCloud((s) => s.teams.find((t) => t.id === s.space)?.name);

const t = collabTexts().start;
const common = collabTexts().common;

/**
 * The server's documents and the user's teams, listed again each time a list mounts and whenever the server announces a
 * change; the documents also when the page comes back into view and every LIST_POLL_MS while it is visible.
 */
function useDocs(): { docs: CloudDoc[]; listed: boolean; error: string } {
  const docs = useCloud((s) => s.docs);
  const listed = useCloud((s) => s.listed);
  const error = useCloud((s) => s.listError);
  useEffect(() => {
    const { loadTeams, refresh } = useCloud.getState();
    void loadTeams();
    void refresh();
    const unwatch = watchLists();
    const again = (): void => {
      if (document.visibilityState === 'visible') void useCloud.getState().refresh();
    };
    const timer = setInterval(again, LIST_POLL_MS);
    window.addEventListener('focus', again);
    document.addEventListener('visibilitychange', again);
    return () => {
      unwatch();
      clearInterval(timer);
      window.removeEventListener('focus', again);
      document.removeEventListener('visibilitychange', again);
    };
  }, []);
  return { docs, listed, error };
}

interface ListedProps {
  count: number;
  listed: boolean;
  error: string;
  empty: string;
  /** Padding for the messages in the narrow files column. */
  inset?: boolean;
  children: ReactNode;
}

/** The documents, with a failed refresh said above them (the list may be stale), or why there are none. */
function Listed({ count, listed, error, empty, inset = false, children }: ListedProps) {
  const pad = inset ? 'px-2.5' : '';
  return (
    <>
      {error && (
        <div role="alert" className={`flex flex-col items-center gap-2 py-6 text-center text-xs text-risk ${inset ? 'px-2.5' : 'px-3.5'}`}>
          <p>{t.loadFailed(error)}</p>
          <Button onClick={() => void useCloud.getState().refresh()}>{common.retry}</Button>
        </div>
      )}
      {count > 0
        ? children
        : !error && (
            <div className={pad}>
              <p className="rounded-md border border-dashed border-line px-3 py-4 text-center text-xs text-muted">{listed ? empty : t.loading}</p>
            </div>
          )}
    </>
  );
}

function Dialogs({ dialog, onClose }: { dialog: DialogKind; onClose: () => void }) {
  return (
    <>
      <NewDocDialog open={dialog === 'new'} onClose={onClose} />
      <ImportDocDialog open={dialog === 'import'} onClose={onClose} />
    </>
  );
}

/** Start screen in collaboration mode: the documents, a new one and the templates. */
export function CloudStart() {
  const { docs, listed, error } = useDocs();
  const spaceName = useSpaceName();
  const [dialog, setDialog] = useState<DialogKind>(undefined);
  const { busy, start } = useTemplateStart(createDocFrom);

  return (
    <main aria-label={t.home} className="min-h-0 overflow-auto bg-soft">
      <div className="mx-auto flex max-w-[1080px] flex-col gap-7 px-4 py-6 sm:px-8 sm:py-10">
        <OakLogo />
        <header className="flex flex-wrap items-end gap-3">
          <h1 className="min-w-[180px] flex-1 truncate text-xl font-bold text-navy">{spaceName ?? t.yourDiagrams}</h1>
          <Button variant="primary" className="h-8 px-3.5" onClick={() => setDialog('new')}>
            <Glyph name="add" className="size-4" />
            {t.newDiagram}
          </Button>
          <Button className="h-8 px-3.5" onClick={() => setDialog('import')} title={t.importTitle}>
            {common.import}
          </Button>
        </header>
        <section aria-label={t.diagrams} className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className={HEADING}>{t.diagrams}</h2>
            <div className="w-full sm:w-[300px]">
              <SpaceSwitcher />
            </div>
          </div>
          <Listed count={docs.length} listed={listed} error={error} empty={spaceName ? t.emptySpace : t.empty}>
            <DocList docs={docs} />
          </Listed>
        </section>
        <section aria-label={t.templates} className="flex flex-col gap-2.5">
          <h2 className={HEADING}>{t.templates}</h2>
          <TemplateGallery busy={busy} onUse={start} />
        </section>
      </div>
      <Dialogs dialog={dialog} onClose={() => setDialog(undefined)} />
    </main>
  );
}

/** The files column in collaboration mode: a filter, new / import and the documents. */
export function CloudFiles() {
  const { docs, listed, error } = useDocs();
  const current = useCloud((s) => s.current?.id);
  const spaceName = useSpaceName();
  const [query, setQuery] = useState('');
  const [dialog, setDialog] = useState<DialogKind>(undefined);
  const q = query.trim().toLowerCase();
  const shown = q ? docs.filter((d) => d.title.toLowerCase().includes(q)) : docs;

  return (
    <>
      <div className="flex gap-1.5 p-2.5">
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.filter} aria-label={t.filterLabel} autoComplete="off" className={`${INPUT} py-1`} />
        <Button onClick={() => setDialog('new')} title={t.newTitle}>
          {t.new}
        </Button>
        <Button onClick={() => setDialog('import')} title={t.importTitle}>
          {common.import}
        </Button>
      </div>
      <SpaceSwitcher inset />
      <nav aria-label={t.list} className="max-h-[38%] flex-[0_1_auto] overflow-auto pb-2">
        <Listed count={shown.length} listed={listed} error={error} empty={q ? t.noResults(query.trim()) : spaceName ? t.emptySpace : t.noneYet} inset>
          <DocList docs={shown} current={current} compact />
        </Listed>
      </nav>
      <Dialogs dialog={dialog} onClose={() => setDialog(undefined)} />
    </>
  );
}
