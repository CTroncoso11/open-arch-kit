import type { Direction, FlowNode, FlowSpec } from 'oak-format/engine/types.js';
import type { Losses } from '../shared.js';
import type { MermaidLook } from './class-defs.js';
import { MermaidIds, baseLosses, frontMatter, indent, paintLoss, quote, statusLoss, joinLines } from './common.js';
import { flowchartLinks } from './links.js';
import { convertTexts } from '../../i18n/convert.js';

export interface FlowchartGroup {
  id: string;
  title: string;
  defs: string[];
  groups: FlowchartGroup[];
}

export function writeFlowchart(title: string | undefined, direction: Direction | undefined, loose: string[], groups: FlowchartGroup[], edges: string[]): string {
  const out = [...frontMatter(title), `flowchart ${direction === 'right' ? 'LR' : 'TD'}`];
  out.push(...loose.map((d) => `${indent(1)}${d}`));
  const writeGroup = (g: FlowchartGroup, depth: number): void => {
    out.push(`${indent(depth)}subgraph ${g.id}[${quote(g.title)}]`);
    out.push(...g.defs.map((d) => `${indent(depth + 1)}${d}`));
    for (const child of g.groups) writeGroup(child, depth + 1);
    out.push(`${indent(depth)}end`);
  };
  for (const g of groups) writeGroup(g, 1);
  out.push(...edges.map((e) => `${indent(1)}${e}`));
  return joinLines(out);
}

/** Kinds without a shape here: a box takes their place, and it holds their subtitle. */
const AS_BOX: ReadonlySet<FlowNode['kind']> = new Set(['document', 'multi-document', 'manual-input', 'manual-operation', 'off-page', 'delay', 'display', 'annotation']);

function nodeDef(n: FlowNode, id: string): string {
  const label = n.label ?? '';
  const blank = (s: string): string => quote(s === '' ? ' ' : s);
  switch (n.kind) {
    case 'decision':
      return `${id}{${blank(label)}}`;
    case 'start':
      return `${id}((${blank(label)}))`;
    case 'end':
      return `${id}(((${blank(label)})))`;
    case 'fork':
      return `${id}@{ shape: fork, label: ${quote(label)} }`;
    case 'note':
      return `${id}>${blank(label)}]`;
    case 'terminator':
      return `${id}([${blank(label)}])`;
    case 'data':
      return `${id}[/${blank(label)}/]`;
    case 'database':
      return `${id}[(${blank(label)})]`;
    case 'predefined':
      return `${id}[[${blank(label)}]]`;
    case 'preparation':
      return `${id}{{${blank(label)}}}`;
    case 'connector':
      return `${id}((${blank(label)}))`;
    default:
      return `${id}[${blank(n.sub ? `${label}\n${n.sub}` : label)}]`;
  }
}

export function flowToMermaid(spec: FlowSpec, losses: Losses, look: MermaidLook): string {
  baseLosses(spec, losses, true, look.mode);
  const lanes = spec.lanes ?? [];
  const ids = new MermaidIds([...spec.nodes.map((n) => n.id), ...lanes.map((l) => l.id)], ['end']);
  const defs = new Map<string, string>();
  for (const n of spec.nodes) {
    if (n.icon !== undefined) losses.add(convertTexts().toMermaid.nodeIcons);
    paintLoss(n, losses, look.mode);
    if (AS_BOX.has(n.kind)) losses.add(convertTexts().toFlow.asBox(n.kind));
    if (n.kind === 'connector') losses.add(convertTexts().toFlow.connector);
    if (n.sub !== undefined && n.kind !== 'action' && !AS_BOX.has(n.kind)) losses.add(convertTexts().toFlow.subtitle);
    statusLoss(n.status, losses);
    defs.set(n.id, nodeDef(n, ids.get(n.id)));
  }
  const inLane = new Set<string>();
  const groups: FlowchartGroup[] = lanes.map((lane) => ({
    id: ids.get(lane.id),
    title: lane.title,
    defs: lane.nodes.flatMap((id) => {
      if (inLane.has(id)) return [];
      inLane.add(id);
      const def = defs.get(id);
      return def ? [def] : [];
    }),
    groups: [],
  }));
  const loose = spec.nodes.filter((n) => !inLane.has(n.id)).flatMap((n) => defs.get(n.id) ?? []);
  const { links, styles } = flowchartLinks(spec.edges, ids, losses, look.mode);
  ids.report(losses);
  return writeFlowchart(spec.title, spec.direction, loose, groups, [...links, ...look.lines(ids, losses), ...styles]);
}
