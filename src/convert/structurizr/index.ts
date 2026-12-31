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
  type EdgeInput,
} from '../shared.js';
import { STATIC_KINDS, StModel, type StElement, type StRelation } from './model.js';
import { ZoneTree } from '../zone-tree.js';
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
}

export function importStructurizr(text: string): Imported {
  const losses = new Losses();
  const model = new StModel(losses);
  model.read(readStatements(text));
  const statics = model.elements.filter((e) => STATIC_KINDS.has(e.kind));
  const deployment = model.elements.filter((e) => e.kind === 'deploymentNode' || e.kind === 'infrastructureNode');
  if (statics.length === 0 && deployment.length === 0) throw new Error(convertTexts().structurizr.noElements);
  const b: Build = { model, losses, pool: new IdPool(), ids: new Map() };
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

function leaf(id: string, source: StElement, ownName = source.name): ArchNodeInput {
  const title = source.name || ownName || id;
  const icon = iconFor(source);
  const node = archNode(id, title, { techText: [source.technology, ...source.tags], ...(icon ? { icon } : {}), ...(source.description ? { lines: [short(source.description)] } : {}) });
  const precise = guessTech(source.technology);
  if (precise) {
    node.tech = precise;
    delete node.icon;
  }
  if (source.technology) node.stereotype = source.technology;
  if (source.external || source.tags.some((t) => EXTERNAL_TAGS.has(t.toLowerCase()))) node.variant = 'ext';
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

const staticTree = (b: Build): ZoneTree<StElement> =>
  new ZoneTree({
    idOf: (el) => idFor(b, el),
    isZone,
    childrenOf: renderedKids,
    leaf: (el, id) => leaf(id, el),
    zone: (el, id) => ({ title: el.name || id, kind: 'plain', ...(el.kind === 'container' && el.technology && { note: el.technology }) }),
  });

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
  const tree = staticTree(b);
  for (const el of roots) tree.add(el);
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
  return { type: 'architecture', nodes: tree.nodes, zones: tree.zones, edges: dedupe(redirectContainerEnds(edges, tree.nodeIds, tree.firstNodeOf, losses)) };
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

const DEPLOYED: ReadonlySet<StElement['kind']> = new Set(['deploymentNode', 'infrastructureNode', 'containerInstance', 'softwareSystemInstance']);

/** What is drawn inside of a deployment node or of a group of them. */
const deployedKids = (el: StElement): StElement[] => el.children.filter((c) => DEPLOYED.has(c.kind) || hasDeployed(c));

function hasDeployed(el: StElement): boolean {
  return el.kind === 'group' && el.children.some((c) => DEPLOYED.has(c.kind) || hasDeployed(c));
}

const deploymentTree = (b: Build): ZoneTree<StElement> =>
  new ZoneTree({
    idOf: (el) => idFor(b, el),
    isZone: (el) => (el.kind === 'deploymentNode' || el.kind === 'group') && deployedKids(el).length > 0,
    childrenOf: deployedKids,
    leaf: (el, id) => {
      const target = el.instanceOf === undefined ? undefined : b.model.lookup(el.instanceOf, { from: '', to: '', scope: el.scope, tags: [] });
      return leaf(id, target ?? el, el.name);
    },
    zone: (el, id) => ({ title: el.name || id, kind: 'plain', ...(el.technology && { note: el.technology }) }),
  });

function deploymentSpec(b: Build, resolved: Resolved[]): ArchInput {
  const { model, losses } = b;
  const envs = model.elements.filter((e) => e.kind === 'deploymentEnvironment');
  const env = envs[0];
  if (envs.length > 1) losses.add(convertTexts().structurizr.oneEnvironment(env?.name ?? '', envs.slice(1).map((e) => `"${e.name}"`).join(', ')));
  const inEnv = (e: StElement): boolean => !env || within(e, env);
  const roots = model.elements.filter((e) => (e.kind === 'deploymentNode' || e.kind === 'infrastructureNode' || hasDeployed(e)) && inEnv(e) && (!e.parent || e.parent.kind === 'deploymentEnvironment'));
  const tree = deploymentTree(b);
  for (const el of roots) tree.add(el);
  const edges: EdgeInput[] = [];
  for (const r of resolved) {
    if (!b.ids.has(r.from) || !b.ids.has(r.to)) continue;
    const edge: EdgeInput = { from: idFor(b, r.from), to: idFor(b, r.to), kind: 'flow' };
    const label = edgeLabel(r.rel);
    if (label) edge.label = label;
    edges.push(edge);
  }
  return { type: 'architecture', nodes: tree.nodes, zones: tree.zones, edges: dedupe(redirectContainerEnds(edges, tree.nodeIds, tree.firstNodeOf, losses)) };
}
