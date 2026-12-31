import type { LocalIcon } from 'oak-format/engine/icons.js';
import type { Imported } from '../index.js';
import {
  archNode,
  guessTech,
  IdPool,
  Losses,
  pick,
  redirectContainerEnds,
  toId,
  type ArchInput,
  type ArchNodeInput,
  type ArchZoneInput,
  type EdgeInput,
} from '../shared.js';
import { STATIC_KINDS, StModel, type StElement, type StRelation } from './model.js';
import { readStatements } from './syntax.js';
import { convertTexts } from '../../i18n/convert.js';

const TAG_ICONS: Readonly<Record<string, LocalIcon>> = {
  database: 'db', 'web browser': 'browser', browser: 'browser', 'mobile app': 'mobile', mobile: 'mobile', queue: 'queue',
  'message queue': 'queue', person: 'user', topic: 'pubsub', 'file system': 'file', bucket: 'bucket', cache: 'cache',
};
const EXTERNAL_TAGS = new Set(['external', 'existing system', 'external system', 'external person']);
const MAX_LINE = 80;

interface Resolved {
  from: StElement;
  to: StElement;
  rel: StRelation;
}

interface Build {
  model: StModel;
  losses: Losses;
  pool: IdPool;
  ids: Map<StElement, string>;
  nodeIds: Set<string>;
  firstNodeOf: Map<string, string | undefined>;
}

export function importStructurizr(text: string): Imported {
  const losses = new Losses();
  const model = new StModel(losses);
  model.read(readStatements(text));
  const statics = model.elements.filter((e) => STATIC_KINDS.has(e.kind));
  const deployment = model.elements.filter((e) => e.kind === 'deploymentNode' || e.kind === 'infrastructureNode');
  if (statics.length === 0 && deployment.length === 0) throw new Error(convertTexts().structurizr.noElements);
  const b: Build = { model, losses, pool: new IdPool(), ids: new Map(), nodeIds: new Set(), firstNodeOf: new Map() };
  const resolved = resolveRelations(model, losses);
  const spec = statics.length > 0 ? staticSpec(b, resolved) : deploymentSpec(b, resolved);
  if (model.title) spec.title = model.title;
  viewLosses(model, losses);
  return { data: spec, losses: losses.list() };
}

function resolveRelations(model: StModel, losses: Losses): Resolved[] {
  const out: Resolved[] = [];
  for (const rel of model.relations) {
    const from = model.lookup(rel.from, rel);
    const to = model.lookup(rel.to, rel);
    if (!from || !to) {
      losses.add(convertTexts().structurizr.missingElement(!from ? rel.from : rel.to));
      continue;
    }
    out.push({ from, to, rel });
  }
  return out;
}

function viewLosses(model: StModel, losses: Losses): void {
  if (model.views.size === 0) return;
  losses.add(convertTexts().structurizr.views([...model.views].join(', ')));
  if (model.views.has('dynamic')) losses.add(convertTexts().structurizr.dynamicViews);
}

const short = (s: string): string => (s.length > MAX_LINE ? `${s.slice(0, MAX_LINE - 1).trimEnd()}…` : s);

function edgeLabel(rel: StRelation): string | undefined {
  const label = [rel.description, rel.technology].filter((s): s is string => !!s && s.trim() !== '').join(' · ');
  return label || undefined;
}

function idFor(b: Build, el: StElement): string {
  const known = b.ids.get(el);
  if (known) return known;
  const base = el.ident ? toId(el.ident.split('.').at(-1) ?? el.ident) : toId(el.name, el.kind);
  const id = b.pool.fresh(base);
  b.ids.set(el, id);
  return id;
}

function iconFor(el: StElement): LocalIcon | undefined {
  if (el.kind === 'person') return 'user';
  for (const tag of el.tags) {
    const icon = pick(TAG_ICONS, tag.toLowerCase());
    if (icon) return icon;
  }
  return undefined;
}

