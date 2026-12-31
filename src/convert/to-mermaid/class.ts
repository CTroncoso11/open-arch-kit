import type { ClassItem, ClassRelation, ClassRelationKind, ClassSpec } from 'oak-format/engine/types.js';
import type { Losses } from '../shared.js';
import type { MermaidLook } from './class-defs.js';
import { MermaidIds, baseLosses, frontMatter, indent, paintLoss, quote, statusLoss, joinLines, plain } from './common.js';
import { convertTexts } from '../../i18n/convert.js';

/** Same ends as the renderer: the parent of a generalisation is `to`; the whole of a composition or aggregation is `from`. */
const ARROWS: Record<ClassRelationKind, { arrow: string; reversed: boolean }> = {
  inheritance: { arrow: '<|--', reversed: true },
  implementation: { arrow: '<|..', reversed: true },
  composition: { arrow: '*--', reversed: false },
  aggregation: { arrow: 'o--', reversed: false },
  association: { arrow: '-->', reversed: false },
  dependency: { arrow: '..>', reversed: false },
  'directed-association': { arrow: '-->', reversed: false },
  usage: { arrow: '..>', reversed: false },
  include: { arrow: '..>', reversed: false },
  extend: { arrow: '..>', reversed: false },
  anchor: { arrow: '--', reversed: false },
};

const card = (c: string | undefined): string => (c ? ` ${quote(c)}` : '');
/** A brace would close the class before its time. */
const noBraces = (s: string): string => s.replace(/\{/g, '(').replace(/\}/g, ')');
const member = (m: string): string => noBraces(m).replace(/\r?\n/g, ' ').replace(/<([^<>]*)>/g, '~$1~');

function relationLine(r: ClassRelation, ids: MermaidIds): string {
  const { arrow, reversed } = ARROWS[r.kind];
  const [left, leftCard, rightCard, right] = reversed ? [r.to, r.toCard, r.fromCard, r.from] : [r.from, r.fromCard, r.toCard, r.to];
  const label = r.label ? ` : ${plain(r.label.replace(/\r?\n/g, ' '))}` : '';
  return `${ids.get(left)}${card(leftCard)} ${arrow}${card(rightCard)} ${ids.get(right)}${label}`;
}

export function classToMermaid(spec: ClassSpec, losses: Losses, look: MermaidLook): string {
  baseLosses(spec, losses, true, look.mode);
  const ids = new MermaidIds([...spec.classes.map((c) => c.id), ...(spec.namespaces ?? []).map((n) => n.id)]);
  const out = [...frontMatter(spec.title), 'classDiagram'];
  if (spec.direction !== undefined) out.push(`${indent(1)}direction ${spec.direction === 'right' ? 'LR' : 'TB'}`);
  const writeClass = (c: ClassItem, depth: number): void => {
    statusLoss(c.status, losses);
    paintLoss(c, losses, look.mode);
    const id = ids.get(c.id);
    const alias = c.label !== undefined && c.label !== id ? `[${quote(c.label)}]` : '';
    const body = [...(c.stereotype ? [`<<${noBraces(c.stereotype).replace(/[<>]/g, '')}>>`] : []), ...c.attributes.map(member), ...c.methods.map(member)];
    if (body.length === 0) {
      out.push(`${indent(depth)}class ${id}${alias}`);
      return;
    }
    out.push(`${indent(depth)}class ${id}${alias} {`);
    out.push(...body.map((line) => `${indent(depth + 1)}${line}`));
    out.push(`${indent(depth)}}`);
  };
  const byId = new Map(spec.classes.map((c) => [c.id, c]));
  const placed = new Set<string>();
  for (const ns of spec.namespaces ?? []) {
    const id = ids.get(ns.id);
    if (ns.title !== ns.id && ns.title !== id) losses.add(convertTexts().toClass.namespaceTitle);
    out.push(`${indent(1)}namespace ${id} {`);
    for (const cid of ns.classes) {
      const c = byId.get(cid);
      if (!c || placed.has(cid)) continue;
      placed.add(cid);
      writeClass(c, 2);
    }
    out.push(`${indent(1)}}`);
  }
  for (const c of spec.classes) if (!placed.has(c.id)) writeClass(c, 1);
  for (const r of spec.relations) out.push(`${indent(1)}${relationLine(r, ids)}`);
  out.push(...look.lines(ids, losses).map((line) => `${indent(1)}${line}`));
  ids.report(losses);
  return joinLines(out);
}
