import { useId } from 'react';
import { packetsPanelTexts } from '../../../../src/i18n/packets-panel.ts';
import { DATA_LIMITS, PACKET_OPENS, type PacketField } from 'oak-format/engine/model/data/types.js';
import type { Json } from 'oak-format/engine/model/model.js';
import type { PacketDefinition } from 'oak-format/engine/model/scene/data.js';
import { useUi } from '../../store/ui';
import { readCell } from '../canvas/player/DataFields';
import { Section } from '../inspector/InspectorParts';
import { Row } from '../inspector/ToggleGroup';
import { Button } from '../ui/Button';
import { Checkbox } from '../ui/Checkbox';
import { IconButton } from '../ui/IconButton';
import { Segmented } from '../ui/Segmented';
import { TextInput } from '../ui/TextInput';
import { Glyph } from '../ui/Glyph';

const texts = packetsPanelTexts().data;
const NEVER = 'never';
const TALL = 'pointer-coarse:min-h-11';

function freeName(fields: readonly PacketField[]): string {
  for (let n = 1; ; n++) {
    const name = n === 1 ? texts.first : `${texts.first}${n}`;
    if (!fields.some((field) => field.name === name)) return name;
  }
}

interface PacketFieldsProps {
  packet: PacketDefinition;
  /** Writes some keys of the packet in one step; `null` takes one out. */
  onChange: (changes: Readonly<Record<string, Json>>) => void;
}

/** What a packet carries, and when a person sees it. */
export function PacketFields({ packet, onChange }: PacketFieldsProps) {
  const id = useId();
  const fields = packet.fields ?? [];
  const put = (next: readonly PacketField[], more: Readonly<Record<string, Json>> = {}): void => onChange({ fields: next.length === 0 ? null : [...next], ...more });
  const change = (at: number, field: PacketField): void => put(fields.map((old, i) => (i === at ? field : old)));
  const rename = (at: number, field: PacketField, typed: string): void => {
    const name = typed.trim();
    if (name === '') return;
    if (fields.some((other, i) => i !== at && other.name === name)) return useUi.getState().notify(texts.repeated(name), 'bad');
    change(at, { ...field, name });
  };
  const hide = (at: number, { private: _private, ...field }: PacketField, isPrivate: boolean): void => change(at, isPrivate ? { ...field, private: true } : field);

  return (
    <Section title={texts.title}>
      <div className="flex flex-col gap-2.5">
        {fields.length === 0 && <p className="m-0 text-xs leading-[1.55] text-muted">{texts.empty}</p>}
        {fields.length > 0 && (
          <ul aria-label={texts.title} className="m-0 flex list-none flex-col gap-2 p-0">
            {fields.map((field, i) => (
              <li key={`${id}-${i}`} className="flex min-w-0 flex-col gap-1 border-b border-line pb-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <TextInput mode="blur" keepDraft aria-label={texts.nameOf(i + 1)} value={field.name} onCommit={(name) => rename(i, field, name)} className={TALL} />
                  <TextInput
                    mode="blur"
                    keepDraft
                    aria-label={texts.valueOf(field.name)}
                    placeholder={texts.noValue}
                    value={field.value === null ? '' : String(field.value)}
                    onCommit={(text) => change(i, { ...field, value: text === '' ? null : readCell(text) })}
                    className={TALL}
                  />
                  <IconButton variant="ghost" label={texts.remove(field.name)} onClick={() => put(fields.filter((_, at) => at !== i))}>
                    <Glyph name="remove" className="size-4" />
                  </IconButton>
                </div>
                <Checkbox label={texts.private} title={texts.privateHint} checked={field.private === true} onChange={(on) => hide(i, field, on)} className={`self-start text-ink ${TALL}`} />
              </li>
            ))}
          </ul>
        )}
        {fields.length < DATA_LIMITS.packetFields && (
          <Button className="self-start" onClick={() => put([...fields, { name: freeName(fields), value: null }], fields.length === 0 && packet.open === undefined ? { open: 'arrive' } : {})}>
            <Glyph name="add" className="size-4" />
            {texts.add}
          </Button>
        )}
        <Row title={texts.open}>
          <Segmented
            label={texts.open}
            value={packet.open ?? NEVER}
            options={[NEVER, ...PACKET_OPENS].map((value) => ({ value, label: value === 'arrive' ? texts.opens.arrive : value === 'always' ? texts.opens.always : texts.opens.never }))}
            onChange={(value) => onChange({ open: value === NEVER ? null : value })}
          />
        </Row>
        {packet.open !== undefined && <Checkbox label={texts.headers} checked={packet.headers === true} onChange={(on) => onChange({ headers: on ? true : null })} className={`self-start text-ink ${TALL}`} />}
      </div>
    </Section>
  );
}
