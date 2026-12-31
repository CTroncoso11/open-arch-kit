import type { LocalIcon } from 'oak-format/engine/icons.js';
import type { Imported } from '../index.js';
import {
  archNode,
  END_WORDS,
  guessTech,
  IdPool,
  Losses,
  pick,
  redirectContainerEnds,
  START_WORDS,
  toId,
  type ArchInput,
  type ArchNodeInput,
  type ArchZoneInput,
  type ClassInput,
  type EdgeInput,
  type ErInput,
  type FlowInput,
  type FlowLaneInput,
  type FlowNodeInput,
  type SequenceInput,
} from '../shared.js';
import { D2Model, keyOf, type D2Shape } from './model.js';
import { readD2 } from './reader.js';
import { withVars } from './vars.js';
import { convertTexts } from '../../i18n/convert.js';
import type { StepInput } from '../mermaid/sequence.js';

type ColumnKey = 'pk' | 'fk' | 'uk';
type EdgeKind = NonNullable<EdgeInput['kind']>;
type ParticipantKind = 'participant' | 'actor' | 'database' | 'queue';

interface Row {
  name: string;
  type?: string;
  key?: ColumnKey;
  /** All that its constraints say, of which a column can only show one. */
  keys: readonly ColumnKey[];
}

/** The shapes whose children are the lines inside of them. */
const LISTS: ReadonlySet<string> = new Set(['sql_table', 'class']);

const SHAPE_ICONS: Readonly<Record<string, LocalIcon>> = {
  cylinder: 'db', stored_data: 'db', sql_table: 'db', queue: 'queue', person: 'user', 'c4-person': 'user',
  cloud: 'cloud', page: 'file', document: 'file', package: 'layers', hexagon: 'gear',
};
const BOX_SHAPES = new Set(['rectangle', 'square']);
const ARCH_SHAPES = new Set(['cylinder', 'stored_data', 'sql_table', 'queue', 'person', 'c4-person', 'cloud', 'class']);

/** The words of `constraint` that make a key; the short ones are common in hand-written files. */
const KEY_WORDS: Readonly<Record<string, ColumnKey>> = { primary_key: 'pk', pk: 'pk', foreign_key: 'fk', fk: 'fk', unique: 'uk', unq: 'uk', uk: 'uk' };
const PARTICIPANT_KINDS: Readonly<Record<string, ParticipantKind>> = { person: 'actor', 'c4-person': 'actor', cylinder: 'database', queue: 'queue' };

export function importD2(text: string): Imported {
  const losses = new Losses();
  const { statements, problems } = readD2(text.replace(/\r\n?/g, '\n'));
  for (const problem of problems) losses.add(problem);
  const model = new D2Model(losses);
  model.read(withVars(statements, losses));
  model.extractTitle();
  if (model.shapes.size === 0) throw new Error(convertTexts().d2.noShapes);
  const rows = foldTables(model, losses);
  const ctx: Ctx = { model, ids: assignIds(model), rows, losses };
  const spec = model.sequence ? toSequence(ctx) : isAll(model, 'sql_table') ? toEr(ctx) : isAll(model, 'class') ? toClass(ctx) : isFlow(model) ? toFlow(ctx) : toArch(ctx);
  if (model.title) spec.title = model.title;
  return { data: spec, losses: losses.list() };
}

interface Ctx {
  model: D2Model;
  ids: Map<D2Shape, string>;
  rows: Map<D2Shape, Row[]>;
  losses: Losses;
}

function idOf(ctx: Ctx, shape: D2Shape): string {
  return ctx.ids.get(shape) ?? toId(keyOf(shape));
}

