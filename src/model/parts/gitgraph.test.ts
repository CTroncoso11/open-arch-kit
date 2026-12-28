import { describe, expect, it } from 'vitest';
import { parseOak, toOak } from 'oak-format/engine/dsl/index.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import { gitgraph, historyOf, isDropAnchor, moveCommit, nextTag } from './gitgraph.js';
import { partKind, PARTS } from './index.js';

const doc = (): JsonObject => ({
  type: 'gitgraph',
  title: 'Releases',
  mainBranch: 'main',
  actions: [
    { do: 'commit', id: 'a1c0', message: 'Base del servicio', tag: 'v1.0.0' },
    { do: 'branch', name: 'develop' },
    { do: 'commit', message: 'Configurar CI y lint' },
    { do: 'branch', name: 'feature/promos' },
    { do: 'commit', message: 'Modelo de promociones' },
    { do: 'commit', message: 'Reglas combinadas 2x1', kind: 'highlight' },
    { do: 'checkout', name: 'develop' },
    { do: 'branch', name: 'feature/balanzas' },
    { do: 'commit', message: 'Cliente de balanzas' },
    { do: 'checkout', name: 'main' },
    { do: 'branch', name: 'hotfix/redondeo' },
    { do: 'commit', id: 'f3b9', message: 'Corregir redondeo de IVA' },
    { do: 'checkout', name: 'main' },
    { do: 'merge', name: 'hotfix/redondeo', tag: 'v1.0.1' },
    { do: 'checkout', name: 'develop' },
    { do: 'cherry-pick', id: 'f3b9' },
    { do: 'merge', name: 'feature/promos' },
    { do: 'checkout', name: 'feature/balanzas' },
    { do: 'commit', message: 'Experimento de caché local', kind: 'reverse' },
    { do: 'commit', message: 'Buffer offline' },
    { do: 'checkout', name: 'develop' },
    { do: 'merge', name: 'feature/balanzas' },
    { do: 'commit', message: 'Preparar release 1.1' },
    { do: 'checkout', name: 'main' },
    { do: 'merge', name: 'develop', tag: 'v1.1.0' },
  ],
});

const small = (): JsonObject => ({
  type: 'gitgraph',
  actions: [
    { do: 'commit', id: 'a' },
    { do: 'branch', name: 'dev' },
    { do: 'commit', id: 'x' },
    { do: 'commit', id: 'y' },
    { do: 'checkout', name: 'main' },
    { do: 'cherry-pick', id: 'x' },
  ],
});

const actions = (d: JsonObject): JsonObject[] => objects(getAt(d, 'actions'));
const verbs = (d: JsonObject): string[] => actions(d).map((a) => `${String(a.do)} ${String(a.name ?? a.id ?? a.message ?? '')}`.trim());
const branchOf = (d: JsonObject, action: number): string | undefined => historyOf(d)?.commits.find((c) => c.action === action)?.branch;

