import type { ReactNode } from 'react';
import { PART_PLACES, PART_STATES, PORT_SIDES, PART_FIGURES, type Part, type Parts } from 'oak-format/engine/model/four/parts.js';
import { placedPart } from '../../../../src/elements/element.ts';
import { elementsTexts } from '../../../../src/i18n/elements.ts';
import type { HistoryMode } from '../../store/doc';
import { useUi } from '../../store/ui';
import { useWorkspace } from '../../store/workspace';
import { IconField } from '../packets/IconField';
import { lookNameFrom } from '../styles/look';
import { PaintPicker } from '../styles/PaintPicker';
import { Button } from '../ui/Button';
import { Checkbox } from '../ui/Checkbox';
import { CAPTION, Field } from '../ui/Field';
import { NumberSlider } from '../ui/NumberSlider';
import { SWATCH_SETS } from '../ui/palette';
import { Segmented } from '../ui/Segmented';
import { TextInput } from '../ui/TextInput';

const { editor: texts } = elementsTexts();
const historyOf = (typing: boolean | undefined): HistoryMode => (typing ? 'coalesce' : 'push');

type Change = (fields: Partial<Part>, typing?: boolean) => void;

const Hint = ({ children }: { children: ReactNode }) => <p className="col-span-2 m-0 text-[11px] leading-4 text-muted">{children}</p>;

/** The nine places where a part can stick, as they are on the box. */
function PlaceGrid({ part, onPick }: { part: Part; onPick: (next: Part) => void }) {
  const at = part.at ?? 'top-left';
  return (
    <div className="col-span-2 flex flex-col gap-1">
      <span className={CAPTION}>{texts.place}</span>
      <div role="group" aria-label={texts.place} className="grid w-max grid-cols-3 gap-1">
        {PART_PLACES.map((place) => (
          <button
            key={place}
            type="button"
            aria-label={texts.places[place]}
            title={texts.places[place]}
            aria-pressed={at === place}
            onClick={() => onPick(placedPart(part, place))}
            className={`size-7 cursor-pointer rounded-md border focus-visible:outline-2 focus-visible:outline-brand pointer-coarse:size-11 ${at === place ? 'border-transparent bg-ember' : 'border-line bg-soft hover:border-steel'}`}
          />
        ))}
      </div>
    </div>
  );
}

function Num({ k, label, part, min, max, step = 1, usual, change, half = true }: { k: 'x' | 'y' | 'w' | 'h' | 'size' | 'radius' | 'maxLines'; label: string; part: Part; min: number; max: number; step?: number; usual?: number; change: Change; half?: boolean }) {
  const value = part[k];
  const read = (text: string): number | undefined => (text.trim() === '' || !Number.isFinite(Number(text)) ? undefined : Math.min(max, Math.max(min, Number(text))));
  return (
    <Field label={label} htmlFor={`part-${k}`} half={half}>
      <TextInput id={`part-${k}`} type="number" min={min} max={max} step={step} placeholder={usual === undefined ? texts.auto : String(usual)} value={value === undefined ? '' : String(value)} onCommit={(text) => change({ [k]: read(text) }, true)} />
    </Field>
  );
}

function Paint({ k, label, none, part, change }: { k: 'color' | 'fill' | 'stroke'; label: string; none: string; part: Part; change: Change }) {
  return (
    <div className="col-span-2 flex flex-col gap-1">
      <span className={CAPTION}>{label}</span>
      <PaintPicker label={label} value={part[k]} swatches={SWATCH_SETS[k === 'fill' ? 'fill' : k === 'stroke' ? 'stroke' : 'named']} none={none} alpha onChange={(value, typing) => change({ [k]: value }, typing)} />
    </div>
  );
}

function Words({ k, label, hint, part, change }: { k: 'sample' | 'label'; label: string; hint?: string; part: Part; change: Change }) {
  return (
    <>
      <Field label={label} htmlFor={`part-${k}`}>
        <TextInput id={`part-${k}`} maxLength={500} value={part[k] ?? ''} onCommit={(text) => change({ [k]: text === '' ? undefined : text }, true)} />
      </Field>
      {hint !== undefined && <Hint>{hint}</Hint>}
    </>
  );
}

