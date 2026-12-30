import { describe, expect, it } from 'vitest';
import { ARCH_KIND_LABEL, CLASS_KIND_LABEL, EDGE_MARKER_LABEL, FLOW_KIND_LABEL, ZONE_KIND_LABEL } from 'oak-format/engine/model/catalog.js';
import { acceptedFieldKeys, ARCH_VARIANTS, DIAGRAM_DIRECTIONS, ICON_COLORS, STYLE_FIELD_KEYS } from '../../../../src/model/fields.ts';
import { FRAME_KEYS, frameProblem, isFrameKey, setKeys, setProblem } from 'oak-format/engine/model/look/animated.js';
import { isLookKey, lookKeys, valueProblem } from 'oak-format/engine/model/look/table.js';
import { CHANGING_FIELDS, FIELDS, FORM_FIELDS, LABELS, LABEL_FIELDS, PAGE_FIELDS, type FieldDef, type FieldSet } from './fields';
import { PART_VIEWS } from './parts';

/** Every option label a select or choice shows, blank included, in order. */
function shownLabels(def: FieldDef): string[] {
  if (def.t === 'select') return [...(def.blank === undefined ? [] : [def.blank]), ...Object.values(LABELS[def.opts])];
  if (def.t === 'choice') return [...(def.blank === undefined ? [] : [def.blank]), ...Object.values(def.options)];
  return [];
}

const sets: [string, readonly FieldDef[]][] = [
  ...Object.entries(FIELDS),
  ...Object.entries(PART_VIEWS)
    .flatMap(([kind, views]) => Object.entries(views).map(([role, view]): [string, readonly FieldDef[]] => [`${kind}.${role}`, view.fields])),
];

