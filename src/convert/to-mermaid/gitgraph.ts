import type { GitGraphSpec } from 'oak-format/engine/types.js';
import type { Losses } from '../shared.js';
import { baseLosses, frontMatter, indent, str, joinLines } from './common.js';


export function gitgraphToMermaid(spec: GitGraphSpec, losses: Losses): string {
  baseLosses(spec, losses, true);
  const out: string[] = [...frontMatter(spec.title)];
  const directive = spec.mainBranch === 'main' ? undefined : `%%{init: { 'gitGraph': { 'mainBranchName': '${spec.mainBranch}' } } }%%`;
  if (directive !== undefined) out.push(directive);
  out.push(spec.direction === 'down' ? 'gitGraph TB:' : 'gitGraph');
  for (const a of spec.actions) {
    const opts = (pairs: [string, string | undefined][]): string =>
      pairs.flatMap(([k, v]) => (v === undefined ? [] : [` ${k}: ${k === 'type' ? v : str(v)}`])).join('');
    switch (a.do) {
      case 'commit':
        out.push(`${indent(1)}commit${opts([['id', a.id], ['tag', a.tag], ['type', a.kind === 'normal' ? undefined : a.kind.toUpperCase()], ['msg', a.message]])}`);
        break;
      case 'branch':
      case 'checkout':
        out.push(`${indent(1)}${a.do} ${a.name}`);
        break;
      case 'merge':
        out.push(`${indent(1)}merge ${a.name}${opts([['id', a.id], ['tag', a.tag]])}`);
        break;
      case 'cherry-pick':
        out.push(`${indent(1)}cherry-pick${opts([['id', a.id], ['tag', a.tag]])}`);
        break;
    }
  }
  return joinLines(out, directive);
}