function leaf(b: Build, el: StElement, source: StElement = el): ArchNodeInput {
  const id = idFor(b, el);
  const title = source.name || el.name || id;
  const icon = iconFor(source);
  const node = archNode(id, title, { techText: [source.technology, ...source.tags], ...(icon ? { icon } : {}), ...(source.description ? { lines: [short(source.description)] } : {}) });
  const precise = guessTech(source.technology);
  if (precise) {
    node.tech = precise;
    delete node.icon;
  }
  if (source.technology) node.stereotype = source.technology;
  if (source.external || source.tags.some((t) => EXTERNAL_TAGS.has(t.toLowerCase()))) node.variant = 'ext';
  b.nodeIds.add(id);
  return node;
}

/* ---------- static model: the most detailed level ---------- */

const renderedKids = (el: StElement): StElement[] => el.children.filter((c) => STATIC_KINDS.has(c.kind) || (c.kind === 'group' && hasStatic(c)));

function hasStatic(el: StElement): boolean {
  return el.children.some((c) => STATIC_KINDS.has(c.kind) || (c.kind === 'group' && hasStatic(c)));
}

/** Asked again for each relation of an element, which may hold many others. */
const zoneAnswers = new WeakMap<StElement, boolean>();
function isZone(el: StElement): boolean {
  const known = zoneAnswers.get(el);
  if (known !== undefined) return known;
  const answer = (el.kind === 'group' || el.kind === 'softwareSystem' || el.kind === 'container') && renderedKids(el).length > 0;
  zoneAnswers.set(el, answer);
  return answer;
}

function placeStatic(b: Build, el: StElement, nodes: ArchNodeInput[], zones: ArchZoneInput[]): string | undefined {
  if (!isZone(el)) {
    const node = leaf(b, el);
    nodes.push(node);
    return node.id;
  }
  const id = idFor(b, el);
  const inner: ArchNodeInput[] = [];
  const innerZones: ArchZoneInput[] = [];
  let first: string | undefined;
  for (const c of renderedKids(el)) {
    const placed = placeStatic(b, c, inner, innerZones);
    first ??= placed;
  }
  const zone: ArchZoneInput = { id, title: el.name || id, kind: 'plain', nodes: inner, zones: innerZones };
  if (el.kind === 'container' && el.technology) zone.note = el.technology;
  zones.push(zone);
  b.firstNodeOf.set(id, first);
  return first;
}

function within(el: StElement, ancestor: StElement): boolean {
  for (let e: StElement | undefined = el; e; e = e.parent) if (e === ancestor) return true;
  return false;
}

/** `el` and the static elements around it. */
function staticLine(el: StElement): StElement[] {
  const line: StElement[] = [];
  for (let e: StElement | undefined = el; e; e = e.parent) if (STATIC_KINDS.has(e.kind)) line.push(e);
  return line;
}

/** Tells whether another relation says the same with more detail: it joins things inside the two ends. */
function detailFinder(relations: readonly Resolved[]): (relation: Resolved) => boolean {
  const joined = new Map<StElement, Set<StElement>>();
  for (const { from, to } of relations) joined.set(from, (joined.get(from) ?? new Set<StElement>()).add(to));
  const detailed = new Map<StElement, Set<StElement>>();
  for (const [from, targets] of joined) {
    const outer = staticLine(from).filter((e) => joined.has(e));
    for (const to of targets) {
      const around = staticLine(to);
      for (const a of outer) {
        for (const b of around) {
          if ((a !== from || b !== to) && joined.get(a)?.has(b)) detailed.set(a, (detailed.get(a) ?? new Set<StElement>()).add(b));
        }
      }
    }
  }
  return ({ from, to }) => detailed.get(from)?.has(to) ?? false;
}