describe('field definitions', () => {
  it.each(sets)('%s: no picker shows the same option twice', (_name, defs) => {
    for (const def of defs) {
      const labels = shownLabels(def);
      const repeated = labels.filter((label, i) => labels.indexOf(label) !== i);
      for (const label of repeated) {
        if (def.t === 'select' && def.opts === 'kind' && label === 'Almacén de datos') continue;
        expect.fail(`${def.k}: ${labels.join(' | ')}`);
      }
    }
  });

  it.each(sets)('%s: an implied value is one of the options', (_name, defs) => {
    for (const def of defs) {
      if (def.t === 'select' && def.implied !== undefined) expect(Object.keys(LABELS[def.opts])).toContain(def.implied);
      if ((def.t === 'choice' || def.t === 'segmented') && typeof def.implied === 'string') expect(Object.keys(def.options)).toContain(def.implied);
    }
  });

  it('usa las etiquetas de tipo del catálogo compartido', () => {
    expect(LABELS.kind).toEqual(FLOW_KIND_LABEL);
    expect(LABELS.zoneKind).toEqual(ZONE_KIND_LABEL);
    expect(LABELS.classKind).toEqual(CLASS_KIND_LABEL);
    expect(LABELS.archKind).toEqual(ARCH_KIND_LABEL);
    expect(LABELS.zoneKind.boundary).toBe('Límite');
  });

  it('agrega el selector Tipo a clases y arquitectura', () => {
    const kindOf = (set: readonly FieldDef[]): FieldDef | undefined => set.find((def) => def.k === 'kind');
    expect(kindOf(FIELDS.classItem)).toMatchObject({ t: 'select', opts: 'classKind', implied: 'class' });
    expect(kindOf(FIELDS.archNode)).toMatchObject({ t: 'select', opts: 'archKind', implied: 'box' });
    expect(kindOf(FIELDS.flowNode)).toMatchObject({ t: 'select', opts: 'kind', implied: 'action' });
    expect(kindOf(FIELDS.zone)).toMatchObject({ t: 'select', opts: 'zoneKind', implied: 'plain' });
  });

  it('usa las etiquetas de marcadores del núcleo, incluidas las de ER crow’s-foot', () => {
    expect(LABELS.edgeMarker).toBe(EDGE_MARKER_LABEL);
    expect(LABELS.edgeMarker['cf-one']).toBe('Uno (‖)');
    expect(LABELS.edgeMarker['cf-zero-one']).toBe('Cero o uno (o|)');
    expect(LABELS.edgeMarker['cf-many']).toBe('Uno o muchos (|<)');
    expect(LABELS.edgeMarker['cf-zero-many']).toBe('Cero o muchos (o<)');
  });

  it('cada campo del inspector existe en la tabla del núcleo o redirige a otro comando', () => {
    const redirect = new Set(['id', 'label', 'title', 'text', 'from', 'to', 'fromCard', 'toCard', 'fromRole', 'toRole', 'key', ...STYLE_FIELD_KEYS]);
    for (const role of Object.keys(FIELDS) as FieldSet[]) {
      const allowed = acceptedFieldKeys(role);
      for (const def of FIELDS[role]) {
        const ok = allowed.includes(def.k) || redirect.has(def.k);
        expect(ok, `${role}.${def.k}`).toBe(true);
      }
    }
  });

  it('has a control for every property that an animation or a `set` changes, whose ends are those of the format', () => {
    const changing = [...new Set([...FRAME_KEYS, ...setKeys('node'), ...setKeys('shape')])];
    for (const key of changing) {
      const def = CHANGING_FIELDS.get(key);
      if (!def) expect.fail(key);
      if (def.t !== 'slider' && def.t !== 'angle') continue;
      const problem = isFrameKey(key) ? frameProblem : setProblem;
      expect([problem(key, def.min ?? 0), problem(key, def.max ?? 360)], key).toEqual([undefined, undefined]);
      expect(problem(key, (def.max ?? 360) + 1), key).toBeDefined();
    }
  });

  it('the ends of every other slider are also those of the format', () => {
    for (const defs of [FIELDS.archNode, FIELDS.edge, FIELDS.erRelation]) {
      for (const def of defs) {
        if (def.t !== 'slider') continue;
        expect([valueProblem(def.k, def.min), valueProblem(def.k, def.max)], def.k).toEqual([undefined, undefined]);
      }
    }
  });

  it('the page has a control for every property it takes, with the ends of the format', () => {
    expect(PAGE_FIELDS.map((def) => def.k).sort()).toEqual([...lookKeys('page')].sort());
    for (const def of [...PAGE_FIELDS, ...FORM_FIELDS, ...LABEL_FIELDS]) if (def.t === 'slider') expect([valueProblem(def.k, def.min), valueProblem(def.k, def.max)], def.k).toEqual([undefined, undefined]);
  });

  it('each piece has all the look it takes and nothing that it does not', () => {
    const text = ['textColor', 'font', 'fontSize', 'align', 'valign'];
    const sections = [...text, 'shadow', 'shadowColor', 'shadowX', 'shadowY', 'shadowBlur', 'shadowOpacity', 'motion', 'speed', 'travel', 'carry', 'every', 'rotate', ...[...FORM_FIELDS, ...LABEL_FIELDS].map((def) => def.k)];
    const roles = { archNode: 'node', flowNode: 'node', erEntity: 'node', classItem: 'node', stateNode: 'node', edge: 'edge', transition: 'edge', erRelation: 'relation', classRelation: 'relation' } as const;
    for (const [set, role] of Object.entries(roles) as [keyof typeof roles, (typeof roles)[keyof typeof roles]][]) {
      const fields = FIELDS[set].map((def) => def.k);
      for (const key of lookKeys(role)) if (!sections.includes(key)) expect(fields, set).toContain(key);
      for (const key of ['dash', 'radius', 'fillTo', 'fillAngle', 'headSize']) if (!lookKeys(role).includes(key)) expect(fields, set).not.toContain(key);
    }
  });

  it('los valores de variante, dirección y color de íconos vienen del núcleo', () => {
    expect(Object.keys(LABELS.variant)).toEqual([...ARCH_VARIANTS]);
    expect(Object.keys(LABELS.direction)).toEqual([...DIAGRAM_DIRECTIONS]);
    expect(Object.keys(LABELS.iconColor)).toEqual([...ICON_COLORS]);
  });

  it('muestra el nombre de tabla antes del nombre visible en una entidad ER', () => {
    expect(FIELDS.erEntity.map((def) => def.k)).toEqual(['id', 'label', 'columns', 'status', 'fill', 'fillTo', 'fillAngle', 'stroke', 'line', 'dash', 'weight', 'radius', 'opacity']);
    expect(FIELDS.erEntity.slice(0, 2)).toEqual([
      { k: 'id', label: 'Nombre de tabla', t: 'id' },
      { k: 'label', label: 'Nombre visible (opcional)', t: 'text' },
    ]);
  });

  it('pone la clave foránea justo después de las cardinalidades de una relación ER', () => {
    const keys = FIELDS.erRelation.map((def) => def.k);
    expect(keys.indexOf('key')).toBe(keys.indexOf('toCard') + 1);
    expect(FIELDS.erRelation[keys.indexOf('key')]).toEqual({ k: 'key', label: 'Clave foránea', t: 'erKey' });
  });
});

describe('the look of an element', () => {
  it.each(Object.entries(FIELDS))('%s has its look fields together, so that they are one section', (_, fields) => {
    const places = fields.flatMap(({ k }, i) => (isLookKey(k) ? [i] : []));
    expect(places).toEqual(places.map((_, i) => (places[0] ?? 0) + i));
  });
});
