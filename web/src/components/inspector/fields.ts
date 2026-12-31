import {
  ARCH_KIND_LABEL,
  CLASS_KIND_LABEL,
  CLASS_RELATION_LOOK,
  EDGE_MARKER_LABEL,
  FLOW_KIND_LABEL,
  STATE_KIND_LABEL,
  ZONE_KIND_LABEL,
} from 'oak-format/engine/model/catalog.js';
import { ARCH_VARIANTS, DIAGRAM_DIRECTIONS, ICON_COLORS, type FieldSet } from '../../../../src/model/fields.ts';
import { CARRY_EVERY_MAX_MS, CARRY_EVERY_MIN_MS, CARRY_EVERY_MS, CORNER_MAX, GRADIENT_ANGLE, PAGE_PAD_MAX, PATTERN_SIZE, PATTERN_SIZE_MAX, PATTERN_SIZE_MIN, PIECE_GLOW_MAX, PIECE_SCALE_MAX, PIECE_SCALE_MIN, PIECE_SHIFT_MAX, PIECE_TURN_MAX, SERIES_COLORS_MAX, HEAD_SIZE_MAX, HEAD_SIZE_MIN, RADIUS_MAX, SCALE_MAX, SHADOW_BLUR_MAX, SHADOW_SHIFT_MAX, SHIFT_MAX, TURN_MAX } from 'oak-format/engine/model/limits.js';
import { FONT_SIZE_MAX, FONT_SIZE_MIN } from 'oak-format/engine/specs/font-size.js';
import type { JsonObject, ShapeColor } from 'oak-format/engine/model/model.js';
import type { AngleDialProps } from '../ui/AngleDial';
import type { NumberSliderProps } from '../ui/NumberSlider';
import type { SwatchSet } from '../ui/palette';
import type { PreviewKind } from './StylePreview';

export type { FieldSet };
export {
  acceptedFieldKeys,
  EDGE_FIELDS,
  FIELD_KEYS,
  fieldSetFor,
  isContentField,
  isStyleField,
  NODE_FIELDS,
  STYLE_FIELD_KEYS,
  ZONE_FIELDS,
  type FieldRole,
} from '../../../../src/model/fields.ts';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { motionPanelTexts } from '../../../../src/i18n/motion-panel.ts';
import { fourPanelTexts } from '../../../../src/i18n/four-panel.ts';
import { BLUR_MAX, GLOW_MAX } from 'oak-format/engine/model/four/limits.js';

const texts = inspectorTexts();

type EnumKey =
  | 'status'
  | 'edgeKind'
  | 'edgeMarker'
  | 'zoneKind'
  | 'kind'
  | 'classKind'
  | 'archKind'
  | 'variant'
  | 'direction'
  | 'iconColor'
  | 'lang'
  | 'stateKind'
  | 'cardinality'
  | 'classRelKind';

const VARIANT_LABELS: Record<(typeof ARCH_VARIANTS)[number], string> = texts.variant;
const DIRECTION_LABELS: Record<(typeof DIAGRAM_DIRECTIONS)[number], string> = texts.direction;
const ICON_COLOR_LABELS: Record<(typeof ICON_COLORS)[number], string> = texts.iconColor;

export const LABELS: Record<EnumKey, Record<string, string>> = {
  status: texts.status,
  edgeKind: texts.edgeKind,
  edgeMarker: EDGE_MARKER_LABEL,
  zoneKind: ZONE_KIND_LABEL,
  kind: FLOW_KIND_LABEL,
  classKind: CLASS_KIND_LABEL,
  archKind: ARCH_KIND_LABEL,
  variant: Object.fromEntries(ARCH_VARIANTS.map((v) => [v, VARIANT_LABELS[v]])),
  direction: Object.fromEntries(DIAGRAM_DIRECTIONS.map((v) => [v, DIRECTION_LABELS[v]])),
  iconColor: Object.fromEntries(ICON_COLORS.map((v) => [v, ICON_COLOR_LABELS[v]])),
  lang: texts.lang,
  stateKind: STATE_KIND_LABEL,
  cardinality: texts.cardinality,
  classRelKind: Object.fromEntries(Object.entries(CLASS_RELATION_LOOK).map(([kind, look]) => [kind, look.label])),
};

