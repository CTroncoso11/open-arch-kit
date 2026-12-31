import { useMemo, useRef, useState } from 'react';
import { fourPanelTexts } from '../../../../src/i18n/four-panel.ts';
import { motionPanelTexts } from '../../../../src/i18n/motion-panel.ts';
import { animationTexts } from 'oak-format/engine/i18n/animation.js';
import { definitionsIn } from 'oak-format/engine/model/look/definitions.js';
import { ACTION_KINDS, type ActionKind } from 'oak-format/engine/model/kinds.js';
import { ACTION_LEVELS_MAX } from 'oak-format/engine/model/limits.js';
import { EFFECT_TARGET, type EffectDefinition } from 'oak-format/engine/model/four/types.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import type { Action } from 'oak-format/engine/model/scene/data.js';
import { pieceIndex } from 'oak-format/engine/model/scene/targets.js';
import { walkActions, type ActionPath } from 'oak-format/engine/model/scene/walk.js';
import { runUiAll } from '../../commands/run';
import { defineEffect } from '../../store/four-commands';
import type { HistoryMode } from '../../store/doc';
import { useUi } from '../../store/ui';
import { ActionFields } from '../canvas/player/ActionFields';
import { ActionIcon } from '../canvas/player/ActionIcon';
import { ActionChips } from '../canvas/player/ActionList';
import { actionAt, indented, movesOf, type ActionPlace } from '../canvas/player/action-tree';
import { callsToAdd, type Call } from '../canvas/player/edit-action';
import { hasWhatItNeeds, isWithoutPiece } from '../canvas/player/first-action';
import { backOnEscape, IconChip } from '../canvas/player/panel-parts';
import type { PieceNames } from '../canvas/player/targets';
import { isBroken, sayAction, usePieces, type Pieces } from '../canvas/player/usePieces';
import { Section } from '../inspector/InspectorParts';
import { DefinitionHead, DefinitionName, UsedIn } from '../styles/DefinitionParts';
import { FourStart, type FourStartProps, type OpenFour } from '../styles/FourBody';
import { useLevelDefinitions, useWrittenDefinitions } from '../styles/look';
import { PaintColors } from '../styles/PaintPicker';
import { DrawnSample } from './DrawnSample';
import { EFFECT_DOC, editActions } from './effect-actions';
import { PlayedArea } from './PlayedArea';

const { common, effects: texts } = fourPanelTexts();
const actionTexts = animationTexts().actions;
const { sample: sampleOf } = motionPanelTexts();

export const effectsIn = (owner: JsonObject): Readonly<Record<string, EffectDefinition>> => definitionsIn(owner).effects ?? {};

/** An effect cannot run another one, a packet needs two boxes, and only a case has data to change. */
const KINDS = ACTION_KINDS.filter((kind) => kind !== 'run' && kind !== 'send' && kind !== 'value');

const INDEX = pieceIndex(EFFECT_DOC);
const NAMES: PieceNames = {
  piece: () => texts.target,
  target: (target) => (typeof target === 'string' ? texts.target : texts.targetLine),
  exists: (target) => INDEX.of(target) !== undefined,
};

interface EffectActionProps {
  action: Action;
  place: ActionPlace;
  actions: readonly Action[];
  pieces: Pieces;
  open: boolean;
  onOpen: (path: ActionPath | undefined) => void;
  edit: (calls: readonly Call[], mode?: HistoryMode) => boolean;
  add: (kind: ActionKind, under: ActionPath) => void;
}

function EffectAction({ action, place, actions, pieces, open, onOpen, edit, add }: EffectActionProps) {
  const door = useRef<HTMLButtonElement>(null);
  const { step, path } = place;
  const kind = actionTexts.kinds[action.do];
  const what = sayAction(action, pieces);
  const moves = movesOf([{ actions: [...actions] }], place);
  const move = (to: ActionPlace | undefined): void => {
    if (to && edit([{ name: 'animation_edit', args: { action: 'move_action', step, path, to: to.path } }])) onOpen(to.path);
  };
  const indent = (by: 1 | -1): void => {
    const to = indented(actions, path, by);
    if (edit([{ name: 'animation_edit', args: { action: 'indent_action', step, path, by } }])) onOpen(to);
  };
  return (
    <li data-action={path.join('.')} onKeyDown={(e) => open && backOnEscape(e, door.current, () => onOpen(undefined))} className="flex min-w-0 flex-col rounded-[13px]" style={{ marginLeft: (path.length - 1) * 14 }}>
      <button
        ref={door}
        type="button"
        aria-expanded={open}
        title={actionTexts.edit}
        onClick={() => onOpen(open ? undefined : path)}
        className="flex min-h-8 min-w-0 cursor-pointer items-center gap-1.5 rounded-[13px] px-1.5 text-left text-[13px] text-ink hover:bg-ink/6 focus-visible:outline-2 focus-visible:outline-brand pointer-coarse:min-h-11"
      >
        <ActionIcon kind={action.do} />
        <span className="flex-none font-bold">{kind}</span>
        <span title={what} className={`min-w-0 truncate ${isBroken(action, pieces) ? 'text-risk' : 'text-muted'}`}>
          {what}
        </span>
      </button>
      {open && (
        <div className="flex min-w-0 flex-col gap-2.5 p-1.5 pt-1">
          <div className="flex flex-wrap gap-1">
            <IconChip glyph="up" tone="quiet" label={actionTexts.up} disabled={!moves.up} onClick={() => move(moves.up)} />
            <IconChip glyph="down" tone="quiet" label={actionTexts.down} disabled={!moves.down} onClick={() => move(moves.down)} />
            <IconChip glyph="lift" tone="quiet" label={actionTexts.higher} disabled={!moves.higher} onClick={() => indent(-1)} />
            <IconChip glyph="nest" tone="quiet" label={actionTexts.deeper} disabled={!moves.deeper} onClick={() => indent(1)} />
            <span className="flex-1" />
            <IconChip
              glyph="remove"
              tone="quiet"
              label={action.then?.length ? actionTexts.remove : actionTexts.lift}
              onClick={() => edit([{ name: 'animation_edit', args: { action: 'remove_action', step, path } }]) && onOpen(undefined)}
            />
          </div>
          <ActionFields action={action} place={place} pieces={pieces} apply={(changes, mode) => edit([{ name: 'animation_edit', args: { action: 'update_action', step, path, changes } }], mode)} />
          {path.length < ACTION_LEVELS_MAX && <ActionChips kinds={KINDS.filter((other) => hasWhatItNeeds(other, pieces.definitions))} label={actionTexts.addUnder} title={actionTexts.addUnder} onAdd={(other) => add(other, path)} />}
        </div>
      )}
    </li>
  );
}

