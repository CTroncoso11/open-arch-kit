import { DIAGRAM_TYPES } from 'oak-format/engine/model/diagram-types.js';
import {
  ACTION_KINDS, ARCH_KINDS, ARCH_VARIANTS, CLASS_KINDS, CLASS_RELATION_KINDS, EDGE_KINDS, EDGE_LINES, EDGE_ROUTES, EDGE_WEIGHTS, ER_KINDS, FLOW_KINDS, FORMAT_2_ACTIONS, PACKET_SHAPES,
  ER_CARDINALITIES, SHADOWS, SPEC_ZONE_KINDS, STATE_KINDS, type ActionKind,
} from 'oak-format/engine/model/kinds.js';
import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import { objectAt } from 'oak-format/engine/model/path.js';
import { BODY_FORMATS, COLUMN_TYPES, COUNT_WITHS, HTTP_METHODS, METER_KINDS, PACKET_OPENS, TAP_HINTS, WRITE_WITHS, type Cell, type Column, type Dataset } from 'oak-format/engine/model/data/types.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import { NOT_PIECES, allDocIds } from 'oak-format/engine/model/shapes.js';
import { HOSTILE_TEXTS, ICON, ODD_TEXTS, PROTOTYPE_NAMES, randomFrom } from 'oak-format/engine/test-utils/hostile.js';
import { BURST_FIGURES, PACKAGE_LICENSES } from 'oak-format/engine/model/four/limits.js';
import { WIRE_CONTROLS } from 'oak-format/engine/specs/wireframe.js';

/* ---------- numbers that can be repeated ---------- */

export interface Random {
  /** A whole number from 0 to `max`, without `max`. */
  below(max: number): number;
  /** A whole number from `min` to `max`, both included. */
  between(min: number, max: number): number;
  chance(probability: number): boolean;
  pick<T>(list: readonly T[]): T;
  /** Some items of the list, in their order. */
  some<T>(list: readonly T[], probability?: number): T[];
  /** Other numbers, always the same for this seed and name: what one case takes does not move the next one. */
  fork(name: string): Random;
}

const mixed = (seed: number, name: string): number => {
  let hash = seed >>> 0;
  for (const char of `:${name}`) hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 0x01000193) >>> 0;
  return Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d) >>> 0;
};

export function randomOf(seed: number, name = ''): Random {
  const own = mixed(seed, name);
  const below = randomFrom(own);
  const chance = (probability: number): boolean => below(1_000_000) < probability * 1_000_000;
  return {
    below,
    between: (min, max) => min + below(max - min + 1),
    chance,
    pick: <T>(list: readonly T[]): T => {
      if (list.length === 0) throw new Error('There is nothing to pick from.');
      return list[below(list.length)] as T;
    },
    some: (list, probability = 0.5) => list.filter(() => chance(probability)),
    fork: (child) => randomOf(own, child),
  };
}

/* ---------- texts and names ---------- */

export type TextMaker = (random: Random) => string;

const PLAIN_TEXTS = ['Pedido', 'API de pagos', 'Línea larga que se parte en dos o en tres renglones', 'x', "it's", '100%', 'ñandú 漢字', '1042', '2026-01-02'] as const;
/** They mean something in a `.oak` file when nobody quotes them. */
const LANGUAGE_TEXTS = [
  '', ' ', '-> fin', '# nota', '[tech: x]', 'a, b', 'a: b', 'a,b', 'a#b', 'a[b]', '"""', 'x\n"""\ny', 'step', 'none', 'true', 'title', '@ 1,2', 'con "comillas"', '  con espacios  ', 'tab\taquí', '<b>&amp;</b>',
] as const;

export const plainText: TextMaker = (random) => random.pick(PLAIN_TEXTS);
export const hostileText: TextMaker = (random) => random.pick(random.pick([PLAIN_TEXTS, LANGUAGE_TEXTS, HOSTILE_TEXTS]));
/** The hostile ones, and characters that an XML file cannot hold. */
export const oddText: TextMaker = (random) => (random.chance(0.3) ? random.pick(ODD_TEXTS) : hostileText(random));

const ID_NAMES = [...PROTOTYPE_NAMES, 'title', 'positions', 'shape', 'format', 'node', 'dataset', 'body', 'on', 'heat', 'trace', 'data', 'end', 'step', 'all', 'none', 'true', '-', '1', '007', 'a.b-1', 'A'] as const;
const DEFINITION_NAMES = ['constructor', 'node', 'on', 'step', 'all', 'json', 'title', 'follow', 'a-1'] as const;
const FREE_NAMES = [...PROTOTYPE_NAMES, 'columns', 'row', 'none', 'true', '1', 'Mis datos', 'con "comillas"', 'a, b', 'a: b', 'a,b', 'a#b', 'a[b]', '# x', '<b>', 'format'] as const;

type NameMaker = () => string;

/** Each name once: some from `pool`, the others from `prefix`. */
function namesFrom(random: Random, pool: readonly string[], prefix: string, probability = 0.4): NameMaker {
  const left = new Set(pool);
  let count = 0;
  return () => {
    const name = left.size > 0 && random.chance(probability) ? random.pick([...left]) : `${prefix}${++count}`;
    left.delete(name);
    return name;
  };
}