interface Base {
  k: string;
  label: string;
  half?: boolean;
  /** The field does nothing while this other key is missing, so it is not shown. */
  needs?: string;
}

/** Value the renderer uses when the key is missing: shown as picked, and picking it removes the key. */
export type Implied = string | ((obj: JsonObject) => string);

export type FieldDef =
  | (Base & { t: 'text' | 'textarea' | 'lines' | 'columns' | 'id' | 'ref' | 'number' | 'tech' | 'icon' | 'check' | 'check-on' | 'date' | 'size' | 'rows' })
  /**
   * Enum from the vocabulary. `implied` names the option that stands for "missing" (a schema default); `blank` adds an
   * empty option for keys with no default (Estado: Ninguno). Never both for the same meaning, or the option shows twice.
   */
  | (Base & { t: 'select'; opts: EnumKey; blank?: string; implied?: string })
  /** Enum with its own labels (value → Spanish label); `blank` and `implied` as in `select`. */
  | (Base & { t: 'choice'; options: Readonly<Record<string, string>>; blank?: string; implied?: string })
  /** The width of a line: a name, or a number of pixels. */
  | (Base & { t: 'weight' })
  /** A number of a range; the options are those of `NumberSlider`. */
  | (Base & { t: 'slider' } & Pick<NumberSliderProps, 'min' | 'max' | 'step' | 'usual' | 'unit' | 'slideMin' | 'slideMax' | 'percent'>)
  | (Base & { t: 'angle' } & Pick<AngleDialProps, 'min' | 'max' | 'usual' | 'zero'>)
  /** Lengths of the lines and the gaps of a stroke. */
  | (Base & { t: 'dash' })
  /** A few options as side-by-side buttons with a small preview (connector route, line). `under`: a key that wins over this one, and that a pick here takes out. */
  | (Base & { t: 'segmented'; preview: PreviewKind; options: Readonly<Record<string, string>>; implied: Implied; under?: string })
  /** Palette quick picks plus a free `#rrggbb`; `none` adds a swatch that removes the key. */
  | (Base & { t: 'paint'; swatches: SwatchSet; none?: string })
  | (Base & { t: 'num'; min?: number; max?: number; step?: number; placeholder?: string })
  /** Several references (toggle chips); `scalar` stores a single pick as a plain string, `min`/`max` bound the picks. */
  | (Base & { t: 'refs'; scalar?: boolean; min?: number; max?: number })
  /** Colour swatches; `fallback` is drawn when the key is missing, `none` adds a swatch that removes the key. */
  | (Base & { t: 'color'; fallback?: ShapeColor; none?: string })
  /** A short list of colours, each one with its place. */
  | (Base & { t: 'colors'; max: number })
  /** ER relation foreign-key columns, picked by the relation's roles. */
  | (Base & { t: 'erKey' });

export const ID: FieldDef = { k: 'id', label: texts.field.id, t: 'id' };
export const STATUS: FieldDef = { k: 'status', label: texts.field.status, t: 'select', opts: 'status', half: true, blank: texts.field.none };
export const LABEL: FieldDef = { k: 'label', label: texts.field.label, t: 'text' };
const TITLED: readonly FieldDef[] = [{ k: 'title', label: texts.field.title, t: 'text' }, ID];
const ENDS: readonly FieldDef[] = [
  { k: 'from', label: texts.field.from, t: 'ref', half: true },
  { k: 'to', label: texts.field.to, t: 'ref', half: true },
];

const dashedKind = (o: JsonObject): boolean => o.kind === 'ret' || o.kind === 'prop';

/** Route picker shared by connections, class/ER relations and free arrows. */
export const ROUTE_FIELD: FieldDef = { k: 'route', label: texts.field.route, t: 'segmented', preview: 'route', options: texts.route, implied: 'ortho' };

