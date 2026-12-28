import { simulateGit, type GitHistory } from 'oak-format/engine/render/gitgraph-sim.js';
import type { CommitKind, GitAction } from 'oak-format/engine/specs/gitgraph.js';
import { liveTexts, modelTexts } from 'oak-format/engine/i18n/model.js';
import { takeId } from 'oak-format/engine/model/ids.js';
import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';
import { joinPath, listAt, moveTo, objectAt, patchAt, produce, removeAll, splitPath } from 'oak-format/engine/model/path.js';
import { duplicateAfter, idProblem, objects, str, takenBeside } from 'oak-format/engine/model/parts/common.js';
import type { PartDescriptor, PartEdit } from 'oak-format/engine/model/parts/types.js';

const ACTIONS = 'actions';
const DEFAULT_MAIN = 'main';
const NEW_BRANCH = 'feature';
const BRANCH_PATTERN = /^[\w./-]+$/;

export const KIND_LABEL: Readonly<Record<CommitKind, string>> = liveTexts(() => {
  const t = modelTexts().gitgraph;
  return { normal: t.normal, highlight: t.highlight, reverse: t.reverse };
});

type Verb = GitAction['do'];
const VERBS: readonly Verb[] = ['commit', 'branch', 'checkout', 'merge', 'cherry-pick'];
const MAKES_COMMIT: readonly Verb[] = ['commit', 'merge', 'cherry-pick'];

const isVerb = (v: Json | undefined): v is Verb => VERBS.some((x) => x === v);
const isKind = (v: Json | undefined): v is CommitKind => typeof v === 'string' && Object.hasOwn(KIND_LABEL, v);
const optional = (v: Json | undefined): v is string | undefined => v === undefined || typeof v === 'string';
const filled = (v: Json | undefined): v is string => typeof v === 'string' && v !== '';

function toAction(v: Json | undefined): GitAction | undefined {
  if (!isObject(v)) return undefined;
  const { id, message, tag, name, kind } = v;
  if (!optional(id) || !optional(tag)) return undefined;
  switch (v.do) {
    case 'commit': {
      const k = kind === undefined ? 'normal' : isKind(kind) ? kind : undefined;
      return k && optional(message) ? { do: 'commit', id, message, tag, kind: k } : undefined;
    }
    case 'branch':
      return filled(name) ? { do: 'branch', name } : undefined;
    case 'checkout':
      return filled(name) ? { do: 'checkout', name } : undefined;
    case 'merge':
      return filled(name) ? { do: 'merge', name, id, tag } : undefined;
    case 'cherry-pick':
      return filled(id) ? { do: 'cherry-pick', id, tag } : undefined;
    default:
      return undefined;
  }
}

const mainOf = (doc: JsonObject): string => str(doc.mainBranch) || DEFAULT_MAIN;
const rawActions = (doc: JsonObject): JsonObject[] => objects(listAt(doc, ACTIONS));
const actionPath = (index: number): string => joinPath(ACTIONS, index);

/** Replays the document's script; undefined when it is malformed or git would refuse it. */
export function historyOf(doc: JsonObject): GitHistory | undefined {
  const list = listAt(doc, ACTIONS) ?? [];
  const actions = list.map(toAction).filter((a): a is GitAction => a !== undefined);
  if (actions.length !== list.length) return undefined;
  try {
    return simulateGit({ mainBranch: mainOf(doc), actions });
  } catch {
    return undefined;
  }
}

/** Edits must keep a valid script simulating; an already broken one may be edited freely (that is how it gets fixed). */
const keeps = (prev: JsonObject, next: JsonObject): boolean => historyOf(next) !== undefined || historyOf(prev) === undefined;

function indexOf(doc: JsonObject, path: string): number | undefined {
  const at = splitPath(path);
  return at && at.list === ACTIONS && objectAt(doc, path) ? at.index : undefined;
}

const verbAt = (doc: JsonObject, path: string): Verb | undefined => {
  const v = objectAt(doc, path)?.do;
  return indexOf(doc, path) !== undefined && isVerb(v) ? v : undefined;
};

