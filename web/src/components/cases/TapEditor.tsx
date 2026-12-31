import { useMemo, useRef, useState } from 'react';
import { casesPanelTexts } from '../../../../src/i18n/cases-panel.ts';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import { ActionList } from '../canvas/player/ActionList';
import { editPlace, tapsIn, useAnimate, type EditedPlace } from '../canvas/player/edited-case';
import { useGoBack } from '../canvas/player/pick-hooks';
import { BackButton, IconChip, NOTE, ROW, ROW_MAIN } from '../canvas/player/panel-parts';
import { animateOf } from '../canvas/player/step-elements';
import { usePlayer } from '../canvas/player/store';
import { useActionRows } from '../canvas/player/useActionRows';
import { usePieces } from '../canvas/player/usePieces';
import { Section } from '../inspector/InspectorParts';
import { PanelActions, PanelTitle } from '../shell/panels/PanelHeader';

/** Tells the row of a case or of a tap from the others. */
export const placeKey = ({ kind, id }: EditedPlace): string => `${kind}:${id}`;

/** The pieces that do something when they are touched. */
export function TapList({ doc }: { doc: JsonObject }) {
  const t = casesPanelTexts().taps;
  const { names } = usePieces();
  const taps = tapsIn(doc).flatMap(({ on, actions }) => (typeof on === 'string' ? [{ on, count: objects(actions).length }] : []));
  if (taps.length === 0) return null;
  return (
    <Section id="tapReply" title={t.title}>
      <div className="flex flex-col gap-2">
        <p className={NOTE}>{t.hint}</p>
        <ul aria-label={t.list} className="m-0 flex list-none flex-col gap-[7px] p-0">
          {taps.map(({ on, count }) => (
            <li key={on} className={ROW}>
              <button
                type="button"
                aria-label={t.open(names.piece(on))}
                data-place={placeKey({ kind: 'tap', id: on })}
                onClick={() => editPlace({ kind: 'tap', id: on })}
                className={`${ROW_MAIN} flex items-center gap-2 px-3.5 py-1.5`}
              >
                <span className="min-w-0 flex-1 truncate text-[14px] font-bold">{names.piece(on)}</span>
                <span className="flex-none text-[13px] text-muted">{t.actions(count)}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Section>
  );
}

/** What happens when a piece is touched, with the action editor of the steps. */
export function TapEditor({ on, locked }: { on: string; locked: boolean }) {
  const { taps: t, cases } = casesPanelTexts();
  const pieces = usePieces();
  const animate = useAnimate();
  const steps = useMemo(() => animateOf(animate).steps ?? [], [animate]);
  const isEmpty = !steps[0]?.actions?.length;
  const [said, setSaid] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const rows = useActionRows(root, steps, pieces, setSaid);
  const onKeyDown = useGoBack(root, () => ({ close: () => editPlace(undefined) }));
  return (
    <div className="contents" onKeyDown={onKeyDown}>
      <BackButton label={cases.back} onClick={() => editPlace(undefined)} />
      <PanelTitle>
        <h3 className="m-0 truncate text-[15px] font-black">{t.head(pieces.names.piece(on))}</h3>
      </PanelTitle>
      {!isEmpty && (
        <PanelActions>
          <IconChip glyph="play" tone="ember" label={t.try} onClick={() => usePlayer.getState().tryOut()} />
        </PanelActions>
      )}
      <div className="flex flex-col gap-2.5 px-3.5">
        {isEmpty && <p className={NOTE}>{t.none}</p>}
        <div ref={root}>
          <ActionList step={0} steps={steps} pieces={pieces} locked={locked} {...rows} />
        </div>
        <p role="status" className="sr-only">
          {said}
        </p>
      </div>
    </div>
  );
}
