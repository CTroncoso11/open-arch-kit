import { useEffect, useRef, type KeyboardEvent } from 'react';
import { animationTexts } from 'oak-format/engine/i18n/animation.js';
import { ACTION_KINDS, type ActionKind } from 'oak-format/engine/model/kinds.js';
import { ACTION_LEVELS_MAX } from 'oak-format/engine/model/limits.js';
import type { Action } from 'oak-format/engine/model/scene/data.js';
import { walkActions, type ActionPath } from 'oak-format/engine/model/scene/walk.js';
import type { AnimateStep } from 'oak-format/engine/motion/types.js';
import { useSelection } from '../../../store/selection';
import { Chip } from '../../ui/Chip';
import { CAPTION } from '../../ui/Field';
import { Glyph } from '../../ui/Glyph';
import { activeCanvas } from '../registry';
import { ActionFields } from './ActionFields';
import { ActionIcon } from './ActionIcon';
import { actionAt, indented, movesOf, samePlace, type ActionPlace } from './action-tree';
import { addAction, editAnimation, followSlot, isEnough, moveAction, type ActionSlot } from './edit-action';
import { editedPlace, useEditedPlace } from './edited-case';
import { hasWhatItNeeds } from './first-action';
import { backOnEscape, IconChip } from './panel-parts';
import { namedBy, targetsOf, wantOf } from './targets';
import { actionId, useStepIds } from './step-ids';
import { sayGone, useTimeline } from './timeline-store';
import { INDENT_PX, type ActionDrag } from './useActionDrag';
import { isBroken, sayAction, type Pieces } from './usePieces';

const texts = animationTexts().actions;

/** The place of an action as a person reads it: `1.2` is the second one that waits for the first. */
const readPath = (path: ActionPath): string => path.map((i) => i + 1).join('.');

/** Adds an action with what is selected on the canvas, or asks for its pieces there. */
function startAdding(kind: ActionKind, slot: ActionSlot, { doc, index }: Pieces): void {
  const later = followSlot(slot);
  const add = (found: Parameters<typeof addAction>[1]): void => {
    const now = later();
    if (!now) return sayGone();
    const place = addAction(kind, found, now);
    if (!place) return;
    useTimeline.getState().choose(place);
    // The next action is about something else most of the times: it asks for its pieces again.
    useSelection.getState().clear();
  };
  const found = targetsOf(doc, useSelection.getState().selection, index);
  if (isEnough(kind, found, doc)) add(found);
  else useTimeline.getState().ask({ want: wantOf(kind), start: kind === 'send' && found.length === 1 ? found : [], onDone: add });
}

/** The kinds of action that the diagram can have, at the end of a step or under an action. */
export function AddActions({ slot, pieces, label, title }: { slot: ActionSlot; pieces: Pieces; label: string; title?: string }) {
  const place = useEditedPlace();
  // A tap plays alone, without the data of a case.
  const data = place?.kind === 'case' ? pieces.data : [];
  const canSend = pieces.index.ids.some((id) => pieces.index.piece(id)?.role === 'node');
  const kinds = ACTION_KINDS.filter((kind) => (kind !== 'send' || canSend) && hasWhatItNeeds(kind, pieces.definitions, data));
  return <ActionChips kinds={kinds} label={label} title={title} onAdd={(kind) => startAdding(kind, slot, pieces)} />;
}

/** A button for each kind of action that can be added. */
export function ActionChips({ kinds, label, title, onAdd }: { kinds: readonly ActionKind[]; label: string; title?: string | undefined; onAdd: (kind: ActionKind) => void }) {
  return (
    <div role="group" aria-label={label} className="flex min-w-0 flex-wrap items-center gap-1">
      {title && <span className={`${CAPTION} w-full`}>{title}</span>}
      {kinds.map((kind) => (
        <Chip key={kind} aria-label={texts.addHere(texts.kinds[kind])} title={texts.kindHints[kind]} onClick={() => onAdd(kind)} className="min-h-8! gap-1! px-2.5! text-[12px]! pointer-coarse:min-h-11! pointer-coarse:text-[13px]!">
          <ActionIcon kind={kind} />
          {texts.kinds[kind]}
        </Chip>
      ))}
    </div>
  );
}