const makesCommit = (doc: JsonObject, path: string): boolean => MAKES_COMMIT.some((v) => v === verbAt(doc, path));

/** Branch checked out right before action `index` runs. */
const before = (h: GitHistory, index: number, main: string): string => (index > 0 ? (h.current[index - 1] ?? main) : main);

const firstAction = (doc: JsonObject, selected: readonly string[]): number | undefined =>
  selected.map((p) => indexOf(doc, p)).find((i) => i !== undefined);

const lastCommit = (h: GitHistory): number | undefined => h.commits[h.commits.length - 1]?.action;

const branchNames = (doc: JsonObject): string[] => [mainOf(doc), ...rawActions(doc).flatMap((a) => (a.do === 'branch' && filled(a.name) ? [a.name] : []))];

/** Explicit commit ids (commits and merges), the ones a cherry-pick can point at. */
const commitIds = (actions: readonly JsonObject[], verbs: readonly Verb[] = ['commit', 'merge']): string[] =>
  actions.flatMap((a) => (verbs.some((v) => v === a.do) && filled(a.id) ? [a.id] : []));

function insertActions(doc: JsonObject, at: number, values: JsonObject[], select: number): PartEdit | undefined {
  const next = produce(doc, (d) => {
    const list = listAt(d, ACTIONS);
    if (list) list.splice(at, 0, ...values);
    else d[ACTIONS] = values;
  });
  return keeps(doc, next) ? { doc: next, paths: [actionPath(at + select)] } : undefined;
}

function addCommit(doc: JsonObject, selected: readonly string[]): PartEdit | undefined {
  const n = firstAction(doc, selected);
  return insertActions(doc, n === undefined ? rawActions(doc).length : n + 1, [{ do: 'commit', message: modelTexts().gitgraph.newCommit }], 0);
}

/** New branch with one commit, then back to the branch that was checked out so the rest of the script keeps its meaning. */
function addBranch(doc: JsonObject, selected: readonly string[]): PartEdit | undefined {
  const h = historyOf(doc);
  const n = h && (firstAction(doc, selected) ?? lastCommit(h));
  if (!h || n === undefined) return undefined;
  const name = takeId(NEW_BRANCH, new Set(h.branches.map((b) => b.name)));
  const back = h.current[n] ?? mainOf(doc);
  const tail: JsonObject[] = n + 1 < h.current.length ? [{ do: 'checkout', name: back }] : [];
  return insertActions(doc, n + 1, [{ do: 'branch', name }, { do: 'commit', message: modelTexts().gitgraph.newCommit }, ...tail], 0);
}

function selectedBranch(doc: JsonObject, h: GitHistory, selected: readonly string[]): string | undefined {
  for (const p of selected) {
    const i = indexOf(doc, p);
    const a = objectAt(doc, p);
    if (i === undefined || !a) continue;
    if (a.do === 'branch' && filled(a.name)) return a.name;
    const c = h.commits.find((x) => x.action === i);
    if (c) return c.branch;
  }
  return undefined;
}

/** Merges the selected branch back into the branch it was created from, at the end of the script. */
function addMerge(doc: JsonObject, selected: readonly string[]): PartEdit | undefined {
  const h = historyOf(doc);
  const src = h && selectedBranch(doc, h, selected);
  const from = h?.branches.find((b) => b.name === src)?.action;
  if (!h || !src || from === undefined) return undefined;
  const main = mainOf(doc);
  const target = before(h, from, main);
  const values: JsonObject[] = [...((h.current[h.current.length - 1] ?? main) === target ? [] : [{ do: 'checkout', name: target }]), { do: 'merge', name: src }];
  return insertActions(doc, h.current.length, values, values.length - 1);
}

/** Spot where a dragged commit can land: right after a commit-making action (its branch) or after a `branch` action (that branch's start). */
export const isDropAnchor = (doc: JsonObject, path: string): boolean => {
  const verb = verbAt(doc, path);
  return verb !== undefined && verb !== 'checkout';
};

/**
 * Moves the commit at `path` to run right after the action at `anchor`, so it lands on the branch checked out there.
 * Refused (undefined) for anything but a plain commit, a no-op, or when the resulting script would not simulate.
 */