export const LINE_FIELD: Extract<FieldDef, { t: 'segmented' }> = { k: 'line', label: texts.field.line, t: 'segmented', preview: 'line', options: texts.line, implied: 'solid', under: 'dash' };
export const DASH_FIELD: FieldDef = { k: 'dash', label: texts.field.dash, t: 'dash' };
export const WEIGHT_FIELD: FieldDef = { k: 'weight', label: texts.field.weight, t: 'weight' };
export const OPACITY_FIELD: FieldDef = { k: 'opacity', label: texts.field.opacity, t: 'slider', percent: true, min: 0, max: 1, step: 0.05, usual: 1 };
export const RADIUS_FIELD: Extract<FieldDef, { t: 'slider' }> = { k: 'radius', label: texts.field.radius, t: 'slider', min: 0, max: RADIUS_MAX, unit: 'px' };
export const HEAD_SIZE_FIELD: FieldDef = { k: 'headSize', label: texts.field.headSize, t: 'slider', min: HEAD_SIZE_MIN, max: HEAD_SIZE_MAX, step: 0.1, usual: 1, unit: '×' };
export const LINE_FIELDS: readonly FieldDef[] = [LINE_FIELD, DASH_FIELD, WEIGHT_FIELD, OPACITY_FIELD];
/** The same on the border of a box, and its corners. */
export const BORDER_FIELDS: readonly FieldDef[] = [
  { ...LINE_FIELD, label: texts.field.borderLine },
  { ...DASH_FIELD, label: texts.field.borderDash },
  { ...WEIGHT_FIELD, label: texts.field.borderWeight },
  RADIUS_FIELD,
  OPACITY_FIELD,
];
export const LINE_COLOR: FieldDef = { k: 'color', label: texts.common.color, t: 'paint', swatches: 'named', none: texts.field.typeColor };

/** Connector look: the kind gives the defaults, each field overrides one of them. */
const EDGE_STYLE: readonly FieldDef[] = [
  ROUTE_FIELD,
  { ...LINE_FIELD, implied: (o) => (dashedKind(o) ? 'dashed' : 'solid') },
  DASH_FIELD,
  WEIGHT_FIELD,
  LINE_COLOR,
  OPACITY_FIELD,
];

/** A relation of er and class keeps its line and its ends, which are part of what it means. */
const RELATION_STYLE: readonly FieldDef[] = [WEIGHT_FIELD, LINE_COLOR, HEAD_SIZE_FIELD, OPACITY_FIELD];

/** Free colours of a node body, over its kind, variant and status. */
export const NODE_PAINT: readonly FieldDef[] = [
  { k: 'fill', label: texts.field.fill, t: 'paint', swatches: 'fill', none: texts.field.typeFill },
  { k: 'fillTo', label: texts.field.fillTo, t: 'paint', swatches: 'fill', none: texts.field.noGradient },
  { k: 'fillAngle', label: texts.field.fillAngle, t: 'angle', usual: GRADIENT_ANGLE, needs: 'fillTo' },
  { k: 'stroke', label: texts.field.stroke, t: 'paint', swatches: 'stroke', none: texts.field.typeStroke },
];

/** Look of a node body, over its kind, variant and status. */
export const NODE_LOOK: readonly FieldDef[] = [...NODE_PAINT, ...BORDER_FIELDS];

export const EDGE_MARKERS: readonly FieldDef[] = [
  { k: 'start', label: texts.field.startEnd, t: 'select', opts: 'edgeMarker', half: true, blank: texts.field.byType },
  { k: 'end', label: texts.field.finalEnd, t: 'select', opts: 'edgeMarker', half: true, blank: texts.field.byType },
  HEAD_SIZE_FIELD,
];

/** The numbers that a shadow has when nothing else says them. */
type ShadowUsual = Readonly<Partial<Record<'shadowX' | 'shadowY' | 'shadowBlur' | 'shadowOpacity', number>>>;

