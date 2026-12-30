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
  type EdgeInput,
  type ErInput,
  type FlowInput,
  type FlowLaneInput,
  type FlowNodeInput,
  type SequenceInput,
} from '../shared.js';
import { D2Model, keyOf, type D2Shape } from './model.js';
import { readD2 } from './reader.js';
import { convertTexts } from '../../i18n/convert.js';
import type { StepInput } from '../mermaid/sequence.js';

type ColumnKey = 'pk' | 'fk' | 'uk';
type EdgeKind = NonNullable<EdgeInput['kind']>;
type ParticipantKind = 'participant' | 'actor' | 'database' | 'queue';

interface Row {
  name: string;
  type?: string;
  key?: ColumnKey;
}

const SHAPE_ICONS: Readonly<Record<string, LocalIcon>> = {
  cylinder: 'db', stored_data: 'db', sql_table: 'db', queue: 'queue', person: 'user', 'c4-person': 'user',
  cloud: 'cloud', page: 'file', document: 'file', package: 'layers', hexagon: 'gear',
};
const BOX_SHAPES = new Set(['rectangle', 'square']);
const ARCH_SHAPES = new Set(['cylinder', 'stored_data', 'sql_table', 'queue', 'person', 'c4-person', 'cloud']);

/** The words of `constraint` that make a key; the short ones are common in hand-written files. */
const KEY_WORDS: Readonly<Record<string, ColumnKey>> = { primary_key: 'pk', pk: 'pk', foreign_key: 'fk', fk: 'fk', unique: 'uk', unq: 'uk', uk: 'uk' };
const PARTICIPANT_KINDS: Readonly<Record<string, ParticipantKind>> = { person: 'actor', 'c4-person': 'actor', cylinder: 'database', queue: 'queue' };

export function importD2(text: string): Imported {
  const losses = new Losses();
  const { statements, problems } = readD2(text.replace(/\r\n?/g, '\n'));
  for (const problem of problems) losses.add(problem);
  const model = new D2Model(losses);
  model.read(statements);
  model.extractTitle();
  if (model.shapes.size === 0) throw new Error(convertTexts().d2.noShapes);
  const rows = foldTables(model, losses);
  const ctx: Ctx = { model, ids: assignIds(model), rows, losses };
  const spec = model.sequence ? toSequence(ctx) : isEr(model) ? toEr(ctx) : isFlow(model) ? toFlow(ctx) : toArch(ctx);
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

function keyOfRow(constraints: readonly string[]): ColumnKey | undefined {
  for (const word of constraints) {
    const key = pick(KEY_WORDS, word.toLowerCase());
    if (key) return key;
  }
  return undefined;
}

/** Children of `sql_table` shapes are rows, not shapes; connections to a row join its table. */
function foldTables(model: D2Model, losses: Losses): Map<D2Shape, Row[]> {
  const rows = new Map<D2Shape, Row[]>();
  for (const table of model.shapes) {
    if (table.shape !== 'sql_table') continue;
    const columns = [...table.children.values()];
    rows.set(table, columns.map((c): Row => {
      const key = keyOfRow(c.constraints);
      return { name: c.name, ...(c.label ? { type: c.label } : {}), ...(key ? { key } : {}) };
    }));
    for (const c of columns) model.remove(c);
  }
  if (rows.size === 0) return rows;
  const tableOf = (end: D2Shape): D2Shape => {
    for (let up = end.parent; up; up = up.parent) if (up.shape === 'sql_table') return up;
    return end;
  };
  for (const e of model.edges) {
    const from = tableOf(e.from);
    const to = tableOf(e.to);
    if (from === e.from && to === e.to) continue;
    e.from = from;
    e.to = to;
    losses.add(convertTexts().d2.tableColumnEdges);
  }
  return rows;
}

const isNested = (shape: D2Shape): boolean => shape.parent?.parent !== undefined;

function rootOf(shape: D2Shape): D2Shape {
  let root = shape;
  while (root.parent?.parent) root = root.parent;
  return root;
}

function isEr(model: D2Model): boolean {
  const roots = model.roots;
  return roots.length > 0 && roots.every((r) => r.shape === 'sql_table');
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
  return ctx.model.edges.map((e) => {
    const reversed = e.op === '<-';
    const kind: EdgeKind = e.op === '<->' ? 'both' : e.op === '--' ? 'plain' : e.dashed ? 'ret' : 'flow';
    const edge: EdgeInput = { from: idOf(ctx, reversed ? e.to : e.from), to: idOf(ctx, reversed ? e.from : e.to), kind };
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
  const shapeIcon = n.shape ? SHAPE_ICONS[n.shape] : undefined;
  const rows = ctx.rows.get(n);
  const node = archNode(id, title, { ...(shapeIcon ? { icon: shapeIcon } : {}), ...(rows && rows.length > 0 ? { lines: rows.map((r) => (r.type ? `${r.name}: ${r.type}` : r.name)) } : {}) });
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

function toEr(ctx: Ctx): ErInput {
  const { model } = ctx;
  const entities = model.roots.map((n) => {
    const id = idOf(ctx, n);
    const label = model.displayName(n);
    const columns = (ctx.rows.get(n) ?? []).map((r) => ({ name: r.name, ...(r.type ? { type: r.type } : {}), ...(r.key ? { key: r.key } : {}) }));
    return { id, ...(label !== id ? { label } : {}), columns };
  });
  const relations: NonNullable<ErInput['relations']> = [];
  for (const e of edgeInputs(ctx)) {
    if (e.from === e.to) continue;
    relations.push({ from: e.from, to: e.to, ...(e.label ? { label: e.label } : {}) });
  }
  if (relations.length > 0) ctx.losses.add(convertTexts().d2.noCardinality);
  return { type: 'er', entities, relations };
}

function toSequence(ctx: Ctx): SequenceInput {
  const { model, losses } = ctx;
  const participants = model.roots.map((n) => {
    const id = idOf(ctx, n);
    const label = model.displayName(n);
    return { id, ...(label !== id ? { label } : {}), kind: pick(PARTICIPANT_KINDS, n.shape ?? '') ?? 'participant' };
  });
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