export function moveCommit(doc: JsonObject, path: string, anchor: string): PartEdit | undefined {
  const to = indexOf(doc, anchor);
  if (verbAt(doc, path) !== 'commit' || to === undefined || path === anchor || !isDropAnchor(doc, anchor) || !historyOf(doc)) return undefined;
  const moved = moveTo(doc, path, ACTIONS, to + 1);
  return moved && historyOf(moved.doc) ? { doc: moved.doc, paths: [moved.path] } : undefined;
}

const SEMVER = /^v(\d+)\.(\d+)\.(\d+)$/;

/** Bumps the patch of the highest `vX.Y.Z` tag; v0.1.0 when there is none. */
export function nextTag(tags: readonly string[]): string {
  const versions = tags.flatMap((t) => {
    const m = SEMVER.exec(t);
    return m ? [[Number(m[1]), Number(m[2]), Number(m[3])]] : [];
  });
  versions.sort((a, b) => (b[0] ?? 0) - (a[0] ?? 0) || (b[1] ?? 0) - (a[1] ?? 0) || (b[2] ?? 0) - (a[2] ?? 0));
  const top = versions[0];
  return top ? `v${top[0]}.${top[1]}.${(top[2] ?? 0) + 1}` : 'v0.1.0';
}

function addTag(doc: JsonObject, selected: readonly string[]): PartEdit | undefined {
  const picked = selected.find((p) => makesCommit(doc, p));
  const h = picked === undefined && selected.length === 0 ? historyOf(doc) : undefined;
  const last = h && lastCommit(h);
  const path = picked ?? (last === undefined ? undefined : actionPath(last));
  if (path === undefined) return undefined;
  const tag = nextTag(rawActions(doc).flatMap((a) => (filled(a.tag) ? [a.tag] : [])));
  return { doc: patchAt(doc, path, { tag }), paths: [path] };
}

/** Indexes removed with branch `index`: its commits, every branch created from it (recursively), its checkouts and merges. */
function branchActions(h: GitHistory, actions: readonly JsonObject[], index: number, main: string): number[] {
  const own = actions[index]?.name;
  if (!filled(own)) return [];
  const dead = new Set([own]);
  const out = [index];
  actions.forEach((a, j) => {
    if (j <= index) return;
    const on = dead.has(before(h, j, main));
    const named = filled(a.name) && dead.has(a.name);
    if (a.do === 'branch' && on && filled(a.name)) dead.add(a.name);
    if ((on && a.do !== 'checkout') || ((a.do === 'checkout' || a.do === 'merge') && named)) out.push(j);
  });
  return out;
}

/**
 * Commits, merges, cherry-picks and checkouts remove themselves; a branch takes everything made on it. Cherry-picks of a
 * removed commit go too. Refused when the script would no longer simulate or would be left empty.
 */
function remove(doc: JsonObject, paths: readonly string[]): JsonObject {
  const actions = rawActions(doc);
  const h = historyOf(doc);
  const main = mainOf(doc);
  const doomed = new Set<number>();
  for (const p of paths) {
    const i = indexOf(doc, p);
    if (i === undefined) continue;
    if (actions[i]?.do !== 'branch') doomed.add(i);
    else if (h) for (const j of branchActions(h, actions, i, main)) doomed.add(j);
    else return doc;
  }
  const gone = new Set(commitIds(actions.filter((_, i) => doomed.has(i)), ['commit']));
  actions.forEach((a, j) => {
    if (a.do === 'cherry-pick' && filled(a.id) && gone.has(a.id)) doomed.add(j);
  });
  if (doomed.size === 0 || doomed.size >= actions.length) return doc;
  const next = removeAll(doc, [...doomed].map(actionPath));
  return keeps(doc, next) ? next : doc;
}

function duplicate(doc: JsonObject, paths: readonly string[]): PartEdit | undefined {
  const commits = paths.filter((p) => verbAt(doc, p) === 'commit');
  const r = duplicateAfter(doc, commits, (copy, draft) => {
    if (filled(copy.id)) copy.id = takeId(copy.id, takenBeside(draft, commitIds(rawActions(draft))));
  });
  return r && keeps(doc, r.doc) ? r : undefined;
}

