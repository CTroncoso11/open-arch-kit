import { PART_STATES } from 'oak-format/engine/model/four/parts.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { elementsTexts } from '../../../../src/i18n/elements.ts';
import { useWorkspace } from '../../store/workspace';
import { Section } from '../inspector/InspectorParts';
import { IconField } from '../packets/IconField';
import { Field } from '../ui/Field';
import { Select } from '../ui/Select';
import { TextInput } from '../ui/TextInput';
import { fillPart, partsOfNode } from './box-parts';

const { box: texts, editor } = elementsTexts();

/** The texts, the icons and the status that a box says inside its element. */
export function BoxPartsFields({ id, doc }: { id: string; doc: JsonObject }) {
  const vocab = useWorkspace((s) => s.vocab);
  const parts = partsOfNode(id, doc);
  if (parts.length === 0) return null;
  const states = PART_STATES.map((value) => ({ value, label: editor.states[value] }));
  return (
    <Section id="boxTexts" title={texts.texts}>
      <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
        {parts.map(({ name, kind, usual, own }) => {
          const field = `box-part-${name}`;
          return (
            <Field key={name} label={name} htmlFor={field} half={kind !== 'icon'}>
              {kind === 'status' ? (
                <Select id={field} value={own ?? ''} options={states} blank={texts.usual} onChange={(value) => fillPart(id, name, value)} />
              ) : kind === 'icon' ? (
                <IconField id={field} value={own ?? ''} vocab={vocab} onCommit={(value) => fillPart(id, name, value)} />
              ) : (
                <TextInput id={field} maxLength={500} placeholder={usual ?? ''} value={own ?? ''} onCommit={(value) => fillPart(id, name, value, 'coalesce')} />
              )}
            </Field>
          );
        })}
      </div>
    </Section>
  );
}
