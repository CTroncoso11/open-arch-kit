import { useMemo, useRef, useState } from 'react';
import { animationTexts } from 'oak-format/engine/i18n/animation.js';
import { casesPanelTexts } from '../../../../../src/i18n/cases-panel.ts';
import type { ActionTarget } from 'oak-format/engine/model/scene/data.js';
import { useUi } from '../../../store/ui';
import { Chip } from '../../ui/Chip';
import { PickIsle } from '../../ui/PickIsle';
import { runCalls } from './edit-action';
import { useAnimate } from './edited-case';
import { useKeysFirst, usePressed } from './pick-hooks';
import { PieceList } from './PieceList';
import { presetOf } from './round';
import { animateOf, elementsOf, type StepElements } from './step-elements';
import { useStepMarks } from './step-marks';
import { callsFor } from './step-picks';
import { pieceOptions, targetOf } from './targets';
import { useTimeline } from './timeline-store';
import { usePieces } from './usePieces';

const close = (): void => useTimeline.getState().ask(undefined);

/** Asks for the boxes in order: each one that is pressed is a step at once, so the drawing shows its number. */
export function StepPicker() {
  const { steps: t } = casesPanelTexts();
  const { panel, actions } = animationTexts();
  const { doc, index, names, definitions } = usePieces();
  const animate = useAnimate();
  const spec = useMemo(() => animateOf(animate), [animate]);
  const steps = useMemo(() => spec.steps ?? [], [spec]);
  const [isTogether, setTogether] = useState(false);
  const bar = useRef<HTMLDivElement>(null);

  const add = (found: StepElements | undefined): void => {
    if (!found) return useUi.getState().notify(t.notHere, 'bad');
    runCalls(callsFor({ steps, found, isTogether, isScene: presetOf(spec, doc.type) === 'scene', index, definitions }));
  };
  usePressed(bar, (pressed) => add(elementsOf(doc, pressed)));
  useStepMarks(steps, index);
  useKeysFirst((e) => {
    const onControl = e.target instanceof Element && e.target.closest('button,select') !== null;
    if (e.key !== 'Escape' && (e.key !== 'Enter' || onControl)) return false;
    close();
    return true;
  });

  const options = useMemo(() => {
    const isBox = (target: ActionTarget): boolean => typeof target === 'string' && index.piece(target)?.role === 'node';
    return pieceOptions(doc, index, names, false).filter(({ value }) => isBox(targetOf(value)));
  }, [doc, index, names]);
  return (
    <PickIsle ref={bar} aria-label={t.pick}>
      <p role="status" className="m-0 min-w-0 flex-[1_1_130px] leading-tight">
        <b className="block">{t.pick}</b>
        <span className="mt-0.5 block text-muted">{steps.length === 0 ? t.pickNone : panel.count(steps.length)}</span>
      </p>
      <div className="flex flex-none items-center gap-1.5">
        <PieceList label={actions.pick.list} options={options} onPick={(value) => add({ ids: [String(targetOf(value))] })} />
        {steps.length > 0 && (
          <Chip aria-pressed={isTogether} on={isTogether} title={t.togetherHint} onClick={() => setTogether(!isTogether)}>
            {t.together}
          </Chip>
        )}
        <Chip on glyph="check" onClick={close}>
          {actions.pick.done}
        </Chip>
      </div>
    </PickIsle>
  );
}