/* ---------- documents ---------- */

export const DOCUMENT_TYPES = [...DIAGRAM_TYPES, 'pages'] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];
export const DOCUMENT_FORMATS = [1, 2, 3, 4] as const;
export type DocumentFormat = (typeof DOCUMENT_FORMATS)[number];

export interface DocumentOptions {
  type?: DocumentType;
  format?: DocumentFormat;
  /** What people wrote in it; `hostileText` when it is not there. */
  text?: TextMaker;
  /** Usual number of boxes, messages or tasks; 5 when it is not there. */
  size?: number;
  /** Ids and names like `__proto__` or `title`; yes when it is not there. */
  hostileNames?: boolean;
}

type Makers = Record<string, () => Json>;
interface Line {
  from: string;
  to: string;
}

/** What the actions, taps and traces of a diagram can name. */
interface Pieces {
  boxes: string[];
  lines: Line[];
  canTrace: boolean;
}

interface Definitions {
  classes: string[];
  motions: string[];
  packets: string[];
  bodies: string[];
  datasets: [string, Dataset][];
  templates: string[];
  transitions: string[];
  effects: string[];
}

interface Kit {
  random: Random;
  format: DocumentFormat;
  size: number;
  text: () => string;
  /** Not empty. */
  full: () => string;
  /** Not empty and in one line. */
  word: () => string;
  id: NameMaker;
  names: (pool: readonly string[], prefix: string) => NameMaker;
  list: <T>(max: number, make: (i: number) => T, min?: number) => T[];
  maybe: (makers: Makers, probability?: number) => JsonObject;
  defined: Definitions;
}

function kitOf(random: Random, format: DocumentFormat, { text = hostileText, size = 5, hostileNames = true }: DocumentOptions, shared?: Definitions): Kit {
  const names = (pool: readonly string[], prefix: string): NameMaker => namesFrom(random, hostileNames ? pool : [], prefix);
  return {
    random,
    format,
    size,
    text: () => text(random),
    full: () => text(random) || 'x',
    word: () => text(random).replace(/\s+/g, ' ').trim() || 'x',
    id: names(ID_NAMES, 'n'),
    names,
    list: (max, make, min = 0) => Array.from({ length: random.between(min, Math.max(min, max)) }, (_, i) => make(i)),
    maybe: (makers, probability = 0.3) => Object.fromEntries(Object.entries(makers).filter(() => random.chance(probability)).map(([key, make]) => [key, make()])),
    defined: shared ?? { classes: [], motions: [], packets: [], bodies: [], datasets: [], templates: [], transitions: [], effects: [] },
  };
}

const COLORS = ['#2f6db5', '#FFeedd', '#101010', '#c33c00'] as const;
const STATUSES = ['exist', 'open', 'prop', 'risk'] as const;
const ICONS = ['db', 'cloud', 'server', 'user', 'si:postgresql'] as const;
const TECHS = ['react', 'nestjs', 'postgres', 'redis'] as const;

const dateOf = (random: Random): string => `2026-0${random.between(1, 9)}-${random.between(10, 28)}`;

function boxLook(kit: Kit): JsonObject {
  const { random, maybe, defined } = kit;
  return {
    ...maybe({ fill: () => random.pick(COLORS), stroke: () => random.pick(COLORS), status: () => random.pick(STATUSES), shadow: () => random.pick(SHADOWS), w: () => random.between(60, 300), z: () => random.between(-2, 2) }, 0.12),
    ...(kit.format > 1 ? maybe({ class: () => random.pick(defined.classes), motion: () => random.pick(defined.motions), radius: () => random.between(0, 20), dash: () => [4, 2] }, 0.2) : {}),
    ...(kit.format > 3 ? maybe({ as: () => random.pick(defined.templates) }, 0.3) : {}),
  };
}

function lineLook(kit: Kit, isRelation = false): JsonObject {
  const { random, maybe, defined, text } = kit;
  return {
    ...maybe({ label: text }, 0.6),
    ...maybe({ route: () => random.pick(EDGE_ROUTES) }, 0.15),
    ...(isRelation && kit.format === 1 ? {} : maybe({ color: () => random.pick(COLORS), weight: () => random.pick(EDGE_WEIGHTS) }, 0.15)),
    ...(isRelation ? {} : maybe({ kind: () => random.pick(EDGE_KINDS), line: () => random.pick(EDGE_LINES), fromCard: text, toCard: text }, 0.15)),
    ...(kit.format > 1 ? maybe({ class: () => random.pick(defined.classes), carry: () => random.pick(defined.packets), opacity: () => 0.5 }, 0.15) : {}),
    ...(kit.format > 2 && !isRelation ? maybe({ latencyMs: () => random.between(1, 900), body: () => random.pick(defined.bodies) }, 0.3) : {}),
  };
}

const linesOf = ({ random, list, size }: Kit, boxes: readonly string[]): Line[] => (boxes.length < 2 ? [] : list(size + 2, () => ({ from: random.pick(boxes), to: random.pick(boxes) }), 1));

const positionsOf = ({ random, maybe }: Kit, boxes: readonly string[]): JsonObject =>
  maybe({ positions: () => Object.fromEntries(random.some(boxes, 0.4).map((id, i) => [id, { x: i * 340 + random.below(40), y: random.between(-200, 400), ...maybe({ locked: () => true }) }])) }, 0.3);

