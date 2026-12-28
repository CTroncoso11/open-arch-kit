import { useId, type ReactNode } from 'react';
import { casesPanelTexts } from '../../../../../src/i18n/cases-panel.ts';
import { animationTexts } from 'oak-format/engine/i18n/animation.js';
import { playTexts } from 'oak-format/engine/i18n/play.js';
import { COUNT_WITHS, DATA_LIMITS, WRITE_PARTS, WRITE_WITHS, type Cell, type Cells, type Column, type Dataset } from 'oak-format/engine/model/data/types.js';
import type { Json } from 'oak-format/engine/model/model.js';
import type { CameraAction, CountAction, DataAction, RowAction, SetAction, ValueAction, WriteAction } from 'oak-format/engine/model/scene/data.js';
import { CAMERA_ZOOM_MAX, CAMERA_ZOOM_MIN } from 'oak-format/engine/model/scene/rules.js';
import { walkActions } from 'oak-format/engine/model/scene/walk.js';
import type { HistoryMode } from '../../../store/doc';
import { useUi } from '../../../store/ui';
import { Checkbox } from '../../ui/Checkbox';
import { Chip } from '../../ui/Chip';
import { Field } from '../../ui/Field';
import { Select } from '../../ui/Select';
import { TextInput } from '../../ui/TextInput';
import { useAnimate } from './edited-case';
import { AddFrom, Group, NameField } from './field-parts';
import { emptyCell, newRow } from './first-action';
import { IconChip } from './panel-parts';
import { animateOf } from './step-elements';
import { cellText, type Pieces } from './usePieces';

/* The fields of the actions of `format 3`: numbers and texts that change, the view, the rows and the data of a packet. */

const texts = playTexts().fields;
const USUAL_ZOOM = 1.6;

/** Writes options of the action, wherever it is by now; `null` takes one out. */
export type SetFields = (changes: Readonly<Record<string, Json>>, mode?: HistoryMode) => boolean;
interface FieldsOf<A> {
  action: A;
  set: SetFields;
  pieces: Pieces;
}

export const TALL = 'pointer-coarse:min-h-11';

/** A number that is written whole: what is not one says so and leaves the one that was. */
function NumberField({ label, value, usual, onChange, min, max, step }: { label: string; value: number | undefined; usual?: number; min?: number; max?: number; step?: number; onChange: (n: number | null) => void }) {
  const id = useId();
  return (
    <Field label={label} htmlFor={id} half>
      <TextInput
        id={id}
        type="number"
        inputMode="decimal"
        mode="blur"
        keepDraft
        step={step ?? 'any'}
        {...(min === undefined ? {} : { min })}
        {...(max === undefined ? {} : { max })}
        {...(usual === undefined ? {} : { placeholder: String(usual) })}
        value={value === undefined ? '' : String(value)}
        onCommit={(text) => {
          const n = Number(text);
          if (text.trim() === '' && usual !== undefined) onChange(null);
          else if (text.trim() === '' || !Number.isFinite(n)) useUi.getState().notify(texts.notNumber(label), 'bad');
          else onChange(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n)));
        }}
        className={TALL}
      />
    </Field>
  );
}

export function TextField({ label, value, half = false, placeholder, className = '', onChange }: { label: string; value: string; half?: boolean; placeholder?: string; className?: string; onChange: (text: string) => void }) {
  const id = useId();
  return (
    <Field label={label} htmlFor={id} half={half}>
      <TextInput id={id} mode="blur" keepDraft value={value} {...(placeholder === undefined ? {} : { placeholder })} onCommit={onChange} className={`${TALL} ${className}`} />
    </Field>
  );
}

function PickField<T extends string>({ label, value, values, names, half = false, onChange }: { label: string; value: T; values: readonly T[]; names: Readonly<Record<T, string>>; half?: boolean; onChange: (value: T) => void }) {
  const id = useId();
  return (
    <Field label={label} htmlFor={id} half={half}>
      <Select
        id={id}
        value={value}
        options={values.map((v) => ({ value: v, label: names[v] }))}
        onChange={(next) => {
          const known = values.find((v) => v === next);
          if (known !== undefined) onChange(known);
        }}
        className={TALL}
      />
    </Field>
  );
}

