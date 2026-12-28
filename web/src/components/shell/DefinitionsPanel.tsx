import type { ReactNode } from 'react';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import type { DocView } from 'oak-format/engine/model/pages.js';
import { diagramLocked, useCodec, useDoc, useFileDoc, useView } from '../../store/doc';
import { Note } from '../inspector/InspectorParts';
import { PanelInfo } from './panels/PanelHeader';

const texts = inspectorTexts();

/** The file on screen, as a panel of its definitions needs it. */
export interface OpenFile {
  file: JsonObject;
  view: DocView | undefined;
  page: string | undefined;
  locked: boolean;
}

interface DefinitionsPanelProps {
  title: string;
  /** How many definitions there are, under the title of the card. */
  count: (file: JsonObject, page: string | undefined) => string;
  /** Said for a file of another format, which cannot hold them. */
  imported: string;
  /** What stays in sight under the rest. */
  foot?: (open: OpenFile) => ReactNode;
  children: (open: OpenFile) => ReactNode;
}

/** The frame of a panel with something that the file defines: its head, and why it cannot be changed. */
export function DefinitionsPanel({ title, count, imported, foot, children }: DefinitionsPanelProps) {
  const file = useFileDoc();
  const view = useView();
  const page = useDoc((s) => s.page);
  const editable = useCodec().editable;
  const locked = useDoc(diagramLocked);
  return (
    <aside aria-label={title} className="flex min-h-0 min-w-0 flex-col border-l border-line bg-white">
      <PanelInfo>
        <span className="truncate">{file ? count(file, page) : ''}</span>
      </PanelInfo>
      <div className="min-h-0 flex-1 overflow-auto pt-3 pb-6">
        {!editable && <Note>{imported}</Note>}
        {editable && locked && <Note>{texts.shell.readOnly}</Note>}
        {editable && !file && <Note bad>{texts.inspector.invalidCodeHint}</Note>}
        {editable && file && children({ file, view, page, locked })}
      </div>
      {editable && file && foot?.({ file, view, page, locked })}
    </aside>
  );
}