interface Built {
  body: JsonObject;
  pieces?: Pieces;
}

/** A diagram of boxes and lines, with the names each type gives them. */
function drawn(kit: Kit, boxes: string[], body: JsonObject, linesKey: string, look: () => JsonObject): Built {
  const lines = linesOf(kit, boxes);
  return { body: { ...body, [linesKey]: lines.map((line) => ({ ...line, ...look() })), ...positionsOf(kit, boxes) }, pieces: { boxes, lines, canTrace: linesKey === 'edges' } };
}

function flow(kit: Kit): Built {
  const { random, maybe, text, list, id } = kit;
  const boxes = list(kit.size + 2, id, 2);
  const nodes = boxes.map((box) => ({ id: box, ...maybe({ label: text }, 0.8), ...maybe({ kind: () => random.pick(FLOW_KINDS), sub: text, icon: () => random.pick(ICONS), tech: () => random.pick(TECHS) }), ...boxLook(kit) }));
  const cut = random.below(boxes.length);
  const lanes = maybe({ lanes: () => [boxes.slice(0, cut), boxes.slice(cut)].map((members) => ({ id: id(), title: text(), nodes: members })) }, 0.25);
  return drawn(kit, boxes, { nodes, ...lanes }, 'edges', () => lineLook(kit));
}

function boxData(kit: Kit): JsonObject {
  const { random, maybe, full, word, list, defined } = kit;
  const row = kit.names(DEFINITION_NAMES, 'fila');
  const table = (): JsonObject => {
    const [name, { columns }] = random.pick(defined.datasets);
    return { table: name, ...maybe({ show: () => [random.pick(columns).name], rows: () => random.between(1, 20) }, 0.5) };
  };
  const meter = (): JsonObject => ({ meter: random.pick(['cpu', 'constructor', 'p99']), ...maybe({ meterAs: () => random.pick(METER_KINDS), value: () => random.below(120), warn: () => 70, crit: () => 85, max: () => 100, unit: full }, 0.6) });
  return {
    ...maybe({ endpoints: () => list(3, () => ({ id: row(), method: random.pick(HTTP_METHODS), path: `/${word()}`, ...maybe({ status: () => random.pick([200, 201, 404, 503]), body: () => random.pick(defined.bodies), note: full }) }), 1) }, 0.25),
    ...random.pick([() => ({}), table, meter])(),
  };
}

function architecture(kit: Kit): Built {
  const { random, maybe, text, list, id } = kit;
  const boxes: string[] = [];
  const box = (): JsonObject => {
    const own = id();
    boxes.push(own);
    return {
      id: own,
      title: text(),
      ...maybe({ kind: () => random.pick(ARCH_KINDS), variant: () => random.pick(ARCH_VARIANTS), stereotype: text, lines: () => list(2, text, 1), icon: () => random.pick(ICONS), tech: () => random.pick(TECHS) }, 0.2),
      ...boxLook(kit),
      ...(kit.format > 2 ? boxData(kit) : {}),
    };
  };
  const zone = (depth: number): JsonObject => ({
    id: id(),
    title: text(),
    ...maybe({ kind: () => random.pick(SPEC_ZONE_KINDS), note: text }),
    nodes: list(2, box, 1),
    ...(depth > 0 ? maybe({ zones: () => [zone(depth - 1)] }, 0.4) : {}),
  });
  const nodes = list(kit.size, box, 2);
  return drawn(kit, boxes, { nodes, ...maybe({ zones: () => list(2, () => zone(1), 1) }, 0.5) }, 'edges', () => lineLook(kit));
}

function state(kit: Kit): Built {
  const { random, maybe, text, list, id } = kit;
  const boxes: string[] = [];
  const one = (depth: number): JsonObject => {
    const own = id();
    boxes.push(own);
    return { id: own, ...maybe({ label: text }, 0.7), ...maybe({ kind: () => random.pick(STATE_KINDS), entry: text, exit: text, do: text, note: text }, 0.2), ...boxLook(kit), ...(depth > 0 ? maybe({ states: () => list(2, () => one(depth - 1), 1) }, 0.25) : {}) };
  };
  const states = list(kit.size, () => one(1), 2);
  return drawn(kit, boxes, { states }, 'transitions', () => lineLook(kit));
}

function er(kit: Kit): Built {
  const { random, maybe, text, word, list, id } = kit;
  const boxes = list(kit.size, id, 2);
  const column = (): JsonObject => ({ name: word(), ...maybe({ type: () => random.pick(['uuid', 'varchar(255)', 'numeric(10, 2)', 'text[]']), key: () => random.pick(['pk', 'fk', 'uk']), nullable: () => random.chance(0.5), note: text }) });
  const entities = boxes.map((box) => ({ id: box, ...maybe({ label: text }, 0.5), ...maybe({ kind: () => random.pick(ER_KINDS) }, 0.15), columns: list(4, column), ...boxLook(kit) }));
  return drawn(kit, boxes, { entities }, 'relations', () => ({ ...lineLook(kit, true), ...maybe({ fromCard: () => random.pick(ER_CARDINALITIES), toCard: () => random.pick(ER_CARDINALITIES), identifying: () => true }) }));
}