/** What changes the shadow of a box, over the one it has by name. */
export const shadowFields = (usual: ShadowUsual = {}): readonly FieldDef[] => [
  { k: 'shadowColor', label: texts.effects.color, t: 'paint', swatches: 'stroke', none: texts.effects.usualColor },
  { k: 'shadowX', label: texts.effects.x, t: 'slider', min: -SHADOW_SHIFT_MAX, max: SHADOW_SHIFT_MAX, usual: usual.shadowX, unit: 'px' },
  { k: 'shadowY', label: texts.effects.y, t: 'slider', min: -SHADOW_SHIFT_MAX, max: SHADOW_SHIFT_MAX, usual: usual.shadowY, unit: 'px' },
  { k: 'shadowBlur', label: texts.effects.blur, t: 'slider', min: 0, max: SHADOW_BLUR_MAX, usual: usual.shadowBlur, unit: 'px' },
  { k: 'shadowOpacity', label: texts.effects.opacity, t: 'slider', percent: true, min: 0, max: 1, step: 0.05, usual: usual.shadowOpacity },
];

const { dress } = texts;
const SLIDE_PIECE_SHIFT = 100;
const usually = (k: string, label: string, swatches: SwatchSet): FieldDef => ({ k, label, t: 'paint', swatches, none: dress.usual });
/** The form and the light of a box, a piece or a zone. */
export const FORM_FIELDS: readonly FieldDef[] = [
  { k: 'figure', label: dress.figure, t: 'choice', options: dress.figures, blank: dress.ownFigure },
  { k: 'glow', label: dress.glow, t: 'slider', min: 0, max: PIECE_GLOW_MAX, usual: 0, unit: 'px' },
  { ...usually('glowColor', dress.glowColor, 'stroke'), needs: 'glow' },
  usually('titleFill', dress.titleFill, 'fill'),
  { k: 'titleCase', label: dress.titleCase, t: 'choice', options: dress.titleCases, blank: dress.usual, half: true },
  { k: 'titlePlace', label: dress.titlePlace, t: 'choice', options: dress.titlePlaces, implied: 'inside', half: true },
  usually('subColor', dress.subColor, 'stroke'),
  usually('iconColor', dress.iconColor, 'stroke'),
  usually('iconFill', dress.iconFill, 'fill'),
  { k: 'scale', label: dress.scale, t: 'slider', min: PIECE_SCALE_MIN, max: PIECE_SCALE_MAX, step: 0.05, usual: 1, unit: '×' },
  { k: 'shiftX', label: texts.field.moveX, t: 'slider', min: -PIECE_SHIFT_MAX, max: PIECE_SHIFT_MAX, slideMin: -SLIDE_PIECE_SHIFT, slideMax: SLIDE_PIECE_SHIFT, usual: 0, unit: 'px' },
  { k: 'shiftY', label: texts.field.moveY, t: 'slider', min: -PIECE_SHIFT_MAX, max: PIECE_SHIFT_MAX, slideMin: -SLIDE_PIECE_SHIFT, slideMax: SLIDE_PIECE_SHIFT, usual: 0, unit: 'px' },
];
/** A box of a graph turns with its own control, which also moves its connections. */
export const TURN_FIELD: FieldDef = { k: 'rotate', label: texts.field.turn, t: 'angle', min: -PIECE_TURN_MAX, max: PIECE_TURN_MAX, usual: 0, zero: 'up' };

/** What a connection has beside its line: its corners, its light and the box of its label. */
export const LABEL_FIELDS: readonly FieldDef[] = [
  { k: 'corner', label: dress.corner, t: 'slider', min: 0, max: CORNER_MAX, unit: 'px' },
  { k: 'glow', label: dress.glow, t: 'slider', min: 0, max: PIECE_GLOW_MAX, usual: 0, unit: 'px' },
  { ...usually('glowColor', dress.glowColor, 'stroke'), needs: 'glow' },
  usually('labelFill', dress.labelFill, 'fill'),
  usually('labelStroke', dress.labelStroke, 'stroke'),
  usually('labelColor', dress.labelColor, 'stroke'),
  { k: 'labelFont', label: dress.labelFont, t: 'choice', options: texts.textStyle.fonts, blank: dress.usual, half: true },
  { k: 'labelSize', label: dress.labelSize, t: 'num', min: FONT_SIZE_MIN, max: FONT_SIZE_MAX, placeholder: 'auto', half: true },
];

