import { z } from 'zod';
import { modelTexts } from 'oak-format/engine/i18n/model.js';
import { parseIconName } from 'oak-format/engine/model/icons/names.js';
import { ownIconKey } from 'oak-format/engine/model/icons/own.js';
import type { IconCatalog } from 'oak-format/engine/model/icons/types.js';
import {
  ARCH_KINDS,
  ARCH_VARIANTS,
  CLASS_KINDS,
  CLASS_RELATION_KINDS,
  COLUMN_KEYS,
  DIRECTIONS,
  EDGE_KINDS,
  ER_CARDINALITIES,
  FLOW_KINDS,
  LIST_STYLES,
  SPEC_ZONE_KINDS,
  STATE_KINDS,
  DRAW_LANGS,
} from 'oak-format/engine/model/kinds.js';
import { LOCAL_ICONS } from 'oak-format/engine/local-icons.js';
import { isTech } from 'oak-format/engine/tech.js';
import type { ShapeKind, VisualKind } from 'oak-format/engine/model/model.js';
import { freeShapeFields } from 'oak-format/engine/model/shapes.js';

export type FieldSet =
  | 'archNode'
  | 'flowNode'
  | 'erEntity'
  | 'classItem'
  | 'stateNode'
  | 'zone'
  | 'namespace'
  | 'lane'
  | 'edge'
  | 'erRelation'
  | 'classRelation'
  | 'transition'
  | 'root';

export type FieldRole = FieldSet | 'shape';

export type FieldTarget = 'root' | 'node' | 'zone' | 'lane' | 'edge';

export { ARCH_VARIANTS };
export const DIAGRAM_DIRECTIONS = DIRECTIONS;
export const ICON_COLORS = ['theme', 'brand'] as const;

export const NODE_FIELDS: Record<VisualKind, FieldSet> = { architecture: 'archNode', flow: 'flowNode', er: 'erEntity', class: 'classItem', state: 'stateNode' };
export const EDGE_FIELDS: Record<VisualKind, FieldSet> = { architecture: 'edge', flow: 'edge', er: 'erRelation', class: 'classRelation', state: 'transition' };
export const ZONE_FIELDS: Record<VisualKind, FieldSet> = { architecture: 'zone', flow: 'zone', er: 'zone', class: 'namespace', state: 'stateNode' };

export function fieldSetFor(kind: VisualKind, target: FieldTarget): FieldSet {
  switch (target) {
    case 'node':
      return NODE_FIELDS[kind];
    case 'edge':
      return EDGE_FIELDS[kind];
    case 'zone':
      return ZONE_FIELDS[kind];
    default:
      return target;
  }
}

export const STYLE_FIELD_KEYS: readonly string[] = [
  'fill', 'stroke', 'z', 'color', 'route', 'line', 'weight', 'radius', 'start', 'end', 'status',
  'textColor', 'font', 'fontSize', 'align', 'valign', 'preset', 'relation', 'direction', 'fixed',
  'shadow', 'motion', 'speed', 'travel', 'opacity', 'class',
  'shadowColor', 'shadowX', 'shadowY', 'shadowBlur', 'shadowOpacity', 'dash', 'fillTo', 'fillAngle', 'headSize', 'carry', 'every',
  'figure', 'subColor', 'iconColor', 'iconFill', 'titleFill', 'titleCase', 'titlePlace', 'glow', 'glowColor', 'rotate', 'scale', 'shiftX', 'shiftY',
  'corner', 'labelFill', 'labelStroke', 'labelColor', 'labelFont', 'labelSize', 'labelAt',
];

export const isStyleField = (key: string): boolean => STYLE_FIELD_KEYS.includes(key);

type FieldTexts = ReturnType<typeof modelTexts>['fields'];

const says = (pick: (t: FieldTexts) => string): { error: () => string } => ({ error: () => pick(modelTexts().fields) });

const TEXT = z.string(says((t) => t.text));
const TEXT_LIST = z.array(TEXT, says((t) => t.textList));
const BOOLEAN = z.boolean(says((t) => t.boolean));
const POSITIVE = z.number(says((t) => t.number)).positive(says((t) => t.positive));

const oneOf = <const T extends readonly [string, ...string[]]>(values: T, what: keyof FieldTexts['of']) =>
  z.enum(values, says((t) => t.invalid(t.of[what], values.join(', '))));

const tech = z.string(says((t) => t.text)).refine(isTech, says((t) => t.tech));

const COLUMN = z.object(
  {
    name: z.string(says((t) => t.columnName)).min(1, says((t) => t.columnNameRequired)),
    type: TEXT.optional(),
    key: z.enum(COLUMN_KEYS, says((t) => t.columnKey)).optional(),
    nullable: BOOLEAN.optional(),
    note: TEXT.optional(),
  },
  says((t) => t.column),
);

const ROWS = z
  .array(z.array(TEXT, says((t) => t.row)).max(50, says((t) => t.rowCells)), says((t) => t.rows))
  .max(500, says((t) => t.maxRows));

const ICON = TEXT.min(1, says((t) => t.empty));

