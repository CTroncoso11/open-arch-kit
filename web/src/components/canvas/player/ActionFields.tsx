import { useId, useMemo } from 'react';
import { animationTexts } from 'oak-format/engine/i18n/animation.js';
import { uiLang } from 'oak-format/engine/i18n/lang.js';
import { SHOW_WITHS, type ActionKind, type Ease } from 'oak-format/engine/model/kinds.js';
import { MOTION_MIN_MS, REPEAT_MAX, SCENE_MAX_MS, SEND_EVERY_MS, SEND_LEGS_MAX } from 'oak-format/engine/model/limits.js';
import { isFrameKey, isSetKey, setKeys, type SetKey, type SuddenKey } from 'oak-format/engine/model/look/animated.js';
import { fourPanelTexts } from '../../../../../src/i18n/four-panel.ts';
import { isObject, type Json } from 'oak-format/engine/model/model.js';
import type { Action, ActionTarget, CameraAction, SendAction, RowAction, SetAction, ShowAction } from 'oak-format/engine/model/scene/data.js';
import { PALETTE } from 'oak-format/engine/specs/color.js';
import type { HistoryMode } from '../../../store/doc';
import { useUi } from '../../../store/ui';
import { PropertyField, propertyLabel } from '../../inspector/PropertyField';
import { valueAt } from '../../motion/frames';
import { offeredNames } from '../../styles/seen';
import { Chip } from '../../ui/Chip';
import { EasePicker } from '../../ui/EasePicker';
import { Field } from '../../ui/Field';
import { Glyph } from '../../ui/Glyph';
import { Select, type SelectOption } from '../../ui/Select';
import { TextInput } from '../../ui/TextInput';
import type { ActionPlace } from './action-tree';
import { inSeconds, readSeconds, usualOver } from './bars';
import { CameraFields, CountFields, MeterFields, PacketDataFields, RowFields, ValueFields, WriteFields, type SetFields } from './DataFields';
import { updateAction } from './edit-action';
import { AddFrom, Group, NameField } from './field-parts';
import { fits, nextStops, pieceOptions, targetOf, toggled, wantOf, wayOf } from './targets';
import { followAction } from './step-ids';
import { sayGone, useTimeline } from './timeline-store';
import type { Pieces } from './usePieces';

const texts = animationTexts().actions;

const jsonOf = (value: unknown): Json => JSON.parse(JSON.stringify(value));

const SHORTEST_OVER: Readonly<Record<ActionKind, number>> = { send: 1, play: MOTION_MIN_MS, set: 0, show: 0, hide: 0, count: 0, write: 0, camera: 0, insert: 0, update: 0, delete: 0, select: 0, data: 0, value: 0, run: 0 };

interface TimeFieldProps {
  label: string;
  value: number | undefined;
  /** What a missing value means, in milliseconds. */
  usual: number;
  min?: number;
  onChange: (ms: number | null) => void;
}

/** As a person writes a number of seconds, with the thousandths that `inSeconds` rounds. */
const limitText = (ms: number): string => (ms / 1000).toLocaleString(uiLang());

function TimeField({ label, value, usual, min = 0, onChange }: TimeFieldProps) {
  const id = useId();
  return (
    <Field label={label} htmlFor={id} half>
      <TextInput
        id={id}
        type="number"
        mode="blur"
        keepDraft
        min={min / 1000}
        max={SCENE_MAX_MS / 1000}
        step={0.1}
        placeholder={readSeconds(usual)}
        value={value === undefined ? '' : inSeconds(value)}
        onCommit={(text) => {
          if (text.trim() === '') return onChange(null);
          const ms = Math.round(Number(text) * 1000);
          if (ms >= min && ms <= SCENE_MAX_MS) return onChange(ms === usual ? null : ms);
          useUi.getState().notify(texts.outOfTime(label.replace(/ \(s\)$/, ''), limitText(min), limitText(SCENE_MAX_MS)), 'bad');
        }}
      />
    </Field>
  );
}

function CountField({ label, value, onChange }: { label: string; value: number | undefined; onChange: (n: number | null) => void }) {
  const id = useId();
  return (
    <Field label={label} htmlFor={id} half>
      <TextInput
        id={id}
        type="number"
        mode="blur"
        keepDraft
        min={1}
        max={REPEAT_MAX}
        step={1}
        placeholder="1"
        value={value === undefined ? '' : String(value)}
        onCommit={(text) => {
          const n = Math.round(Number(text));
          if (text.trim() === '' || n === 1) onChange(null);
          else if (n > 1) onChange(Math.min(REPEAT_MAX, n));
        }}
      />
    </Field>
  );
}