/** The background of the page, and what all the pieces take from it. */
export const PAGE_FIELDS: readonly FieldDef[] = [
  usually('fill', texts.field.fill, 'fill'),
  { k: 'fillTo', label: texts.field.fillTo, t: 'paint', swatches: 'fill', none: texts.field.noGradient },
  { k: 'fillAngle', label: texts.field.fillAngle, t: 'angle', usual: GRADIENT_ANGLE, needs: 'fillTo' },
  usually('aura', dress.aura, 'stroke'),
  usually('auraTo', dress.auraTo, 'stroke'),
  { k: 'pattern', label: dress.pattern, t: 'choice', options: dress.patterns, implied: 'none' },
  { ...usually('patternColor', dress.patternColor, 'stroke'), needs: 'pattern' },
  { k: 'patternSize', label: dress.patternSize, t: 'slider', min: PATTERN_SIZE_MIN, max: PATTERN_SIZE_MAX, usual: PATTERN_SIZE, unit: 'px', needs: 'pattern' },
  { k: 'patternMotion', label: dress.patternMotion, t: 'choice', options: dress.backMotions, implied: 'none', needs: 'pattern' },
  { k: 'auraMotion', label: dress.auraMotion, t: 'choice', options: dress.backMotions, implied: 'none' },
  { k: 'speed', label: texts.motion.speed, t: 'choice', options: texts.motion.speeds, implied: 'normal' },
  { k: 'pad', label: dress.pad, t: 'slider', min: 0, max: PAGE_PAD_MAX, unit: 'px' },
  usually('accent', dress.accent, 'stroke'),
  usually('surface', dress.surface, 'fill'),
  usually('stroke', dress.softLines, 'stroke'),
  usually('textColor', texts.textStyle.color, 'stroke'),
  usually('subColor', dress.subColor, 'stroke'),
  { k: 'font', label: texts.textStyle.font, t: 'choice', options: texts.textStyle.fonts, blank: dress.usual },
  { k: 'series', label: dress.series, t: 'colors', max: SERIES_COLORS_MAX },
];

const EVERY_SLIDE_MAX = 5000;
/** How often a packet leaves along a line that always carries one. */
export const EVERY_FIELD: FieldDef = {
  k: 'every',
  label: texts.motion.every,
  t: 'slider',
  min: CARRY_EVERY_MIN_MS,
  max: CARRY_EVERY_MAX_MS,
  slideMax: EVERY_SLIDE_MAX,
  step: 100,
  usual: CARRY_EVERY_MS,
  unit: 'ms',
  needs: 'carry',
};

const SLIDE_SHIFT = 200;
/** What an animation or a `set` changes, beside the look of a piece. */
const MOVE_FIELDS: readonly FieldDef[] = [
  { k: 'scale', label: texts.field.scale, t: 'slider', min: 0, max: SCALE_MAX, step: 0.05, usual: 1, unit: '×' },
  { k: 'rotate', label: texts.field.turn, t: 'angle', min: -TURN_MAX, max: TURN_MAX, usual: 0, zero: 'up' },
  { k: 'x', label: texts.field.moveX, t: 'slider', min: -SHIFT_MAX, max: SHIFT_MAX, slideMin: -SLIDE_SHIFT, slideMax: SLIDE_SHIFT, usual: 0, unit: 'px' },
  { k: 'y', label: texts.field.moveY, t: 'slider', min: -SHIFT_MAX, max: SHIFT_MAX, slideMin: -SLIDE_SHIFT, slideMax: SLIDE_SHIFT, usual: 0, unit: 'px' },
];

