import { useState } from 'react';
import { useShareDraft } from '../../hooks/useShareDraft';
import { useCanvas } from '../../store/canvas';
import { useMode } from '../../sync/mode';
import type { Vocab } from '../../api/schemas';
import type { Json, JsonObject } from '../../../../src/model/index.ts';
import { columnsToText, textToColumns } from '../../spec/columns';
import { EDGE_WEIGHTS } from 'oak-format/engine/model/kinds.js';
import { isDash, takesAlpha } from 'oak-format/engine/model/look/table.js';
import { WEIGHT_WIDTH } from 'oak-format/engine/render/paint.js';
import { WEIGHT_MAX, WEIGHT_MIN } from 'oak-format/engine/specs/style.js';
import { IconField } from '../packets/IconField';
import { NOTHING_INHERITED, type Inherited } from '../styles/look';
import { LookNote } from '../styles/LookNote';
import { PaintPicker } from '../styles/PaintPicker';
import { AngleDial } from '../ui/AngleDial';
import { Checkbox } from '../ui/Checkbox';
import { asShapeColor, ColorSwatches } from '../ui/ColorSwatches';
import { Combobox, rankItems, type ComboItem } from '../ui/Combobox';
import { DashPicker } from '../ui/DashPicker';
import { Field } from '../ui/Field';
import { NumberSlider } from '../ui/NumberSlider';
import { SWATCH_SETS } from '../ui/palette';
import { Segmented } from '../ui/Segmented';
import { Select, type SelectOption } from '../ui/Select';
import { TextArea, TextInput } from '../ui/TextInput';
import { ErKeyField } from './ErKeyField';
import { LABELS, type FieldDef, type Implied } from './fields';
import { refOption } from './refs';
import { RefToggles } from './RefToggles';
import { SeriesColors } from './SeriesColors';
import { StylePreview } from './StylePreview';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { str } from 'oak-format/engine/model/parts/common.js';

const texts = inspectorTexts();

export type SetValue = (key: string, value: Json | undefined, typing: boolean) => void;

interface FieldControlProps {
  def: FieldDef;
  obj: JsonObject;
  vocab: Vocab | undefined;
  refs: readonly string[];
  /** Readable name of a referenced id (a node's label), shown before the id in reference pickers. */
  refName?: (id: string) => string | undefined;
  doc?: JsonObject;
  edgeIndex?: number;
  /** What the styles give to the element; its own values go over them. */
  inherited?: Inherited;
  /** The field is of a style: nothing stands for a missing value, and any value can be taken out. */
  inStyle?: boolean;
  /** How the way out is said when `inStyle` is for something that is not a style. */
  takeOff?: string;
  /** Goes before the key in the id of the control, where the same field is on screen more than once. */
  idPrefix?: string;
  set: SetValue;
  rename: (next: string) => void;
}

interface SharedTextProps {
  id: string;
  /** The element the text belongs to: the others see it typed next to it. */
  owner: string;
  /** What the text is when it is not the label itself. */
  field?: string;
  /** Written only when the field is left, always. */
  always?: boolean;
  /** Written only when the field is left, if the others can be shown it typed meanwhile. */
  deferred?: boolean;
  value: string;
  onCommit: (next: string) => void;
  mono?: boolean;
  placeholder?: string;
}

function SharedTextInput({ id, owner, field, always, deferred, value, onCommit, mono, placeholder }: SharedTextProps) {
  const [typed, setTyped] = useState<string>();
  const boxes = useCanvas.getState();
  const box = boxes.nodeBoxes[owner] ?? boxes.groupBoxes[owner];
  useShareDraft(typed ?? '', typed === undefined ? undefined : box, field);
  return (
    <TextInput
      id={id}
      mode={always || (deferred && box) ? 'blur' : 'live'}
      mono={mono}
      value={value}
      onCommit={onCommit}
      placeholder={placeholder}
      onDraft={setTyped}
      onFocusChange={(focused) => !focused && setTyped(undefined)}
    />
  );
}

