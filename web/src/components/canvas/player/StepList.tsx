import { useEffect, useMemo, useRef, useState } from 'react';
import { animationTexts } from 'oak-format/engine/i18n/animation.js';
import { casesPanelTexts } from '../../../../../src/i18n/cases-panel.ts';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import type { AnimateStep, MotionPreset } from 'oak-format/engine/motion/types.js';
import { useSelection } from '../../../store/selection';
import { useUi } from '../../../store/ui';
import { Chip } from '../../ui/Chip';
import { DropLine, MoveButtons, SortHandle } from '../../ui/SortParts';
import { TextInput } from '../../ui/TextInput';
import { useSortRows, type SortRows } from '../../ui/useSortRows';
import { ActionList, type ActionRows } from './ActionList';
import { readSeconds } from './bars';
import { editAnimation as edit, runCalls } from './edit-action';
import { backOnEscape, IconChip, ROW, ROW_MAIN, WIDE } from './panel-parts';
import type { Round } from './round';
import { elementsOf, outlineStep } from './step-elements';
import { dataTurns, showStep, useStepNamer, type NamedStep } from './step-focus';
import { stepId, useStepIds } from './step-ids';
import { askSteps } from './step-play';
import { evened } from './step-times';
import { callFor, StepTimes } from './StepTimes';
import { useOpenStep, useTimeline } from './timeline-store';
import { useActionRows } from './useActionRows';
import { usePieces, type Pieces } from './usePieces';

/* The step editor: the same one for the animation of the diagram and for each of its cases. */

const { panel: texts, actions: actionTexts } = animationTexts();

interface StepBodyProps {
  index: number;
  steps: readonly AnimateStep[];
  title: string;
  preset: MotionPreset;
  locked: boolean;
  sort: SortRows<HTMLOListElement>;
  pieces: Pieces;
  actions: Pick<ActionRows, 'drag' | 'onPoint' | 'onMoved'>;
  onPlay: ((step: number) => void) | undefined;
}

/** What a step that is open lets a person change. */
function StepBody({ index, steps, title, preset, locked, sort, pieces, actions, onPlay }: StepBodyProps) {
  const { steps: t } = casesPanelTexts();
  const n = index + 1;
  const even = (): void => {
    runCalls(evened(steps, index, pieces.definitions).map(({ at, times }) => callFor(at, times)));
    useUi.getState().notify(t.evened, 'good');
  };
  const hasTimes = preset !== 'pulse';
  return (
    <div className="flex min-w-0 flex-col gap-2.5 px-2.5 pb-2.5">
      {hasTimes && <StepTimes index={index} steps={steps} preset={preset} title={title} locked={locked} pieces={pieces} />}
      <TextInput
        aria-label={texts.label(n)}
        mode="blur"
        disabled={locked}
        placeholder={texts.labelPlaceholder}
        value={steps[index]?.label ?? ''}
        onCommit={(text) => edit({ action: 'update_step', at: index, label: text.trim() || null })}
        className="min-h-9 rounded-[13px]! px-3! pointer-coarse:min-h-11"
      />
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        {!locked && (
          <>
            <MoveButtons sort={sort} index={index} count={steps.length} up={texts.moveUp(n)} down={texts.moveDown(n)} />
            {hasTimes && steps.length > 1 && (
              <Chip title={t.evenHint} onClick={even}>
                {t.even}
              </Chip>
            )}
          </>
        )}
        <span className="ml-auto flex">
          {onPlay && <IconChip glyph="play" tone="quiet" label={texts.playingFrom(n)} onClick={() => onPlay(index)} />}
          {!locked && <IconChip glyph="remove" tone="quiet" label={texts.remove(n)} onClick={() => edit({ action: 'remove_step', at: index })} />}
        </span>
      </div>
      <ActionList step={index} steps={steps} pieces={pieces} locked={locked} {...actions} />
    </div>
  );
}

interface StepRowProps extends Omit<StepBodyProps, 'title'> {
  name: NamedStep;
  /** How long it lasts in the round. */
  holdMs: number | undefined;
  isOpen: boolean;
  onPoint: (on: boolean) => void;
}

