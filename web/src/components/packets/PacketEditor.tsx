import { useId, useMemo } from 'react';
import { dataEditorTexts } from '../../../../src/i18n/data-editor.ts';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { NEW_PACKET } from '../../../../src/i18n/new-data.ts';
import { packetsPanelTexts } from '../../../../src/i18n/packets-panel.ts';
import type { PacketShape } from 'oak-format/engine/model/kinds.js';
import { PACKET_SIZE, PACKET_SIZE_MAX, PACKET_SIZE_MIN } from 'oak-format/engine/model/limits.js';
import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import { isPagesDoc } from 'oak-format/engine/model/pages.js';
import type { Body } from 'oak-format/engine/model/data/types.js';
import type { PacketDefinition } from 'oak-format/engine/model/scene/data.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { hasDefinition, levelsOf } from '../../../../src/model/look/edit.ts';
import { useUi } from '../../store/ui';
import { useWorkspace } from '../../store/workspace';
import { CarriedBody } from '../bodies/BodySection';
import { RemoveDatum } from '../data/RemoveDatum';
import { FieldControl } from '../inspector/FieldControl';
import type { FieldDef } from '../inspector/fields';
import { Section } from '../inspector/InspectorParts';
import { Row, ToggleGroup } from '../inspector/ToggleGroup';
import { lookNameFrom, type PanelLevel } from '../styles/look';
import { PaintColors } from '../styles/PaintPicker';
import { Button } from '../ui/Button';
import { Field } from '../ui/Field';
import { NumberSlider } from '../ui/NumberSlider';
import { TextInput } from '../ui/TextInput';
import { definePacket, definePackets, IconScope, type OwnIcons } from './packet-data';
import { PacketFields } from './PacketFields';
import { PacketSample, PacketStage } from './PacketSample';
import { ShapeGlyph } from './ShapeGlyph';
import type { StepMode } from '../../store/doc';

const texts = packetsPanelTexts();
const shared = inspectorTexts().styles;
const SHAPES: Readonly<Record<PacketShape, string>> = texts.shapes;

const CONTENT: readonly FieldDef[] = [
  { k: 'label', label: texts.label, t: 'text' },
  { k: 'icon', label: texts.icon, t: 'icon' },
];
const PAINT: readonly FieldDef[] = [
  { k: 'color', label: texts.color, t: 'paint', swatches: 'named', none: texts.usualColor },
  { k: 'textColor', label: texts.textColor, t: 'paint', swatches: 'named', none: texts.usualColor },
];

const EXAMPLES: readonly { label: string; packet: PacketDefinition }[] = [
  { label: texts.examples.order, packet: { color: 'amber', size: 20, trail: true } },
  { label: texts.examples.message, packet: { shape: 'pill', color: 'blue', size: 18 } },
  { label: texts.examples.ok, packet: { shape: 'hexagon', color: 'green', size: 18 } },
  { label: texts.examples.alert, packet: { shape: 'diamond', color: 'red', size: 22 } },
];
const NOTHING = {};

/** A name that nobody chose, in any language of the editor. */
const isGiven = (name: string): boolean => Object.values(NEW_PACKET).includes(name.replace(/-\d+$/, ''));

/** The packets that are already dressed, for one that is still plain. */
function PacketExamples({ onPick }: { onPick: (label: string, packet: PacketDefinition) => void }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="grid grid-cols-2 gap-1.5">
      <span id={id} className="col-span-2 text-[11px] leading-4 text-muted">
        {texts.examplesFor}
      </span>
      {EXAMPLES.map(({ label, packet }) => (
        <Button key={label} className="h-auto! justify-start px-1.5! py-1" onClick={() => onPick(label, packet)}>
          <PacketSample packet={packet} colors={NOTHING} icons={NOTHING} />
          {label}
        </Button>
      ))}
    </div>
  );
}

interface PacketEditorProps {
  name: string;
  packet: PacketDefinition;
  file: JsonObject;
  level: PanelLevel;
  /** The colours, the own icons and the bodies that this packet can name. */
  colors: Definitions['colors'];
  icons: OwnIcons;
  bodies: Readonly<Record<string, Body>>;
  /** Where it is in use now. */
  places: () => readonly string[];
  locked: boolean;
  onRename: (name: string) => void;
  onRemoved: () => void;
}

