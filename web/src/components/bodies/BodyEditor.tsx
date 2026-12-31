import { useMemo, useRef } from 'react';
import { bodiesPanelTexts } from '../../../../src/i18n/bodies-panel.ts';
import { readBody } from 'oak-format/engine/model/data/body/read.js';
import type { Body } from 'oak-format/engine/model/data/types.js';
import { Button } from '../ui/Button';

const LINE_HEIGHT = 20;

interface BodyEditorProps {
  body: Body;
  /** What is being written. */
  text: string;
  /** The body changed since the editor opened: one of the two texts has to be chosen before saving. */
  isOvertaken: boolean;
  onText: (text: string) => void;
  onChoose: (which: 'mine' | 'theirs') => void;
  onSave: () => void;
  onCancel: () => void;
}

/** The raw text of a body with line numbers; what is wrong is said at its line. A broken body can be saved: the file keeps what was written. */
export function BodyEditor({ body, text: draft, isOvertaken, onText, onChoose, onSave, onCancel }: BodyEditorProps) {
  const texts = bodiesPanelTexts();
  const gutter = useRef<HTMLDivElement>(null);
  const view = useMemo(() => readBody({ ...body, text: draft }), [body, draft]);
  const problem = 'problem' in view ? view : undefined;
  const count = draft.split('\n').length;
  return (
    <div
      className="flex flex-col gap-2 p-2"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }}
    >
      <div className={`flex h-72 overflow-hidden rounded border bg-white font-mono text-xs ${problem ? 'border-risk' : 'border-line'}`}>
        <div ref={gutter} aria-hidden className="w-11 flex-none overflow-hidden border-r border-line bg-soft py-1.5 text-right select-none">
          {Array.from({ length: count }, (_, i) => (
            <div key={i} data-gutter={i + 1} style={{ height: LINE_HEIGHT, lineHeight: `${LINE_HEIGHT}px` }} className={`pr-1.5 ${problem?.line === i + 1 ? 'bg-risk font-bold text-on-action' : 'text-muted'}`}>
              {i + 1}
            </div>
          ))}
        </div>
        <textarea
          aria-label={texts.editor}
          aria-invalid={problem !== undefined}
          autoFocus
          spellCheck={false}
          wrap="off"
          value={draft}
          onChange={(e) => onText(e.target.value)}
          onScroll={(e) => {
            if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop;
          }}
          style={{ lineHeight: `${LINE_HEIGHT}px` }}
          className="min-w-0 flex-1 resize-none bg-transparent px-2 py-1.5 whitespace-pre text-ink focus:outline-2 focus:-outline-offset-2 focus:outline-brand"
        />
      </div>
      <p role="alert" className="m-0 text-xs text-risk empty:hidden">
        {problem && (problem.line === undefined ? texts.problems[problem.problem] : texts.errorAt(problem.line, texts.problems[problem.problem]))}
      </p>
      {isOvertaken && (
        <div role="alert" className="flex flex-col gap-1.5 rounded border border-risk bg-risk-soft p-2 text-xs text-ink">
          <p className="m-0">{texts.overtaken}</p>
          <pre aria-label={texts.theirText} tabIndex={0} className="m-0 max-h-32 overflow-auto rounded bg-white p-1.5 font-mono text-xs">
            {body.text}
          </pre>
          <div className="flex gap-1.5">
            <Button className="flex-1" onClick={() => onChoose('theirs')}>
              {texts.useTheirs}
            </Button>
            <Button className="flex-1" onClick={() => onChoose('mine')}>
              {texts.keepMine}
            </Button>
          </div>
        </div>
      )}
      <div className="flex gap-1.5">
        <Button variant="primary" className="flex-1" disabled={isOvertaken} onClick={onSave}>
          {texts.save}
        </Button>
        <Button className="flex-1" onClick={onCancel}>
          {texts.cancel}
        </Button>
      </div>
    </div>
  );
}
