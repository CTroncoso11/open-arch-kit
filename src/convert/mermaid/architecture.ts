import type { LocalIcon } from 'oak-format/engine/icons.js';
import type { EdgeKind } from 'oak-format/engine/types.js';
import { assertPieces } from '../growth.js';
import { type ArchInput, type ArchNodeInput, type ArchZoneInput, archNode, type EdgeInput, IdPool, type Losses, pick } from '../shared.js';
import { MermaidStyles } from './class-defs.js';
import { baseFields, decodeText, type MermaidSource, NAME_MAX, oneLine } from './text.js';
import { convertTexts } from '../../i18n/convert.js';

interface Item {
  raw: string;
  title: string;
  icon?: string;
  parent?: string;
}

interface RawEdge {
  from: string;
  to: string;
  kind: EdgeKind;
  label?: string;
}

const BUILTIN: Record<string, LocalIcon> = { cloud: 'cloud', database: 'db', disk: 'bucket', internet: 'network', server: 'server' };

const DECL = /^(group|service)\s+([\w-]+)\s*(?:\(([^)]*)\))?\s*(?:\[([^\]]*)\])?\s*(?:in\s+([\w-]+))?\s*$/;
const JUNCTION = /^junction\s+([\w-]+)\s*(?:in\s+([\w-]+))?\s*$/;
const NAME = String.raw`([\w-]{1,${NAME_MAX}})(\{group\})?`;
const EDGE = new RegExp(String.raw`^${NAME}\s*(?::([LRTB]))?\s*(<)?-(?:\[([^\]]*)\])?-(>)?\s*(?:([LRTB]):)?\s*${NAME}\s*(?::\s*(.*))?$`);

/** What is inside each group; nothing for the ones at the top. */
function byParent(items: Iterable<Item>): Map<string | undefined, Item[]> {
  const inside = new Map<string | undefined, Item[]>();
  for (const item of items) {
    const known = inside.get(item.parent);
    if (known) known.push(item);
    else inside.set(item.parent, [item]);
  }
  return inside;
}

/** Groups that are inside each other have no place in the drawing: the last link of the circle goes, and all of them stay. */
function openCycles(groups: ReadonlyMap<string, Item>, losses: Losses): void {
  const placed = new Set<Item>();
  for (const group of groups.values()) {
    const path = new Set<Item>();
    let inner = group;
    for (let at: Item | undefined = group; at && !placed.has(at); at = groups.get(at.parent ?? '')) {
      if (path.has(at)) {
        losses.add(convertTexts().architecture.groupCycle(inner.raw, at.raw));
        delete inner.parent;
        break;
      }
      path.add(at);
      inner = at;
    }
    for (const each of path) placed.add(each);
  }
}