/** One packet: how it travels, its name and everything that it can have. */
export function PacketEditor({ name, packet, file, level, colors, icons, bodies, places, locked, onRename, onRemoved }: PacketEditorProps) {
  const vocab = useWorkspace((s) => s.vocab);
  const id = useId();
  const paged = isPagesDoc(file);
  const place = { level: level.level };
  const scope = useMemo(() => (paged ? { icons, level: level.level } : undefined), [paged, icons, level.level]);
  const change = (changes: Readonly<Record<string, Json>>, mode: StepMode = 'push'): void => void definePacket({ action: 'set_packet', name, packet: changes, ...place }, { mode });
  const set = (key: string, value: Json | undefined, typing: boolean): void => change({ [key]: value ?? null }, typing ? 'coalesce' : 'push');
  const rename = (typed: string): void => {
    const to = lookNameFrom(typed);
    if (to === undefined) return useUi.getState().notify(shared.badName, 'bad');
    if (definePacket({ action: 'rename_packet', name, to, ...place }).changed) onRename(to);
  };
  const dress = (label: string, look: PacketDefinition): void => {
    const own = isGiven(name) ? lookNameFrom(label) : undefined;
    const to = own === undefined || levelsOf(file).some(({ owner }) => hasDefinition(owner, 'packets', own)) ? undefined : own;
    const made = definePackets([{ action: 'set_packet', name, packet: { ...look, label }, ...place }, ...(to === undefined ? [] : [{ action: 'rename_packet', name, to, ...place } as const])]);
    if (made.changed && to !== undefined) onRename(to);
  };
  const remove = (force: boolean): void => {
    if (definePacket({ action: 'remove_packet', name, ...place, ...(force ? { force } : {}) }).changed) onRemoved();
  };

  const fields = (defs: readonly FieldDef[]) =>
    defs.map((def) => <FieldControl key={def.k} def={def} obj={packet} vocab={vocab} refs={[]} set={set} rename={() => undefined} />);
  return (
    <PaintColors value={colors}>
      <IconScope value={scope}>
        <fieldset disabled={locked} className="m-0 min-w-0 border-0 p-0">
          <div className="flex flex-col gap-3">
            <Field label={dataEditorTexts().name} htmlFor={`${id}-name`}>
              <TextInput id={`${id}-name`} mode="blur" maxLength={40} title={shared.renameHint} value={name} onCommit={rename} />
            </Field>
            {Object.keys(packet).length === 0 && !locked && <PacketExamples onPick={dress} />}
            <PacketStage name={texts.sample(name)} packet={packet} colors={colors} icons={icons} />
            <Row title={texts.shape}>
              <ToggleGroup label={texts.shape} options={SHAPES} glyph={(shape) => <ShapeGlyph shape={shape} />} value={packet.shape ?? 'circle'} implied={packet.shape === undefined} onChange={(shape) => set('shape', shape, false)} />
              {packet.shape === 'none' && packet.icon === undefined && <p className="m-0 text-[11px] leading-4 text-muted">{texts.onlyIcon}</p>}
            </Row>
          </div>
          {/* A section has its own room at its sides. */}
          <div className="-mx-3.5">
            <Section id="packetContent" title={texts.content}>
              <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">{fields(CONTENT)}</div>
            </Section>
            <PacketFields packet={packet} onChange={change} />
            <CarriedBody value={packet.body} bodies={bodies} {...(level.level === 'file' ? { level: level.level } : {})} onChange={(body) => set('body', body, false)} />
            <Section id="packetPaint" title={texts.paint}>
              <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
                {fields(PAINT)}
                <Field label={texts.size} htmlFor={`${id}-size`}>
                  <NumberSlider id={`${id}-size`} label={texts.size} value={packet.size} min={PACKET_SIZE_MIN} max={PACKET_SIZE_MAX} usual={PACKET_SIZE} unit="px" onChange={(size, typing) => set('size', size, typing)} />
                </Field>
                {fields([{ k: 'trail', label: texts.trail, t: 'check' }])}
              </div>
            </Section>
          </div>
          {!locked && (
            <div className="pt-3">
              <RemoveDatum kind="packet" name={name} places={places} onRemove={remove} />
            </div>
          )}
        </fieldset>
      </IconScope>
    </PaintColors>
  );
}
