import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { LiveFile } from '../../api/schemas';
import { isEditableFormat } from '../../spec/codec';
import { useUi } from '../../store/ui';
import { useWorkspace } from '../../store/workspace';
import { useCollab } from '../cloud/state';
import { Button } from '../ui/Button';
import { LoadWhen } from '../ui/LoadWhen';
import { INPUT } from '../ui/TextInput';
import { Glyph } from '../ui/Glyph';
import { FORMAT_BADGE, FORMAT_NAME, KIND_LABEL } from './kinds';
import { goHome, switchFile } from './navigation';
import { shellTexts } from '../../../../src/i18n/shell.ts';

const NewFileDialog = lazy(() => import('./NewFileDialog').then((m) => ({ default: m.NewFileDialog })));
const ImportDialog = lazy(() => import('./ImportDialog').then((m) => ({ default: m.ImportDialog })));

function FileItem({ file, selected }: { file: LiveFile; selected: boolean }) {
  const editable = isEditableFormat(file.format);
  const ref = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [selected]);
  return (
    <a
      ref={ref}
      href={`#${encodeURIComponent(file.path)}`}
      aria-current={selected ? 'page' : undefined}
      onClick={(e) => {
        e.preventDefault();
        void switchFile(file.path);
      }}
      className={`block border-l-[3px] px-3.5 py-[7px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand ${
        selected ? 'border-brand bg-[#fdf3ea]' : 'border-transparent hover:bg-soft'
      }`}
    >
      <span className="flex items-center gap-1.5 font-bold text-navy">
        {!file.valid && <span className="size-[7px] flex-none rounded-full bg-risk" title={shellTexts().files.invalid} />}
        <span className="truncate">{file.title || file.path.split('/').pop()}</span>
        <span className="ml-auto flex-none rounded-sm border border-steel px-1 text-[9px] font-bold tracking-[.08em] text-blue uppercase">{KIND_LABEL[file.kind]}</span>
        <span
          title={shellTexts().formats.badge(FORMAT_NAME[file.format], !editable)}
          className={`flex-none rounded-sm px-1 font-mono text-[9px] font-bold ${editable ? 'bg-soft text-muted' : 'bg-prop-soft text-prop'}`}
        >
          {FORMAT_BADGE[file.format]}
        </span>
      </span>
      <span className="block truncate text-[11px] text-muted">
        {file.path}
        {file.pages !== undefined && ` · ${shellTexts().counts.pages(file.pages)}`}
      </span>
    </a>
  );
}

function FolderFiles() {
  const files = useWorkspace((s) => s.files);
  const current = useWorkspace((s) => s.current);
  const [query, setQuery] = useState('');
  const [dialog, setDialog] = useState<'new' | 'import' | undefined>(undefined);
  const q = query.trim().toLowerCase();
  const shown = q ? files.filter((f) => `${f.path} ${f.title}`.toLowerCase().includes(q)) : files;
  const t = shellTexts().files;
  const common = shellTexts().common;

  return (
    <>
      <div className="flex gap-1.5 p-2.5">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.filter}
          aria-label={t.filterLabel}
          autoComplete="off"
          className={`${INPUT} py-1`}
        />
        <Button onClick={() => setDialog('new')} title={t.create}>
          {t.new}
        </Button>
        <Button onClick={() => setDialog('import')} title={common.importTitle}>
          {common.importMore}
        </Button>
      </div>
      <nav aria-label={t.list} className="min-h-0 flex-1 overflow-auto pb-2">
        {shown.map((f) => (
          <FileItem key={f.path} file={f} selected={f.path === current} />
        ))}
        {shown.length === 0 && (
          <p className="px-3.5 py-6 text-center text-xs text-muted">{q ? common.noResultsFor(query.trim()) : t.empty}</p>
        )}
      </nav>
      <LoadWhen when={dialog === 'new'}>
        <NewFileDialog open={dialog === 'new'} onClose={() => setDialog(undefined)} />
      </LoadWhen>
      <LoadWhen when={dialog === 'import'}>
        <ImportDialog open={dialog === 'import'} onClose={() => setDialog(undefined)} />
      </LoadWhen>
    </>
  );
}

/** The shared documents list loads with collaboration mode: the file server never downloads it. */
const CloudFiles = lazy(() => import('../cloud/CloudStart').then((m) => ({ default: m.CloudFiles })));

export function FilesPanel() {
  const collab = useCollab();
  return (
    <aside
      aria-label={shellTexts().common.files}
      className="flex min-h-0 min-w-0 flex-col bg-white"
      onClick={(e) => {
        if (e.target instanceof Element && e.target.closest('a')) useUi.getState().closeFiles();
      }}
    >
      <button
        type="button"
        onClick={() => {
          useUi.getState().closeFiles();
          void goHome();
        }}
        className="flex-none cursor-pointer border-b border-line px-3.5 py-2 text-left text-xs font-bold text-blue hover:bg-soft focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand pointer-coarse:py-3.5"
      >
        <Glyph name="left" className="mr-1.5 inline-block size-4 align-[-3px]" />
        {shellTexts().common.home}
      </button>
      {collab ? (
        <Suspense fallback={null}>
          <CloudFiles />
        </Suspense>
      ) : (
        <FolderFiles />
      )}
    </aside>
  );
}