function staticSpec(b: Build, resolved: Resolved[]): ArchInput {
  const { model, losses } = b;
  const roots = model.elements.filter((e) => (STATIC_KINDS.has(e.kind) || (e.kind === 'group' && hasStatic(e))) && (!e.parent || (!STATIC_KINDS.has(e.parent.kind) && e.parent.kind !== 'group')));
  const nodes: ArchNodeInput[] = [];
  const zones: ArchZoneInput[] = [];
  for (const el of roots) placeStatic(b, el, nodes, zones);
  if (model.elements.some((e) => (e.kind === 'softwareSystem' || e.kind === 'container') && isZone(e))) {
    losses.add(convertTexts().structurizr.detailLevel);
  }
  const envs = model.elements.filter((e) => e.kind === 'deploymentEnvironment').map((e) => e.name);
  if (envs.length > 0 || model.elements.some((e) => e.kind === 'deploymentNode')) {
    losses.add(convertTexts().structurizr.environments(envs.join(', ') || convertTexts().structurizr.unnamed));
  }
  const usable = resolved.filter((r) => STATIC_KINDS.has(r.from.kind) && STATIC_KINDS.has(r.to.kind));
  const hasDetail = detailFinder(usable);
  let dropped = 0;
  const edges: EdgeInput[] = [];
  for (const r of usable) {
    if ((isZone(r.from) || isZone(r.to)) && hasDetail(r)) {
      dropped++;
      continue;
    }
    const edge: EdgeInput = { from: idFor(b, r.from), to: idFor(b, r.to), kind: 'flow' };
    const label = edgeLabel(r.rel);
    if (label) edge.label = label;
    edges.push(edge);
  }
  if (dropped > 0) losses.add(convertTexts().structurizr.droppedRelations(dropped));
  return { type: 'architecture', nodes, zones, edges: dedupe(redirectContainerEnds(edges, b.nodeIds, b.firstNodeOf, losses)) };
}

function dedupe(edges: EdgeInput[]): EdgeInput[] {
  const seen = new Set<string>();
  return edges.filter((e) => {
    const key = `${e.from}\u0000${e.to}\u0000${e.label ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/* ---------- deployment-only model ---------- */

function placeDeployment(b: Build, el: StElement, nodes: ArchNodeInput[], zones: ArchZoneInput[]): string | undefined {
  if (el.kind === 'containerInstance' || el.kind === 'softwareSystemInstance') {
    const target = b.model.lookup(el.instanceOf ?? '', { from: '', to: '', scope: el.scope, tags: [] });
    const node = leaf(b, el, target ?? el);
    nodes.push(node);
    return node.id;
  }
  const kids = el.children.filter((c) => c.kind === 'deploymentNode' || c.kind === 'infrastructureNode' || c.kind === 'containerInstance' || c.kind === 'softwareSystemInstance');
  if (el.kind === 'infrastructureNode' || kids.length === 0) {
    const node = leaf(b, el);
    nodes.push(node);
    return node.id;
  }
  const id = idFor(b, el);
  const inner: ArchNodeInput[] = [];
  const innerZones: ArchZoneInput[] = [];
  let first: string | undefined;
  for (const c of kids) {
    const placed = placeDeployment(b, c, inner, innerZones);
    first ??= placed;
  }
  const zone: ArchZoneInput = { id, title: el.name || id, kind: 'plain', nodes: inner, zones: innerZones };
  if (el.technology) zone.note = el.technology;
  zones.push(zone);
  b.firstNodeOf.set(id, first);
  return first;
}

function deploymentSpec(b: Build, resolved: Resolved[]): ArchInput {
  const { model, losses } = b;
  const envs = model.elements.filter((e) => e.kind === 'deploymentEnvironment');
  const env = envs[0];
  if (envs.length > 1) losses.add(convertTexts().structurizr.oneEnvironment(env?.name ?? '', envs.slice(1).map((e) => `"${e.name}"`).join(', ')));
  const inEnv = (e: StElement): boolean => !env || within(e, env);
  const roots = model.elements.filter((e) => (e.kind === 'deploymentNode' || e.kind === 'infrastructureNode') && inEnv(e) && (!e.parent || e.parent.kind === 'deploymentEnvironment' || e.parent.kind === 'group'));
  const nodes: ArchNodeInput[] = [];
  const zones: ArchZoneInput[] = [];
  for (const el of roots) placeDeployment(b, el, nodes, zones);
  const edges: EdgeInput[] = [];
  for (const r of resolved) {
    if (!b.ids.has(r.from) || !b.ids.has(r.to)) continue;
    const edge: EdgeInput = { from: idFor(b, r.from), to: idFor(b, r.to), kind: 'flow' };
    const label = edgeLabel(r.rel);
    if (label) edge.label = label;
    edges.push(edge);
  }
  return { type: 'architecture', nodes, zones, edges: dedupe(redirectContainerEnds(edges, b.nodeIds, b.firstNodeOf, losses)) };
}