export function CountFields({ action, set }: FieldsOf<CountAction>) {
  const word = (key: 'before' | 'after') => (text: string) => set({ [key]: text === '' ? null : text });
  return (
    <>
      <NumberField label={texts.from} value={action.from} onChange={(from) => from !== null && set({ from })} />
      <NumberField label={texts.to} value={action.to} onChange={(to) => to !== null && set({ to })} />
      <TextField half label={texts.before} value={action.before ?? ''} placeholder="$" onChange={word('before')} />
      <TextField half label={texts.after} value={action.after ?? ''} placeholder="%" onChange={word('after')} />
      <PickField label={texts.countWith} value={action.with ?? 'up'} values={COUNT_WITHS} names={texts.countWiths} onChange={(value) => set({ with: value === 'up' ? null : value })} />
    </>
  );
}

export function WriteFields({ action, set, pieces }: FieldsOf<WriteAction>) {
  const hasParts = pieces.index.piece(action.on)?.role === 'node';
  return (
    <>
      <TextField label={texts.text} value={action.text} onChange={(text) => set({ text })} />
      {hasParts && <PickField half label={texts.part} value={action.part ?? 'subtitle'} values={WRITE_PARTS} names={texts.parts} onChange={(part) => set({ part: part === 'subtitle' ? null : part })} />}
      <PickField half={hasParts} label={texts.writeWith} value={action.with ?? 'fade'} values={WRITE_WITHS} names={texts.writeWiths} onChange={(value) => set({ with: value === 'fade' ? null : value })} />
    </>
  );
}

const VIEWS = ['all', 'to', 'follow'] as const;
type View = (typeof VIEWS)[number];

/** The view follows only a packet that something sends. `where` is the list of pieces with the button that asks for one on the canvas. */
export function CameraFields({ action, set, pieces, where }: FieldsOf<CameraAction> & { where: ReactNode }) {
  const id = useId();
  const packets = pieces.definitions.packets ?? {};
  const animate = useAnimate();
  const sent = new Set((animateOf(animate).steps ?? []).flatMap((step) => walkActions(step.actions).flatMap(({ action: other }) => (other.do === 'send' ? [other.packet] : []))));
  const names = Object.keys(packets).filter((name) => sent.has(name));
  const view: View = action.to !== undefined ? 'to' : action.follow !== undefined ? 'follow' : 'all';
  const firstPiece = pieces.index.ids[0];
  const show = (next: View): void => {
    if (next === 'all') set({ to: null, follow: null, zoom: null });
    else if (next === 'to' && firstPiece !== undefined) set({ to: firstPiece, follow: null });
    else if (next === 'follow' && names[0] !== undefined) set({ follow: names[0], to: null, cut: null });
  };
  const zoom = action.zoom ?? USUAL_ZOOM;
  return (
    <>
      <PickField label={texts.shows} value={view} values={VIEWS.filter((v) => v === view || v === 'all' || (v === 'to' ? firstPiece !== undefined : names.length > 0))} names={texts.views} onChange={show} />
      {view === 'to' && where}
      {action.follow !== undefined && <NameField label={texts.views.follow} value={action.follow} names={names} labelOf={(name) => packets[name]?.label ?? name} onChange={(follow) => set({ follow })} />}
      {view !== 'all' && (
        <Field label={texts.zoom} htmlFor={`${id}-zoom`} note={<span className="text-xs text-navy tabular-nums">{texts.times(String(zoom))}</span>}>
          <input
            id={`${id}-zoom`}
            type="range"
            min={CAMERA_ZOOM_MIN}
            max={CAMERA_ZOOM_MAX}
            step={0.1}
            value={zoom}
            aria-valuetext={texts.times(String(zoom))}
            onChange={(e) => set({ zoom: e.currentTarget.valueAsNumber === USUAL_ZOOM ? null : e.currentTarget.valueAsNumber }, 'coalesce')}
            className={`h-7 w-full cursor-pointer accent-action focus-visible:outline-2 focus-visible:outline-brand ${TALL}`}
          />
        </Field>
      )}
      {view !== 'follow' && (
        <div className={`col-span-2 flex items-center ${TALL}`}>
          <Checkbox label={texts.cut} checked={action.cut === true} onChange={(cut) => set(cut ? { cut: true, overMs: null, ease: null } : { cut: null })} className="text-ink" />
        </div>
      )}
    </>
  );
}

