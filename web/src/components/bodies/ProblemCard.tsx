import { bodiesPanelTexts } from '../../../../src/i18n/bodies-panel.ts';
import type { Problem } from 'oak-format/engine/model/data/body/content.js';
import { Glyph } from '../ui/Glyph';

const FIELDS = ['type', 'title', 'status', 'detail', 'instance'] as const satisfies readonly (keyof Problem)[];

export function ProblemCard({ problem }: { problem: Problem }) {
  const texts = bodiesPanelTexts();
  const bad = (problem.status ?? 0) >= 400;
  return (
    <dl className={`m-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-[13px] p-2.5 text-xs ${bad ? 'bg-risk-soft' : 'bg-soft'}`}>
      {FIELDS.filter((field) => problem[field] !== undefined).map((field) => (
        <div key={field} className="contents">
          <dt className="text-muted">{texts.problemDetails[field]}</dt>
          <dd className={`m-0 break-words ${field === 'title' || field === 'status' ? 'font-bold' : ''}`}>
            {field === 'status' && bad && <Glyph name="notice" className="mr-1 inline-block size-3.5 align-[-2px]" />}
            {String(problem[field]).slice(0, 1_000)}
          </dd>
        </div>
      ))}
    </dl>
  );
}
