import type { StateNode, StateSpec, Transition } from 'oak-format/engine/types.js';
import { type Losses, oneLine } from '../shared.js';
import type { MermaidLook } from './class-defs.js';
import { MermaidIds, baseLosses, edgeStyleLosses, frontMatter, indent, paintLoss, quote, statusLoss, joinLines, plain } from './common.js';
import { convertTexts } from '../../i18n/convert.js';


interface Info {
  node: StateNode;
  parent: string | undefined;
}

export function stateToMermaid(spec: StateSpec, losses: Losses, look: MermaidLook): string {
  baseLosses({ ...spec, edges: spec.transitions }, losses, true, look.mode);
  edgeStyleLosses(spec.transitions, losses, look.mode);
  const info = new Map<string, Info>();
  const index = (list: StateNode[], parent: string | undefined): void => {
    for (const s of list) {
      info.set(s.id, { node: s, parent });
      index(s.states, s.id);
    }
  };
  index(spec.states, undefined);
  const ids = new MermaidIds(info.keys(), ['end']);
  const pseudo = (id: string): boolean => {
    const kind = info.get(id)?.node.kind;
    return kind === 'start' || kind === 'end';
  };
  const ancestors = (id: string): (string | undefined)[] => {
    const chain: (string | undefined)[] = [];
    for (let p = info.get(id)?.parent; p !== undefined; p = info.get(p)?.parent) chain.push(p);
    return [...chain, undefined];
  };
  const scopeOf = (t: Transition): string | undefined => {
    const end = [t.from, t.to].find(pseudo);
    if (end !== undefined) return info.get(end)?.parent;
    const outer = new Set(ancestors(t.to));
    return ancestors(t.from).find((a) => outer.has(a));
  };
  const byScope = new Map<string | undefined, Transition[]>();
  for (const t of spec.transitions) {
    const scope = scopeOf(t);
    const inScope = byScope.get(scope);
    if (inScope) inScope.push(t);
    else byScope.set(scope, [t]);
  }
  const ref = (id: string): string => (pseudo(id) ? '[*]' : ids.get(id));

  const out = [...frontMatter(spec.title), 'stateDiagram-v2'];
  if (spec.direction === 'right') out.push(`${indent(1)}direction LR`);

  const transitions = (scope: string | undefined, depth: number): void => {
    for (const t of byScope.get(scope) ?? []) {
      if (t.kind !== 'flow') losses.add(convertTexts().toState.transitionKind(t.kind));
      out.push(`${indent(depth)}${ref(t.from)} --> ${ref(t.to)}${t.label ? ` : ${plain(oneLine(t.label))}` : ''}`);
    }
  };

  const states = (list: StateNode[], depth: number): void => {
    const pad = indent(depth);
    for (const s of list) {
      if (s.kind === 'start' || s.kind === 'end') continue;
      statusLoss(s.status, losses);
      paintLoss(s, losses, look.mode);
      const id = ids.get(s.id);
      const labelled = s.label !== undefined && s.label !== id;
      if (s.states.length > 0) {
        if (labelled) losses.add(convertTexts().toState.compositeLabels);
        out.push(`${pad}state ${id} {`);
        states(s.states, depth + 1);
        transitions(s.id, depth + 1);
        out.push(`${pad}}`);
      } else if (s.kind === 'choice' || s.kind === 'fork' || s.kind === 'join') {
        out.push(`${pad}state ${id} <<${s.kind}>>`);
        if (labelled) losses.add(convertTexts().toState.pseudoLabels);
      } else {
        if (s.kind === 'history') losses.add(convertTexts().toState.history);
        out.push(labelled && s.label !== undefined ? `${pad}state ${quote(s.label)} as ${id}` : `${pad}${id}`);
      }
      if (s.entry !== undefined) out.push(`${pad}${id} : entry / ${plain(oneLine(s.entry))}`);
      if (s.exit !== undefined) out.push(`${pad}${id} : exit / ${plain(oneLine(s.exit))}`);
      if (s.do !== undefined) out.push(`${pad}${id} : do / ${plain(oneLine(s.do))}`);
      if (s.note !== undefined) out.push(`${pad}note right of ${id} : ${plain(oneLine(s.note))}`);
    }
  };
  states(spec.states, 1);
  transitions(undefined, 1);
  out.push(...look.lines(ids, losses).map((line) => `${indent(1)}${line}`));
  ids.report(losses);
  return joinLines(out);
}