function assignIds(model: D2Model): Map<D2Shape, string> {
  const pool = new IdPool();
  const names = new Map<D2Shape, string>();
  const counts = new Map<string, number>();
  for (const shape of model.shapes) {
    const name = toId(shape.name);
    names.set(shape, name);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const ids = new Map<D2Shape, string>();
  for (const [shape, name] of names) ids.set(shape, pool.fresh(counts.get(name) === 1 ? name : toId(shape.path)));
  return ids;
}

const keysOf = (column: D2Shape): ColumnKey[] => [...new Set(column.constraints.flatMap((word) => pick(KEY_WORDS, word.toLowerCase()) ?? []))];

function shownKey(column: D2Shape, keys: readonly ColumnKey[], losses: Losses): ColumnKey | undefined {
  const [key] = keys;
  if (key && keys.length > 1) losses.add(convertTexts().er.severalKeys(column.name, keys.join(', ').toUpperCase(), key.toUpperCase()));
  return key;
}

/** Children of `sql_table` and `class` shapes are lines, not shapes; connections to a line join its shape. */
function foldTables(model: D2Model, losses: Losses): Map<D2Shape, Row[]> {
  const rows = new Map<D2Shape, Row[]>();
  for (const table of model.shapes) {
    if (!LISTS.has(table.shape ?? '')) continue;
    const columns = [...table.children.values()];
    rows.set(table, columns.map((c): Row => {
      const keys = keysOf(c);
      const key = shownKey(c, keys, losses);
      return { name: c.name, ...(c.label ? { type: c.label } : {}), ...(key ? { key } : {}), keys };
    }));
    for (const c of columns) model.remove(c);
  }
  if (rows.size === 0) return rows;
  const tableOf = (end: D2Shape): { table: D2Shape; column?: string } => {
    for (let at = end; at.parent; at = at.parent) if (rows.has(at.parent)) return { table: at.parent, column: at.name };
    return { table: end };
  };
  for (const e of model.edges) {
    const from = tableOf(e.from);
    const to = tableOf(e.to);
    e.from = from.table;
    e.to = to.table;
    if (from.column !== undefined) e.fromColumn = from.column;
    if (to.column !== undefined) e.toColumn = to.column;
  }
  return rows;
}

const lineOf = ({ name, type }: Row): string => (type ? `${name}: ${type}` : name);

const isNested = (shape: D2Shape): boolean => shape.parent?.parent !== undefined;

function rootOf(shape: D2Shape): D2Shape {
  let root = shape;
  while (root.parent?.parent) root = root.parent;
  return root;
}

function isAll(model: D2Model, shape: string): boolean {
  const { roots } = model;
  return roots.length > 0 && roots.every((r) => r.shape === shape);
}

function isFlow(model: D2Model): boolean {
  let decisions = false;
  for (const { shape, iconUrl } of model.shapes) {
    if (iconUrl !== undefined || (shape !== undefined && ARCH_SHAPES.has(shape))) return false;
    decisions ||= shape === 'diamond';
  }
  return decisions;
}

function direction(ctx: Ctx): 'right' | 'down' | undefined {
  const d = ctx.model.direction;
  if (d === 'right' || d === 'down') return d;
  if (d === 'left' || d === 'up') {
    ctx.losses.add(convertTexts().d2.direction(d, d === 'left' ? 'right' : 'down'));
    return d === 'left' ? 'right' : 'down';
  }
  return undefined;
}

function edgeInputs(ctx: Ctx): EdgeInput[] {
  return [...ctx.model.edges].map((e) => {
    const reversed = e.op === '<-';
    const kind: EdgeKind = e.op === '<->' ? 'both' : e.op === '--' ? 'plain' : e.dashed ? 'ret' : 'flow';
    const edge: EdgeInput = { from: idOf(ctx, reversed ? e.to : e.from), to: idOf(ctx, reversed ? e.from : e.to), kind };
    if (e.dashed && (kind === 'both' || kind === 'plain')) edge.line = 'dashed';
    if (e.fromColumn !== undefined || e.toColumn !== undefined) ctx.losses.add(convertTexts().d2.tableColumnEdges);
    if (e.label) edge.label = e.label;
    return edge;
  });
}

export function techFromIconUrl(url: string): string | undefined {
  let decoded = url;
  try {
    decoded = decodeURIComponent(url);
  } catch {
    decoded = url;
  }
  const path = decoded.replace(/^[a-z]+:\/\/[^/]+\//i, '');
  const file = (path.split('/').at(-1) ?? '').replace(/\.\w+$/, '').replace(/^\d+[-_ ]*/, '');
  return guessTech(file.replace(/[-_]+/g, ' '), path.replace(/[-_/]+/g, ' '));
}

function leafNode(ctx: Ctx, n: D2Shape, id: string): ArchNodeInput {
  const title = ctx.model.displayName(n);
  const shapeIcon = pick(SHAPE_ICONS, n.shape ?? '');
  const rows = ctx.rows.get(n);
  const node = archNode(id, title, { ...(shapeIcon ? { icon: shapeIcon } : {}), ...(rows && rows.length > 0 ? { lines: rows.map(lineOf) } : {}) });
  if (n.shape === 'sql_table') ctx.losses.add(convertTexts().d2.sqlTables);
  else if (n.shape && !shapeIcon && !BOX_SHAPES.has(n.shape)) ctx.losses.add(convertTexts().d2.shapeAsBox(n.shape));
  if (n.iconUrl) {
    const tech = techFromIconUrl(n.iconUrl);
    if (tech) {
      node.tech = tech;
      delete node.icon;
    } else ctx.losses.add(convertTexts().d2.unknownIcon(n.iconUrl));
  }
  return node;
}

function toArch(ctx: Ctx): ArchInput {
  const nodeIds = new Set<string>();
  const firstNodeOf = new Map<string, string | undefined>();
  const place = (n: D2Shape, nodes: ArchNodeInput[], zones: ArchZoneInput[]): string => {
    const id = idOf(ctx, n);
    if (n.children.size === 0) {
      nodes.push(leafNode(ctx, n, id));
      nodeIds.add(id);
      return id;
    }
    const inner: ArchNodeInput[] = [];
    const innerZones: ArchZoneInput[] = [];
    let first: string | undefined;
    for (const c of n.children.values()) {
      const placed = place(c, inner, innerZones);
      first ??= placed;
    }
    if (n.iconUrl || (n.shape && !BOX_SHAPES.has(n.shape))) ctx.losses.add(convertTexts().d2.containerShapes);
    zones.push({ id, title: ctx.model.displayName(n), nodes: inner, zones: innerZones });
    firstNodeOf.set(id, first);
    return first ?? id;
  };
  const nodes: ArchNodeInput[] = [];
  const zones: ArchZoneInput[] = [];
  for (const root of ctx.model.roots) place(root, nodes, zones);
  const spec: ArchInput = { type: 'architecture', nodes, zones, edges: redirectContainerEnds(edgeInputs(ctx), nodeIds, firstNodeOf, ctx.losses) };
  const dir = direction(ctx);
  if (dir) spec.direction = dir;
  return spec;
}

function* leavesUnder(shape: D2Shape): Generator<D2Shape> {
  if (shape.children.size === 0) yield shape;
  else for (const child of shape.children.values()) yield* leavesUnder(child);
}

function toFlow(ctx: Ctx): FlowInput {
  const { model } = ctx;
  const leaves: D2Shape[] = [];
  const firstNodeOf = new Map<string, string | undefined>();
  for (const n of model.shapes) {
    const [first = n] = leavesUnder(n);
    if (first === n) leaves.push(n);
    else firstNodeOf.set(idOf(ctx, n), idOf(ctx, first));
  }
  const nodeIds = new Set(leaves.map((n) => idOf(ctx, n)));
  const edges = redirectContainerEnds(edgeInputs(ctx), nodeIds, firstNodeOf, ctx.losses);
  const indeg = new Map<string, number>();
  const outdeg = new Map<string, number>();
  for (const e of edges) {
    outdeg.set(e.from, (outdeg.get(e.from) ?? 0) + 1);
    indeg.set(e.to, (indeg.get(e.to) ?? 0) + 1);
  }
  const nodes = leaves.map((n): FlowNodeInput => {
    const id = idOf(ctx, n);
    const label = model.displayName(n);
    let kind: FlowNodeInput['kind'] = 'action';
    if (n.shape === 'diamond') kind = 'decision';
    else if (n.shape === 'oval' || n.shape === 'circle') {
      if (START_WORDS.test(label)) kind = 'start';
      else if (END_WORDS.test(label)) kind = 'end';
      else if (!indeg.get(id)) kind = 'start';
      else if (!outdeg.get(id)) kind = 'end';
    }
    return { id, kind, label };
  });
  const lanes: FlowLaneInput[] = [];
  for (const n of model.roots) {
    if (n.children.size === 0) continue;
    if ([...n.children.values()].some((c) => c.children.size > 0)) ctx.losses.add(convertTexts().d2.flattenedContainers(model.displayName(n)));
    lanes.push({ id: idOf(ctx, n), title: model.displayName(n), nodes: Array.from(leavesUnder(n), (leaf) => idOf(ctx, leaf)) });
  }
  const spec: FlowInput = { type: 'flow', nodes, edges };
  if (lanes.length > 0) spec.lanes = lanes;
  const dir = direction(ctx);
  if (dir) spec.direction = dir;
  return spec;
}

/** A connection between two columns goes from a foreign key to the key it holds, unless its columns say the opposite. */
function keyCards(from: readonly Row[], to: readonly Row[], fromColumn: string, toColumn: string): { fromCard: 'one' | 'zero-one' | 'zero-many'; toCard: 'one' | 'zero-one' | 'zero-many' } {
  const end = (rows: readonly Row[], column: string): { isForeign: boolean; isUnique: boolean } => {
    const keys = rows.find((row) => row.name === column)?.keys ?? [];
    const isWholePk = keys.includes('pk') && rows.filter((row) => row.keys.includes('pk')).length === 1;
    return { isForeign: keys.includes('fk'), isUnique: isWholePk || keys.includes('uk') };
  };
  const [left, right] = [end(from, fromColumn), end(to, toColumn)];
  const isHeldByTo = left.isForeign === right.isForeign ? left.isUnique && !right.isUnique : right.isForeign;
  const held = (isHeldByTo ? right : left).isUnique ? 'zero-one' : 'zero-many';
  return isHeldByTo ? { fromCard: 'one', toCard: held } : { fromCard: held, toCard: 'one' };
}

function toEr(ctx: Ctx): ErInput {
  const { model } = ctx;
  const entities = model.roots.map((n) => {
    const id = idOf(ctx, n);
    const label = model.displayName(n);
    const columns = (ctx.rows.get(n) ?? []).map((r) => ({ name: r.name, ...(r.type ? { type: r.type } : {}), ...(r.key ? { key: r.key } : {}) }));
    return { id, ...(label !== id ? { label } : {}), columns };
  });
  const relations = [...model.edges].map((e): NonNullable<ErInput['relations']>[number] => {
    const [from, to, fromColumn, toColumn] = e.op === '<-' ? [e.to, e.from, e.toColumn, e.fromColumn] : [e.from, e.to, e.fromColumn, e.toColumn];
    const hasColumns = fromColumn !== undefined && toColumn !== undefined;
    if (!hasColumns && (fromColumn !== undefined || toColumn !== undefined)) ctx.losses.add(convertTexts().d2.tableColumnEdges);
    if (e.dashed) ctx.losses.add(convertTexts().d2.styles);
    return {
      from: idOf(ctx, from),
      to: idOf(ctx, to),
      ...(e.label ? { label: e.label } : {}),
      ...(hasColumns ? { ...keyCards(ctx.rows.get(from) ?? [], ctx.rows.get(to) ?? [], fromColumn, toColumn), fromColumns: [fromColumn], toColumns: [toColumn] } : {}),
    };
  });
  if (relations.some(({ fromCard, toCard }) => fromCard !== 'zero-one' && toCard !== 'zero-one')) ctx.losses.add(convertTexts().d2.noCardinality);
  const dir = direction(ctx);
  return { type: 'er', entities, relations, ...(dir && { direction: dir }) };
}

function toClass(ctx: Ctx): ClassInput {
  const { model } = ctx;
  const classes = model.roots.map((n) => {
    const id = idOf(ctx, n);
    const label = model.displayName(n);
    const members = (ctx.rows.get(n) ?? []).map(lineOf);
    const attributes = members.filter((member) => !member.includes('('));
    const methods = members.filter((member) => member.includes('('));
    return { id, ...(label !== id ? { label } : {}), ...(attributes.length > 0 ? { attributes } : {}), ...(methods.length > 0 ? { methods } : {}) };
  });
  const relations = [...model.edges].map((e): NonNullable<ClassInput['relations']>[number] => {
    const [from, to] = e.op === '<-' ? [e.to, e.from] : [e.from, e.to];
    if (e.op === '<->') ctx.losses.add(convertTexts().d2.classBothWays);
    if (e.fromColumn !== undefined || e.toColumn !== undefined) ctx.losses.add(convertTexts().d2.memberEdges);
    return { from: idOf(ctx, from), to: idOf(ctx, to), ...(e.dashed ? { kind: 'dependency' } : {}), ...(e.label ? { label: e.label } : {}) };
  });
  const dir = direction(ctx);
  return { type: 'class', classes, relations, ...(dir && { direction: dir }) };
}

function toSequence(ctx: Ctx): SequenceInput {
  const { model, losses } = ctx;
  const participants = model.roots.map((n) => {
    const id = idOf(ctx, n);
    const label = model.displayName(n);
    return { id, ...(label !== id ? { label } : {}), kind: pick(PARTICIPANT_KINDS, n.shape ?? '') ?? 'participant' };
  });
  if (model.direction) losses.add(convertTexts().d2.sequenceDirection);
  const lifeline = (n: D2Shape): string => idOf(ctx, rootOf(n));
  const steps: { order: number; step: StepInput }[] = [];
  const named = new Set<D2Shape>();
  for (const e of model.edges) {
    named.add(e.from).add(e.to);
    if (isNested(e.from) || isNested(e.to)) losses.add(convertTexts().d2.spans);
    if (e.op === '<->') losses.add(convertTexts().d2.bidirectional);
    const [from, to] = e.op === '<-' ? [e.to, e.from] : [e.from, e.to];
    steps.push({ order: e.order, step: { from: lifeline(from), to: lifeline(to), kind: e.dashed ? 'reply' : 'sync', ...(e.label ? { label: e.label } : {}) } });
  }
  for (const n of model.shapes) {
    if (isNested(n) && n.children.size === 0 && !named.has(n)) steps.push({ order: n.order, step: { note: model.displayName(n), over: [lifeline(n)] } });
  }
  return { type: 'sequence', participants, steps: steps.sort((a, b) => a.order - b.order).map((s) => s.step) };
}