function classes(kit: Kit): Built {
  const { random, maybe, text, list, id } = kit;
  const boxes = list(kit.size, id, 2);
  const items = boxes.map((box) => ({ id: box, ...maybe({ label: text, stereotype: text }), ...maybe({ kind: () => random.pick(CLASS_KINDS) }, 0.15), attributes: list(2, text), methods: list(2, text), ...boxLook(kit) }));
  const namespaces = maybe({ namespaces: () => [{ id: id(), title: text(), classes: boxes.slice(0, 1) }] }, 0.25);
  return drawn(kit, boxes, { classes: items, ...namespaces }, 'relations', () => ({ ...lineLook(kit, true), ...maybe({ kind: () => random.pick(CLASS_RELATION_KINDS), fromCard: text, toCard: text, fromRole: text }) }));
}

function gantt({ random, maybe, text, list, id, size }: Kit): Built {
  const known: string[] = [];
  const task = (): JsonObject => {
    const own = id();
    const start: JsonObject = known.length > 0 && random.chance(0.5) ? { after: random.pick(known), ...maybe({ lag: () => '2d' }) } : { start: dateOf(random) };
    known.push(own);
    return { id: own, name: text(), ...start, ...(random.chance(0.2) ? { milestone: true } : { duration: random.pick(['3d', '1w', '1.5w']) }), ...maybe({ progress: () => random.between(0, 100), owner: text, label: text, status: () => random.pick(['active', 'done', 'risk']) }) };
  };
  const sections = list(3, () => ({ title: text(), tasks: list(size, task, 1), ...maybe({ collapsed: () => true, color: () => 'teal' }, 0.1) }), 1);
  const options = maybe({ workdays: () => true, summaries: () => true, critical: () => true, workload: () => true, today: () => dateOf(random), scale: () => random.pick(['day', 'week', 'month']), markers: () => [{ date: dateOf(random), label: text() }] }, 0.25);
  return { body: { sections, ...options } };
}

function sequence({ random, maybe, text, list, id, size, format, defined }: Kit): Built {
  const people = list(4, id, 2);
  const step = (depth: number): JsonObject => {
    const kind = random.below(depth > 0 ? 10 : 8);
    if (kind === 6) return { note: text(), over: random.some(people).slice(0, 2).concat(people.slice(0, 1)).slice(0, 1), ...maybe({ side: () => random.pick(['over', 'left', 'right']) }) };
    if (kind === 7) return { divider: text() };
    if (kind > 7) return { block: random.pick(['loop', 'alt', 'opt', 'par', 'critical', 'break']), ...maybe({ label: text }, 0.7), steps: list(3, () => step(depth - 1), 1), ...maybe({ else: () => [{ label: text(), steps: [step(0)] }] }) };
    return { from: random.pick(people), to: random.pick(people), ...maybe({ label: text }, 0.8), ...maybe({ kind: () => random.pick(['async', 'reply']) }), ...(format > 2 ? maybe({ body: () => random.pick(defined.bodies) }) : {}) };
  };
  const participants = people.map((person) => ({ id: person, ...maybe({ label: text }, 0.7), ...maybe({ kind: () => random.pick(['actor', 'service', 'database', 'queue', 'external']), status: () => random.pick(STATUSES) }) }));
  return { body: { participants, steps: list(size + 3, () => step(2), 1), ...maybe({ autonumber: () => true }) } };
}

function mindmap({ random, maybe, text, list, size }: Kit): Built {
  const branch = (depth: number): JsonObject => ({ label: text(), ...maybe({ note: text, icon: () => random.pick(ICONS), status: () => random.pick(STATUSES) }, 0.2), ...(depth > 0 ? { children: list(depth === 2 ? size : 2, () => branch(depth - 1)) } : {}) });
  return { body: { root: branch(2), ...maybe({ layout: () => 'right' }) } };
}

function gitgraph({ random, maybe, text, list, id, names, size }: Kit): Built {
  const main = 'main';
  const branch = names(['feature/x', 'constructor', 'title', '1', 'release/2.0', 'commit'], 'rama');
  const known = [main];
  let here = main;
  const actions: JsonObject[] = [{ do: 'commit', id: id(), message: text() }];
  const make = (): JsonObject => {
    const kind = random.below(5);
    if (kind === 0) {
      here = branch();
      known.push(here);
      return { do: 'branch', name: here };
    }
    if (kind === 1) {
      here = random.pick(known);
      return { do: 'checkout', name: here };
    }
    return { do: 'commit', ...maybe({ id, message: text, tag: text, kind: () => random.pick(['highlight', 'reverse']) }) };
  };
  for (const action of list(size + 4, make, 1)) actions.push(action);
  return { body: { actions } };
}

const NUMBER_CHARTS = ['bar', 'hbar', 'stacked', 'line', 'area', 'pie', 'donut'] as const;
const DATA_CHARTS = ['bar', 'hbar', 'stacked', 'pie', 'donut', 'funnel', 'radar'] as const;

function queryOf({ random, defined }: Kit): JsonObject | undefined {
  const usable = defined.datasets.flatMap(([from, { columns }]) => {
    const amount = columns.slice(1).find(({ type }) => type === 'number');
    const by = columns.find(({ type }) => type === 'text');
    return amount && by ? [{ from, by: by.name, sum: amount.name }] : [];
  });
  return usable.length > 0 ? random.pick(usable) : undefined;
}