describe('gitgraph parts', () => {
  it('is registered and knows its roles', () => {
    expect(partKind(doc())).toBe('gitgraph');
    expect(PARTS.gitgraph).toBe(gitgraph);
    expect(gitgraph.role(doc(), '')).toBe('root');
    expect(gitgraph.role(doc(), 'actions.0')).toBe('commit');
    expect(gitgraph.role(doc(), 'actions.1')).toBe('branch');
    expect(gitgraph.role(doc(), 'actions.6')).toBe('checkout');
    expect(gitgraph.role(doc(), 'actions.13')).toBe('merge');
    expect(gitgraph.role(doc(), 'actions.15')).toBe('cherry-pick');
    expect(gitgraph.role(doc(), 'actions.99')).toBeUndefined();
    expect(gitgraph.role(doc(), 'title')).toBeUndefined();
    expect(gitgraph.name(doc(), 'actions.0')).toBe('Base del servicio');
    expect(gitgraph.name(doc(), 'actions.13')).toBe('merge hotfix/redondeo');
    expect(gitgraph.name(doc(), 'actions.3')).toBe('feature/promos');
    expect(historyOf(doc())?.current[6]).toBe('develop');
  });

  it('adds a commit after the selection, or at the end', () => {
    const r = gitgraph.add(doc(), 'commit', ['actions.4']);
    expect(r?.paths).toEqual(['actions.5']);
    expect(getAt(r?.doc ?? {}, 'actions.5')).toEqual({ do: 'commit', message: 'Nuevo commit' });
    expect(branchOf(r?.doc ?? {}, 5)).toBe('feature/promos');
    const end = gitgraph.add(doc(), 'commit', []);
    expect(end?.paths).toEqual(['actions.25']);
    expect(branchOf(end?.doc ?? {}, 25)).toBe('main');
  });

  it('branches from the selected commit and checks the previous branch out again', () => {
    const r = gitgraph.add(doc(), 'branch', ['actions.4']);
    expect(r?.paths).toEqual(['actions.5']);
    const d = r?.doc ?? {};
    expect(verbs(d).slice(4, 9)).toEqual(['commit Modelo de promociones', 'branch feature', 'commit Nuevo commit', 'checkout feature/promos', 'commit Reglas combinadas 2x1']);
    const h = historyOf(d);
    expect(h?.commits.find((c) => c.action === 6)?.parents).toEqual([h?.commits.find((c) => c.action === 4)?.id]);
    expect(branchOf(d, 8)).toBe('feature/promos');
    const last = gitgraph.add(doc(), 'branch', []);
    expect(verbs(last?.doc ?? {}).slice(25)).toEqual(['branch feature', 'commit Nuevo commit']);
  });

  it('merges the selected branch into the branch it came from', () => {
    const branched = gitgraph.add(doc(), 'branch', ['actions.4'])?.doc ?? {};
    const r = gitgraph.add(branched, 'merge', ['actions.6']);
    expect(verbs(r?.doc ?? {}).slice(28)).toEqual(['checkout feature/promos', 'merge feature']);
    expect(r?.paths).toEqual(['actions.29']);
    expect(gitgraph.add(branched, 'merge', ['actions.5'])?.paths).toEqual(['actions.29']);
    expect(gitgraph.add(doc(), 'merge', ['actions.8'])).toBeUndefined();
    expect(gitgraph.add(doc(), 'merge', ['actions.0'])).toBeUndefined();
    expect(gitgraph.add(doc(), 'merge', [])).toBeUndefined();
  });

  it('tags the selected commit with the next free version', () => {
    const r = gitgraph.add(doc(), 'tag', ['actions.4']);
    expect(r?.paths).toEqual(['actions.4']);
    expect(getAt(r?.doc ?? {}, 'actions.4.tag')).toBe('v1.1.1');
    expect(getAt(gitgraph.add(doc(), 'tag', [])?.doc ?? {}, 'actions.24.tag')).toBe('v1.1.1');
    expect(gitgraph.add(doc(), 'tag', ['actions.1'])).toBeUndefined();
    expect(nextTag([])).toBe('v0.1.0');
    expect(nextTag(['v2.0.9', 'beta', 'v2.1.0'])).toBe('v2.1.1');
  });

  it('removes commits with the cherry-picks that copy them, refusing to break the script', () => {
    expect(verbs(gitgraph.remove(small(), ['actions.2']))).toEqual(['commit a', 'branch dev', 'commit y', 'checkout main']);
    expect(actions(gitgraph.remove(doc(), ['actions.4']))).toHaveLength(24);
    expect(gitgraph.remove(doc(), ['actions.11'])).toEqual(doc());
    const one: JsonObject = { type: 'gitgraph', actions: [{ do: 'commit' }] };
    expect(gitgraph.remove(one, ['actions.0'])).toBe(one);
  });

  it('removes a branch with its commits, merges and the branches made from it', () => {
    const promos = gitgraph.remove(doc(), ['actions.3']);
    expect(actions(promos)).toHaveLength(21);
    expect(verbs(promos).some((v) => v.includes('feature/promos') || v.includes('promociones') || v.includes('2x1'))).toBe(false);
    expect(historyOf(promos)).toBeDefined();
    const develop = gitgraph.remove(doc(), ['actions.1']);
    expect(verbs(develop)).toEqual(['commit a1c0', 'checkout main', 'branch hotfix/redondeo', 'commit f3b9', 'checkout main', 'merge hotfix/redondeo', 'checkout main']);
  });

  it('duplicates commits with a fresh id and nothing else', () => {
    const r = gitgraph.duplicate(doc(), ['actions.0', 'actions.13']);
    expect(r?.paths).toEqual(['actions.1']);
    expect(getAt(r?.doc ?? {}, 'actions.1.id')).toBe('a1c0-2');
    expect(historyOf(r?.doc ?? {})).toBeDefined();
    expect(gitgraph.duplicate(doc(), ['actions.13', 'actions.1'])).toBeUndefined();
  });

  it('renames branches and commit ids together with their references', () => {
    const dev = gitgraph.rename(doc(), 'actions.1', 'name', 'dev');
    if (typeof dev === 'string') throw new Error(dev);
    expect(actions(dev).filter((a) => a.name === 'develop')).toHaveLength(0);
    expect(actions(dev).filter((a) => a.name === 'dev')).toHaveLength(5);
    expect(gitgraph.rename(doc(), 'actions.1', 'name', 'feature/promos')).toMatch(/ya existe/);
    expect(gitgraph.rename(doc(), 'actions.1', 'name', 'mal nombre')).toMatch(/solo admite/);
    const trunk = gitgraph.rename(doc(), '', 'mainBranch', 'trunk');
    if (typeof trunk === 'string') throw new Error(trunk);
    expect(trunk.mainBranch).toBe('trunk');
    expect(actions(trunk).filter((a) => a.name === 'trunk')).toHaveLength(3);
    const fix = gitgraph.rename(doc(), 'actions.11', 'id', 'fix-iva');
    if (typeof fix === 'string') throw new Error(fix);
    expect(getAt(fix, 'actions.15.id')).toBe('fix-iva');
    expect(gitgraph.rename(doc(), 'actions.11', 'id', 'a1c0')).toMatch(/Ya existe/);
    expect(gitgraph.rename(doc(), 'actions.11', 'id', '')).toMatch(/cherry-pick/);
    expect(gitgraph.rename(doc(), 'actions.0', 'id', '')).not.toBeTypeOf('string');
  });

  it('offers the branches and commits that exist at each point of the script', () => {
    expect(gitgraph.refs(doc(), 'actions.13', 'name')).toEqual(['develop', 'feature/promos', 'feature/balanzas', 'hotfix/redondeo']);
    expect(gitgraph.refs(doc(), 'actions.6', 'name')).toEqual(['main', 'develop', 'feature/promos']);
    expect(gitgraph.refs(doc(), 'actions.15', 'id')).toEqual(['a1c0', 'f3b9']);
  });

  it('round-trips an edit through the .oak codec', () => {
    const edited = gitgraph.add(doc(), 'branch', ['actions.4'])?.doc ?? {};
    const text = toOak(edited);
    expect(text).toContain('Nuevo commit');
    expect(parseOak(text).data).toEqual(edited);
  });
});