function Piece({ label, onRemove, bad = false }: { label: string; onRemove?: (() => void) | undefined; bad?: boolean }) {
  return (
    <span className={`inline-flex min-w-0 items-center gap-1 rounded-[10px] bg-ink/6 px-2.5 py-1 text-[13px] ${onRemove ? 'pr-1' : ''} ${bad ? 'text-risk' : 'text-ink'}`}>
      <span className="truncate">{label}</span>
      {onRemove && (
        <button type="button" aria-label={texts.takeOff(label)} title={texts.takeOff(label)} onClick={onRemove} className="inline-flex cursor-pointer items-center justify-center rounded-sm p-0.5 text-muted hover:text-risk focus-visible:outline-2 focus-visible:outline-brand pointer-coarse:min-h-11 pointer-coarse:min-w-11">
          <Glyph name="close" className="size-3" />
        </button>
      )}
    </span>
  );
}

interface FieldsProps<A extends Action = Action> {
  action: A;
  place: ActionPlace;
  pieces: Pieces;
  /** Writes the changes of an action that is not of a step on screen: that of an effect, whose piece is not on the canvas. */
  apply?: SetFields | undefined;
}

const writerOf = ({ apply, place }: Pick<FieldsProps, 'apply' | 'place'>): SetFields => apply ?? ((changes, mode) => updateAction(place, changes, mode));

/** A list and its button, one under the other where the list would be cut. */
const PICK_ROW = 'flex min-w-0 flex-wrap gap-1.5 [&>select]:grow [&>select]:basis-36';

/** Asks for the pieces of an action on the canvas. */
function PickButton({ action, place, pieces, apply }: FieldsProps) {
  if (apply) return null;
  const ask = (): void => {
    const later = followAction(place);
    useTimeline.getState().ask({
      want: wantOf(action.do),
      onDone: (found) => {
        const [first] = found;
        if (first === undefined) return;
        const now = later.action();
        if (!now) return sayGone();
        if (action.do === 'send') {
          const path = wayOf(found, pieces.index);
          if (path) updateAction(now, { path: [...path] });
        } else if (action.do === 'camera') updateAction(now, { to: jsonOf(first) });
        else updateAction(now, { on: jsonOf(action.do === 'show' || action.do === 'hide' ? found : first) });
      },
    });
  };
  return (
    <Chip glyph="touch" onClick={ask} title={texts.pickOn} className="flex-none">
      {texts.pickOn}
    </Chip>
  );
}

/** The way of a packet: it can be cut at its end or go on through another connection. */
function WayField({ action, place, pieces, apply }: FieldsProps<SendAction>) {
  const put = writerOf({ apply, place });
  const { path } = action;
  const last = path.at(-1);
  const isFull = path.length > SEND_LEGS_MAX;
  const stops = useMemo(() => (last === undefined || isFull ? [] : nextStops(pieces.doc, pieces.index, last)), [pieces, last, isFull]);
  return (
    <Group title={texts.way}>
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        {path.map((id, i) => {
          const from = path[i - 1];
          const bad = from !== undefined && !pieces.names.exists({ from, to: id });
          return (
            <span key={i} className="inline-flex min-w-0 max-w-full items-center gap-1 text-xs text-muted">
              {i > 0 && <Glyph name="right" className="size-3.5 flex-none" />}
              <Piece label={pieces.names.piece(id)} bad={bad} onRemove={i === path.length - 1 && path.length > 2 ? () => put({ path: path.slice(0, -1) }) : undefined} />
            </span>
          );
        })}
      </div>
      <div className={PICK_ROW}>
        <AddFrom label={texts.addStop} options={stops.map((id) => ({ value: id, label: pieces.names.piece(id) }))} onAdd={(id) => put({ path: [...path, id] })} />
        <PickButton action={action} place={place} pieces={pieces} apply={apply} />
      </div>
      {stops.length === 0 && path.length <= SEND_LEGS_MAX && <p className="m-0 text-xs text-muted">{texts.noStop}</p>}
    </Group>
  );
}

/** The pieces of a list. In an effect there is only the one that runs it, whose id says nothing to a person. */
const useOptions = (pieces: Pieces, isEffect: boolean, edges = true): readonly SelectOption[] =>
  useMemo(() => {
    const options = pieceOptions(pieces.doc, pieces.index, pieces.names, edges);
    return isEffect ? options.map(({ value }) => ({ value, label: pieces.names.target(targetOf(value)) })) : options;
  }, [pieces, isEffect, edges]);

type OnePiece = Extract<Action, { on: ActionTarget }> | CameraAction;