function chart(kit: Kit): Built {
  const { random, maybe, text, list, format } = kit;
  const options = maybe({ unit: text, showValues: () => false }, 0.25);
  const query = format > 2 && random.chance(0.5) ? queryOf(kit) : undefined;
  if (query) return { body: { kind: random.pick(DATA_CHARTS), data: query, ...options } };
  if (format > 2 && random.chance(0.4)) {
    if (random.chance(0.5)) return { body: { kind: 'scatter', points: list(6, () => ({ x: random.below(99), y: random.below(9999), ...maybe({ group: text, label: text }) }), 1), ...options } };
    return { body: { kind: 'heatmap', matrix: { x: ['a', 'b'], y: ['c', 'd'], values: [[1, null], [random.below(90), 4]] }, ...options } };
  }
  const categories = list(6, (i) => `${text()} ${i}`, 1);
  const series = list(3, () => ({ name: text(), values: categories.map(() => random.below(200)), ...maybe({ status: () => 'prop' }, 0.2) }), 1);
  return { body: { kind: random.pick(NUMBER_CHARTS), categories, series, ...options } };
}

function wireframe({ random, maybe, text, list, size }: Kit): Built {
  const element = (depth: number): JsonObject => {
    const kind = random.pick(WIRE_CONTROLS);
    const holds = depth > 0 && ['row', 'column', 'card', 'section', 'modal'].includes(kind);
    return { kind, ...maybe({ text, items: () => list(3, text), note: text, checked: () => true, value: () => random.between(0, 100), variant: () => random.pick(['primary', 'danger', 'ghost']) }), ...(holds ? { children: list(3, () => element(depth - 1)) } : {}) };
  };
  return { body: { screens: list(3, () => ({ ...maybe({ title: text, device: () => random.pick(['phone', 'tablet']) }, 0.5), elements: list(size, () => element(2), 1) }), 1) } };
}

function sankey({ random, maybe, text, list, id, size }: Kit): Built {
  const ids = list(size + 1, id, 2);
  /** Always from an earlier node to a later one, so there is no loop. */
  const links = list(size + 2, () => {
    const from = random.below(ids.length - 1);
    return { from: ids[from] ?? '', to: ids[random.between(from + 1, ids.length - 1)] ?? '', value: random.between(1, 5000) / 10 };
  }, 1);
  return { body: { nodes: ids.map((node) => ({ id: node, ...maybe({ title: text }, 0.7), ...maybe({ color: () => random.pick(COLORS) }, 0.2) })), links, ...maybe({ unit: text }) } };
}

function topic({ random, maybe, text, list, id, size }: Kit): Built {
  const partitions = random.between(1, 4);
  const events = list(size + 3, () => ({ label: text(), ...maybe({ key: text }, 0.6), ...maybe({ partition: () => random.below(partitions) }, 0.3) }), 1);
  const groups = list(3, () => ({ id: id(), ...maybe({ title: text, paceMs: () => random.between(500, 3000), committed: () => Array.from({ length: partitions }, () => 0) }) }));
  return { body: { id: id(), partitions, events, groups, ...maybe({ keyName: text }) } };
}

const BUILDERS: Record<(typeof DIAGRAM_TYPES)[number], (kit: Kit) => Built> = { flow, architecture, gantt, sequence, er, class: classes, state, mindmap, gitgraph, chart, wireframe, sankey, topic };

/* ---------- definitions ---------- */

const cellOf = ({ random, text }: Kit, { type }: Column): Cell => {
  if (random.chance(0.1)) return null;
  return type === 'text' ? text() : type === 'number' ? random.between(-50, 900) : random.chance(0.5);
};

/** The key is different in each row. */
const rowOf = (kit: Kit, { columns }: Dataset, key: number | string): Cell[] => columns.map((column, i) => (i > 0 ? cellOf(kit, column) : column.type === 'number' ? Number(String(key).replace(/\D/g, '')) : `k${key}`));

function datasetOf(kit: Kit): Dataset {
  const { random, list, names, maybe, full } = kit;
  const name = names([...FREE_NAMES, 'correo', 'password'], 'col');
  const columns: Column[] = [{ name: name(), type: random.pick(['text', 'number']) }, ...list(3, () => ({ name: name(), type: random.pick(COLUMN_TYPES) }), 1)];
  const empty: Dataset = { ...maybe({ title: full }), columns, rows: [] };
  return { ...empty, rows: list(6, (i) => rowOf(kit, empty, i + 1), 1) };
}

type Named = <T extends Json>(pool: readonly string[], prefix: string, make: () => T) => [string, T][];

/** The points of an animation that blur and shine. */
const lightsOf = ({ random, maybe }: Kit): JsonObject => maybe({ burst: () => random.between(4, 40), burstColor: () => random.pick(COLORS), burstFigure: () => random.pick(BURST_FIGURES), ripple: () => random.between(1, 5), shine: () => true });

