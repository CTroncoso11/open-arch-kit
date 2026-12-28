import { convertTexts } from '../i18n/convert.js';
import type { ErSpec } from 'oak-format/engine/types.js';

/** The tables of an ER diagram, for formats that would turn a view or a routine into one more table. */
export function tablesOnly(spec: ErSpec, losses: { add(message: string): void }): ErSpec {
  const objects = spec.entities.filter((entity) => entity.kind === 'view' || entity.kind === 'routine');
  if (objects.length === 0) return spec;
  losses.add(convertTexts().common.erObjects(objects.map((entity) => entity.label ?? entity.id).join(', ')));
  const left = new Set(objects.map((entity) => entity.id));
  return {
    ...spec,
    entities: spec.entities.filter((entity) => !left.has(entity.id)),
    relations: spec.relations.filter((relation) => !left.has(relation.from) && !left.has(relation.to)),
  };
}
