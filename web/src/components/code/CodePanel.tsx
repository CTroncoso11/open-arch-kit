import { useMemo, useState } from 'react';
import { fourPanelTexts } from '../../../../src/i18n/four-panel.ts';
import { useCodec, useDoc, useEditable } from '../../store/doc';
import { useCloud, useCollab } from '../cloud/state';
import { FORMAT_BADGE } from '../shell/kinds';
import { PanelActions, PanelInfo } from '../shell/panels/PanelHeader';
import { usePreview } from '../../store/preview';
import { CodeEditor } from './CodeEditor';
import { packageBlocks } from './fold';
import { FoldedCode } from './FoldedCode';
import { normalize } from './useCodeText';
import { collabTexts } from '../../../../src/i18n/collab.ts';

const BTN =
  'inline-flex cursor-pointer items-center whitespace-nowrap rounded-lg border border-line bg-white px-2.5 py-1 text-xs text-blue pointer-coarse:min-h-11 outline-none hover:enabled:border-steel hover:enabled:bg-soft focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:cursor-default disabled:text-[#bdb3a8]';

function DiskConflict() {
  const resolve = useDoc((s) => s.resolveConflict);
  const t = collabTexts().code;
  return (
    <div role="alert" className="mx-2.5 mt-2 flex items-center gap-2 rounded border border-[#e6d694] bg-[#fbf5dc] px-2.5 py-1.5 text-xs text-[#5e4a00]">
      <span className="flex-1">{t.diskConflict}</span>
      <button type="button" className={BTN} onClick={() => void resolve('disk')}>
        {t.reload}
      </button>
      <button type="button" className={BTN} onClick={() => void resolve('mine')}>
        {t.keep}
      </button>
    </div>
  );
}

/** The text of the file. The packages that it carries are long and nobody writes them here, so until someone writes they are folded. */
function CodeText() {
  const raw = useDoc((s) => s.code ?? s.text);
  const file = useDoc((s) => s.file);
  const isOak = useCodec().format === 'oak';
  const isWrong = usePreview((s) => s.diagnostics.length > 0);
  /** The file that is being written, and the line where it starts. */
  const [written, setWritten] = useState<{ file: string | undefined; line?: number }>();
  const text = useMemo(() => normalize(raw), [raw]);
  const lines = useMemo(() => text.split('\n'), [text]);
  const blocks = useMemo(() => (isOak ? packageBlocks(lines) : []), [isOak, lines]);
  const texts = fourPanelTexts().code;
  const isWhole = written !== undefined && written.file === file;
  const isFolded = blocks.length > 0 && !isWhole && !isWrong;
  return (
    <>
      {blocks.length > 0 && !isWrong && (
        <div className="flex justify-end px-2.5 pt-2">
          <button type="button" className={BTN} onClick={() => setWritten(isFolded ? { file, line: 0 } : undefined)}>
            {isFolded ? texts.write : texts.fold}
          </button>
        </div>
      )}
      {isFolded ? (
        <FoldedCode {...{ text, lines, blocks }} onWrite={(line) => setWritten({ file, line })} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col" onFocus={() => isWhole || setWritten({ file })}>
          <CodeEditor startAt={isWhole ? written.line : undefined} />
        </div>
      )}
    </>
  );
}

export function CodePanel() {
  const t = collabTexts().code;
  const file = useDoc((s) => s.file);
  const codec = useCodec();
  const editable = useEditable();
  const collab = useCollab();
  const title = useCloud((s) => s.current?.title);
  const name = collab ? title : file;
  const saveState = useDoc((s) => s.saveState);
  const diskConflict = useDoc((s) => s.diskConflict);
  const persist = useDoc((s) => s.persist);

  return (
    <section aria-label={t.editor} className="flex min-h-0 min-w-0 flex-col bg-white">
      <PanelInfo>
        <span className={`truncate ${collab ? '' : 'font-mono'}`} title={name}>
          {name ?? '—'}
        </span>
        {file && (
          <span className="flex-none rounded-sm bg-soft px-1 font-mono text-[9px] font-bold">
            {FORMAT_BADGE[codec.format]}
            {editable ? '' : t.readOnly}
          </span>
        )}
      </PanelInfo>
      {!collab && (
        <PanelActions>
          <button
            type="button"
            className={BTN}
            title={t.saveTitle}
            disabled={!file || !codec.editable || saveState === 'saved' || saveState === 'saving'}
            onClick={() => void persist()}
          >
            {saveState === 'saving' ? t.saving : t.save}
            <kbd className="ml-1 rounded-[3px] border border-line px-[3px] font-mono text-[10px] text-muted">Ctrl S</kbd>
          </button>
        </PanelActions>
      )}
      {diskConflict && <DiskConflict />}
      <CodeText />
    </section>
  );
}
