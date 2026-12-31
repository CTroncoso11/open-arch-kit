import { drawIn } from 'oak-format/engine/render/lang.js';
import { TECH } from 'oak-format/engine/tech.js';
import { readDiagram } from 'oak-format/engine/read-diagram.js';
import { LINK_TEXT, edgeFor, nodeFor, visibleParts, type EdgeInput, type NodeInput, type ZoneInput } from './emit.js';
import { evidenceRef, uniqueId, type DiscoveredLink, type DiscoveredPart, type Discovery, type Evidence, type LinkLabel } from './model.js';
import type { ArchInput } from '../convert/shared.js';

/** Differences between a diagram and the code. Links are given by part `source`, not by node id. */
export interface DriftReport {
  missing: DiscoveredPart[];
  gone: { id: string; title: string; source: string }[];
  changed: { id: string; source: string; diagram?: string; code?: string }[];
  newLinks: { from: string; to: string; label: LinkLabel; evidence: Evidence[] }[];
  goneLinks: { from: string; to: string }[];
  clean: boolean;
}

type SourcedNode = NodeInput & { source: string };

const pairKey = (a: string, b: string): string => `${a}\u0000${b}`;
const anyWay = (a: string, b: string): string => (a < b ? pairKey(a, b) : pairKey(b, a));

function eachZone(zones: ZoneInput[] | undefined, visit: (zone: ZoneInput) => void): void {
  for (const zone of zones ?? []) {
    visit(zone);
    eachZone(zone.zones, visit);
  }
}

function allNodes(spec: ArchInput): NodeInput[] {
  const nodes = [...(spec.nodes ?? [])];
  eachZone(spec.zones, (zone) => nodes.push(...(zone.nodes ?? [])));
  return nodes;
}

/** Diagram nodes made by `discover` (they carry `source`), by source; hand-made nodes are left out. */
function sourcedNodes(spec: ArchInput): Map<string, SourcedNode> {
  const map = new Map<string, SourcedNode>();
  for (const node of allNodes(spec)) {
    if (node.source !== undefined && !map.has(node.source)) map.set(node.source, { ...node, source: node.source });
  }
  return map;
}

function computeDrift(spec: ArchInput, d: Discovery): DriftReport {
  const nodes = sourcedNodes(spec);
  const sourceOfId = new Map([...nodes.values()].map((n) => [n.id, n.source]));
  const parts = new Map(d.parts.map((p) => [p.source, p]));
  const partSource = new Map(d.parts.map((p) => [p.id, p.source]));
  const edges = new Set(spec.edges.flatMap((e) => [pairKey(e.from, e.to), pairKey(e.to, e.from)]));
  const linked = new Set(d.links.map((l) => anyWay(partSource.get(l.from) ?? '', partSource.get(l.to) ?? '')));

  const missing = visibleParts(d).filter((p) => !nodes.has(p.source));
  const gone = [...nodes.values()]
    .filter((n) => !parts.has(n.source))
    .map((n) => ({ id: n.id, title: n.title ?? (n.tech !== undefined ? TECH.get(n.tech)?.title : undefined) ?? n.id, source: n.source }));
  const changed = [...nodes.values()].flatMap((n): DriftReport['changed'] => {
    const part = parts.get(n.source);
    if (!part || part.tech === n.tech) return [];
    return [{ id: n.id, source: n.source, ...(n.tech !== undefined && { diagram: n.tech }), ...(part.tech !== undefined && { code: part.tech }) }];
  });
  const newLinks = d.links.flatMap((l): DriftReport['newLinks'] => {
    const from = partSource.get(l.from);
    const to = partSource.get(l.to);
    const a = from === undefined ? undefined : nodes.get(from);
    const b = to === undefined ? undefined : nodes.get(to);
    if (!a || !b || from === undefined || to === undefined || edges.has(pairKey(a.id, b.id))) return [];
    return [{ from, to, label: l.label, evidence: l.evidence }];
  });
  const goneLinks = spec.edges.flatMap((e): DriftReport['goneLinks'] => {
    const from = sourceOfId.get(e.from);
    const to = sourceOfId.get(e.to);
    return from === undefined || to === undefined || linked.has(anyWay(from, to)) ? [] : [{ from, to }];
  });
  const clean = missing.length + gone.length + changed.length + newLinks.length + goneLinks.length === 0;
  return { missing, gone, changed, newLinks, goneLinks, clean };
}

/** Compares a diagram (raw JSON, validated with `readDiagram`) with what `discover` found. Nodes without `source` are ignored. */
export function driftReport(diagram: ArchInput, d: Discovery): DriftReport {
  readDiagram(diagram);
  return computeDrift(diagram, d);
}

function linkBetween(d: Discovery, from: string, to: string): DiscoveredLink | undefined {
  const sourceOf = new Map(d.parts.map((p) => [p.id, p.source]));
  const match = (l: DiscoveredLink, a: string, b: string): boolean => sourceOf.get(l.from) === a && sourceOf.get(l.to) === b;
  return d.links.find((l) => match(l, from, to)) ?? d.links.find((l) => match(l, to, from));
}

