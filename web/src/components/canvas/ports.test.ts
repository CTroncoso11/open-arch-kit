// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { boxAtEnd, portNear, portOf } from './ports';

beforeEach(() => {
  if (typeof CSS === 'undefined') vi.stubGlobal('CSS', { escape: (s: string) => s });
});

const PORT = '<g class="oak-port" data-port="out" data-side="right"><circle cx="110" cy="50" r="4"/></g>';

function drawing(more = ''): SVGSVGElement {
  document.body.innerHTML = `<svg data-oak="flow"><g class="oak-node" data-id="pay" data-x="10" data-y="20" data-w="100" data-h="60"><rect/>${PORT}</g>${more}</svg>`;
  const svg = document.querySelector('svg');
  if (!svg) throw new Error('no svg');
  return svg;
}

describe('the ports of a box', () => {
  it('are found by box.port, with their side and place', () => {
    expect(portOf(drawing(), 'pay.out')).toEqual({ id: 'pay.out', box: 'pay', side: 'right', along: 0.5, at: { x: 110, y: 50 } });
    expect(portOf(drawing(), 'pay.other')).toBeUndefined();
  });
  it('do not hide a box whose name has a dot', () => {
    const svg = drawing('<g class="oak-node" data-id="pay.out" data-x="0" data-y="0" data-w="10" data-h="10"><rect/></g>');
    expect(portOf(svg, 'pay.out')).toBeUndefined();
    expect(boxAtEnd(svg, 'pay.out')).toBe('pay.out');
  });
  it('take an end that is near, and only then', () => {
    expect(portNear(drawing(), 'pay', { x: 104, y: 50 }, 10)?.id).toBe('pay.out');
    expect(portNear(drawing(), 'pay', { x: 60, y: 50 }, 10)).toBeUndefined();
    expect(boxAtEnd(drawing(), 'pay.out')).toBe('pay');
  });
});
