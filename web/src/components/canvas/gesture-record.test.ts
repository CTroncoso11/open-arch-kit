// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addressOf, GestureRecorder, overlayShapes, resolveAddress } from './gesture-record';
import { drawWire, layer } from './overlay';

let svg: SVGSVGElement;

beforeAll(() => {
  if (typeof CSS === 'undefined') vi.stubGlobal('CSS', { escape: (s: string) => s.replace(/["\\]/g, '\\$&') });
});

function draw(body: string): SVGSVGElement {
  document.body.innerHTML = `<svg data-oak="flow">${body}</svg>`;
  const found = document.querySelector('svg');
  if (!(found instanceof SVGSVGElement)) throw new Error('sin svg');
  return found;
}

const el = (selector: string): Element => {
  const found = svg.querySelector(selector);
  if (!found) throw new Error(selector);
  return found;
};

const DRAWING =
  '<g class="oak-node" data-id="a" data-x="0" data-y="0" data-w="10" data-h="10"><rect/><text>A</text></g>' +
  '<g class="oak-node" data-id="b" data-x="40" data-y="0" data-w="10" data-h="10" transform="translate(1 1)"><rect/></g>' +
  '<g class="oak-edge" data-index="0"><path class="oak-hit" d="M0 0"/><path d="M10 5L40 5"/></g>';

describe('addresses', () => {
  beforeEach(() => {
    svg = draw(DRAWING);
  });

  it('point at the nearest keyed group and the child steps from it, and find the same element back', () => {
    const line = el('g.oak-edge path:not(.oak-hit)');
    expect(addressOf(svg, line)).toEqual(['index', 'oak-edge', '0', 1]);
    expect(addressOf(svg, el('g[data-id="a"]'))).toEqual(['id', 'oak-node', 'a']);
    expect(resolveAddress(svg, ['index', 'oak-edge', '0', 1])).toBe(line);
    expect(resolveAddress(svg, ['id', 'oak-node', 'nadie'])).toBeUndefined();
  });

  it('leave out the overlay of this tab, and an element another one would mistake', () => {
    const mark = layer(svg, 'sel');
    mark.innerHTML = '<rect data-id="a"/>';
    expect(addressOf(svg, mark.querySelector('rect') ?? mark)).toBeUndefined();
    svg.insertAdjacentHTML('afterbegin', '<g class="oak-node" data-id="a"><rect/></g>');
    expect(addressOf(svg, el('g[data-id="a"][data-x]'))).toBeUndefined();
  });
});

describe('GestureRecorder', () => {
  beforeEach(() => {
    svg = draw(DRAWING);
  });

  it('groups what the gesture changed by value; a value that extends the old one is sent as the addition', () => {
    const r = new GestureRecorder();
    r.start(svg);
    el('g[data-id="a"]').setAttribute('transform', 'translate(5 6)');
    el('g[data-id="b"]').setAttribute('transform', 'translate(1 1) translate(5 6)');
    el('g.oak-edge path:not(.oak-hit)').setAttribute('d', 'M10 5L60 5');
    expect(r.sets()).toEqual([
      { attr: 'transform', value: 'translate(5 6)', add: false, at: [['id', 'oak-node', 'a']] },
      { attr: 'transform', value: 'translate(5 6)', add: true, at: [['id', 'oak-node', 'b']] },
      { attr: 'd', value: 'M10 5L60 5', add: false, at: [['index', 'oak-edge', '0', 1]] },
    ]);
    expect(r.touches(el('g[data-id="a"]'))).toBe(true);
  });

  it('sends nothing for what went back to its start, and forgets all at stop', () => {
    const r = new GestureRecorder();
    r.start(svg);
    const a = el('g[data-id="a"]');
    a.setAttribute('transform', 'translate(5 6)');
    a.removeAttribute('transform');
    expect(r.sets()).toEqual([]);
    r.stop();
    a.setAttribute('transform', 'translate(9 9)');
    expect(r.sets()).toEqual([]);
    expect(r.touches(a)).toBe(false);
  });

  it('does not take muted writes (another person\'s preview) as its own, and starts from the value before that preview', () => {
    const a = el('g[data-id="a"]');
    const r = new GestureRecorder((target, attr) => (target === a && attr === 'transform' ? null : undefined));
    r.start(svg);
    r.mute(() => el('g[data-id="b"]').setAttribute('transform', 'translate(50 50)'));
    a.setAttribute('transform', 'translate(7 7)');
    expect(r.touches(el('g[data-id="b"]'))).toBe(false);
    expect(r.sets()).toEqual([{ attr: 'transform', value: 'translate(7 7)', add: false, at: [['id', 'oak-node', 'a']] }]);
  });
});

describe('overlayShapes', () => {
  it('copies the gesture marks of the overlay (drop, wire, guides, next ghost) and nothing of the selection', () => {
    svg = draw(DRAWING);
    drawWire(svg, { x: 0, y: 0 }, { x: 5, y: 5 });
    layer(svg, 'sel').innerHTML = '<rect class="sel" x="1"/><rect class="ghost next-ghost" x="2" y="3" width="4" height="5" onclick="x"/>';
    layer(svg, 'drop').innerHTML = '<text class="g-pct" x="1" y="2">40 %</text>';
    expect(overlayShapes(svg)).toEqual([
      { tag: 'text', attrs: { x: '1', y: '2', class: 'g-pct' }, text: '40 %' },
      { tag: 'rect', attrs: { x: '2', y: '3', width: '4', height: '5', class: 'ghost next-ghost' } },
      { tag: 'path', attrs: { d: 'M0 0L5 5', class: 'wire' } },
    ]);
  });
});