describe('gitgraph moveCommit', () => {
  const lanes = (): JsonObject => ({
    type: 'gitgraph',
    actions: [
      { do: 'commit', id: 'a' },
      { do: 'commit', id: 'b' },
      { do: 'branch', name: 'dev' },
      { do: 'commit', id: 'x' },
      { do: 'commit', id: 'y' },
    ],
  });
  const merged = (): JsonObject => ({
    type: 'gitgraph',
    actions: [
      { do: 'commit', id: 'a' },
      { do: 'branch', name: 'f' },
      { do: 'commit', id: 'x' },
      { do: 'checkout', name: 'main' },
      { do: 'commit', id: 'm' },
      { do: 'merge', name: 'f' },
    ],
  });
  const ids = (d: JsonObject): string[] => actions(d).map((a) => String(a.id ?? a.name));

  it('reorders a commit along its branch', () => {
    const out = moveCommit(lanes(), 'actions.3', 'actions.4');
    expect(out?.paths).toEqual(['actions.4']);
    expect(out && ids(out.doc)).toEqual(['a', 'b', 'dev', 'y', 'x']);
    const back = out && moveCommit(out.doc, 'actions.4', 'actions.2');
    expect(back && ids(back.doc)).toEqual(['a', 'b', 'dev', 'x', 'y']);
  });

  it('moves a commit to another branch by dropping it on a commit or a branch start', () => {
    const onCommit = moveCommit(lanes(), 'actions.1', 'actions.4');
    expect(onCommit && ids(onCommit.doc)).toEqual(['a', 'dev', 'x', 'y', 'b']);
    expect(onCommit && branchOf(onCommit.doc, 4)).toBe('dev');
    const onBranch = moveCommit(lanes(), 'actions.1', 'actions.2');
    expect(onBranch && ids(onBranch.doc)).toEqual(['a', 'dev', 'b', 'x', 'y']);
    expect(onBranch && branchOf(onBranch.doc, 2)).toBe('dev');
  });

  it('refuses a move that leaves the script invalid', () => {
    expect(moveCommit(small(), 'actions.2', 'actions.0')).toBeUndefined();
    expect(moveCommit(merged(), 'actions.2', 'actions.4')).toBeUndefined();
  });

  it('refuses no-ops and anything that is not a commit dropped on an anchor', () => {
    expect(moveCommit(lanes(), 'actions.3', 'actions.3')).toBeUndefined();
    expect(moveCommit(lanes(), 'actions.3', 'actions.2')).toBeUndefined();
    expect(moveCommit(lanes(), 'actions.2', 'actions.0')).toBeUndefined();
    expect(moveCommit(merged(), 'actions.5', 'actions.2')).toBeUndefined();
    expect(moveCommit(merged(), 'actions.2', 'actions.3')).toBeUndefined();
    expect(moveCommit(lanes(), 'actions.3', 'actions.99')).toBeUndefined();
    expect(isDropAnchor(merged(), 'actions.3')).toBe(false);
    expect(isDropAnchor(merged(), 'actions.1')).toBe(true);
  });
});
