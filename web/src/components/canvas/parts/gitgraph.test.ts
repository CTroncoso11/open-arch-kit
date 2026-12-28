// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { objects, str } from '../../../spec/parts/common';
import { getAt } from 'oak-format/engine/model/path.js';
import { setupDom } from '../../../test/setup-dom';
import { docNow, openPartDoc } from '../../inspector/parts/test-utils';
import { groupOf } from '../dom';
import { gitgraphGesture } from './gitgraph';

setupDom();

beforeEach(() => {
  if (typeof CSS === 'undefined') vi.stubGlobal('CSS', { escape: (s: string) => s });
});

const GIT: JsonObject = {
  type: 'gitgraph',
  actions: [
    { do: 'commit', id: 'a' },
    { do: 'commit', id: 'b' },
    { do: 'branch', name: 'dev' },
    { do: 'commit', id: 'x' },
    { do: 'commit', id: 'y' },
  ],
};

const node = (path: string, x: number, y: number): string => `<g class="oak-node" data-path="${path}" data-x="${x}" data-y="${y}" data-w="40" data-h="20"><rect/></g>`;

function drawing(): SVGSVGElement {
  document.body.innerHTML = `<svg data-oak="gitgraph">${node('actions.0', 0, 0)}${node('actions.1', 100, 0)}${node('actions.2', 100, 100)}${node('actions.3', 200, 100)}${node('actions.4', 300, 100)}</svg>`;
  const svg = document.querySelector('svg');
  if (!svg) throw new Error('sin svg');
  Object.defineProperty(svg, 'getScreenCTM', { value: () => null });
  return svg;
}

function press(svg: SVGSVGElement, path: string) {
  const group = groupOf(svg, 'oak-node', path);
  if (!group) throw new Error(path);
  return { path, group, grip: '', p0: { x: 0, y: 0 } };
}

const ids = (): string[] => objects(getAt(docNow(), 'actions')).map((a) => str(a.id) || str(a.name));

const PICKED: JsonObject = {
  type: 'gitgraph',
  actions: [{ do: 'commit', id: 'a' }, { do: 'branch', name: 'dev' }, { do: 'commit', id: 'x' }, { do: 'checkout', name: 'main' }, { do: 'cherry-pick', id: 'x' }],
};

describe('gitgraph gesture', () => {
  it('only commits drag', () => {
    openPartDoc(GIT, 'gitgraph');
    const svg = drawing();
    const commit = press(svg, 'actions.1').group;
    const branch = press(svg, 'actions.2').group;
    expect(gitgraphGesture.grip(commit, commit, { x: 0, y: 0 })).toBe('');
    expect(gitgraphGesture.grip(branch, branch, { x: 0, y: 0 })).toBeUndefined();
  });

  it('dropping on a later commit of the lane reorders', () => {
    openPartDoc(GIT, 'gitgraph');
    const svg = drawing();
    const drag = gitgraphGesture.start(svg, press(svg, 'actions.3'));
    drag?.move({ x: 310, y: 110 }, false);
    expect(svg.querySelector('.oak-ov .tgt')).not.toBeNull();
    expect(svg.querySelector('.oak-ov .refused')).toBeNull();
    expect(drag?.finish()).toBe(true);
    expect(ids()).toEqual(['a', 'b', 'dev', 'y', 'x']);
  });

  it('dropping on another lane moves the commit to that branch', () => {
    openPartDoc(GIT, 'gitgraph');
    const svg = drawing();
    const drag = gitgraphGesture.start(svg, press(svg, 'actions.1'));
    drag?.move({ x: 310, y: 110 }, false);
    expect(drag?.finish()).toBe(true);
    expect(ids()).toEqual(['a', 'dev', 'x', 'y', 'b']);
  });

  it('shows a refused target and keeps the document when the drop is invalid', () => {
    openPartDoc(PICKED, 'gitgraph');
    const svg = drawing();
    const drag = gitgraphGesture.start(svg, press(svg, 'actions.2'));
    drag?.move({ x: 10, y: 10 }, false);
    expect(svg.querySelector('.oak-ov .refused')).not.toBeNull();
    expect(drag?.finish()).toBe(false);
    expect(ids()).toEqual(['a', 'dev', 'x', 'main', 'x']);
  });

  it('dropping on nothing, on itself or restoring changes nothing', () => {
    openPartDoc(GIT, 'gitgraph');
    const svg = drawing();
    const nowhere = gitgraphGesture.start(svg, press(svg, 'actions.3'));
    nowhere?.move({ x: 900, y: 900 }, false);
    expect(nowhere?.finish()).toBe(false);
    const mine = drawing();
    const own = gitgraphGesture.start(mine, press(mine, 'actions.3'));
    own?.move({ x: 210, y: 110 }, false);
    expect(own?.finish()).toBe(false);
    const fresh = drawing();
    const esc = gitgraphGesture.start(fresh, press(fresh, 'actions.3'));
    esc?.move({ x: 310, y: 110 }, false);
    esc?.restore();
    expect(press(fresh, 'actions.3').group.getAttribute('transform')).toBeNull();
    expect(svg.querySelector('.oak-ov .tgt')).toBeNull();
    expect(ids()).toEqual(['a', 'b', 'dev', 'x', 'y']);
  });
});