/** The piece of an action: where the view goes for `camera`, and what changes in the others. */
function OnField({ action, place, pieces, apply }: FieldsProps<OnePiece>) {
  const id = useId();
  const target = action.do === 'camera' ? action.to : action.on;
  const want = wantOf(action.do);
  const all = useOptions(pieces, apply !== undefined, want === 'one');
  const options = useMemo(() => all.filter((option) => fits(want, targetOf(option.value), pieces.index)), [all, want, pieces]);
  if (target === undefined) return null;
  const value = JSON.stringify(target);
  const known = options.some((o) => o.value === value);
  return (
    <Field label={texts.on} htmlFor={id}>
      <div className={PICK_ROW}>
        <Select id={id} value={value} options={known ? options : [{ value, label: pieces.names.target(target) }, ...options]} onChange={(next) => writerOf({ apply, place })({ [action.do === 'camera' ? 'to' : 'on']: jsonOf(targetOf(next)) })} />
        <PickButton action={action} place={place} pieces={pieces} apply={apply} />
      </div>
    </Field>
  );
}

function ManyField({ action, place, pieces, apply }: FieldsProps<ShowAction>) {
  const taken = new Set(action.on.map((target) => JSON.stringify(target)));
  const all = useOptions(pieces, apply !== undefined);
  const put = (on: ShowAction['on']): boolean => writerOf({ apply, place })({ on: jsonOf(on) });
  return (
    <Group title={texts.many}>
      <div className="flex min-w-0 flex-wrap gap-1">
        {action.on.map((target) => (
          <Piece key={JSON.stringify(target)} label={pieces.names.target(target)} bad={!pieces.names.exists(target)} onRemove={action.on.length > 1 ? () => put(toggled(action.on, target)) : undefined} />
        ))}
      </div>
      <div className={PICK_ROW}>
        <AddFrom label={texts.addPiece} options={all.filter(({ value }) => !taken.has(value))} onAdd={(value) => put([...action.on, targetOf(value)])} />
        <PickButton action={action} place={place} pieces={pieces} apply={apply} />
      </div>
    </Group>
  );
}

/** What the changes that are not gradual start from: something that is seen. */
const SUDDEN: Readonly<Record<SuddenKey, Json>> = { shadow: 'soft', dash: [6, 4], line: 'dashed', fillTo: PALETTE.amber };
const firstValue = (key: SetKey): Json => (isFrameKey(key) ? valueAt([], key, 0) : SUDDEN[key]);

/** The properties that `set` changes, each with the control of the inspector. The last one cannot go: an action that changes nothing is a mistake. */
function LookField({ action, place, pieces, apply }: FieldsProps<SetAction>) {
  const id = useId();
  const look = jsonOf(action.look ?? {});
  const values = isObject(look) ? look : {};
  const target = pieces.index.of(action.on);
  const used = Object.keys(values);
  const free = (target ? setKeys(target.role) : []).filter((key) => !used.includes(key));
  const put = (key: string, value: Json | undefined, mode?: HistoryMode): void => {
    const { [key]: _old, ...rest } = values;
    const next = value === undefined ? rest : { ...values, [key]: value };
    if (Object.keys(next).length > 0 || action.metrics !== undefined) writerOf({ apply, place })({ look: next }, mode);
  };
  return (
    <Group title={texts.look}>
      <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
        {used.map((key) => (
          <PropertyField key={key} k={key} id={id} value={values[key]} onChange={(value, typing) => put(key, value, typing ? 'coalesce' : 'push')} />
        ))}
      </div>
      <AddFrom label={texts.addLook} options={free.map((key) => ({ value: key, label: propertyLabel(key) }))} onAdd={(key) => isSetKey(key) && put(key, firstValue(key))} />
    </Group>
  );
}

const withOptions: readonly SelectOption[] = SHOW_WITHS.map((value) => ({ value, label: texts.withs[value] }));

const isRowAction = (action: Action): action is RowAction => action.do === 'insert' || action.do === 'update' || action.do === 'delete' || action.do === 'select';
/** A view that changes at once has neither a length nor a pace. */
/** That of a `run` is in its effect. */
const hasLength = (action: Action): boolean => action.do !== 'run' && !(action.do === 'camera' && action.cut === true);
type Eased = Extract<Action, { ease?: Ease }>;
const EASED: readonly ActionKind[] = ['send', 'set', 'show', 'hide', 'count', 'camera'];
const hasEase = (action: Action): action is Eased => EASED.includes(action.do) && hasLength(action);

/** The lists that add something look as the other fields. */
const ADD_LISTS = '[&_select]:min-h-9 [&_select]:rounded-xl [&_select]:border-transparent [&_select]:bg-ink/6 [&_select]:px-2.5 [&_select]:text-[13px] [&_select]:text-ink [&_select:focus]:border-brand pointer-coarse:[&_select]:min-h-11 [&_option]:bg-white';

