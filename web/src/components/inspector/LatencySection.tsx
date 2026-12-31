import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { LATENCY_MAX_MS } from 'oak-format/engine/model/data/trace-rules.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { FieldControl } from './FieldControl';
import { Section } from './InspectorParts';
import { fieldsOf } from './set-fields';

const texts = inspectorTexts().latency;

/** How long the call of a connection takes; the traces add them up. */
export function LatencySection({ connection, obj }: { connection: string; obj: JsonObject }) {
  return (
    <Section id="latency" title={texts.title} empty={obj.latencyMs === undefined}>
      <div className="grid grid-cols-2">
        <FieldControl def={{ k: 'latencyMs', label: texts.field, t: 'num', min: 0, max: LATENCY_MAX_MS, step: 10 }} obj={obj} vocab={undefined} refs={[]} set={fieldsOf(connection)} rename={() => undefined} />
      </div>
    </Section>
  );
}
