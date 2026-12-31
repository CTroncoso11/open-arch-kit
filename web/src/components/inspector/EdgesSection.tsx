import { edgeRole, isLookKey, lookKeys } from 'oak-format/engine/model/look/table.js';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { fieldSetFor } from '../../../../src/model/fields.ts';
import { LineStyle, type EdgeTargets } from '../canvas/EdgeLook';
import { ClassField } from '../styles/ClassField';
import { useInherited } from '../styles/look';
import { Field } from '../ui/Field';
import { DressSection } from './DressSections';
import { FieldControl } from './FieldControl';
import { FIELDS } from './fields';
import { Section } from './InspectorParts';
import { fieldSetter, setterFor } from './look-target';
import { MotionSection } from './MotionSection';

const LINE_ID = 'f-line';

/** The look of several connections. As with several boxes, each field shows what the first one has and changes them all. */
export function EdgesSection({ targets }: { targets: EdgeTargets }) {
  const { kind, refs, objs } = targets;
  const role = edgeRole(kind);
  const [first] = objs;
  const inherited = useInherited(first, role);
  if (!first) return null;
  const set = fieldSetter(setterFor(refs));
  return (
    <>
      <Section id="lineLook" title={inspectorTexts().inspector.lineLook}>
        <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
          {FIELDS[fieldSetFor(kind, 'edge')]
            .filter(({ k }) => isLookKey(k))
            .map((def) =>
              def.k === 'line' ? (
                <Field key={def.k} label={def.label} htmlFor={LINE_ID}>
                  <LineStyle {...targets} id={LINE_ID} />
                </Field>
              ) : (
                <FieldControl key={def.k} def={def} obj={first} vocab={undefined} refs={[]} inherited={inherited} set={set} rename={() => undefined} />
              ),
            )}
        </div>
      </Section>
      <ClassField ids={[...refs]} objs={[...objs]} role={role} />
      <DressSection ids={refs} objs={objs} inherited={inherited} keys={lookKeys(role)} line />
      <MotionSection ids={refs} objs={objs} inherited={inherited} roles={['edge']} carries />
    </>
  );
}