/** What `format 4` lets a file or a package define. The transitions of a state diagram are its connections. */
function defineFour(kit: Kit, named: Named, { motions, isState = false }: { motions: readonly string[]; isState?: boolean }): JsonObject {
  const { random, maybe, defined, text } = kit;
  const templates = named(DEFINITION_NAMES, 'plantilla', () => ({ radius: random.between(0, 20), ...maybe({ fill: () => random.pick(COLORS), status: () => random.pick(STATUSES), class: () => random.pick(defined.classes) }) }));
  const transitions = isState ? [] : named(DEFINITION_NAMES, 'entrada', () => ({ durationMs: random.between(100, 900), frames: [{ at: 0, y: -60, opacity: 0, ...maybe({ blur: () => 8, glow: () => 6 }) }] }));
  const effects = named(DEFINITION_NAMES, 'efecto', (): JsonObject => ({
    actions: [{ do: 'play', motion: random.pick(motions), on: 'target', ...maybe({ then: () => [{ do: 'set', on: 'target', look: { fill: random.pick(COLORS), blur: 2 }, overMs: 200 }] }) }, { do: random.pick(['show', 'hide']), on: ['target'], with: random.pick(['grow', ...transitions.map(([name]) => name)]) }],
  }));
  return { values: Object.fromEntries(named(DEFINITION_NAMES, 'valor', () => text().replace(/[{}]/g, ''))), templates: Object.fromEntries(templates), ...(isState ? {} : { transitions: Object.fromEntries(transitions) }), effects: Object.fromEntries(effects) };
}

/** A copy of a package, whose names are also `marca.name`. */
function packageOf(kit: Kit, named: Named, order: number): JsonObject {
  const { random, maybe, word } = kit;
  return {
    version: random.between(1, 90),
    order,
    ...maybe({ title: word, author: word, license: () => random.pick(PACKAGE_LICENSES) }),
    palette: { teal: ['#0b4f59', '#7fd1de'] },
    colors: { tinta: random.pick(COLORS) },
    styles: { '.caja': { order: 1, radius: 4 } },
    motions: { latir: { durationMs: 400, frames: [{ at: 0, scale: 1 }, { at: 50, scale: 1.1 }] } },
    ...defineFour({ ...kit, defined: { ...kit.defined, classes: ['caja'] } }, named, { motions: ['latir'] }),
  };
}

const BODY_TEXTS = ['{ "id": 1, "token": "abc" }', '<a b="1">x</a>', 'a: 1\nb:\n  - 2', 'a,b\n1,2', 'a=1&b=2', 'select 1', 'query { a }', '{ sin cerrar'] as const;

/** What the file defines: its text, and the names that the rest of the file can use. */
function define(kit: Kit, isState = false): JsonObject {
  const { random, format, list, names, maybe, text, full, word, defined } = kit;
  if (format === 1) return {};
  const named: Named = (pool, prefix, make) => {
    const name = names(pool, prefix);
    return list(2, () => [name(), make()], 1);
  };
  const colors = named(DEFINITION_NAMES, 'color', () => random.pick(COLORS));
  const rules = named(DEFINITION_NAMES, 'clase', () => ({ order: random.between(1, 9), ...maybe({ fill: () => random.pick(colors)[0], weight: () => 2.5, opacity: () => 0.6 }, 0.6) }));
  const motions = named(DEFINITION_NAMES, 'mov', () => ({ durationMs: random.between(200, 1500), frames: [{ at: 0, scale: 1 }, { at: 50, scale: 1.2, ...(format > 2 ? maybe({ scaleX: () => -1 }) : {}), ...(format > 3 ? maybe({ blur: () => 3, glow: () => 9 }) : {}) }, { at: 100, scale: 1 }], ...(format > 3 ? lightsOf(kit) : format > 2 ? maybe({ burst: () => random.between(4, 40) }) : {}) }));
  const bodies = named(DEFINITION_NAMES, 'cuerpo', () => ({ format: random.pick(BODY_FORMATS), text: random.chance(0.3) ? text() : random.pick(BODY_TEXTS), ...maybe({ type: word, title: full }) }));
  const field = (): NameMaker => names([...FREE_NAMES, 'token', 'password'], 'campo');
  const packets = named(DEFINITION_NAMES, 'paquete', () => {
    const next = field();
    const card = (): JsonObject => ({ fields: list(4, () => ({ name: next(), value: random.pick([text(), random.below(99), true, null]), ...maybe({ private: () => true }) }), 1), ...maybe({ open: () => random.pick(PACKET_OPENS), headers: () => true, body: () => random.pick(bodies)[0] }) });
    return { label: full(), ...maybe({ shape: () => random.pick(PACKET_SHAPES), color: () => random.pick(colors)[0], trail: () => true, icon: () => 'own:dibujo' }), ...(format > 2 && random.chance(0.6) ? card() : {}) };
  });
  Object.assign(defined, { classes: rules.map(([name]) => name), motions: motions.map(([name]) => name), packets: packets.map(([name]) => name) });
  const look = { colors: Object.fromEntries(colors), styles: Object.fromEntries(rules.map(([name, rule]) => [`.${name}`, rule])), motions: Object.fromEntries(motions), packets: Object.fromEntries(packets), icons: { dibujo: ICON } };
  if (format === 2) return look;
  const datasets = named(FREE_NAMES, 'datos', () => datasetOf(kit));
  Object.assign(defined, { bodies: bodies.map(([name]) => name), datasets });
  const three = { ...look, bodies: Object.fromEntries(bodies), datasets: Object.fromEntries(datasets) };
  if (format === 3) return three;
  // A style can be based only on the ones before it, so no chain is a ring.
  rules.forEach(([, rule], i) => Object.assign(rule, i > 0 ? maybe({ class: () => rules[i - 1]?.[0] ?? '' }) : {}));
  const four = defineFour(kit, named, { motions: defined.motions, isState });
  const packages = maybe({ packages: () => ({ 'acme/marca': packageOf(kit, named, 1) }) }, 0.5);
  const ofPackage = 'packages' in packages ? ['marca.'] : [];
  const namesOf = (key: string): string[] => [...Object.keys(objectAt(four, key) ?? {}), ...ofPackage.flatMap((start) => Object.keys(objectAt(packages, `packages.acme/marca.${key}`) ?? {}).map((name) => start + name))];
  Object.assign(defined, { templates: namesOf('templates'), transitions: namesOf('transitions'), effects: namesOf('effects') });
  return { ...three, ...four, ...packages };
}