const NONE = 'none';
const BOOLS: Readonly<Record<string, Cell>> = { true: true, false: false, [NONE]: null };

/** One cell with the control of its type; empty is `none`. */
function CellInput({ id, column, value, onChange }: { id: string; column: Column; value: Cell; onChange: (value: Cell) => void }) {
  if (column.type === 'bool')
    return (
      <Select
        id={id}
        value={value === null ? NONE : String(value)}
        options={[{ value: 'true', label: texts.yes }, { value: 'false', label: texts.no }, { value: NONE, label: texts.none }]}
        onChange={(next) => onChange(BOOLS[next] ?? null)}
        className={TALL}
      />
    );
  const isNumber = column.type === 'number';
  return (
    <TextInput
      id={id}
      mode="blur"
      keepDraft
      {...(isNumber ? { type: 'number', step: 'any', inputMode: 'decimal' as const } : {})}
      placeholder={texts.none}
      value={value === null ? '' : String(value)}
      onCommit={(text) => {
        if (text === '') return onChange(null);
        if (!isNumber) return onChange(text);
        if (Number.isFinite(Number(text))) return onChange(Number(text));
        useUi.getState().notify(texts.notNumber(column.name), 'bad');
      }}
      className={TALL}
    />
  );
}

/** Some columns of a row, each with its value; the last one cannot go. */
function CellsField({ title, set, cells, isKey, onChange }: { title: string; set: Dataset; cells: Cells; /** The key can be here too. */ isKey: boolean; onChange: (cells: Cells) => void }) {
  const id = useId();
  const used = Object.keys(cells);
  const columns = isKey ? set.columns : set.columns.slice(1);
  const valueOf = (column: Column): Cell => set.rows.at(-1)?.[set.columns.indexOf(column)] ?? emptyCell(column);
  return (
    <Group title={title}>
      {Object.entries(cells).map(([name, value], i) => (
        <div key={name} className="flex min-w-0 items-end gap-1">
          <div className="min-w-0 flex-1">
            <Field label={name} htmlFor={`${id}-${i}`}>
              <CellInput id={`${id}-${i}`} column={set.columns.find((column) => column.name === name) ?? { name, type: 'text' }} value={value} onChange={(next) => onChange({ ...cells, [name]: next })} />
            </Field>
          </div>
          {used.length > 1 && (
            <IconChip glyph="close" tone="quiet" label={`${texts.gone}: ${name}`} onClick={() => onChange(Object.fromEntries(Object.entries(cells).filter(([other]) => other !== name)))} />
          )}
        </div>
      ))}
      <AddFrom
        label={texts.addColumn}
        options={columns.filter(({ name }) => !used.includes(name)).map(({ name }) => ({ value: name, label: name }))}
        onAdd={(name) => {
          const column = columns.find((known) => known.name === name);
          if (column) onChange({ ...cells, [name]: valueOf(column) });
        }}
      />
    </Group>
  );
}

const keyName = (key: Cell): string => JSON.stringify(key);

