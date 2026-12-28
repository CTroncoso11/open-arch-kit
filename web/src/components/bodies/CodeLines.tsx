import { useState } from 'react';
import { bodiesPanelTexts } from '../../../../src/i18n/bodies-panel.ts';
import type { BodyToken } from 'oak-format/engine/model/data/body/types.js';
import { shownLine } from './body-view';
import { ShowMore } from './ShowMore';

const COLOURS: Readonly<Record<BodyToken['kind'], string>> = {
  key: 'text-[#8c3a12] dark:text-[#ff9a66]',
  string: 'text-[#2c6a1e] dark:text-[#92d277]',
  number: 'text-[#00607a] dark:text-[#6fc7e0]',
  word: 'text-[#7b3f8f] dark:text-[#d59be6]',
  punct: '',
  comment: 'text-muted italic',
  plain: '',
};

export const LINE_PAGE = 200;

export function CodeLines({ lines, revealed, errorLine }: { lines: readonly (readonly BodyToken[])[]; revealed: boolean; errorLine?: number }) {
  const texts = bodiesPanelTexts();
  const [limit, setLimit] = useState(LINE_PAGE);
  return (
    <div className="flex min-w-0 flex-col py-1.5 font-mono text-xs leading-[1.55]">
      {lines.slice(0, Math.max(limit, errorLine ?? 0)).map((tokens, i) => {
        const line = shownLine(tokens, revealed);
        const bad = errorLine === i + 1;
        return (
          <div key={i} data-line={i + 1} className={`grid grid-cols-[2.6rem_minmax(0,1fr)] ${bad ? 'bg-risk-soft' : ''}`}>
            <span aria-hidden className={`pr-1 text-right select-none ${bad ? 'font-bold text-risk' : 'text-muted'}`}>
              {bad ? `! ${i + 1}` : i + 1}
            </span>
            <code className="pr-2 pl-2.5 break-words whitespace-pre-wrap">
              {line.segments.map((segment, at) =>
                segment.secret ? (
                  <span key={at} title={texts.hidden} aria-label={texts.hidden} className="font-bold text-muted">
                    {segment.text}
                  </span>
                ) : (
                  <span key={at} data-kind={segment.kind} className={COLOURS[segment.kind]}>
                    {segment.text}
                  </span>
                ),
              )}
              {line.cut && <span className="text-muted italic"> … ({texts.lineCut})</span>}
            </code>
          </div>
        );
      })}
      <ShowMore rest={lines.length - limit} onClick={() => setLimit(limit + LINE_PAGE * 5)} />
    </div>
  );
}