/* ---------- what moves ---------- */

type ActionMaker = () => JsonObject | undefined;

/** Actions of one scene. A row comes and goes only once, so each one finds what it names. */
function actionsOf(kit: Kit, { boxes, lines }: Pieces, cells: readonly string[] = []): () => JsonObject {
  const { random, maybe, text, full, defined } = kit;
  const box = (): string => random.pick(boxes);
  /** An effect says how long it lasts. */
  const time = (isRun: boolean): JsonObject => maybe({ ...(isRun ? {} : { overMs: () => random.between(100, 900) }), delayMs: () => random.between(0, 400) });
  let rows = 1000;
  const inRows = (make: (name: string, set: Dataset) => JsonObject): JsonObject => {
    const [data, set] = random.pick(defined.datasets);
    return { ...make(data, set), data };
  };
  const shown = (word: 'show' | 'hide'): ActionMaker => () => ({ do: word, on: [box()], ...maybe({ with: () => random.pick(['fade', 'grow', 'slide-left', ...defined.transitions]) }) });
  const makers: Record<ActionKind, ActionMaker> = {
    send: () => {
      if (lines.length === 0) return undefined;
      const { from, to } = random.pick(lines);
      return from === to ? undefined : { do: 'send', packet: random.pick(defined.packets), path: random.chance(0.8) ? [from, to] : [to, from], ...maybe({ count: () => random.between(1, 4) }, 0.2) };
    },
    play: () => ({ do: 'play', motion: random.pick(defined.motions), on: box(), ...maybe({ times: () => 2 }) }),
    set: () => ({ do: 'set', on: box(), look: { fill: random.pick(COLORS), ...maybe({ opacity: () => 0.4, x: () => 12 }), ...(kit.format > 3 ? maybe({ blur: () => 4, glow: () => 10 }) : {}) } }),
    run: () => ({ do: 'run', effect: random.pick(defined.effects), on: box() }),
    show: shown('show'),
    hide: shown('hide'),
    count: () => ({ do: 'count', on: box(), from: random.below(10), to: random.between(10, 5000), ...maybe({ before: text, after: text, with: () => random.pick(COUNT_WITHS) }) }),
    write: () => ({ do: 'write', on: box(), text: text(), ...maybe({ part: () => 'title', with: () => random.pick(WRITE_WITHS) }) }),
    camera: () => ({ do: 'camera', ...maybe({ to: box, zoom: () => random.pick([1, 1.6, 4]), cut: () => true }, 0.6) }),
    insert: () => inRows((_, set) => ({ do: 'insert', row: rowOf(kit, set, ++rows) })),
    update: () => inRows((_, set) => ({ do: 'update', key: set.rows[0]?.[0] ?? null, cells: Object.fromEntries([[set.columns[1]?.name ?? '', set.columns[1] ? cellOf(kit, set.columns[1]) : null]]) })),
    delete: () => {
      const inserted = inRows((_, set) => ({ do: 'insert', row: rowOf(kit, set, ++rows) }));
      const { data, row } = inserted;
      return Array.isArray(row) ? { ...inserted, then: [{ do: 'delete', data: data ?? null, key: row[0] ?? null }] } : undefined;
    },
    select: () => inRows((_, set) => ({ do: 'select', where: Object.fromEntries([[set.columns[1]?.name ?? '', set.rows[0]?.[1] ?? null]]) })),
    data: () => ({ do: 'data', packet: random.pick(defined.packets), ...maybe({ title: full }, 0.6), fields: Object.fromEntries([[kit.names([...FREE_NAMES, 'token'], 'campo')(), random.pick([text(), 7, null])]]) }),
    value: () => ({ do: 'value', data: random.pick(cells), to: random.pick([text(), random.below(99), true, null]) }),
  };
  const isKnown = (kind: ActionKind): boolean => (kind === 'value' ? cells.length > 0 : kind !== 'run' || kit.format > 3);
  const kinds = (kit.format > 2 ? ACTION_KINDS : FORMAT_2_ACTIONS).filter(isKnown);
  const make = (depth: number): JsonObject => {
    const action = makers[random.pick(kinds)]() ?? { do: 'show', on: [box()] };
    return { ...action, ...(['camera', 'insert', 'update', 'delete', 'select', 'data'].includes(String(action.do)) ? {} : time(action.do === 'run')), ...(depth > 0 && action.then === undefined ? maybe({ then: () => [make(depth - 1)] }, 0.25) : {}) };
  };
  return () => make(2);
}