const CHANGING_COLORS: readonly FieldDef[] = [
  ...NODE_PAINT,
  { k: 'textColor', label: texts.textStyle.color, t: 'paint', swatches: 'stroke' },
  { ...LINE_COLOR },
];
const alone = (def: FieldDef): FieldDef => ({ ...def, needs: undefined, half: false, ...(def.t === 'paint' ? { none: undefined } : {}) });
/** The sizes of one side, which no piece has when it is still. */
const oneSide = (k: 'scaleX' | 'scaleY'): FieldDef => ({ k, label: motionPanelTexts().sides[k], t: 'slider', min: -SCALE_MAX, max: SCALE_MAX, step: 0.05, usual: 1, unit: '×' });
const { frames: frameTexts } = fourPanelTexts();
const FILTER_FIELDS: readonly FieldDef[] = [
  { k: 'blur', label: frameTexts.blur, t: 'slider', min: 0, max: BLUR_MAX, step: 0.5, usual: 0, unit: 'px' },
  { k: 'glow', label: frameTexts.glow, t: 'slider', min: 0, max: GLOW_MAX, step: 0.5, usual: 0, unit: 'px' },
];
/** The control of each property that can change with time (`setKeys`), where it stands alone. */
export const CHANGING_FIELDS: ReadonlyMap<string, FieldDef> = new Map(
  [...MOVE_FIELDS, oneSide('scaleX'), oneSide('scaleY'), ...FILTER_FIELDS, ...CHANGING_COLORS, ...LINE_FIELDS, RADIUS_FIELD, { k: 'shadow', label: texts.effects.shadow, t: 'segmented', preview: 'shadow', options: texts.effects.shadows, implied: 'none' } satisfies FieldDef, ...shadowFields()].map((def) => [def.k, alone(def)]),
);

const EDGE_ENDS: readonly FieldDef[] = [
  { k: 'fromCard', label: texts.field.fromMultiplicity, t: 'text', half: true },
  { k: 'toCard', label: texts.field.toMultiplicity, t: 'text', half: true },
  { k: 'fromRole', label: texts.field.fromRole, t: 'text', half: true },
  { k: 'toRole', label: texts.field.toRole, t: 'text', half: true },
];

const EDGE_KIND: FieldDef = { k: 'kind', label: texts.field.edgeKind, t: 'select', opts: 'edgeKind', implied: 'flow' };
/** Language of what the drawing writes by itself: legends, status tags, the gantt header. */
export const LANG: FieldDef = { k: 'lang', label: texts.field.legendLang, t: 'select', opts: 'lang', half: true, implied: 'es' };
export const ICON_COLOR: FieldDef = { k: 'iconColor', label: texts.field.iconColor, t: 'select', opts: 'iconColor', half: true, implied: 'theme' };

/** Title block shared by every diagram type. */
export const HEADING: readonly FieldDef[] = [
  { k: 'title', label: texts.field.title, t: 'text' },
  { k: 'kicker', label: texts.field.kicker, t: 'text' },
  { k: 'lead', label: texts.field.lead, t: 'textarea' },
];

export const LEGEND: FieldDef = { k: 'legend', label: texts.field.legend, t: 'check-on' };