const SHAPE_CONTENT_SCHEMAS: Readonly<Record<string, z.ZodType>> = {
  icon: ICON,
  rows: ROWS,
  header: BOOLEAN,
  listStyle: oneOf(LIST_STYLES, 'listStyle'),
};

const ROLE_SCHEMAS: Record<FieldSet, Readonly<Record<string, z.ZodType>>> = {
  archNode: {
    kind: oneOf(ARCH_KINDS, 'archKind'),
    tech,
    stereotype: TEXT,
    lines: TEXT_LIST,
    icon: ICON,
    width: POSITIVE,
    variant: oneOf(ARCH_VARIANTS, 'archVariant'),
    box3d: BOOLEAN,
  },
  flowNode: {
    sub: TEXT,
    kind: oneOf(FLOW_KINDS, 'flowKind'),
    tech,
    icon: ICON,
  },
  erEntity: {
    columns: z.array(COLUMN, says((t) => t.columns)),
  },
  classItem: {
    kind: oneOf(CLASS_KINDS, 'classKind'),
    stereotype: TEXT,
    attributes: TEXT_LIST,
    methods: TEXT_LIST,
  },
  stateNode: {
    kind: oneOf(STATE_KINDS, 'stateKind'),
    entry: TEXT,
    do: TEXT,
    exit: TEXT,
    note: TEXT,
  },
  zone: {
    kind: oneOf(SPEC_ZONE_KINDS, 'zoneKind'),
    note: TEXT,
  },
  namespace: {},
  lane: {},
  edge: {
    kind: oneOf(EDGE_KINDS, 'edgeKind'),
    fromCard: TEXT,
    toCard: TEXT,
    fromRole: TEXT,
    toRole: TEXT,
  },
  erRelation: {
    fromCard: oneOf(ER_CARDINALITIES, 'cardinality'),
    toCard: oneOf(ER_CARDINALITIES, 'cardinality'),
    identifying: BOOLEAN,
  },
  classRelation: {
    kind: oneOf(CLASS_RELATION_KINDS, 'classRelation'),
    fromCard: TEXT,
    toCard: TEXT,
    fromRole: TEXT,
    toRole: TEXT,
  },
  transition: {
    kind: oneOf(EDGE_KINDS, 'transitionKind'),
    fromCard: TEXT,
    toCard: TEXT,
    fromRole: TEXT,
    toRole: TEXT,
  },
  root: {
    kicker: TEXT,
    lead: TEXT,
    direction: oneOf(DIRECTIONS, 'direction'),
    iconColor: oneOf(ICON_COLORS, 'iconColor'),
    lang: oneOf(DRAW_LANGS, 'lang'),
    legend: BOOLEAN,
  },
};

const keysOf = (role: FieldSet): readonly string[] => Object.keys(ROLE_SCHEMAS[role]);

export const FIELD_KEYS: Record<FieldSet, readonly string[]> = {
  archNode: keysOf('archNode'),
  flowNode: keysOf('flowNode'),
  erEntity: keysOf('erEntity'),
  classItem: keysOf('classItem'),
  stateNode: keysOf('stateNode'),
  zone: keysOf('zone'),
  namespace: keysOf('namespace'),
  lane: keysOf('lane'),
  edge: keysOf('edge'),
  erRelation: keysOf('erRelation'),
  classRelation: keysOf('classRelation'),
  transition: keysOf('transition'),
  root: keysOf('root'),
};

export function acceptedFieldKeys(role: FieldRole, kind: ShapeKind = 'rect'): readonly string[] {
  if (role === 'shape') return freeShapeFields(kind).filter((key) => key in SHAPE_CONTENT_SCHEMAS);
  return FIELD_KEYS[role];
}

export function isContentField(role: FieldRole, key: string, kind: ShapeKind = 'rect'): boolean {
  return acceptedFieldKeys(role, kind).includes(key);
}

export function fieldSchema(role: FieldSet, key: string): z.ZodType | undefined {
  return ROLE_SCHEMAS[role][key];
}

export function shapeFieldSchema(key: string): z.ZodType | undefined {
  return SHAPE_CONTENT_SCHEMAS[key];
}

const ICON_TAIL = /^[a-z0-9][a-z0-9-]*$/;

/** Checks an icon name the way `add_node` does. */
export function iconProblem(name: string, icons?: IconCatalog): string | undefined {
  const t = modelTexts().fields;
  if (name === '') return t.emptyIcon;
  if (ownIconKey(name) !== undefined) return undefined;
  const ref = parseIconName(name);
  const libSyntax = name.includes(':') && !name.startsWith('si:') && !name.startsWith('cloud:');
  if ((libSyntax && !ref) || (ref !== undefined && icons !== undefined && !icons.has(name))) {
    return t.unknownIcon(name);
  }
  if (name.startsWith('si:') || name.startsWith('cloud:')) {
    const key = name.slice(name.indexOf(':') + 1);
    return ICON_TAIL.test(key) ? undefined : t.unknownIcon(name);
  }
  if (ref !== undefined) return undefined;
  return LOCAL_ICONS.some((icon) => icon === name) ? undefined : t.unknownIcon(name);
}
