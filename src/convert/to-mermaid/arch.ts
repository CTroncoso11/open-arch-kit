import type { ArchNode, ArchSpec, ArchZone } from 'oak-format/engine/types.js';
import type { Losses } from '../shared.js';
import { type MermaidLook, hasBoxStyle, hasLinkStyle } from './class-defs.js';
import { MermaidIds, type LookMode, baseLosses, edgeStyleLosses, frontMatter, indent, paintLoss, quote, statusLoss, joinLines } from './common.js';
import { writeFlowchart, type FlowchartGroup } from './flow.js';
import { flowchartLinks } from './links.js';
import { convertTexts } from '../../i18n/convert.js';

type BetaIcon = 'database' | 'disk' | 'internet' | 'cloud' | 'server';

const ICON_WORDS: [BetaIcon, string[]][] = [
  ['database', ['db', 'postgres', 'mysql', 'mariadb', 'sqlserver', 'oracle', 'mongodb', 'cloudsql', 'rds', 'aurora', 'dynamodb', 'firestore', 'spanner', 'bigtable', 'cosmosdb', 'sql', 'alloydb', 'cassandra', 'sqlite', 'cockroach', 'warehouse', 'bigquery', 'redshift', 'snowflake', 'base de datos']],
  ['disk', ['bucket', 'gcs', 's3', 'blob', 'file', 'storage', 'minio', 'objetos']],
  ['internet', ['user', 'browser', 'mobile', 'cdn', 'network', 'cloudflare', 'cloudfront', 'frontdoor']],
  ['cloud', ['cloud', 'googlecloud']],
];

const NATIVE_ICONS = new Set(['db', 'server', 'cloud', 'bucket', 'network']);

function betaIcon(n: ArchNode): BetaIcon {
  const icon = n.icon ?? '';
  if (icon === 'cloud' || icon === 'si:googlecloud') return 'cloud';
  const haystack = `${icon} ${n.stereotype ?? ''}`.toLowerCase();
  const words = haystack.split(/[^a-z0-9]+/).filter(Boolean);
  for (const [beta, keys] of ICON_WORDS) {
    if (beta === 'cloud') continue;
    if (keys.some((k) => (k.includes(' ') ? haystack.includes(k) : words.some((w) => w === k || w.startsWith(k))))) return beta;
  }
  return 'server';
}

const betaTitle = (s: string): string => s.replace(/[[\]()]/g, '').replace(/\s+/g, ' ').trim();

function nodeLosses(n: ArchNode, losses: Losses, keepsLines: boolean, mode: LookMode): void {
  if (!keepsLines && n.lines.length > 0) losses.add(convertTexts().toArchitecture.lines);
  if (n.stereotype !== undefined) losses.add(convertTexts().toArchitecture.stereotype);
  if (n.variant !== 'default') losses.add(convertTexts().toArchitecture.variant);
  if (n.box3d) losses.add(convertTexts().toArchitecture.box3d);
  statusLoss(n.status, losses);
  paintLoss(n, losses, mode);
  if (n.source !== undefined) losses.add(convertTexts().toArchitecture.source);
}

function allIds(spec: ArchSpec): string[] {
  const ids = spec.nodes.map((n) => n.id);
  const walk = (z: ArchZone): void => {
    ids.push(z.id, ...z.nodes.map((n) => n.id));
    z.zones.forEach(walk);
  };
  spec.zones.forEach(walk);
  return ids;
}

const allNodes = (spec: ArchSpec): ArchNode[] => {
  const inZone = (z: ArchZone): ArchNode[] => [...z.nodes, ...z.zones.flatMap(inZone)];
  return [...spec.nodes, ...spec.zones.flatMap(inZone)];
};

function asFlowchart(spec: ArchSpec, losses: Losses, look: MermaidLook): string {
  const ids = new MermaidIds(allIds(spec), ['end']);
  const def = (n: ArchNode): string => {
    nodeLosses(n, losses, true, look.mode);
    if (n.icon !== undefined) losses.add(convertTexts().toMermaid.nodeIcons);
    return `${ids.get(n.id)}[${quote([n.title, ...n.lines].join('\n') || ' ')}]`;
  };
  const group = (z: ArchZone): FlowchartGroup => {
    if (z.note !== undefined) losses.add(convertTexts().toMermaid.zoneNotes);
    return { id: ids.get(z.id), title: z.title, defs: z.nodes.map(def), groups: z.zones.map(group) };
  };
  const loose = spec.nodes.map(def);
  const groups = spec.zones.map(group);
  const { links, styles } = flowchartLinks(spec.edges, ids, losses, look.mode);
  ids.report(losses);
  return writeFlowchart(spec.title, spec.direction, loose, groups, [...links, ...look.lines(ids, losses), ...styles]);
}

function asBeta(spec: ArchSpec, losses: Losses, look: MermaidLook): string {
  const ids = new MermaidIds(allIds(spec));
  const out = [...frontMatter(spec.title), 'architecture-beta'];
  const service = (n: ArchNode, zone: string | undefined): void => {
    nodeLosses(n, losses, false, look.mode);
    if (n.icon !== undefined && !NATIVE_ICONS.has(n.icon)) losses.add(convertTexts().toArchitecture.techIcons);
    out.push(`${indent(1)}service ${ids.get(n.id)}(${betaIcon(n)})[${betaTitle(n.title) || ids.get(n.id)}]${zone ? ` in ${zone}` : ''}`);
  };
  const group = (z: ArchZone, parent: string | undefined): void => {
    if (z.note !== undefined) losses.add(convertTexts().toMermaid.zoneNotes);
    const id = ids.get(z.id);
    out.push(`${indent(1)}group ${id}(cloud)[${betaTitle(z.title) || id}]${parent ? ` in ${parent}` : ''}`);
    for (const n of z.nodes) service(n, id);
    for (const child of z.zones) group(child, id);
  };
  for (const n of spec.nodes) service(n, undefined);
  for (const z of spec.zones) group(z, undefined);
  edgeStyleLosses(spec.edges, losses, look.mode);
  const [out1, in1] = spec.direction === 'down' ? ['B', 'T'] : ['R', 'L'];
  for (const e of spec.edges) {
    let arrow = '-->';
    if (e.kind === 'plain') arrow = '--';
    else if (e.kind === 'both') arrow = '<-->';
    else if (e.kind !== 'flow') losses.add(convertTexts().toArchitecture.edgeKind(e.kind));
    out.push(`${indent(1)}${ids.get(e.from)}:${out1} ${arrow} ${in1}:${ids.get(e.to)}`);
  }
  ids.report(losses);
  return joinLines(out);
}

/** architecture-beta has no styles: what the boxes say goes in a flowchart, and what the connections say too in a file with styles. */
const needsStyles = (spec: ArchSpec, { mode }: MermaidLook): boolean => mode !== 'none' && (allNodes(spec).some((n) => hasBoxStyle(n, mode)) || (mode === 'styles' && spec.edges.some(hasLinkStyle)));

export function archToMermaid(spec: ArchSpec, losses: Losses, look: MermaidLook): string {
  baseLosses(spec, losses, true, look.mode);
  if (spec.edges.some((e) => e.evidence?.length)) losses.add(convertTexts().toArchitecture.evidence);
  const labelled = spec.edges.some((e) => e.label);
  if (!labelled && !needsStyles(spec, look)) return asBeta(spec, losses, look);
  losses.add(labelled ? convertTexts().toArchitecture.asFlowchart : convertTexts().mermaidStyles.asFlowchart);
  return asFlowchart(spec, losses, look);
}