const orUndefined = (v: string): string | undefined => (v === '' ? undefined : v);

function toLines(text: string): string[] | undefined {
  const lines = text.split('\n');
  while (lines.length > 0 && !lines[lines.length - 1]?.trim()) lines.pop();
  return lines.length > 0 ? lines : undefined;
}

function toWidth(text: string): number | undefined {
  const n = Number(text);
  return text !== '' && n > 0 ? n : undefined;
}

function toNumber(text: string, def: { min?: number; max?: number }): number | undefined {
  const n = Number(text);
  if (text.trim() === '' || !Number.isFinite(n)) return undefined;
  return Math.min(def.max ?? Infinity, Math.max(def.min ?? -Infinity, n));
}

/** Wireframe sizes: a positive number of pixels or `fill`. */
function toSize(text: string): number | 'fill' | undefined {
  const t = text.trim().toLowerCase();
  if (t === 'fill') return 'fill';
  const n = Number(t);
  return t !== '' && n > 0 ? n : undefined;
}

const refList = (v: Json | undefined): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** The width a line has when nothing says it. */
const USUAL_WEIGHT = 'normal';
/** Where the slider of a width ends; the box takes up to `WEIGHT_MAX`. */
const WEIGHT_SLIDE_MAX = 12;

function techItems(vocab: Vocab | undefined): ComboItem[] {
  return (vocab?.tech ?? []).map((t) => ({ value: t.key, hint: `${t.title} · ${t.category}` }));
}

function enumOptions(vocab: Vocab | undefined, def: Extract<FieldDef, { t: 'select' }>): SelectOption[] {
  const labels = LABELS[def.opts];
  return (vocab?.enums[def.opts] ?? Object.keys(labels)).map((value) => ({ value, label: labels[value] ?? value }));
}

const impliedValue = (implied: Implied | undefined, obj: JsonObject): string | undefined => (typeof implied === 'function' ? implied(obj) : implied);