/** The rows of the dataset at the start; one that comes in during the scene keeps its key in the list. */
function KeyField({ set, value, onChange }: { set: Dataset; value: Cell; onChange: (key: Cell) => void }) {
  const id = useId();
  const labelled = set.rows.flatMap(([key = null, second = null]) => (key === null ? [] : [{ key, label: second === null ? cellText(key) : `${cellText(key)} · ${cellText(second)}` }]));
  const known = labelled.some(({ key }) => keyName(key) === keyName(value));
  return (
    <Field label={texts.key} htmlFor={id}>
      <Select
        id={id}
        value={keyName(value)}
        options={[...(known ? [] : [{ value: keyName(value), label: cellText(value) }]), ...labelled.map(({ key, label }) => ({ value: keyName(key), label }))]}
        onChange={(next) => {
          const found = labelled.find(({ key }) => keyName(key) === next);
          if (found) onChange(found.key);
        }}
        className={TALL}
      />
    </Field>
  );
}

export function RowFields({ action, set, pieces }: FieldsOf<RowAction>) {
  const id = useId();
  const datasets = pieces.definitions.datasets ?? {};
  const known = Object.hasOwn(datasets, action.data) ? datasets[action.data] : undefined;
  const change = (data: string): void => {
    const next = Object.hasOwn(datasets, data) ? datasets[data] : undefined;
    const [key = null, second = null] = next?.rows.at(-1) ?? [];
    const column = next?.columns[1] ?? next?.columns[0];
    if (!next || !column) return;
    if (action.do === 'insert') set({ data, row: newRow(next) });
    else if (action.do === 'select') set({ data, where: { [column.name]: next.columns[1] ? second : key } });
    else if (key !== null) set({ data, key, ...(action.do === 'update' ? { cells: { [column.name]: second } } : {}) });
  };
  return (
    <>
      <NameField label={texts.data} value={action.data} names={Object.keys(datasets)} labelOf={(name) => datasets[name]?.title ?? name} onChange={change} />
      {known && action.do === 'insert' && (
        <Group title={texts.row}>
          <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
            {known.columns.map((column, i) => (
              <Field key={column.name} label={column.name} htmlFor={`${id}-${i}`} half>
                <CellInput id={`${id}-${i}`} column={column} value={action.row[i] ?? null} onChange={(value) => set({ row: known.columns.map((_, at) => (at === i ? value : (action.row[at] ?? null))) })} />
              </Field>
            ))}
          </div>
        </Group>
      )}
      {known && (action.do === 'update' || action.do === 'delete') && <KeyField set={known} value={action.key} onChange={(key) => set({ key })} />}
      {known && action.do === 'update' && <CellsField title={texts.cells} set={known} cells={action.cells} isKey={false} onChange={(cells) => set({ cells })} />}
      {known && action.do === 'select' && <CellsField title={texts.where} set={known} cells={action.where} isKey onChange={(where) => set({ where })} />}
    </>
  );
}

/** What a person writes in a free field, as the text of the file reads it. */
export function readCell(text: string): Cell {
  if (text === 'true' || text === 'false') return text === 'true';
  return text.trim() !== '' && String(Number(text)) === text.trim() ? Number(text) : text;
}

/** A value as it is written in a free field: `readCell` reads it back. */
export const writtenCell = (cell: Cell): string => (cell === null ? '' : String(cell));

/** A datum of the case and what it is from then on. */
export function ValueFields({ action, set, pieces }: FieldsOf<ValueAction>) {
  return (
    <>
      <NameField label={animationTexts().actions.kinds.value} value={action.data} names={pieces.data.map(({ name }) => name)} onChange={(data) => set({ data })} />
      <TextField label={casesPanelTexts().cases.becomes} value={writtenCell(action.to)} onChange={(text) => set({ to: readCell(text) })} />
    </>
  );
}

function freeField(fields: Cells): string {
  for (let n = 1; ; n++) {
    const name = n === 1 ? 'id' : `id${n}`;
    if (!Object.hasOwn(fields, name)) return name;
  }
}