export const FIELDS: Record<FieldSet, readonly FieldDef[]> = {
  archNode: [
    { k: 'title', label: texts.field.title, t: 'text' },
    { k: 'kind', label: texts.field.kind, t: 'select', opts: 'archKind', half: true, implied: 'box' },
    { k: 'tech', label: texts.field.tech, t: 'tech' },
    { k: 'stereotype', label: texts.field.stereotype, t: 'text' },
    { k: 'lines', label: texts.field.lines, t: 'lines' },
    { k: 'icon', label: texts.field.icon, t: 'icon' },
    { k: 'width', label: texts.field.width, t: 'number', half: true },
    { k: 'variant', label: texts.field.variant, t: 'select', opts: 'variant', half: true, implied: 'default' },
    { k: 'status', label: texts.field.status, t: 'select', opts: 'status', half: true, blank: texts.field.none },
    { k: 'box3d', label: texts.field.box3d, t: 'check', half: true },
    ...NODE_LOOK,
    { k: 'id', label: texts.field.id, t: 'id' },
  ],
  flowNode: [
    { k: 'label', label: texts.common.text, t: 'text' },
    { k: 'sub', label: texts.field.subtitle, t: 'text' },
    { k: 'kind', label: texts.field.kind, t: 'select', opts: 'kind', half: true, implied: 'action' },
    { k: 'status', label: texts.field.status, t: 'select', opts: 'status', half: true, blank: texts.field.none },
    { k: 'tech', label: texts.field.tech, t: 'tech' },
    { k: 'icon', label: texts.field.icon, t: 'icon' },
    ...NODE_LOOK,
    { k: 'id', label: texts.field.id, t: 'id' },
  ],
  erEntity: [
    { k: 'id', label: texts.field.tableName, t: 'id' },
    { k: 'label', label: texts.field.visibleNameOptional, t: 'text' },
    { k: 'columns', label: texts.field.columns, t: 'columns' },
    STATUS,
    ...NODE_LOOK,
  ],
  classItem: [
    { k: 'label', label: texts.field.visibleName, t: 'text' },
    { k: 'kind', label: texts.field.kind, t: 'select', opts: 'classKind', half: true, implied: 'class' },
    { k: 'stereotype', label: texts.field.stereotype, t: 'text' },
    { k: 'attributes', label: texts.field.attributes, t: 'lines' },
    { k: 'methods', label: texts.field.methods, t: 'lines' },
    STATUS,
    ...NODE_LOOK,
    ID,
  ],
  stateNode: [
    { k: 'label', label: texts.common.text, t: 'text' },
    { k: 'kind', label: texts.field.kind, t: 'select', opts: 'stateKind', half: true, implied: 'state' },
    { ...STATUS, label: texts.field.situation },
    { k: 'entry', label: texts.field.entry, t: 'text' },
    { k: 'do', label: texts.field.during, t: 'text' },
    { k: 'exit', label: texts.field.exit, t: 'text' },
    { k: 'note', label: texts.field.note, t: 'textarea' },
    ...NODE_LOOK,
    ID,
  ],
  zone: [
    { k: 'title', label: texts.field.title, t: 'text' },
    { k: 'kind', label: texts.field.zoneKind, t: 'select', opts: 'zoneKind', implied: 'plain' },
    { k: 'note', label: texts.field.note, t: 'text' },
    { k: 'id', label: texts.field.id, t: 'id' },
  ],
  namespace: TITLED,
  lane: TITLED,
  edge: [LABEL, EDGE_KIND, ...EDGE_STYLE, ...EDGE_MARKERS, ...EDGE_ENDS, ...ENDS],
  erRelation: [
    LABEL,
    ROUTE_FIELD,
    ...RELATION_STYLE,
    { k: 'fromCard', label: texts.field.fromCardinality, t: 'select', opts: 'cardinality', half: true, implied: 'one' },
    { k: 'toCard', label: texts.field.toCardinality, t: 'select', opts: 'cardinality', half: true, implied: 'zero-many' },
    { k: 'key', label: texts.field.foreignKey, t: 'erKey' },
    STATUS,
    { k: 'identifying', label: texts.field.identifying, t: 'check', half: true },
    ...ENDS,
  ],
  classRelation: [
    { k: 'kind', label: texts.field.relationKind, t: 'select', opts: 'classRelKind', implied: 'association' },
    LABEL,
    ROUTE_FIELD,
    ...RELATION_STYLE,
    { k: 'fromCard', label: texts.field.fromMultiplicity, t: 'text', half: true },
    { k: 'toCard', label: texts.field.toMultiplicity, t: 'text', half: true },
    { k: 'fromRole', label: texts.field.fromRole, t: 'text', half: true },
    { k: 'toRole', label: texts.field.toRole, t: 'text', half: true },
    ...ENDS,
  ],
  transition: [LABEL, { ...EDGE_KIND, label: texts.field.kind }, ...EDGE_STYLE, ...EDGE_MARKERS, ...EDGE_ENDS, ...ENDS],
  root: [
    ...HEADING,
    { k: 'direction', label: texts.field.direction, t: 'select', opts: 'direction', half: true, blank: texts.field.automatic },
    ICON_COLOR,
    LANG,
    LEGEND,
  ],
};