export function FieldControl({ def, obj, vocab, refs, refName, doc, edgeIndex, inherited: given = NOTHING_INHERITED, inStyle = false, takeOff, idPrefix = 'f', set, rename }: FieldControlProps) {
  const id = `${idPrefix}-${def.k}`;
  const filesMode = useMode((m) => m.mode) === 'files';
  const hasValue = (key: string): boolean => obj[key] !== undefined || given[key] !== undefined;
  if (def.needs !== undefined && !hasValue(def.needs)) return null;
  /** The own line wins over the dashes of a style. */
  const inherited = def.t === 'dash' && obj.line !== undefined ? undefined : given[def.k];
  const own = obj[def.k];
  const v = own ?? inherited?.value;
  const note = inherited || (inStyle && own !== undefined) ? <LookNote field={def.label} own={own !== undefined} inherited={inherited} inStyle={inStyle} takeOff={takeOff} onClear={() => set(def.k, undefined, false)} /> : undefined;
  const put = (value: Json | undefined, typing: boolean): void => set(def.k, value, typing);
  /** Without a style behind, the implied value stands for a missing key, so picking it removes the key. */
  const impliedOf = (implied: Implied | undefined): string | undefined => (inStyle ? undefined : impliedValue(implied, obj));
  const toKey = (x: string, implied: string | undefined): string | undefined => (x === implied && !inherited ? undefined : orUndefined(x));
  /** A usual value stands for a missing key in the same way. */
  const putNumber = (n: number | undefined, usual: number | undefined, typing: boolean): void => put(n === usual && !inherited && !inStyle ? undefined : n, typing);
  const pick = (implied: string | undefined) => ({
    value: str(v) || (implied ?? ''),
    onChange: (x: string): void => put(toKey(x, implied), false),
  });

  if (def.t === 'erKey') return doc !== undefined && edgeIndex !== undefined ? <ErKeyField doc={doc} index={edgeIndex} label={def.label} /> : null;

  if (def.t === 'check' || def.t === 'check-on') {
    const usual = inherited ? inherited.value === true : def.t === 'check-on';
    const checked = def.t === 'check' ? v === true : v !== false;
    return (
      <div className={`flex min-w-0 items-end justify-between gap-2 pb-1.5 ${def.half ? 'col-span-1' : 'col-span-2'}`}>
        <Checkbox
          id={id}
          label={def.label}
          checked={checked}
          onChange={(on) => put(on === usual ? undefined : on, false)}
          className="text-ink"
        />
        {own === undefined && note}
      </div>
    );
  }

  const techTitle = def.k === 'title' || def.k === 'label' ? vocab?.tech.find((t) => t.key === obj.tech)?.title : undefined;
  let control;
  switch (def.t) {
    case 'select':
      control = <Select id={id} {...pick(def.implied)} options={enumOptions(vocab, def)} blank={def.blank} />;
      break;
    case 'ref':
      control = <Select id={id} value={str(v)} options={refs.map((r) => refOption(r, refName?.(r)))} blank="" onChange={(x) => put(orUndefined(x), false)} />;
      break;
    case 'segmented': {
      const implied = impliedOf(def.implied);
      const { under } = def;
      const uncovered = under !== undefined && obj[under] !== undefined;
      const styled = under !== undefined && given[under] !== undefined;
      control = (
        <Segmented
          id={id}
          label={def.label}
          value={uncovered || (styled && own === undefined) ? '' : str(v) || (implied ?? '')}
          implied={own === undefined}
          options={Object.entries(def.options).map(([value, label]) => ({ value, label, icon: <StylePreview kind={def.preview} value={value} /> }))}
          onChange={(x) => {
            if (uncovered) set(under, undefined, false);
            put(styled ? x : toKey(x, implied), uncovered);
          }}
        />
      );
      break;
    }
    case 'weight': {
      const name = str(v) || (inStyle ? '' : USUAL_WEIGHT);
      const known = EDGE_WEIGHTS.find((n) => n === name);
      control = (
        <div className="flex min-w-0 flex-col gap-1">
          <Segmented
            id={id}
            label={def.label}
            value={typeof v === 'number' ? '' : name}
            implied={own === undefined}
            options={Object.entries(texts.weight).map(([value, label]) => ({ value, label, icon: <StylePreview kind="weight" value={value} /> }))}
            onChange={(x) => put(toKey(x, inStyle ? undefined : USUAL_WEIGHT), false)}
          />
          <NumberSlider
            id={`${id}-px`}
            label={texts.field.weightPx}
            boxLabel={texts.field.weightPx}
            value={typeof v === 'number' ? v : undefined}
            min={WEIGHT_MIN}
            max={WEIGHT_MAX}
            slideMax={WEIGHT_SLIDE_MAX}
            step={0.5}
            rest={known && { at: WEIGHT_WIDTH[known], text: texts.weight[known] }}
            unit="px"
            implied={own === undefined}
            onChange={put}
          />
        </div>
      );
      break;
    }
    case 'slider': {
      const { label, min, max, step, usual, unit, slideMin, slideMax, percent } = def;
      control = (
        <NumberSlider
          {...{ id, label, min, max, step, usual, unit, slideMin, slideMax, percent }}
          value={typeof v === 'number' ? v : undefined}
          implied={own === undefined}
          onChange={(n, typing) => putNumber(n, usual, typing)}
        />
      );
      break;
    }
    case 'angle':
      control = (
        <AngleDial
          id={id}
          label={def.label}
          min={def.min}
          max={def.max}
          usual={def.usual}
          zero={def.zero}
          value={typeof v === 'number' ? v : undefined}
          implied={own === undefined}
          onChange={(n, typing) => putNumber(n, def.usual, typing)}
        />
      );
      break;
    case 'dash':
      control = <DashPicker id={id} label={def.label} value={isDash(v) ? v : undefined} implied={own === undefined} onChange={put} />;
      break;
    case 'paint':
      control = <PaintPicker label={def.label} value={typeof v === 'string' ? v : undefined} swatches={SWATCH_SETS[def.swatches]} none={def.none} alpha={takesAlpha(def.k)} onChange={put} />;
      break;
    case 'lines':
      control = <TextArea id={id} value={Array.isArray(v) ? v.filter((x) => typeof x === 'string').join('\n') : ''} onCommit={(x) => put(toLines(x), true)} />;
      break;
    case 'columns':
      control = <TextArea id={id} rows={5} placeholder="id uuid pk" value={columnsToText(v)} onCommit={(x) => put(textToColumns(x), true)} />;
      break;
    case 'textarea':
      control = <TextArea id={id} value={str(v)} onCommit={(x) => put(orUndefined(x), true)} />;
      break;
    case 'number':
      control = (
        <TextInput id={id} type="number" min={40} step={8} placeholder="auto" value={typeof v === 'number' ? String(v) : ''} onCommit={(x) => put(toWidth(x), true)} />
      );
      break;
    case 'id':
      control = <SharedTextInput id={id} owner={str(v)} field="id" always mono value={str(v)} onCommit={rename} />;
      break;
    case 'tech':
      control = (
        <Combobox
          id={id}
          mono
          value={str(v)}
          onCommit={(x) => put(orUndefined(x), false)}
          check={(x) => (x === '' || !vocab || vocab.tech.some(({ key }) => key === x) ? undefined : texts.control.noTech(x))}
          suggest={(q) => rankItems(techItems(vocab), q)}
          placeholder="gcp.cloudrun"
        />
      );
      break;
    case 'icon':
      control = (
        <IconField id={id} value={str(v)} vocab={vocab} onCommit={(x) => put(orUndefined(x), true)} />
      );
      break;
    case 'rows':
      control = null;
      break;
    case 'choice':
      control = (
        <Select id={id} {...pick(def.implied)} options={Object.entries(def.options).map(([value, label]) => ({ value, label }))} blank={def.blank} />
      );
      break;
    case 'num':
      control = (
        <TextInput
          id={id}
          type="number"
          min={def.min}
          max={def.max}
          step={def.step ?? 1}
          placeholder={def.placeholder}
          value={typeof v === 'number' ? String(v) : ''}
          onCommit={(x) => put(toNumber(x, def), true)}
        />
      );
      break;
    case 'date':
      control = <TextInput id={id} type="date" value={str(v)} onCommit={(x) => put(orUndefined(x), true)} />;
      break;
    case 'size':
      control = <TextInput id={id} placeholder="auto · fill · 120" value={v === undefined ? '' : String(v)} onCommit={(x) => put(toSize(x), true)} />;
      break;
    case 'refs':
      control = (
        <RefToggles
          id={id}
          label={def.label}
          options={refs}
          value={refList(v)}
          min={def.min}
          max={def.max}
          onChange={(list) => put(def.scalar && list.length === 1 ? list[0] : list, false)}
        />
      );
      break;
    case 'colors':
      control = <SeriesColors id={id} label={def.label} max={def.max} value={refList(v)} onChange={(list, typing) => put(list.length === 0 ? undefined : list, typing)} />;
      break;
    case 'color':
      control = <ColorSwatches label={def.label} value={asShapeColor(v)} fallback={def.fallback} none={def.none} onChange={(c) => put(c, false)} />;
      break;
    case 'text':
      control = (
        <SharedTextInput
          id={id}
          owner={str(obj.id)}
          field={def.k === 'label' ? undefined : def.k}
          deferred={filesMode}
          value={str(v)}
          onCommit={(x) => put(orUndefined(x), true)}
          placeholder={techTitle ? texts.control.fromTech(techTitle) : undefined}
        />
      );
      break;
  }

  return (
    <Field label={def.label} htmlFor={id} half={def.half} note={note}>
      {control}
    </Field>
  );
}
