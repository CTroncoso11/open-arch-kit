import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { runUi } from '../../commands/run';
import type { HistoryMode } from '../../store/doc';
import type { Inherited } from '../styles/look';
import type { SetValue } from './FieldControl';

export type SetLook = (fields: Readonly<Record<string, Json>>, mode?: HistoryMode) => boolean;

/** Whose look a section of the inspector changes: that of some elements, or that of a style, which brings its own `set`. */
export interface LookTarget {
  ids?: readonly string[];
  /** The same elements; the first one shows its values. Empty hides the section. */
  objs: readonly JsonObject[];
  /** What the styles give to the first one. */
  inherited?: Inherited;
  set?: SetLook;
  /** What they can name, where it is not what the diagram on the canvas sees. */
  definitions?: Definitions;
}

export const setterFor = (ids: readonly string[] = []): SetLook => (fields, mode = 'push') => runUi('style', { ids: [...ids], ...fields }, { mode, keepSelection: true }).changed;

/** The same for the controls of one property. */
export const fieldSetter = (set: SetLook): SetValue => (key, value, typing) => void set({ [key]: value ?? null }, typing ? 'coalesce' : 'push');
