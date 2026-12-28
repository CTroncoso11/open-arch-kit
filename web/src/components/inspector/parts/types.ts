import type { ComponentType } from 'react';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import type { FieldDef } from '../fields';

export interface PartExtraProps {
  doc: JsonObject;
  path: string;
}

/** How the inspector shows one role of a part drawing (see PartDescriptor.role). */
export interface PartView {
  tag: string;
  fields: readonly FieldDef[];
  /** Extra editor under the fields (chart data table, …). */
  extra?: ComponentType<PartExtraProps>;
  /** Short help shown at the end (gestures and keys of this type). */
  hint?: string;
  /** False hides Duplicar (elements that cannot be copied). */
  duplicable?: boolean;
}

export type PartViews = Readonly<Record<string, PartView>>;