/**
 * The diagram updated to match the code. Hand-made nodes, titles, zones, styles and positions of kept nodes stay as they
 * were. When not all the code was read (`d.truncated`), it only adds: what it did not see may still be there.
 */
export const applyDrift = (raw: ArchInput, d: Discovery): ArchInput => drawIn(raw.lang, () => withDrift(raw, d));

function withDrift(raw: ArchInput, d: Discovery): ArchInput {
  readDiagram(raw);
  const out = structuredClone(raw);
  const all = computeDrift(out, d);
  const report = d.truncated ? { ...all, gone: [], goneLinks: [], changed: all.changed.filter((c) => c.code !== undefined) } : all;
  const goneSources = new Set(report.gone.map((g) => g.source));
  const techBySource = new Map(report.changed.map((c) => [c.source, c.code]));
  const partBySource = new Map(d.parts.map((p) => [p.source, p]));
  const removed = new Set<string>();

  const update = (nodes: NodeInput[] | undefined): NodeInput[] | undefined =>
    nodes
      ?.filter((n) => {
        const gone = n.source !== undefined && goneSources.has(n.source);
        if (gone) removed.add(n.id);
        return !gone;
      })
      .map((n) => {
        if (n.source === undefined || !techBySource.has(n.source)) return n;
        const { tech: _old, ...rest } = n;
        const tech = techBySource.get(n.source);
        return tech !== undefined ? { ...rest, tech } : { ...rest, title: n.title ?? partBySource.get(n.source)?.title ?? n.id };
      });
  if (out.nodes) out.nodes = update(out.nodes);
  eachZone(out.zones, (zone) => {
    if (zone.nodes) zone.nodes = update(zone.nodes);
  });
  const goneLinks = new Set(report.goneLinks.map((l) => pairKey(l.from, l.to)));
  const sourceOfId = new Map([...sourcedNodes(out).values()].map((n) => [n.id, n.source]));
  out.edges = out.edges.filter((e) => {
    if (removed.has(e.from) || removed.has(e.to)) return false;
    const from = sourceOfId.get(e.from);
    const to = sourceOfId.get(e.to);
    return from === undefined || to === undefined || !goneLinks.has(pairKey(from, to));
  });
  if (out.positions) for (const id of removed) delete out.positions[id];

  const taken = new Set(allNodes(out).map((n) => n.id));
  eachZone(out.zones, (zone) => taken.add(zone.id));
  for (const part of report.missing) {
    const node = nodeFor(part, uniqueId(part.id, taken));
    const zone = part.group === undefined ? undefined : zoneOfGroup(out, part.group, partBySource);
    if (zone) zone.nodes = [...(zone.nodes ?? []), node];
    else out.nodes = [...(out.nodes ?? []), node];
  }

  const nodes = sourcedNodes(out);
  for (const link of computeDrift(out, d).newLinks) {
    const from = nodes.get(link.from);
    const to = nodes.get(link.to);
    if (from && to) out.edges.push(edgeFor(link, from.id, to.id));
  }
  const ids = new Map([...nodes.values()].map((n) => [n.id, n.source]));
  out.edges = out.edges.map((e): EdgeInput => {
    const from = ids.get(e.from);
    const to = ids.get(e.to);
    const link = from === undefined || to === undefined ? undefined : linkBetween(d, from, to);
    return link ? { ...e, evidence: link.evidence.map(evidenceRef) } : e;
  });
  return out;
}

function zoneOfGroup(spec: ArchInput, group: string, parts: Map<string, DiscoveredPart>): ZoneInput | undefined {
  let found: ZoneInput | undefined;
  eachZone(spec.zones, (zone) => {
    if (!found && (zone.nodes ?? []).some((n) => n.source !== undefined && parts.get(n.source)?.group === group)) found = zone;
  });
  return found;
}

const techName = (tech: string | undefined): string => (tech === undefined ? 'sin tecnología' : tech);
const firstRef = (list: Evidence[]): string => (list[0] ? ` — ${evidenceRef(list[0])}` : '');

/** The report as Spanish text, one line per difference. */
export function formatDrift(r: DriftReport): string {
  if (r.clean) return 'Sin diferencias: el diagrama coincide con el código.';
  const total = r.missing.length + r.gone.length + r.changed.length + r.newLinks.length + r.goneLinks.length;
  return [
    `Diferencias entre el diagrama y el código (${total}):`,
    ...r.missing.map((p) => `+ falta en el diagrama: ${p.source} (${p.title})${firstRef(p.evidence)}`),
    ...r.gone.map((g) => `- ya no está en el código: ${g.source} (${g.title}, nodo "${g.id}")`),
    ...r.changed.map((c) => `~ tecnología distinta en ${c.source}: diagrama ${techName(c.diagram)}, código ${techName(c.code)}`),
    ...r.newLinks.map((l) => `+ conexión nueva: ${l.from} → ${l.to} (${LINK_TEXT[l.label]})${firstRef(l.evidence)}`),
    ...r.goneLinks.map((l) => `- conexión sin respaldo en el código: ${l.from} → ${l.to}`),
  ].join('\n');
}