export function importArchitecture(src: MermaidSource, losses: Losses): ArchInput {
  const groups = new Map<string, Item>();
  const services = new Map<string, Item>();
  const junctions = new Set<string>();
  const edges: RawEdge[] = [];

  const styles = new MermaidStyles(losses);
  let title = src.title;
  for (const { text } of src.lines) {
    const line = text.trim();
    if (!line) continue;
    const t = /^title\s+(.+)$/.exec(line);
    if (t?.[1]) {
      title = oneLine(decodeText(t[1]));
      continue;
    }
    const d = DECL.exec(line);
    if (d) {
      const raw = d[2] ?? '';
      const item: Item = { raw, title: d[4] !== undefined ? oneLine(decodeText(d[4])) : raw };
      if (d[3]) item.icon = d[3].trim();
      if (d[5]) item.parent = d[5];
      (d[1] === 'group' ? groups : services).set(raw, item);
      continue;
    }
    const j = JUNCTION.exec(line);
    if (j) {
      junctions.add(j[1] ?? '');
      continue;
    }
    const e = EDGE.exec(line);
    if (e) {
      const left = e[4] !== undefined;
      const right = e[6] !== undefined;
      if (e[2] || e[9]) losses.add(convertTexts().architecture.groupEdges);
      if (e[3] || e[7]) losses.add(convertTexts().architecture.sides);
      let from = e[1] ?? '';
      let to = e[8] ?? '';
      if (left && !right) [from, to] = [to, from];
      const edge: RawEdge = { from, to, kind: left && right ? 'both' : left || right ? 'flow' : 'plain' };
      const label = oneLine(decodeText(e[5] ?? e[10] ?? ''));
      if (label) edge.label = label;
      edges.push(edge);
      continue;
    }
    if (!styles.read(line)) losses.skipped(line);
  }

  const collapsed = collapseJunctions(edges, junctions, losses);
  const pool = new IdPool();
  const ids = new Map<string, string>();
  for (const raw of [...groups.keys(), ...services.keys()]) ids.set(raw, pool.id(raw));
  const idOf = (raw: string): string => ids.get(raw) ?? pool.id(raw);

  const node = (s: Item): ArchNodeInput => {
    const id = idOf(s.raw);
    const iconName = s.icon ?? '';
    const builtin = pick(BUILTIN, iconName.toLowerCase());
    const external = iconName.includes(':') ? iconName.slice(iconName.indexOf(':') + 1).replace(/[-_]+/g, ' ') : undefined;
    const n = archNode(id, s.title, { techText: [external], ...(builtin ? { icon: builtin } : {}) });
    if (iconName && !builtin && !n.tech) losses.add(convertTexts().architecture.unknownIcon(iconName));
    return { ...n, ...styles.box(s.raw) };
  };

  for (const s of services.values()) {
    if (s.parent && !groups.has(s.parent)) {
      losses.add(convertTexts().architecture.unknownGroup(s.raw, s.parent));
      delete s.parent;
    }
  }
  openCycles(groups, losses);
  const servicesIn = byParent(services.values());
  const groupsIn = byParent(groups.values());
  const zone = (g: Item): ArchZoneInput => {
    if (g.icon) losses.add(convertTexts().architecture.groupIcons);
    const z: ArchZoneInput = { id: idOf(g.raw), title: g.title };
    const nodes = (servicesIn.get(g.raw) ?? []).map(node);
    const zones = (groupsIn.get(g.raw) ?? []).filter((c) => c !== g).map(zone);
    if (nodes.length > 0) z.nodes = nodes;
    if (zones.length > 0) z.zones = zones;
    return z;
  };

  const topNodes = (servicesIn.get(undefined) ?? []).map(node);
  const topZones = [...groups.values()].filter((g) => g.parent === undefined || !groups.has(g.parent)).map(zone);
  for (const e of collapsed) {
    for (const end of [e.from, e.to]) {
      if (!services.has(end) && !groups.has(end)) {
        losses.add(convertTexts().architecture.createdService(end));
        const s: Item = { raw: end, title: end };
        services.set(end, s);
        topNodes.push(node(s));
      }
    }
  }
  if (services.size === 0) throw new Error(convertTexts().architecture.noServices);

  const outEdges: EdgeInput[] = collapsed.flatMap((e) => {
    if (groups.has(e.from) || groups.has(e.to)) {
      losses.add(convertTexts().architecture.groupEnd(e.from, e.to));
      return [];
    }
    const out: EdgeInput = { from: idOf(e.from), to: idOf(e.to) };
    if (e.kind !== 'flow') out.kind = e.kind;
    if (e.label) out.label = e.label;
    return [out];
  });

  const spec: ArchInput = { type: 'architecture', ...baseFields(src), ...styles.definitions(), edges: outEdges };
  styles.report();
  if (title) spec.title = title;
  if (topNodes.length > 0) spec.nodes = topNodes;
  if (topZones.length > 0) spec.zones = topZones;
  return spec;
}

/** Junctions have no counterpart: each one is replaced by direct connections between its neighbours. */
function collapseJunctions(edges: RawEdge[], junctions: ReadonlySet<string>, losses: Losses): RawEdge[] {
  if (junctions.size === 0) return edges;
  losses.add(convertTexts().architecture.junctions);
  const current = new Set<RawEdge>();
  const touchingOf = new Map([...junctions].map((j) => [j, new Set<RawEdge>()]));
  const keep = (added: RawEdge[]): void => {
    for (const e of added) {
      current.add(e);
      for (const end of [e.from, e.to]) touchingOf.get(end)?.add(e);
    }
  };
  const drop = (e: RawEdge): void => {
    current.delete(e);
    for (const end of [e.from, e.to]) touchingOf.get(end)?.delete(e);
  };
  keep(edges);
  for (const j of junctions) {
    const touching = [...(touchingOf.get(j) ?? [])];
    touching.forEach(drop);
    const ins = touching.filter((e) => e.to === j && e.kind === 'flow').map((e) => e.from);
    const outs = touching.filter((e) => e.from === j && e.kind === 'flow').map((e) => e.to);
    const loose = touching.filter((e) => e.kind !== 'flow').map((e) => (e.from === j ? e.to : e.from));
    const added: RawEdge[] = [];
    if (ins.length > 0 && outs.length > 0) {
      assertPieces(current.size + ins.length * outs.length);
      for (const a of ins) for (const b of outs) if (a !== b) added.push({ from: a, to: b, kind: 'flow' });
      for (const l of loose) added.push({ from: ins[0] ?? l, to: l, kind: 'plain' });
    } else {
      const all = [...ins, ...outs, ...loose];
      const [hub, ...others] = all;
      const kind: EdgeKind = ins.length > 0 || outs.length > 0 ? 'flow' : 'plain';
      for (const o of others) if (hub !== undefined && hub !== o) added.push({ from: hub, to: o, kind });
    }
    keep(added);
  }
  return [...current];
}