const options = <T extends string>(names: readonly T[], labels: Readonly<Record<T, string>>): { value: T; label: string }[] => names.map((value) => ({ value, label: labels[value] }));

function TextFields({ name, part, change }: { name: string; part: Part; change: Change }) {
  const isOwn = name === 'title' || name === 'sub';
  return (
    <>
      {isOwn ? <Hint>{texts.own[name]}</Hint> : <Words k="sample" label={texts.sample} hint={texts.sampleHint} {...{ part, change }} />}
      {!isOwn && <Words k="label" label={texts.fixed} hint={texts.fixedHint} {...{ part, change }} />}
      <Num k="size" label={texts.size} min={6} max={96} usual={name === 'title' ? 13 : 10} {...{ part, change }} />
      <Num k="maxLines" label={texts.lines} min={1} max={8} usual={1} {...{ part, change }} />
      <Num k="w" label={texts.maxWidth} min={1} max={2000} {...{ part, change }} />
      <div className="flex items-end pb-1.5">
        <Checkbox id="part-bold" label={texts.bold} checked={part.bold ?? name === 'title'} onChange={(on) => change({ bold: on === (name === 'title') ? undefined : on })} />
      </div>
      <Paint k="color" label={texts.color} none={texts.usualColor} {...{ part, change }} />
      <Paint k="fill" label={texts.plate} none={texts.noPlate} {...{ part, change }} />
    </>
  );
}

function IconFields({ name, part, change }: { name: string; part: Part; change: Change }) {
  const vocab = useWorkspace((s) => s.vocab);
  return (
    <>
      {name === 'icon' && <Hint>{texts.own.icon}</Hint>}
      <Field label={texts.icon} htmlFor="part-icon">
        <IconField id="part-icon" value={part.icon ?? ''} vocab={vocab} onCommit={(icon) => change({ icon: icon === '' ? undefined : icon })} />
      </Field>
      <Num k="size" label={texts.size} min={6} max={256} usual={18} {...{ part, change }} />
      <Num k="radius" label={texts.radius} min={0} max={999} usual={8} {...{ part, change }} />
      <Paint k="color" label={texts.color} none={texts.usualColor} {...{ part, change }} />
      <Paint k="fill" label={texts.plate} none={texts.noPlate} {...{ part, change }} />
    </>
  );
}

function PortFields({ name, part, change }: { name: string; part: Part; change: Change }) {
  return (
    <>
      <Hint>{texts.portHint(name)}</Hint>
      <Words k="label" label={texts.portLabel} {...{ part, change }} />
      <div className="col-span-2">
        <span className={CAPTION}>{texts.side}</span>
        <Segmented label={texts.side} value={part.side ?? 'right'} options={options(PORT_SIDES, texts.sides)} onChange={(side) => change({ side: PORT_SIDES.find((one) => one === side) ?? 'right', along: undefined })} />
      </div>
      <div className="col-span-2">
        <NumberSlider id="part-along" label={texts.along} min={0} max={1} step={0.01} percent unit="%" rest={{ at: 0.5, text: texts.alongAuto }} value={part.along} onChange={(along, typing) => change({ along }, typing)} />
      </div>
      <Paint k="color" label={texts.color} none={texts.usualColor} {...{ part, change }} />
    </>
  );
}

