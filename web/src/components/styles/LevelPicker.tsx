import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { Field } from '../ui/Field';
import { Segmented } from '../ui/Segmented';
import type { StyleLevel } from './look';

const texts = inspectorTexts().styles;
const LEVELS = (['page', 'file'] as const).map((value) => ({ value, label: texts.levels[value] }));
const isLevel = (v: string): v is StyleLevel => v === 'page' || v === 'file';

/** Whether something new is for one page or for all of them. */
export function LevelPicker({ value, onChange }: { value: StyleLevel; onChange: (level: StyleLevel) => void }) {
  return (
    <Field label={texts.level} htmlFor="f-look-level">
      <Segmented id="f-look-level" label={texts.level} options={LEVELS} value={value} onChange={(v) => isLevel(v) && onChange(v)} />
    </Field>
  );
}