/** What the rows of all the steps share. */
export interface ActionRows {
  steps: readonly AnimateStep[];
  pieces: Pieces;
  locked: boolean;
  drag: ActionDrag;
  /** The pointer or the keyboard is on an action. */
  onPoint: (place: ActionPlace | undefined) => void;
  /** An action went to another place: it is said, and the focus goes with it. */
  onMoved: (to: ActionPlace, said: string) => void;
}

export const saidMoved = ({ step, path }: ActionPlace): string => (editedPlace()?.kind === 'tap' ? texts.tap.moved(readPath(path)) : texts.moved(step + 1, readPath(path)));

interface RowProps extends ActionRows {
  action: Action;
  place: ActionPlace;
  chosen: boolean;
}

function ActionRow({ action, place, steps, pieces, locked, chosen, drag, onPoint, onMoved }: RowProps) {
  const { step, path } = place;
  const moves = movesOf(steps, place);
  const kind = texts.kinds[action.do];
  const what = sayAction(action, pieces);
  const { choose } = useTimeline.getState();

  const went = (to: ActionPlace, done: boolean): void => {
    if (!done) return;
    if (chosen) choose(to);
    onMoved(to, saidMoved(to));
  };
  const move = (to: ActionPlace | undefined): void => {
    if (to) went(to, moveAction(place, to));
  };
  const indent = (by: 1 | -1): void => went({ step, path: indented(steps[step]?.actions ?? [], path, by) }, editAnimation({ action: 'indent_action', step, path, by }));
  const remove = (lift = false): void => {
    if (editAnimation({ action: 'remove_action', step, path, ...(lift ? { lift } : {}) })) choose(undefined);
  };
  const show = (): void => {
    door.current?.focus({ preventScroll: true });
    choose(chosen ? undefined : place);
    const ids = [...new Set(namedBy(action).flatMap((target) => (typeof target === 'string' ? [target] : [target.from, target.to])))];
    if (!chosen) activeCanvas()?.follow?.(ids.filter((id) => pieces.index.piece(id)?.role === 'node'));
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    if (locked) return;
    const run = e.altKey
      ? { ArrowUp: () => move(moves.up), ArrowDown: () => move(moves.down), ArrowRight: () => moves.deeper && indent(1), ArrowLeft: () => moves.higher && indent(-1) }[e.key]
      : e.key === 'Delete'
        ? () => remove()
        : undefined;
    if (!run) return;
    // The canvas has the same keys for what is selected on it.
    e.preventDefault();
    e.stopPropagation();
    run();
  };
  const door = useRef<HTMLButtonElement>(null);
  const isDragged = samePlace(drag.dragged, place);
  return (
    <li
      data-action={path.join('.')}
      onPointerEnter={() => onPoint(place)}
      onPointerLeave={() => onPoint(undefined)}
      onKeyDown={(e) => chosen && backOnEscape(e, door.current, () => choose(undefined))}
      className={`relative flex min-w-0 flex-col rounded-[13px] ${chosen ? 'bg-white dark:bg-ink/8' : ''} ${isDragged ? 'opacity-50' : ''}`}
      style={{ marginLeft: (path.length - 1) * INDENT_PX }}
    >
      <div className="flex min-w-0 items-center">
        {!locked && (
          <span
            aria-hidden
            data-action-handle=""
            title={texts.drag}
            {...drag.handle(place)}
            className="flex min-h-7 flex-none cursor-grab touch-none items-center px-1 text-muted select-none active:cursor-grabbing pointer-coarse:min-h-11 pointer-coarse:px-2"
          >
            <Glyph name="grip" className="size-4" />
          </span>
        )}
        <button
          ref={door}
          type="button"
          data-action-main=""
          aria-expanded={chosen}
          title={locked ? texts.edit : `${texts.edit}. ${texts.keys}`}
          onClick={show}
          onKeyDown={onKeyDown}
          onFocus={() => onPoint(place)}
          onBlur={() => onPoint(undefined)}
          className="flex min-h-7 min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-[13px] px-1 text-left text-[13px] text-ink hover:bg-ink/6 focus-visible:outline-2 focus-visible:outline-brand pointer-coarse:min-h-11"
        >
          <ActionIcon kind={action.do} />
          <span className="sr-only">{`${kind}: `}</span>
          <span title={`${kind}: ${what}`} className={`min-w-0 truncate ${isBroken(action, pieces) ? 'text-risk' : ''}`}>
            {what}
          </span>
        </button>
      </div>
      {chosen && (
        <fieldset disabled={locked} className="m-0 flex min-w-0 flex-col gap-2.5 border-0 p-2.5 pt-1">
          <div className="flex flex-wrap gap-1">
            <IconChip glyph="up" tone="quiet" label={texts.up} disabled={!moves.up} onClick={() => move(moves.up)} />
            <IconChip glyph="down" tone="quiet" label={texts.down} disabled={!moves.down} onClick={() => move(moves.down)} />
            <IconChip glyph="lift" tone="quiet" label={texts.higher} disabled={!moves.higher} onClick={() => indent(-1)} />
            <IconChip glyph="nest" tone="quiet" label={texts.deeper} disabled={!moves.deeper} onClick={() => indent(1)} />
            <span className="flex-1" />
            {action.then && action.then.length > 0 && (
              <Chip onClick={() => remove(true)} className="text-risk!">
                {texts.lift}
              </Chip>
            )}
            <IconChip glyph="remove" tone="quiet" label={action.then?.length ? texts.remove : texts.lift} onClick={() => remove()} />
          </div>
          <ActionFields action={action} place={place} pieces={pieces} />
          {path.length < ACTION_LEVELS_MAX && <AddActions slot={{ step, under: path, count: action.then?.length ?? 0 }} pieces={pieces} label={texts.addUnder} title={texts.addUnder} />}
        </fieldset>
      )}
    </li>
  );
}

