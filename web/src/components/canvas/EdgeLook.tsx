import type { JsonObject, VisualKind } from 'oak-format/engine/model/model.js';
import { edgeRole } from 'oak-format/engine/model/look/table.js';
import { edgeAt } from 'oak-format/engine/model/ops.js';
import { fieldSetFor } from '../../../../src/model/fields.ts';
import { edgeRef } from '../../commands/run';
import { FIELDS, type FieldDef } from '../inspector/fields';
import { setterFor } from '../inspector/look-target';
import { StylePreview } from '../inspector/StylePreview';
import { useInherited } from '../styles/look';
import { Segmented } from '../ui/Segmented';

/** Connections as the commands name them, and what the diagram says of each. */
export interface EdgeTargets {
  kind: VisualKind;
  refs: readonly string[];
  objs: readonly JsonObject[];
}

export function edgeTargets(doc: JsonObject, kind: VisualKind, edges: readonly number[]): EdgeTargets {
  const found = edges.flatMap((index) => {
    const obj = edgeAt(doc, index);
    return obj ? [{ ref: edgeRef(index), obj }] : [];
  });
  return { kind, refs: found.map(({ ref }) => ref), objs: found.map(({ obj }) => obj) };
}

const isLine = (def: FieldDef): def is Extract<FieldDef, { t: 'segmented' }> => def.t === 'segmented' && def.k === 'line';

/** Solid, dashed or dotted, for all of them at once; nothing where the line is part of what the connection means. */
export function LineStyle({ kind, refs, objs, id }: EdgeTargets & { id?: string }) {
  const inherited = useInherited(objs[0], edgeRole(kind));
  const def = FIELDS[fieldSetFor(kind, 'edge')].find(isLine);
  if (!def) return null;
  const usualOf = (obj: JsonObject): string => (typeof def.implied === 'function' ? def.implied(obj) : def.implied);
  const isStyled = inherited.line !== undefined || inherited.dash !== undefined || objs.some((obj) => obj.class !== undefined);
  const lineOf = (obj: JsonObject): string => {
    if (obj.dash !== undefined || (obj.line === undefined && inherited.dash !== undefined)) return '';
    const line = obj.line ?? inherited.line?.value;
    return typeof line === 'string' ? line : usualOf(obj);
  };
  const [line = '', ...others] = new Set(objs.map(lineOf));
  const pick = (value: string): void => {
    const isUsual = !isStyled && objs.every((obj) => usualOf(obj) === value);
    setterFor(refs)({ line: isUsual ? null : value, ...(objs.some((obj) => obj.dash !== undefined) ? { dash: null } : {}) });
  };
  return (
    <Segmented
      id={id}
      label={def.label}
      value={others.length > 0 ? '' : line}
      implied={objs.every((obj) => obj.line === undefined)}
      options={Object.entries(def.options).map(([value, label]) => ({ value, label, icon: <StylePreview kind={def.preview} value={value} /> }))}
      onChange={pick}
    />
  );
}
