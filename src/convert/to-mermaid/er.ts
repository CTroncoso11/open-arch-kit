import type { Cardinality, ErColumn, ErSpec } from 'oak-format/engine/types.js';
import { tablesOnly } from '../er-objects.js';
import type { Losses } from '../shared.js';
import type { MermaidLook } from './class-defs.js';
import { MermaidIds, baseLosses, frontMatter, indent, paintLoss, quote, statusLoss, joinLines } from './common.js';
import { convertTexts } from '../../i18n/convert.js';

const LEFT: Record<Cardinality, string> = { one: '||', 'zero-one': '|o', many: '}|', 'zero-many': '}o', none: '||' };
const RIGHT: Record<Cardinality, string> = { one: '||', 'zero-one': 'o|', many: '|{', 'zero-many': 'o{', none: '||' };

/** `<T>` is written `~T~`; the grammar has no place for quotes, slashes and other signs. */
function mermaidType(type: string): string {
  const clean = type.replace(/<([^<>]*)>/g, '~$1~').replace(/\s+/g, '_').replace(/[^\w\u00C0-\uFFFF.,()[\]*~-]+/g, '');
  return clean === '' ? 'string' : clean.replace(/^(?![A-Za-z_*\u00C0-\uFFFF])/, '_');
}

function column(c: ErColumn, losses: Losses): string {
  let type = c.type?.trim();
  if (!type) {
    type = 'string';
    losses.add(convertTexts().toEr.columnType);
  }
  const written = mermaidType(type);
  if (written !== type) losses.add(convertTexts().toEr.columnTypes);
  type = written;
  let name = c.name.trim();
  if (!/^[A-Za-z_*][\w-]*$/.test(name)) {
    name = name.replace(/[^\w-]+/g, '_');
    losses.add(convertTexts().toEr.columnNames);
  }
  if (c.nullable !== undefined) losses.add(convertTexts().toEr.nullable);
  const parts = [type, name];
  if (c.key) parts.push(c.key.toUpperCase());
  if (c.note !== undefined) parts.push(quote(c.note));
  return parts.join(' ');
}

export function erToMermaid(diagram: ErSpec, losses: Losses, look: MermaidLook): string {
  const spec = tablesOnly(diagram, losses);
  baseLosses(spec, losses, false, look.mode);
  const ids = new MermaidIds(spec.entities.map((e) => e.id));
  const related = new Set(spec.relations.flatMap((r) => [r.from, r.to]));
  if (spec.relations.some((r) => r.fromColumns !== undefined || r.toColumns !== undefined)) {
    losses.add(convertTexts().toEr.keyColumns);
  }
  const out = [...frontMatter(spec.title), 'erDiagram'];
  for (const e of spec.entities) {
    statusLoss(e.status, losses);
    paintLoss(e, losses, look.mode);
    const id = ids.get(e.id);
    const alias = e.label !== undefined && e.label !== id ? `[${quote(e.label)}]` : '';
    if (e.columns.length === 0 && alias === '' && related.has(e.id)) continue;
    out.push(`${indent(1)}${id}${alias} {`);
    for (const c of e.columns) out.push(`${indent(2)}${column(c, losses)}`);
    out.push(`${indent(1)}}`);
  }
  for (const r of spec.relations) {
    statusLoss(r.status, losses);
    if (r.fromCard === 'none' || r.toCard === 'none') losses.add(convertTexts().toEr.noneCard);
    const line = r.identifying ? '--' : '..';
    out.push(`${indent(1)}${ids.get(r.from)} ${LEFT[r.fromCard]}${line}${RIGHT[r.toCard]} ${ids.get(r.to)} : ${quote(r.label ?? '')}`);
  }
  out.push(...look.lines(ids, losses).map((line) => `${indent(1)}${line}`));
  ids.report(losses);
  return joinLines(out);
}