/** Every option of an action, by its kind. */
export function ActionFields({ action, place, pieces, apply }: FieldsProps) {
  const id = useId();
  const { definitions, index } = pieces;
  const followed = followAction(place);
  const set = (changes: Readonly<Record<string, Json>>, mode?: HistoryMode): boolean => {
    if (apply) return apply(changes, mode);
    const now = followed.action();
    return now !== undefined && updateAction(now, changes, mode);
  };
  const packets = definitions.packets ?? {};
  /** Only a connection can be drawn, so the other pieces are not offered it. */
  const lines = action.do === 'show' || action.do === 'hide' ? action.on.every((target) => ['edge', 'relation', 'arrow'].includes(index.of(target)?.role ?? '')) : false;
  return (
    <div className={`grid grid-cols-2 gap-x-2 gap-y-2.5 ${ADD_LISTS}`}>
      {action.do === 'send' && (
        <>
          <NameField label={texts.packet} value={action.packet} names={offeredNames(packets, action.packet)} labelOf={(name) => (packets[name]?.label ? `${packets[name].label} · ${name}` : name)} onChange={(packet) => set({ packet })} />
          <WayField action={action} place={place} pieces={pieces} apply={apply} />
        </>
      )}
      {action.do === 'play' && <NameField label={texts.motion} value={action.motion} names={offeredNames(definitions.motions, action.motion)} onChange={(motion) => set({ motion })} />}
      {action.do === 'run' && <NameField label={fourPanelTexts().effects.effect} value={action.effect} names={offeredNames(definitions.effects, action.effect)} onChange={(effect) => set({ effect })} />}
      {(action.do === 'run' || action.do === 'play' || action.do === 'set' || action.do === 'count' || action.do === 'write') && <OnField action={action} place={place} pieces={pieces} apply={apply} />}
      {action.do === 'count' && <CountFields action={action} set={set} pieces={pieces} />}
      {action.do === 'write' && <WriteFields action={action} set={set} pieces={pieces} />}
      {action.do === 'camera' && <CameraFields action={action} set={set} pieces={pieces} where={<OnField action={action} place={place} pieces={pieces} apply={apply} />} />}
      {isRowAction(action) && <RowFields action={action} set={set} pieces={pieces} />}
      {action.do === 'data' && <PacketDataFields action={action} set={set} pieces={pieces} />}
      {action.do === 'value' && <ValueFields action={action} set={set} pieces={pieces} />}
      {action.do === 'set' && <MeterFields action={action} set={set} pieces={pieces} />}
      {action.do === 'set' && <LookField action={action} place={place} pieces={pieces} apply={apply} />}
      {(action.do === 'show' || action.do === 'hide') && (
        <>
          <ManyField action={action} place={place} pieces={pieces} apply={apply} />
          <Field label={action.do === 'show' ? texts.with : texts.without} htmlFor={`${id}-with`}>
            <Select
              id={`${id}-with`}
              value={action.with ?? 'fade'}
              options={[...withOptions.filter(({ value }) => lines || value !== 'draw' || action.with === 'draw'), ...offeredNames(definitions.transitions, action.with).map((name) => ({ value: name, label: name }))]}
              onChange={(value) => set({ with: value === 'fade' ? null : value })}
            />
          </Field>
        </>
      )}
      {hasLength(action) && <TimeField label={texts.over[action.do]} value={action.overMs} usual={usualOver(action, definitions)} min={SHORTEST_OVER[action.do]} onChange={(overMs) => set({ overMs })} />}
      <TimeField label={texts.delay} value={action.delayMs} usual={0} onChange={(delayMs) => set({ delayMs })} />
      {action.do === 'play' && <CountField label={texts.times} value={action.times} onChange={(times) => set({ times })} />}
      {action.do === 'send' && (
        <>
          <CountField label={texts.count} value={action.count} onChange={(count) => set({ count })} />
          {(action.count ?? 1) > 1 && <TimeField label={texts.every} value={action.everyMs} usual={SEND_EVERY_MS} min={1} onChange={(everyMs) => set({ everyMs })} />}
        </>
      )}
      {hasEase(action) && (
        <Field label={texts.ease} htmlFor={`${id}-ease`}>
          <EasePicker id={`${id}-ease`} label={texts.ease} value={action.ease} onChange={(ease: Ease | undefined, typing) => set({ ease: ease === undefined ? null : jsonOf(ease) }, typing ? 'coalesce' : 'push')} />
        </Field>
      )}
    </div>
  );
}