/** One effect: its actions, with the fields that they have in a step, on the piece that runs it. */
export function EffectEditor({ name, value: { actions }, level, paged, at, places, onRename, onBack }: OpenFour<EffectDefinition>) {
  const definitions = useLevelDefinitions(level, paged);
  const written = useWrittenDefinitions();
  const { data } = usePieces();
  const [chosen, setChosen] = useState<ActionPath>();
  const list = useRef<HTMLOListElement>(null);
  const pieces = useMemo<Pieces>(() => ({ doc: EFFECT_DOC, index: INDEX, names: NAMES, definitions, data }), [definitions, data]);
  const open = chosen && actionAt(actions, chosen) ? chosen.join('.') : undefined;

  /** The new actions, and what they need in the file, are one undo step. */
  const edit = (calls: readonly Call[], mode: HistoryMode = 'push'): boolean => {
    const next = editActions(actions, written, calls);
    if ('refused' in next) {
      if (next.refused !== undefined) useUi.getState().notify(next.refused, 'bad');
      return false;
    }
    const needs = calls.filter(({ name: command }) => command !== 'animation_edit').map(({ name: command, args }) => ({ name: command, args: { ...args, ...at } }));
    return runUiAll([...needs, { name: 'effect_define', args: { action: 'set', name, actions: next.actions, ...at } }], { keepSelection: true, mode }).changed;
  };
  const add = (kind: ActionKind, under: ActionPath = []): void => {
    const count = (under.length === 0 ? actions : actionAt(actions, under)?.then)?.length ?? 0;
    const found = isWithoutPiece(kind) && kind !== 'camera' ? [] : [EFFECT_TARGET];
    if (edit(callsToAdd(kind, found, { step: 0, under, count }, EFFECT_DOC, definitions))) setChosen([...under, count]);
  };
  const choose = (path: ActionPath | undefined): void => {
    setChosen(path);
    if (path === undefined) list.current?.focus();
  };
  return (
    <PaintColors value={definitions.colors}>
      <DefinitionHead name={name} back={texts.back} level={paged ? level.level : undefined} onBack={onBack} />
      <PlayedArea>{(playing) => <DrawnSample actions={actions} definitions={written} playing={playing} label={sampleOf(name)} className="h-36 w-full [@media(max-height:680px)]:h-24" />}</PlayedArea>
      <div className="px-3.5 pt-1">
        <DefinitionName id="effect-name" label={texts.name} value={name} onRename={(to) => onRename(to, defineEffect({ action: 'rename', name, to, ...at }))} />
      </div>
      <Section id="effectActions" title={texts.actions}>
        {actions.length === 0 && <p className="m-0 pb-2 text-xs leading-[1.55] text-muted">{texts.emptyActions}</p>}
        <ol ref={list} tabIndex={-1} aria-label={texts.actions} className="-mx-1.5 mt-0 mb-2 flex min-w-0 list-none flex-col gap-1 p-0 outline-none">
          {walkActions(actions).map(({ action, path }) => (
            <EffectAction key={path.join('.')} {...{ action, actions, pieces, edit, add }} place={{ step: 0, path }} open={path.join('.') === open} onOpen={choose} />
          ))}
        </ol>
        <ActionChips kinds={KINDS.filter((kind) => hasWhatItNeeds(kind, definitions))} label={texts.addAction} title={texts.addAction} onAdd={(kind) => add(kind)} />
      </Section>
      <UsedIn title={common.usedIn} places={places} none={texts.notUsed} />
    </PaintColors>
  );
}

/** The effects of the open file and page, inside the animation library. */
export const EffectsStart = (start: FourStartProps) => (
  <FourStart
    {...start}
    kind="effects"
    texts={texts}
    listOf={effectsIn}
    make={(name, at) => defineEffect({ action: 'set', name, actions: [], ...at })}
    sampleOf={() => <ActionIcon kind="run" />}
    aboutOf={({ actions }, places) => `${texts.actionCount(walkActions(actions).length)} · ${common.places(places)}`}
  />
);
