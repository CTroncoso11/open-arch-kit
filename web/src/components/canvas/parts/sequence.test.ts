// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { objects, str } from '../../../spec/parts/common';
import { setupDom } from '../../../test/setup-dom';
import { docNow, openPartDoc } from '../../inspector/parts/test-utils';
import { addAtCenter, addItemAt } from '../actions';
import { setActiveCanvas } from '../registry';
import { sequenceGesture } from './sequence';

setupDom();

const SEQ: JsonObject = {
  type: 'sequence',
  participants: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
  steps: [{ from: 'a', to: 'b' }],
};

function sheet(): SVGSVGElement {
  document.body.innerHTML =
    '<svg xmlns="http://www.w3.org/2000/svg" data-oak="sequence" viewBox="0 0 400 300">' +
    [0, 1, 2]
      .map((i) => `<g class="sq-life" data-life="participants.${i}"><path class="lifeline"/></g>`)
      .join('') +
    '<g class="oak-node sq-step" data-path="steps.0" data-x="40" data-y="80" data-w="100" data-h="20"></g>' +
    [0, 1, 2].map((i) => `<g class="oak-node" data-id="p${i}" data-x="${i * 140}" data-y="0" data-w="100" data-h="40" data-path="participants.${i}"></g>`).join('') +
    '</svg>';
  const svg = document.querySelector('svg');
  if (!svg) throw new Error('sin svg');
  return svg;
}

const group = (svg: SVGSVGElement, path: string): SVGGElement => {
  const g = svg.querySelector<SVGGElement>(`g.oak-node[data-path="${path}"]`);
  if (!g) throw new Error(path);
  return g;
};

describe('sequence gesture', () => {
  it('only participant heads can be dragged', () => {
    const svg = sheet();
    expect(sequenceGesture.grip(group(svg, 'participants.1'), group(svg, 'participants.1'), { x: 0, y: 0 })).toBe('');
    expect(sequenceGesture.grip(group(svg, 'steps.0'), group(svg, 'steps.0'), { x: 0, y: 0 })).toBeUndefined();
  });

  it('moves the dragged participant to the slot under the pointer', () => {
    openPartDoc(SEQ, 'sequence', ['participants.0']);
    const svg = sheet();
    const drag = sequenceGesture.start(svg, { path: 'participants.0', group: group(svg, 'participants.0'), grip: '', p0: { x: 50, y: 20 } });
    drag?.move({ x: 120, y: 20 }, false);
    expect(svg.querySelector('.ov-guides line')).toBeNull();
    drag?.move({ x: 380, y: 20 }, false);
    expect(svg.querySelector('.ov-guides line')?.getAttribute('x1')).toBe('388');
    expect(svg.querySelector('g.sq-life[data-life="participants.0"]')?.getAttribute('transform')).toBe('translate(330 0)');
    expect(drag?.finish()).toBe(true);
    expect(objects(docNow().participants).map((p) => str(p.id))).toEqual(['b', 'c', 'a']);
  });

  it('dropping in place changes nothing', () => {
    openPartDoc(SEQ, 'sequence', ['participants.1']);
    const svg = sheet();
    const drag = sequenceGesture.start(svg, { path: 'participants.1', group: group(svg, 'participants.1'), grip: '', p0: { x: 190, y: 20 } });
    drag?.move({ x: 200, y: 20 }, false);
    expect(drag?.finish()).toBe(false);
    drag?.restore();
    expect(group(svg, 'participants.1').getAttribute('transform')).toBeNull();
  });
});

describe('sequence palette drop', () => {
  afterEach(() => setActiveCanvas(undefined));

  const ids = (): string[] => objects(docNow().participants).map((p) => str(p.id));

  function canvas(): SVGSVGElement {
    const svg = sheet();
    setActiveCanvas({ svg: () => svg, centerPoint: () => ({ x: 200, y: 150 }), cancelGesture: () => false, reveal: () => undefined });
    return svg;
  }

  it('a participant dropped between two columns goes into that slot', () => {
    openPartDoc(SEQ, 'sequence');
    canvas();
    addItemAt({ type: 'part', key: 'actor' }, { x: 160, y: 20 }, { kind: 'root' });
    expect(ids()).toEqual(['a', 'actor', 'b', 'c']);
    expect(docNow().steps).toEqual([{ from: 'a', to: 'b' }]);
  });

  it('dropped before the first column it goes first; past the last one, last', () => {
    openPartDoc(SEQ, 'sequence');
    canvas();
    addItemAt({ type: 'part', key: 'actor' }, { x: 10, y: 20 }, { kind: 'root' });
    expect(ids()).toEqual(['actor', 'a', 'b', 'c']);
    openPartDoc(SEQ, 'sequence', ['participants.0']);
    canvas();
    addItemAt({ type: 'part', key: 'queue' }, { x: 390, y: 20 }, { kind: 'root' });
    expect(ids()).toEqual(['a', 'b', 'c', 'cola']);
  });

  it('a palette click still adds it next to the selected participant', () => {
    openPartDoc(SEQ, 'sequence', ['participants.0']);
    canvas();
    addAtCenter({ type: 'part', key: 'actor' });
    expect(ids()).toEqual(['a', 'actor', 'b', 'c']);
  });
});