function KindFields({ name, part, change }: { name: string; part: Part; change: Change }) {
  switch (part.kind) {
    case 'text':
      return <TextFields {...{ name, part, change }} />;
    case 'icon':
      return <IconFields {...{ name, part, change }} />;
    case 'port':
      return <PortFields {...{ name, part, change }} />;
    case 'status':
      return (
        <>
          <div className="col-span-2">
            <span className={CAPTION}>{texts.state}</span>
            <Segmented label={texts.state} value={part.state ?? 'ok'} options={options(PART_STATES, texts.states)} onChange={(state) => change({ state: PART_STATES.find((one) => one === state) ?? 'ok' })} />
          </div>
          <Num k="size" label={texts.size} min={4} max={64} usual={9} {...{ part, change }} />
        </>
      );
    case 'line':
      return (
        <>
          <div className="col-span-2">
            <Checkbox id="part-vertical" label={texts.vertical} checked={part.vertical === true} onChange={(on) => change({ vertical: on || undefined, w: undefined, h: undefined })} />
          </div>
          <Num k={part.vertical ? 'h' : 'w'} label={part.vertical ? texts.height : texts.width} min={1} max={2000} {...{ part, change }} />
          <Num k="size" label={texts.thickness} min={0.5} max={12} step={0.5} usual={1} {...{ part, change }} />
          <Paint k="color" label={texts.color} none={texts.usualColor} {...{ part, change }} />
        </>
      );
    case 'figure':
      return (
        <>
          <div className="col-span-2">
            <span className={CAPTION}>{texts.figure}</span>
            <Segmented label={texts.figure} value={part.figure ?? 'rect'} options={options(PART_FIGURES, texts.figures)} onChange={(figure) => change({ figure: PART_FIGURES.find((one) => one === figure) ?? 'rect' })} />
          </div>
          <Num k="w" label={texts.width} min={1} max={2000} {...{ part, change }} />
          <Num k="h" label={texts.height} min={1} max={2000} usual={24} {...{ part, change }} />
          <Num k="radius" label={texts.radius} min={0} max={999} usual={4} {...{ part, change }} />
          <Paint k="fill" label={texts.plate} none={texts.noPlate} {...{ part, change }} />
          <Paint k="stroke" label={texts.stroke} none={texts.noStroke} {...{ part, change }} />
        </>
      );
  }
}

interface PartFieldsProps {
  name: string;
  part: Part;
  parts: Parts;
  onPart: (part: Part, mode?: HistoryMode) => void;
  onRename: (to: string) => void;
  /** Only for a part of a group. */
  onUngroup: (() => void) | undefined;
  onRemove: () => void;
}

/** What can be changed of the chosen part. */
export function PartFields({ name, part, parts, onPart, onRename, onUngroup, onRemove }: PartFieldsProps) {
  const change: Change = (fields, typing) => {
    const next = Object.fromEntries(Object.entries({ ...part, ...fields }).filter(([, value]) => value !== undefined));
    onPart({ ...next, kind: part.kind }, historyOf(typing));
  };
  const rename = (typed: string): void => {
    const to = lookNameFrom(typed);
    if (to === undefined || to === name) return;
    if (Object.hasOwn(parts, to)) useUi.getState().notify(texts.nameTaken(to), 'bad');
    else onRename(to);
  };
  return (
    <div className="flex flex-col gap-3">
      <b className="text-[13px] text-navy">{texts.part(texts.kinds[part.kind], name)}</b>
      <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
        <Field label={texts.name} htmlFor="part-name">
          <TextInput id="part-name" mode="blur" mono maxLength={40} value={name} onCommit={rename} />
        </Field>
        <KindFields {...{ name, part, change }} />
        {part.kind !== 'port' && (
          <>
            <PlaceGrid part={part} onPick={(next) => onPart(next)} />
            <Num k="x" label={texts.x} min={-2000} max={2000} {...{ part, change }} />
            <Num k="y" label={texts.y} min={-2000} max={2000} {...{ part, change }} />
          </>
        )}
      </div>
      {onUngroup && (
        <>
          <p className="m-0 text-[11px] leading-4 text-muted">{texts.inGroup}</p>
          <Button className="self-start" onClick={onUngroup}>
            {texts.ungroup}
          </Button>
        </>
      )}
      <Button variant="danger" className="self-start" onClick={onRemove}>
        {texts.remove}
      </Button>
    </div>
  );
}