function StepRow({ name: { names, title, label }, holdMs, isOpen, onPoint, ...body }: StepRowProps) {
  const { index, steps, locked, sort, actions, pieces } = body;
  const step = steps[index];
  const n = index + 1;
  const row = useRef<HTMLLIElement>(null);
  const door = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (isOpen) row.current?.scrollIntoView?.({ block: 'nearest' });
  }, [isOpen]);
  if (!step) return null;
  const count = step.actions?.length ?? 0;
  const about = [names.length > 0 ? label : undefined, ...dataTurns(pieces.data, index), count > 0 ? casesPanelTexts().taps.actions(count) : undefined].filter(Boolean).join(' · ');
  const isTarget = !isOpen && actions.drag.markOf(index) !== undefined;
  const { openStep } = useTimeline.getState();
  const toggle = (): void => {
    // Safari does not give the keyboard to a button that is pressed.
    door.current?.focus({ preventScroll: true });
    openStep(isOpen ? undefined : index);
    if (!isOpen) showStep(step);
  };
  return (
    <li
      ref={row}
      {...(isOpen ? {} : { 'data-action-list': index, 'data-closed': '' })}
      onPointerEnter={() => onPoint(true)}
      onPointerLeave={() => onPoint(false)}
      onFocus={() => {
        onPoint(true);
        // The only step is open by itself: once somebody writes in it, it stays so when there are more.
        if (isOpen) openStep(index);
      }}
      onBlur={() => onPoint(false)}
      onKeyDown={(e) => isOpen && backOnEscape(e, door.current, () => openStep(undefined))}
      className={`${ROW} flex-col ${isTarget ? 'outline-2 outline-brand' : ''} ${sort.dragging === index ? 'opacity-50' : ''}`}
    >
      <DropLine mark={sort.markOf(index)} />
      <div className="flex min-w-0 items-center">
        {!locked && <SortHandle sort={sort} index={index} title={texts.drag} />}
        <button ref={door} type="button" aria-label={texts.step(n, title)} aria-expanded={isOpen} title={texts.selectHint} onClick={toggle} className={`${ROW_MAIN} flex items-center gap-2.5 py-1.5 pr-3 ${locked ? 'pl-3' : 'pl-1'}`}>
          <span className="grid size-7 flex-none place-items-center rounded-[10px] bg-ink text-[13px] font-black text-white tabular-nums">{n}</span>
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 text-[14px] leading-tight font-bold break-words">
              {names.length === 0 && title}
              {names.map((e, i) => (
                <span key={i} className={e.missing ? 'text-risk' : undefined}>
                  {i > 0 && ', '}
                  {e.text}
                </span>
              ))}
            </span>
            {about !== '' && <span className="mt-0.5 block truncate text-[13px] leading-tight text-muted">{about}</span>}
          </span>
          {holdMs !== undefined && <span className="flex-none font-mono text-[13px] text-muted tabular-nums">{readSeconds(holdMs)} s</span>}
        </button>
      </div>
      {isOpen && <StepBody {...body} title={title} />}
    </li>
  );
}

interface StepListProps {
  steps: readonly AnimateStep[];
  timeline: Round | undefined;
  preset: MotionPreset;
  locked: boolean;
  onPlay: (step: number) => void;
}

export function StepList({ steps, timeline, preset, locked, onPlay }: StepListProps) {
  const pieces = usePieces();
  const [pointed, setPointed] = useState<number>();
  const [said, setSaid] = useState('');
  const nameStep = useStepNamer(pieces);
  const open = useOpenStep();
  // The bar that asks for pieces outlines what is picked in the same layer.
  const picking = useTimeline((s) => s.pick !== undefined);
  const drawStep = useMemo(() => {
    if (picking) return undefined;
    const step = pointed === undefined ? undefined : timeline?.steps[pointed];
    return step && ((svg: SVGSVGElement) => outlineStep(svg, step));
  }, [picking, pointed, timeline]);

  const ids = useStepIds();
  const keys = steps.map((_, i) => stepId(ids, i) ?? i);
  const sort = useSortRows<HTMLOListElement>(keys, steps, (from, to) => {
    if (!edit({ action: 'move_step', from, to })) return false;
    setSaid(texts.moved(from + 1, to + 1));
    return true;
  });
  const actions = useActionRows(sort.list, steps, pieces, setSaid, drawStep);

  return (
    <>
      <ol ref={sort.list} aria-label={texts.steps} className={`m-0 flex list-none flex-col gap-[7px] p-0 ${sort.dragging === undefined ? '' : 'select-none'}`}>
        {steps.map((step, i) => (
          <StepRow
            key={keys[i]}
            index={i}
            steps={steps}
            name={nameStep(step, i)}
            holdMs={preset === 'pulse' ? undefined : timeline?.steps[i]?.holdMs}
            isOpen={open === i}
            preset={preset}
            locked={locked}
            sort={sort}
            pieces={pieces}
            actions={actions}
            onPoint={(on) => setPointed((was) => (on ? i : was === i ? undefined : was))}
            // The pulse shows everything at once: it cannot start at a step.
            onPlay={preset === 'pulse' ? undefined : onPlay}
          />
        ))}
      </ol>
      <p role="status" className="sr-only">
        {said}
      </p>
    </>
  );
}

/** Adds steps: pressing the boxes in the drawing, with what is selected in it, or one that will only have actions. */
export function AddStep({ doc, count }: { doc: JsonObject; count: number }) {
  const selection = useSelection((s) => s.selection);
  const elements = elementsOf(doc, selection);
  const addEmpty = (): void => {
    if (edit({ action: 'add_step', label: actionTexts.newStepLabel(count + 1) })) useTimeline.getState().openStep(count);
  };
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Chip on glyph="touch" onClick={askSteps} className={WIDE}>
        {casesPanelTexts().steps.add}
      </Chip>
      <div className="flex flex-wrap gap-1.5">
        {elements && <Chip onClick={() => edit({ action: 'add_step', ...elements })}>{texts.add}</Chip>}
        <Chip title={actionTexts.newStepHint} onClick={addEmpty}>
          {actionTexts.newStep}
        </Chip>
      </div>
    </div>
  );
}