export function PacketDataFields({ action, set, pieces }: FieldsOf<DataAction>) {
  const id = useId();
  const packets = pieces.definitions.packets ?? {};
  const packet = Object.hasOwn(packets, action.packet) ? packets[action.packet] : undefined;
  const fields = action.fields ?? {};
  const entries = Object.entries(fields);
  const put = (next: readonly (readonly [string, Cell])[]): boolean => set({ fields: next.length === 0 ? null : Object.fromEntries(next) });
  const spare = (packet?.fields ?? []).filter(({ name }) => !Object.hasOwn(fields, name));
  return (
    <>
      <NameField label={texts.newFields} value={action.packet} names={Object.keys(packets)} labelOf={(name) => (packets[name]?.label ? `${packets[name].label} · ${name}` : name)} onChange={(name) => set({ packet: name })} />
      <TextField label={texts.newTitle} value={action.title ?? ''} placeholder={packet?.label ?? texts.sameTitle} onChange={(title) => set({ title: title.trim() === '' ? null : title })} />
      <Group title={texts.cells}>
        {entries.map(([name, value], i) => {
          const at = `${id}-${i}`;
          const change = (next: readonly [string, Cell]): boolean => put(entries.map((entry, j) => (j === i ? next : entry)));
          return (
            <div key={name} className="flex min-w-0 flex-wrap items-end gap-1 border-b border-line pb-1.5">
              <div className="min-w-0 flex-[1_1_80px]">
                <Field label={texts.fieldName} htmlFor={`${at}-name`}>
                  <TextInput id={`${at}-name`} mode="blur" keepDraft value={name} onCommit={(next) => next.trim() !== '' && !Object.hasOwn(fields, next.trim()) && change([next.trim(), value])} className={TALL} />
                </Field>
              </div>
              <div className="min-w-0 flex-[1_1_80px]">
                <Field label={texts.fieldValue} htmlFor={`${at}-value`}>
                  <TextInput id={`${at}-value`} mode="blur" keepDraft disabled={value === null} placeholder={value === null ? texts.none : ''} value={value === null ? '' : String(value)} onCommit={(next) => change([name, readCell(next)])} className={TALL} />
                </Field>
              </div>
              <Checkbox label={texts.gone} checked={value === null} onChange={(gone) => change([name, gone ? null : (packet?.fields?.find((field) => field.name === name)?.value ?? '')])} className={`text-ink ${TALL}`} />
              <IconChip glyph="close" tone="quiet" label={`${texts.gone}: ${name}`} onClick={() => put(entries.filter((_, j) => j !== i))} />
            </div>
          );
        })}
        {entries.length < DATA_LIMITS.packetFields && (
          <div className="flex min-w-0 gap-1.5">
            {spare.length > 0 && <AddFrom label={`${texts.addField}…`} options={spare.map(({ name }) => ({ value: name, label: name }))} onAdd={(name) => put([...entries, [name, spare.find((field) => field.name === name)?.value ?? '']])} />}
            <Chip onClick={() => put([...entries, [freeField(fields), 1]])}>{texts.addField}</Chip>
          </div>
        )}
      </Group>
    </>
  );
}

/** The meter of a box that `set` moves; nothing for a piece without one. */
export function MeterFields({ action, set, pieces }: FieldsOf<SetAction>) {
  const element = pieces.index.of(action.on)?.element;
  const own = typeof element?.meter === 'string' ? element.meter : undefined;
  const metrics = action.metrics ?? {};
  const names = [...new Set([...(own === undefined ? [] : [own]), ...Object.keys(metrics)])];
  if (names.length === 0) return null;
  const hasLook = Object.keys(action.look ?? {}).length > 0;
  const put = (name: string, value: number | null): void => {
    const next = Object.entries({ ...metrics, ...(value === null ? {} : { [name]: value }) }).filter(([key]) => value !== null || key !== name);
    if (next.length > 0 || hasLook) set({ metrics: next.length > 0 ? Object.fromEntries(next) : null });
  };
  return (
    <>
      {names.map((name) => (
        <NumberField key={name} label={texts.meter(name)} value={Object.hasOwn(metrics, name) ? metrics[name] : undefined} usual={typeof element?.value === 'number' ? element.value : 0} onChange={(value) => put(name, value)} />
      ))}
    </>
  );
}
