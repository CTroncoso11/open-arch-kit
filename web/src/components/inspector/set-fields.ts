import type { Json } from 'oak-format/engine/model/model.js';
import { runUi } from '../../commands/run';
import type { SetValue } from './FieldControl';
import type { StepMode } from '../../store/doc';

export const setFields = (id: string, fields: Readonly<Record<string, Json | null>>, mode: StepMode = 'push'): boolean => runUi('set_fields', { ids: [id], fields }, { mode, keepSelection: true }).changed;

/** The setter of a `FieldControl`: typing is one undo step, and an empty value takes the key out. */
export const fieldsOf =
  (id: string): SetValue =>
  (key, value, typing) =>
    void setFields(id, { [key]: value ?? null }, typing ? 'coalesce' : 'push');

/** Keys typed one after the other are one undo step. */
export const historyMode = (typing: boolean): StepMode => (typing ? 'coalesce' : 'push');
