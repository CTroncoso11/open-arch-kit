import type { MindNode, MindmapSpec } from 'oak-format/engine/types.js';
import type { Losses } from '../shared.js';
import { baseLosses, frontMatter, indent, statusLoss, joinLines } from './common.js';
import { convertTexts } from '../../i18n/convert.js';

export function mindmapToMermaid(spec: MindmapSpec, losses: Losses): string {
  baseLosses(spec, losses, false);
  if (spec.layout !== 'both') losses.add(convertTexts().toMindmap.layout(spec.layout));
  const out = [...frontMatter(spec.title), 'mindmap'];
  let counter = 0;
  const write = (n: MindNode, depth: number): void => {
    if (n.icon !== undefined) losses.add(convertTexts().toMindmap.icons);
    if (n.note !== undefined) losses.add(convertTexts().toMindmap.notes);
    statusLoss(n.status, losses);
    const label = n.label.replace(/\s*\r?\n\s*/g, ' ').trim();
    counter += 1;
    const text = label !== '' && !/[()[\]{}]/.test(label) ? label : `n${counter}["\`${label.replace(/`/g, "'")}\`"]`;
    out.push(`${indent(depth)}${text}`);
    for (const child of n.children) write(child, depth + 1);
  };
  write(spec.root, 1);
  return joinLines(out);
}