function moving(kit: Kit, pieces: Pieces): JsonObject {
  const { random, format, maybe, text, full, word, list, names } = kit;
  const { boxes, lines, canTrace } = pieces;
  if (format === 1) return maybe({ animate: () => ({ preset: random.pick(['build', 'walkthrough', 'pulse']), steps: list(3, () => ({ ids: [random.pick(boxes)], ...maybe({ label: text }) }), 1) }) }, 0.4);
  const steps = (cells?: readonly string[]): JsonObject[] => {
    const action = actionsOf(kit, pieces, cells);
    return list(3, () => ({ ...maybe({ label: text }, 0.6), actions: list(3, action, 1) }), 1);
  };
  const scene = maybe({ animate: () => ({ preset: 'scene', ...maybe({ loop: () => true }), steps: steps() }) }, 0.6);
  if (format === 2) return scene;
  const id = names(DEFINITION_NAMES, 'caso');
  /** The data of a case, each one on a box, with the packets or without a place, and the steps that change them. */
  const withData = (): JsonObject => {
    const next = names([...FREE_NAMES, 'token'], 'dato');
    const cells = list(3, next);
    if (cells.length === 0) return { steps: steps() };
    const seen = random.some(cells, 0.7).map((name): [string, JsonObject] => [name, random.chance(0.7) ? { on: random.pick(boxes) } : { travels: true }]);
    return {
      data: Object.fromEntries(cells.map((name) => [name, random.pick([text(), random.below(99), true, null])])),
      ...(seen.length > 0 ? { seen: Object.fromEntries(seen) } : {}),
      steps: steps(cells),
    };
  };
  const calls = canTrace ? lines.filter(({ from, to }) => from !== to) : [];
  return {
    ...scene,
    ...maybe({
      scenarios: () => list(3, () => ({ id: id(), ...maybe({ title: full, expect: () => random.pick([200, 503, 'ok']) }), ...withData() }), 1),
      taps: () => random.some(boxes, 0.4).map((on) => ({ on, ...maybe({ hint: () => random.pick(TAP_HINTS) }), actions: list(2, actionsOf(kit, pieces), 1) })),
    }),
    ...(calls.length > 0 ? maybe({ traces: () => [{ title: word(), ...maybe({ limitMs: () => 250 }), calls: calls.slice(0, 2).map(({ from, to }) => ({ from, to })) }] }, 0.25) : {}),
  };
}

/* ---------- the whole file ---------- */

const NEEDS_DATA: readonly DocumentType[] = ['sankey', 'topic'];

/** The formats that can say a type. */
export const formatsOf = (type: DocumentType): readonly DocumentFormat[] => (NEEDS_DATA.includes(type) ? [3, 4] : DOCUMENT_FORMATS);

function diagramOf(kit: Kit, type: (typeof DIAGRAM_TYPES)[number]): JsonObject {
  const { random, maybe, text, id } = kit;
  const { body, pieces } = BUILDERS[type](kit);
  const base = maybe({ title: text, kicker: text, lead: text, lang: () => random.pick(['es', 'en']), legend: () => false, direction: () => random.pick(['right', 'down']) }, 0.3);
  const shapes = maybe({ shapes: () => [{ id: id(), kind: random.pick(['rect', 'text', 'note', 'ellipse', 'cylinder']), x: random.between(-300, 300), y: 600, width: 120, height: 60, text: text() }] }, 0.25);
  const doc: JsonObject = { type, ...base, ...body, ...shapes, ...(pieces ? moving(kit, pieces) : {}) };
  const taken = allDocIds(doc, NOT_PIECES);
  for (const shape of objects(doc.shapes)) while (taken.has(String(shape.id))) shape.id = id();
  return doc;
}

const formatKey = (format: DocumentFormat): JsonObject => (format === 1 ? {} : { format });

/** A document that the strict check of the product must accept: every type and format, with the names and texts that broke it before. */
export function documentOf(random: Random, options: DocumentOptions = {}): JsonObject {
  const type = options.type ?? random.pick(DOCUMENT_TYPES);
  const format = options.format ?? random.pick(formatsOf(type));
  if (!formatsOf(type).includes(format)) throw new Error(`A ${type} needs format ${formatsOf(type).join(' or ')}.`);
  const kit = kitOf(random, format, options);
  const definitions = define(kit, type === 'state');
  if (type !== 'pages') return { ...formatKey(format), ...definitions, ...diagramOf(kit, type) };
  const pageId = kit.names(ID_NAMES, 'pagina');
  const types = DIAGRAM_TYPES.filter((page) => formatsOf(page).includes(format));
  const pages = kit.list(3, () => ({ id: pageId(), name: kit.word(), diagram: diagramOf(kitOf(random, format, options, kit.defined), random.pick(types)) }), 1);
  return { type, ...formatKey(format), ...kit.maybe({ title: kit.text }), ...definitions, pages };
}
