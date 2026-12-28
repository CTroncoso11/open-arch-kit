import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import type { Json } from 'oak-format/engine/model/model.js';
import { FieldControl } from './FieldControl';
import { CHANGING_FIELDS } from './fields';

const texts = inspectorTexts();
const NO_NAMES: readonly string[] = [];

/** The name of a property that can change with time, for people. */
export const propertyLabel = (k: string): string => CHANGING_FIELDS.get(k)?.label ?? k;

interface PropertyFieldProps {
  /** One of `setKeys`. */
  k: string;
  value: Json | undefined;
  /** `undefined` takes the property out; `typing` is true while the person drags. */
  onChange: (value: Json | undefined, typing: boolean) => void;
  /** Goes before the key in the id of the control: different for each place on screen that has the same property. */
  id?: string;
  label?: string;
}

/** The caption, the control and the ends of one property of a point of an animation or of a `set`. */
export function PropertyField({ k, value, onChange, id = 'p', label }: PropertyFieldProps) {
  const known = CHANGING_FIELDS.get(k);
  if (!known) return null;
  const def = label === undefined ? known : { ...known, label };
  return (
    <FieldControl
      def={def}
      obj={value === undefined ? {} : { [k]: value }}
      vocab={undefined}
      refs={NO_NAMES}
      inStyle
      takeOff={texts.styles.takeOffHere(def.label)}
      idPrefix={id}
      set={(_key, next, typing) => onChange(next, typing)}
      rename={() => undefined}
    />
  );
}
