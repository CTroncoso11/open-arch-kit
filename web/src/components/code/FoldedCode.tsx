import { useMemo, useState, type MouseEvent } from 'react';
import { fourPanelTexts } from '../../../../src/i18n/four-panel.ts';
import { useSelection } from '../../store/selection';
import { Button } from '../ui/Button';
import { markLineOf } from './caret';
import { codeLines } from './code-lines';
import { foldedRows, type PackageBlock } from './fold';
import { textTones } from './highlight';

const texts = fourPanelTexts().code;
const NOTHING_WRONG = new Map();

interface FoldedCodeProps {
  text: string;
  lines: readonly string[];
  blocks: readonly PackageBlock[];
  /** Writing needs the whole text: from this line, or from its start. */
  onWrite: (line: number) => void;
}

/** A .oak file with only the first line of each package. A press on a line goes on to write there. */
export function FoldedCode({ text, lines, blocks, onWrite }: FoldedCodeProps) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const selection = useSelection((s) => s.selection);
  const html = useMemo(() => codeLines(lines, textTones(text, 'oak'), NOTHING_WRONG), [text, lines]);
  const mark = useMemo(() => markLineOf(text, selection, 'oak') - 1, [text, selection]);
  const toggle = (name: string): void => setOpen((now) => new Set(now.has(name) ? [...now].filter((other) => other !== name) : [...now, name]));
  const write = (e: MouseEvent, line: number): void => {
    // What is selected is to copy it, and the buttons do what they say.
    if (!getSelection()?.isCollapsed || (e.target instanceof Element && e.target.closest('button'))) return;
    onWrite(line);
  };
  return (
    <div role="region" aria-label={texts.folded} tabIndex={0} className="min-h-0 flex-1 overflow-auto bg-white py-3 font-mono text-[15px] leading-[26px] font-medium text-ink -outline-offset-2 focus-visible:outline-2 focus-visible:outline-brand pointer-coarse:text-[16px]">
      <div className="w-max min-w-full">
        {foldedRows(lines.length, blocks, open).map(({ line, block }) => (
          <div key={line} onClick={(e) => write(e, line)} className={`flex min-h-[26px] cursor-text items-center gap-2 pr-3 ${line === mark ? 'bg-ember/10' : ''}`}>
            <span aria-hidden className="w-9 flex-none text-right text-[13px] text-muted opacity-85 select-none">
              {line + 1}
            </span>
            <span dangerouslySetInnerHTML={{ __html: html[line] ?? '' }} className="whitespace-pre" />
            {block && block.end > block.start + 1 && (
              <Button aria-expanded={open.has(block.name)} aria-label={texts.block(block.name)} className="sticky right-2 h-5.5! bg-soft! font-sans" onClick={() => toggle(block.name)}>
                {open.has(block.name) ? texts.foldOne : texts.more(block.end - block.start - 1)}
              </Button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
