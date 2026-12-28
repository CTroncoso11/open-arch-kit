import { lazy, useState } from 'react';
import type { LiveFile } from '../../../api/schemas';
import { recentFiles, useWorkspace } from '../../../store/workspace';
import { useMode } from '../../../sync/mode';
import { Button } from '../../ui/Button';
import { LoadWhen } from '../../ui/LoadWhen';
import { Glyph } from '../../ui/Glyph';
import { FORMAT_BADGE, KIND_LABEL } from '../kinds';
import { switchFile } from '../navigation';
import { useTemplateStart } from '../new-diagram';
import { KindThumb } from '../ShapeThumb';
import { OakLogo } from '../OakLogo';
import { TemplateGallery } from './TemplateGallery';
import { createFile } from './templates';
import { shellTexts } from '../../../../../src/i18n/shell.ts';

const NewFileDialog = lazy(() => import('../NewFileDialog').then((m) => ({ default: m.NewFileDialog })));
const ImportDialog = lazy(() => import('../ImportDialog').then((m) => ({ default: m.ImportDialog })));
const DatabaseImportDialog = lazy(() => import('../DatabaseImportDialog').then((m) => ({ default: m.DatabaseImportDialog })));

const HEADING = 'text-[10px] font-bold tracking-[.12em] text-muted uppercase';

function FileRow({ file }: { file: LiveFile }) {
  return (
    <li>
      <button
        type="button"
        onClick={() => void switchFile(file.path)}
        className="flex w-full min-w-0 cursor-pointer items-center gap-2.5 rounded px-2.5 py-2 text-left hover:bg-soft focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
      >
        <KindThumb kind={file.kind} />
        <span className="flex min-w-0 flex-1 flex-col">
          <b className="truncate text-navy">{file.title || file.path.split('/').pop()}</b>
          <span className="truncate text-[11px] text-muted">{file.path}</span>
        </span>
        <span className="hidden flex-none rounded-sm border border-steel px-1 text-[9px] font-bold tracking-[.08em] text-blue uppercase sm:inline">{KIND_LABEL[file.kind]}</span>
        <span className="flex-none rounded-sm bg-soft px-1 font-mono text-[9px] font-bold text-muted">{FORMAT_BADGE[file.format]}</span>
      </button>
    </li>
  );
}

function FileList({ title, files, empty }: { title: string; files: readonly LiveFile[]; empty?: string }) {
  if (files.length === 0 && !empty) return null;
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-1.5">
      <h2 className={HEADING}>{title}</h2>
      {files.length === 0 ? (
        <p className="rounded-md border border-dashed border-line px-3 py-4 text-xs text-muted">{empty}</p>
      ) : (
        <ul className="flex flex-col rounded-md border border-line bg-white p-1">
          {files.map((f) => (
            <FileRow key={f.path} file={f} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** Shown when no file is open: recent files, the folder's files, a new blank diagram and the template gallery. */
export function StartScreen() {
  const dir = useWorkspace((s) => s.dir);
  const files = useWorkspace((s) => s.files);
  const cloud = useMode((s) => s.mode === 'cloud');
  const [dialog, setDialog] = useState<'new' | 'import' | 'db' | undefined>(undefined);
  const { busy, start } = useTemplateStart(createFile);
  const byPath = new Map(files.map((f) => [f.path, f]));
  const recent = recentFiles(dir).flatMap((p) => byPath.get(p) ?? []);
  const t = shellTexts().start;
  const common = shellTexts().common;

  return (
    <main aria-label={common.home} className="min-h-0 overflow-auto bg-soft">
      <div className="mx-auto flex max-w-[1080px] flex-col gap-7 px-4 py-6 sm:px-8 sm:py-10">
        <OakLogo />
        <header className="flex flex-wrap items-end gap-3">
          <div className="min-w-[180px] flex-1">
            <h1 className="text-xl font-bold text-navy">{t.heading}</h1>
          </div>
          <Button variant="primary" className="h-8 px-3.5" onClick={() => setDialog('new')}>
            <Glyph name="add" className="size-4" />
            {t.newDiagram}
          </Button>
          <Button className="h-8 px-3.5" onClick={() => setDialog('import')} title={common.importTitle}>
            {common.importMore}
          </Button>
          {!cloud && (
            <Button className="h-8 px-3.5" onClick={() => setDialog('db')} title={t.databaseTitle}>
              {t.database}
            </Button>
          )}
        </header>

        <div className="grid gap-6 lg:grid-cols-2">
          <FileList title={common.recent} files={recent} empty={t.noRecent} />
          <FileList title={t.folderFiles} files={files} empty={common.emptyFolder} />
        </div>

        <section aria-label={common.templates} className="flex flex-col gap-2.5">
          <h2 className={HEADING}>{common.templates}</h2>
          <TemplateGallery busy={busy} onUse={start} />
        </section>
      </div>
      <LoadWhen when={dialog === 'new'}>
        <NewFileDialog open={dialog === 'new'} onClose={() => setDialog(undefined)} />
      </LoadWhen>
      <LoadWhen when={dialog === 'import'}>
        <ImportDialog open={dialog === 'import'} onClose={() => setDialog(undefined)} />
      </LoadWhen>
      <LoadWhen when={dialog === 'db'}>
        <DatabaseImportDialog open={dialog === 'db'} onClose={() => setDialog(undefined)} />
      </LoadWhen>
    </main>
  );
}
