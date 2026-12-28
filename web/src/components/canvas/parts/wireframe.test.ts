// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { setupDom } from '../../../test/setup-dom';
import { docNow, openPartDoc } from '../../inspector/parts/test-utils';
import { groupOf } from '../dom';
import { wireDropAt, wireframeGesture } from './wireframe';

setupDom();

beforeEach(() => {
  if (typeof CSS === 'undefined') vi.stubGlobal('CSS', { escape: (s: string) => s });
});

const DOC: JsonObject = {
  type: 'wireframe',
  screens: [
    {
      elements: [
        { kind: 'title', text: 'Hola' },
        { kind: 'row', children: [{ kind: 'button', text: 'A' }, { kind: 'button', text: 'B' }] },
        { kind: 'card', text: 'Resumen' },
      ],
    },
    { elements: [{ kind: 'text', text: 'Total' }] },
  ],
};

const g = (path: string, [x, y, w, h]: readonly number[], inner = '', axis?: 'x' | 'y'): string =>
  `<g class="oak-node" data-path="${path}" data-x="${x}" data-y="${y}" data-w="${w}" data-h="${h}"${axis ? ` data-axis="${axis}"` : ''}><rect/>${inner}</g>`;

function drawing(): SVGSVGElement {
  const row = g('screens.0.elements.1', [10, 50, 380, 40], g('screens.0.elements.1.children.0', [10, 50, 100, 40]) + g('screens.0.elements.1.children.1', [130, 50, 100, 40]), 'x');
  const s0 = g('screens.0', [0, 0, 400, 600], g('screens.0.elements.0', [10, 10, 380, 30]) + row + g('screens.0.elements.2', [10, 100, 380, 200], '', 'y'), 'y');
  const s1 = g('screens.1', [500, 0, 400, 600], g('screens.1.elements.0', [510, 10, 380, 30]), 'y');
  document.body.innerHTML = `<svg data-oak="wireframe">${s0}${s1}</svg>`;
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

describe('wireframe gesture', () => {
  it('controls drag, screens do not', () => {
    const svg = drawing();
    const screen = press(svg, 'screens.0').group;
    expect(wireframeGesture.grip(screen, screen, { x: 0, y: 0 })).toBeUndefined();
    const button = press(svg, 'screens.0.elements.1.children.0').group;
    expect(wireframeGesture.grip(button, button, { x: 20, y: 60 })).toBe('');
  });

  it('computes the slot along the container axis', () => {
    const svg = drawing();
    const drag = 'screens.0.elements.0';
    expect(wireDropAt(svg, drag, { x: 200, y: 400 })).toMatchObject({ target: 'screens.0', index: 3 });
    expect(wireDropAt(svg, drag, { x: 200, y: 45 })).toMatchObject({ target: 'screens.0', index: 1 });
    expect(wireDropAt(svg, drag, { x: 300, y: 70 })).toMatchObject({ target: 'screens.0.elements.1', index: 2 });
    expect(wireDropAt(svg, drag, { x: 100, y: 70 })).toMatchObject({ target: 'screens.0.elements.1', index: 1, line: { x1: 124, x2: 124 } });
    expect(wireDropAt(svg, drag, { x: 200, y: 150 })).toMatchObject({ target: 'screens.0.elements.2', index: 0, line: { y1: 200, y2: 200 } });
    expect(wireDropAt(svg, drag, { x: 700, y: 5 })).toMatchObject({ target: 'screens.1', index: 0 });
    expect(wireDropAt(svg, 'screens.0.elements.1', { x: 60, y: 70 })).toMatchObject({ target: 'screens.0' });
    expect(wireDropAt(svg, drag, { x: 450, y: 70 })).toBeUndefined();
  });

  it('drops a control into a row in one edit', () => {
    openPartDoc(DOC, 'wireframe');
    const svg = drawing();
    const drag = wireframeGesture.start(svg, press(svg, 'screens.0.elements.0'));
    drag?.move({ x: 300, y: 70 }, false);
    expect(svg.querySelector('.oak-ov .tgt')).not.toBeNull();
    expect(svg.querySelector('.oak-ov line')).not.toBeNull();
    expect(drag?.finish()).toBe(true);
    expect(getAt(docNow(), 'screens.0.elements.0.children.2.text')).toBe('Hola');
    expect(svg.querySelector('.oak-ov line')).toBeNull();
  });

  it('moves a control to another screen', () => {
    openPartDoc(DOC, 'wireframe');
    const svg = drawing();
    const drag = wireframeGesture.start(svg, press(svg, 'screens.0.elements.1.children.1'));
    drag?.move({ x: 700, y: 300 }, false);
    expect(drag?.finish()).toBe(true);
    expect(getAt(docNow(), 'screens.1.elements.1.text')).toBe('B');
  });

  it('dropping in place, into itself or outside changes nothing', () => {
    openPartDoc(DOC, 'wireframe');
    const svg = drawing();
    const same = wireframeGesture.start(svg, press(svg, 'screens.0.elements.1.children.0'));
    same?.move({ x: 40, y: 70 }, false);
    expect(same?.finish()).toBe(false);
    const own = wireframeGesture.start(svg, press(svg, 'screens.0.elements.1'));
    own?.move({ x: 60, y: 70 }, false);
    expect(own?.finish()).toBe(false);
    const outside = wireframeGesture.start(svg, press(svg, 'screens.0.elements.2'));
    outside?.move({ x: 450, y: 900 }, false);
    expect(outside?.finish()).toBe(false);
    expect(docNow()).toEqual(DOC);
  });
});
