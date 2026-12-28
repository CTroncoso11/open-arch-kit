// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { setupDom } from '../../../test/setup-dom';
import { docNow, openPartDoc } from '../../inspector/parts/test-utils';
import { groupOf } from '../dom';
import { mindmapGesture } from './mindmap';

setupDom();

beforeEach(() => {
  if (typeof CSS === 'undefined') vi.stubGlobal('CSS', { escape: (s: string) => s });
});

const MAP: JsonObject = { type: 'mindmap', root: { label: 'C', children: [{ label: 'A', children: [{ label: 'A1' }] }, { label: 'B' }] } };

const node = (path: string, x: number, y: number): string => `<g class="oak-node" data-path="${path}" data-x="${x}" data-y="${y}" data-w="40" data-h="20"><rect/></g>`;

function drawing(): SVGSVGElement {
  document.body.innerHTML = `<svg data-oak="mindmap">${node('root', 0, 0)}${node('root.children.0', 100, -50)}${node('root.children.0.children.0', 200, -50)}${node('root.children.1', 100, 50)}</svg>`;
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

describe('mindmap gesture', () => {
  it('the centre never drags', () => {
    const svg = drawing();
    const g = press(svg, 'root').group;
    expect(mindmapGesture.grip(g, g, { x: 0, y: 0 })).toBeUndefined();
    const child = press(svg, 'root.children.1').group;
    expect(mindmapGesture.grip(child, child, { x: 0, y: 0 })).toBe('');
  });

  it('dropping a node on another makes it its last child', () => {
    openPartDoc(MAP, 'mindmap');
    const svg = drawing();
    const drag = mindmapGesture.start(svg, press(svg, 'root.children.1'));
    drag?.move({ x: 110, y: -40 }, false);
    expect(svg.querySelector('.oak-ov .tgt')).not.toBeNull();
    expect(drag?.finish()).toBe(true);
    expect(getAt(docNow(), 'root.children.0.children.1.label')).toBe('B');
  });

  it('dropping on its own subtree or on nothing changes nothing', () => {
    openPartDoc(MAP, 'mindmap');
    const svg = drawing();
    const own = mindmapGesture.start(svg, press(svg, 'root.children.0'));
    own?.move({ x: 210, y: -40 }, false);
    expect(own?.finish()).toBe(false);
    const nowhere = mindmapGesture.start(svg, press(svg, 'root.children.1'));
    nowhere?.move({ x: 900, y: 900 }, false);
    expect(nowhere?.finish()).toBe(false);
    expect(getAt(docNow(), 'root.children.1.label')).toBe('B');
  });
});
