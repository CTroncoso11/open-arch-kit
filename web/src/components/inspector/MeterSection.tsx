import type { ReactNode } from 'react';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { METER_KINDS, type MeterKind } from 'oak-format/engine/model/data/types.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { Button } from '../ui/Button';
import { Segmented } from '../ui/Segmented';
import { FieldControl } from './FieldControl';
import type { FieldDef } from './fields';
import { Section } from './InspectorParts';
import { fieldsOf, setFields } from './set-fields';
import { Row } from './ToggleGroup';

const texts = inspectorTexts().meter;

const FIRST = { meter: texts.firstMetric, value: 40, unit: '%' };
const CLEARED = { meter: null, meterAs: null, value: null, warn: null, crit: null, max: null, unit: null };

const DRAWINGS: Readonly<Record<MeterKind, ReactNode>> = {
  bar: (
    <>
      <rect x="2" y="7" width="24" height="6" rx="3" opacity=".3" />
      <rect x="2" y="7" width="15" height="6" rx="3" />
    </>
  ),
  dial: (
    <>
      <path d="M4 17a10 10 0 0 1 20 0" fill="none" stroke="currentColor" strokeWidth="3" />
      <path d="M14 17l5-7" fill="none" stroke="currentColor" strokeWidth="2" />
    </>
  ),
  line: <path d="M2 15l6-5 5 3 6-9 7 6" fill="none" stroke="currentColor" strokeWidth="2" />,
  number: (
    <text x="14" y="15" textAnchor="middle" fontSize="14" fontWeight="700">
      42
    </text>
  ),
};

const LOOKS = METER_KINDS.map((kind) => ({
  value: kind,
  label: texts.looks[kind],
  icon: (
    <svg viewBox="0 0 28 20" aria-hidden="true" className="h-5 w-7 fill-current">
      {DRAWINGS[kind]}
    </svg>
  ),
}));

const NUMBERS: readonly FieldDef[] = [
  { k: 'value', label: texts.value, t: 'num', half: true },
  { k: 'unit', label: texts.unit, t: 'text', half: true },
  { k: 'warn', label: texts.warn, t: 'num', half: true },
  { k: 'crit', label: texts.crit, t: 'num', half: true },
  { k: 'max', label: texts.max, t: 'num', min: 1, placeholder: '100', half: true },
];

const METRIC: FieldDef = { k: 'meter', label: texts.metric, t: 'text' };

export function MeterSection({ id, obj }: { id: string; obj: JsonObject }) {
  const has = obj.meter !== undefined;
  const control = (def: FieldDef) => <FieldControl key={def.k} def={def} obj={obj} vocab={undefined} refs={[]} set={fieldsOf(id)} rename={() => undefined} />;
  return (
    <Section id="meter" title={texts.title} empty={!has}>
      {has ? (
        <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
          {control(METRIC)}
          <Row title={texts.look}>
            <Segmented label={texts.look} options={LOOKS} value={typeof obj.meterAs === 'string' ? obj.meterAs : 'bar'} implied={obj.meterAs === undefined} onChange={(kind) => void setFields(id, { meterAs: kind === 'bar' ? null : kind })} />
          </Row>
          {NUMBERS.map(control)}
          <Button variant="danger" className="col-span-2" onClick={() => setFields(id, CLEARED)}>
            {texts.remove}
          </Button>
        </div>
      ) : (
        <Button className="w-full" onClick={() => setFields(id, FIRST)}>
          {texts.add}
        </Button>
      )}
    </Section>
  );
}
