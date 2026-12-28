import type { JsonObject } from 'oak-format/engine/model/model.js';
import { END_LABEL, endSide, hasManualPath, SIDE_LABEL, SIDES, sideOf } from '../../../../src/model/edit/route.ts';
import { edgeRef, runUi } from '../../commands/run';
import { Button } from '../ui/Button';
import { Field } from '../ui/Field';
import { Select } from '../ui/Select';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';

const texts = inspectorTexts();

const ENDS = ['from', 'to'] as const;
const SIDE_OPTIONS = SIDES.map((s) => ({ value: s, label: SIDE_LABEL[s] }));

export const sideFieldId = (end: (typeof ENDS)[number]): string => `f-side-${end}`;

/** After a reset the button goes away: focus moves to the route picker (or the exit side when there is none). */
function focusRouteControl(): void {
  const radio = document.querySelector<HTMLElement>('#f-route [role="radio"][aria-checked="true"]');
  (radio ?? document.getElementById(sideFieldId('from')))?.focus();
}

/** Manual state of the line, shown beside the route picker: a tag and the button that gives the line back to the router. */
function ManualState({ index }: { index: number }) {
  const reset = (): void => {
    focusRouteControl();
    runUi('edge_route', { id: edgeRef(index), reset: true });
  };
  return (
    <div className="col-span-2 flex min-w-0 items-center gap-2">
      <span className="flex-none rounded-sm border border-navy px-1.5 py-px text-[9px] font-bold tracking-[.1em] text-navy uppercase">{texts.edgeRoute.manual}</span>
      <span className="min-w-0 flex-1 truncate text-[11px] text-muted">{texts.edgeRoute.manualState}</span>
      <Button className="h-6 flex-none focus-visible:outline-navy!" title={texts.edgeRoute.resetHint} onClick={reset}>
        {texts.common.reset}
      </Button>
    </div>
  );
}

/** Keyboard path of the route handles: the manual state, and the side each end leaves or enters by. */
export function EdgeRoute({ doc, index }: { doc: JsonObject; index: number }) {
  const setSide = (end: (typeof ENDS)[number], value: string): void => {
    const side = sideOf(value) ?? null;
    runUi('edge_route', end === 'from' ? { id: edgeRef(index), exit: side } : { id: edgeRef(index), enter: side });
  };
  return (
    <>
      {hasManualPath(doc, index) && <ManualState index={index} />}
      {ENDS.map((end) => (
        <Field key={end} label={END_LABEL[end]} htmlFor={sideFieldId(end)} half>
          <Select
            id={sideFieldId(end)}
            value={endSide(doc, index, end) ?? ''}
            options={SIDE_OPTIONS}
            blank={texts.edgeRoute.automatic}
            onChange={(v) => setSide(end, v)}
          />
        </Field>
      ))}
    </>
  );
}