/** The actions of a step as a list with levels: what is more to the right starts when the one that holds it ends. */
export function ActionList({ step, ...rows }: ActionRows & { step: number }) {
  const { steps, pieces, locked, drag } = rows;
  const ids = useStepIds();
  const isTap = useEditedPlace()?.kind === 'tap';
  const actions = steps[step]?.actions ?? [];
  const chosen = useTimeline((s) => (s.chosen?.step === step ? s.chosen.path : undefined));
  const open = chosen && actionAt(actions, chosen) ? chosen.join('.') : undefined;
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (open !== undefined) list.current?.querySelector(`[data-action="${open}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open]);
  const mark = drag.markOf(step);
  if (locked && actions.length === 0) return null;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <ol ref={list} data-action-list={step} aria-label={isTap ? texts.tap.list : texts.list(step + 1)} className={`relative m-0 flex min-w-0 list-none flex-col p-0 ${drag.dragged ? 'min-h-2 select-none' : ''}`}>
        {walkActions(actions).map(({ action, path }) => (
          <ActionRow key={actionId(ids, { step, path }) ?? path.join('.')} {...rows} action={action} place={{ step, path }} chosen={path.join('.') === open} />
        ))}
        {mark && <li aria-hidden data-drop-level={mark.level} className="pointer-events-none absolute right-0 h-0.5 rounded bg-brand" style={{ top: mark.topPx - 1, left: (mark.level - 1) * INDENT_PX }} />}
      </ol>
      {!locked && <AddActions slot={{ step, count: actions.length }} pieces={pieces} label={isTap ? texts.tap.add : texts.addTo(step + 1)} title={isTap ? texts.tap.add : texts.addToStep} />}
    </div>
  );
}
