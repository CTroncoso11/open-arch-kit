// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { renderSequence } from 'oak-format/engine/render/sequence.js';
import { SequenceSpecSchema } from 'oak-format/engine/specs/sequence.js';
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

describe('the label of a message', () => {
  const FILE: JsonObject = {
    type: 'sequence',
    participants: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }],
    steps: [{ from: 'a', to: 'b', label: 'comprar' }, { from: 'a', to: 'a', label: 'pensar' }, { from: 'a', to: 'b' }],
  };

  async function drawn(doc: JsonObject): Promise<SVGSVGElement> {
    document.body.innerHTML = (await renderSequence(SequenceSpecSchema.parse(doc))).svg;
    const svg = document.querySelector('svg');
    if (!svg) throw new Error('sin svg');
    return svg;
  }

  const labelOf = (svg: SVGSVGElement, path: string): SVGTextElement => {
    const text = group(svg, path).querySelector<SVGTextElement>('text');
    if (!text) throw new Error(path);
    return text;
  };
  const placeOf = (el: Element): { x: number; y: number } => ({ x: Number(el.getAttribute('x')), y: Number(el.getAttribute('y')) });
  const saved = (i: number): unknown => objects(docNow().steps)[i]?.labelAt;

  it.each([undefined, 5])('is the only part of a message that can be dragged (format %s)', async (format) => {
    const svg = await drawn({ ...FILE, ...(format ? { format } : {}) });
    expect(sequenceGesture.grip(group(svg, 'steps.0'), labelOf(svg, 'steps.0'), { x: 0, y: 0 })).toBe('label');
    const line = group(svg, 'steps.0').querySelector('path.oak-hit');
    expect(line && sequenceGesture.grip(group(svg, 'steps.0'), line, { x: 0, y: 0 })).toBeUndefined();
  });

  it.each([undefined, 5])('follows the pointer along the line and stays where the engine draws it (format %s)', async (format) => {
    const doc = { ...FILE, ...(format ? { format } : {}) };
    openPartDoc(doc, 'sequence', ['steps.0']);
    const svg = await drawn(doc);
    const text = labelOf(svg, 'steps.0');
    const from = placeOf(text);
    const drag = sequenceGesture.start(svg, { path: 'steps.0', group: group(svg, 'steps.0'), grip: 'label', p0: from });
    drag?.move({ x: from.x + 20, y: from.y + 50 }, false);
    expect(text.getAttribute('transform')).toBe('translate(20 0)');
    expect(drag?.finish()).toBe(true);
    expect(saved(0)).toBeGreaterThan(0.5);
    const after = placeOf(labelOf(await drawn(docNow()), 'steps.0'));
    expect(Math.abs(after.x - from.x - 20)).toBeLessThan(2);
    expect(after.y).toBe(from.y);
  });

  it('goes back to its usual place when it is let go near it', async () => {
    const doc = { ...FILE, steps: [{ from: 'a', to: 'b', label: 'comprar', labelAt: 0.9 }] };
    openPartDoc(doc, 'sequence', ['steps.0']);
    const svg = await drawn(doc);
    const from = placeOf(labelOf(svg, 'steps.0'));
    const usual = placeOf(labelOf(await drawn({ ...FILE }), 'steps.0'));
    const again = await drawn(doc);
    const drag = sequenceGesture.start(again, { path: 'steps.0', group: group(again, 'steps.0'), grip: 'label', p0: from });
    drag?.move({ x: usual.x + 1, y: from.y }, false);
    expect(drag?.finish()).toBe(true);
    expect(objects(docNow().steps)[0]).not.toHaveProperty('labelAt');
  });

  it('goes around a message to itself', async () => {
    openPartDoc(FILE, 'sequence', ['steps.1']);
    const svg = await drawn(FILE);
    const from = placeOf(labelOf(svg, 'steps.1'));
    const drag = sequenceGesture.start(svg, { path: 'steps.1', group: group(svg, 'steps.1'), grip: 'label', p0: from });
    drag?.move({ x: from.x, y: from.y + 200 }, false);
    expect(drag?.finish()).toBe(true);
    expect(saved(1)).toBe(1);
  });

  it('comes back when the drag is cancelled', async () => {
    openPartDoc(FILE, 'sequence', ['steps.0']);
    const svg = await drawn(FILE);
    const text = labelOf(svg, 'steps.0');
    const drag = sequenceGesture.start(svg, { path: 'steps.0', group: group(svg, 'steps.0'), grip: 'label', p0: placeOf(text) });
    drag?.move({ x: 0, y: 0 }, false);
    drag?.restore();
    expect(text.getAttribute('transform')).toBeNull();
    expect(saved(0)).toBeUndefined();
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
