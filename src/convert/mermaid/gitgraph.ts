import type { CommitKind } from 'oak-format/engine/types.js';
import { type GitGraphInput, IdPool, type Losses, pick, toId } from '../shared.js';
import { baseFields, directionOf, type MermaidSource } from './text.js';
import { convertTexts } from '../../i18n/convert.js';

type ActionInput = GitGraphInput['actions'][number];

const TYPES: Record<string, CommitKind> = { NORMAL: 'normal', HIGHLIGHT: 'highlight', REVERSE: 'reverse' };

const ATTRIBUTE = /(?<!\w)(\w+)\s*:\s*("([^"]*)"|'([^']*)'|\S+)/g;

function attrs(s: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of s.matchAll(ATTRIBUTE)) {
    const k = m[1];
    if (k) out.set(k, m[3] ?? m[4] ?? m[2] ?? '');
  }
  return out;
}

const branchName = (raw: string): string => raw.trim().replace(/^["']|["']$/g, '').replace(/[^\w./-]+/g, '-') || convertTexts().gitgraph.branch;

export function importGitGraph(src: MermaidSource, losses: Losses): GitGraphInput {
  const pool = new IdPool();
  const actions: ActionInput[] = [];
  const dir = /^(LR|TB|BT)?\s*(?::\s*)?$/.exec(src.headerArgs.trim());
  const direction = directionOf(dir?.[1], losses);
  const commitId = (raw: string): string => pool.id(raw, 'c');

  for (const { text } of src.lines) {
    const line = text.trim();
    if (!line) continue;
    const m = /^(commit|branch|checkout|switch|merge|cherry-pick)\b\s*(.*)$/.exec(line);
    if (!m) {
      losses.skipped(line);
      continue;
    }
    const verb = m[1];
    const rest = m[2] ?? '';
    if (verb === 'commit') {
      const a = attrs(rest);
      const action: ActionInput = { do: 'commit' };
      const id = a.get('id');
      if (id !== undefined) action.id = commitId(id);
      const tag = a.get('tag');
      if (tag !== undefined) action.tag = tag;
      // `commit "text"` is the short form of `msg`.
      const alone = /"([^"]*)"|'([^']*)'/.exec(rest.replace(ATTRIBUTE, ' '));
      const msg = a.get('msg') ?? alone?.[1] ?? alone?.[2];
      if (msg !== undefined) action.message = msg;
      const type = pick(TYPES, (a.get('type') ?? 'NORMAL').toUpperCase());
      if (type && type !== 'normal') action.kind = type;
      actions.push(action);
      continue;
    }
    const nameMatch = /^("[^"]*"|'[^']*'|\S+)\s*(.*)$/.exec(rest);
    const name = branchName(nameMatch?.[1] ?? '');
    const a = attrs(nameMatch?.[2] ?? '');
    if (verb === 'branch') {
      if (a.has('order')) losses.add(convertTexts().gitgraph.order);
      actions.push({ do: 'branch', name });
    } else if (verb === 'checkout' || verb === 'switch') {
      actions.push({ do: 'checkout', name });
    } else if (verb === 'merge') {
      const action: ActionInput = { do: 'merge', name };
      const id = a.get('id');
      if (id !== undefined) action.id = commitId(id);
      const tag = a.get('tag');
      if (tag !== undefined) action.tag = tag;
      if (a.has('type')) losses.add(convertTexts().gitgraph.mergeType);
      actions.push(action);
    } else {
      const all = attrs(rest);
      const id = all.get('id');
      if (id === undefined) {
        losses.add(convertTexts().gitgraph.cherryWithoutId);
        continue;
      }
      const action: ActionInput = { do: 'cherry-pick', id: pool.has(id) ? commitId(id) : toId(id, 'c') };
      const tag = all.get('tag');
      if (tag !== undefined) action.tag = tag;
      if (all.has('parent')) losses.add(convertTexts().gitgraph.cherryParent);
      actions.push(action);
    }
  }

  if (actions.length === 0) throw new Error(convertTexts().gitgraph.noActions);
  const spec: GitGraphInput = { type: 'gitgraph', ...baseFields(src), actions };
  if (src.mainBranchName && src.mainBranchName !== 'main') spec.mainBranch = branchName(src.mainBranchName);
  if (direction) spec.direction = direction;
  return spec;
}
