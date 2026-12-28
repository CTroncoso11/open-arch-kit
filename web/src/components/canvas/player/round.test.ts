// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { motionGraph } from 'oak-format/engine/motion/index.js';
import { resolvedView } from 'oak-format/engine/model/look/resolve.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { readScene, sceneSourceOf } from 'oak-format/engine/scene/index.js';
import { withStep } from './action-tree';
import { presetOf, roundOf, timesOf, type RoundSource } from './round';
import { animateOf } from './step-elements';

const node = (id: string, x: number): string => `<g class="oak-node" data-id="${id}" data-x="${x}" data-y="0" data-w="100" data-h="50"><rect x="${x}" y="0" width="100" height="50"/></g>`;
const HTML = `<svg data-oak="flow" viewBox="0 0 400 100">${node('a', 0)}${node('b', 200)}<g class="oak-edge" data-index="0" data-from="a" data-to="b"><path d="M100 25H200"/></g></svg>`;
const DOC: JsonObject = {
  type: 'flow',
  format: 2,
  packets: { pedido: { color: 'amber' } },
  nodes: [{ id: 'a' }, { id: 'b' }],
  edges: [{ from: 'a', to: 'b' }],
  animate: { steps: [{ actions: [{ do: 'send', packet: 'pedido', path: ['a', 'b'], overMs: 1000 }, { do: 'hide', on: ['b'], delayMs: 200, overMs: 300 }] }, { ids: ['a'], holdMs: 700 }] },
};
const spec = animateOf(DOC.animate);

function source(doc: JsonObject = DOC): RoundSource {
  const resolved = resolvedView(doc);
  const scene = resolved && sceneSourceOf(resolved);
  return { graph: motionGraph(HTML), ...(scene ? { scene: readScene(HTML, scene, 'scene') } : {}) };
}

describe('the round of a diagram', () => {
  it('says when each action starts and ends, and the step lasts as long as the longest', () => {
    const round = roundOf(source(), spec);
    expect(timesOf(round.steps[0]).get('0')).toMatchObject({ startMs: 0, endMs: 1000 });
    expect(timesOf(round.steps[0]).get('1')).toMatchObject({ startMs: 0, endMs: 500 });
    expect(round.steps.map((s) => [s.startMs, s.holdMs])).toEqual([[0, 1000], [1000, 700]]);
  });

  it('is counted with a change that is not written yet', () => {
    const round = roundOf(source(), spec, (animate) => withStep(animate, 1, (step) => ({ ...step, holdMs: 2000 })));
    expect(round.totalMs).toBe(3000);
    expect(roundOf(source(), spec).totalMs).toBe(1700);
  });

  it('still has its steps when the scene cannot be read', () => {
    const { graph } = source();
    expect(roundOf({ graph }, { steps: [{ ids: ['a'], holdMs: 500 }] }).steps).toHaveLength(1);
  });

  it('plays the scene when there are actions and nobody chose something else', () => {
    expect(presetOf(spec)).toBe('scene');
    expect(presetOf({ steps: [{ ids: ['a'] }] })).toBe('walkthrough');
    expect(presetOf({ ...spec, preset: 'build' })).toBe('build');
  });
});