function renameBranch(doc: JsonObject, path: string, old: string, next: string): JsonObject | string {
  if (next === old) return doc;
  if (!BRANCH_PATTERN.test(next)) return modelTexts().gitgraph.branchName;
  if (branchNames(doc).includes(next)) return modelTexts().gitgraph.branchTaken(next);
  const out = produce(doc, (d) => {
    if (path === '') d.mainBranch = next;
    else {
      const own = objectAt(d, path);
      if (own) own.name = next;
    }
    for (const a of rawActions(d)) if ((a.do === 'checkout' || a.do === 'merge') && a.name === old) a.name = next;
  });
  return keeps(doc, out) ? out : modelTexts().gitgraph.broken;
}

function renameCommit(doc: JsonObject, path: string, old: string, next: string): JsonObject | string {
  if (next === old) return doc;
  const used = rawActions(doc).some((a) => a.do === 'cherry-pick' && a.id === old);
  if (next === '' && used) return modelTexts().gitgraph.picked(old);
  const problem = next === '' ? undefined : idProblem(next, old, commitIds(rawActions(doc)));
  if (problem) return problem;
  const out = produce(doc, (d) => {
    const own = objectAt(d, path);
    if (own && next === '') delete own.id;
    else if (own) own.id = next;
    if (old !== '') for (const a of rawActions(d)) if (a.do === 'cherry-pick' && a.id === old) a.id = next;
  });
  return keeps(doc, out) ? out : modelTexts().gitgraph.broken;
}

function rename(doc: JsonObject, path: string, key: string, next: string): JsonObject | string {
  if (path === '' && key === 'mainBranch') return renameBranch(doc, '', mainOf(doc), next);
  const verb = verbAt(doc, path);
  const old = str(objectAt(doc, path)?.[key]);
  if (verb === 'branch' && key === 'name') return renameBranch(doc, path, old, next);
  if ((verb === 'commit' || verb === 'merge') && key === 'id') return renameCommit(doc, path, old, next);
  return doc;
}

function refs(doc: JsonObject, path: string, key: string): string[] {
  const i = indexOf(doc, path);
  if (i === undefined) return [];
  if (key === 'id') return commitIds(rawActions(doc).slice(0, i), ['commit']);
  if (key !== 'name') return [];
  const h = historyOf(doc);
  if (!h) return branchNames(doc);
  const names = h.branches.filter((b) => (b.action ?? -1) < i).map((b) => b.name);
  return verbAt(doc, path) === 'merge' ? names.filter((n) => n !== before(h, i, mainOf(doc))) : names;
}

function name(doc: JsonObject, path: string): string {
  if (path === '') return str(doc.title);
  const a = objectAt(doc, path);
  switch (verbAt(doc, path)) {
    case 'commit':
      return str(a?.message) || str(a?.id) || 'Commit';
    case 'merge':
      return `merge ${str(a?.name)}`;
    case 'cherry-pick':
      return `cherry-pick ${str(a?.id)}`;
    case 'checkout':
      return `checkout ${str(a?.name)}`;
    case 'branch':
      return str(a?.name);
    default:
      return '';
  }
}

export const gitgraph: PartDescriptor = {
  kind: 'gitgraph',
  role: (doc, path) => (path === '' ? 'root' : verbAt(doc, path)),
  name,
  get palette() {
    return [
      { key: 'commit', label: 'Commit', thumb: 'git-commit' as const },
      { key: 'branch', label: modelTexts().gitgraph.branch, thumb: 'git-branch' as const },
      { key: 'merge', label: 'Merge', thumb: 'git-merge' as const },
      { key: 'tag', label: 'Tag', thumb: 'git-tag' as const },
    ];
  },
  add: (doc, key, selected) => {
    switch (key) {
      case 'commit':
        return addCommit(doc, selected);
      case 'branch':
        return addBranch(doc, selected);
      case 'merge':
        return addMerge(doc, selected);
      case 'tag':
        return addTag(doc, selected);
      default:
        return undefined;
    }
  },
  remove,
  duplicate,
  rename,
  refs,
};
