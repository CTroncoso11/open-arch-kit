import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../canvas-ops.js';
import type { Timeline } from 'oak-format/engine/motion/index.js';
import { parseDiagram } from 'oak-format/engine/render/index.js';
import type { Scene } from 'oak-format/engine/scene/index.js';
import type { Data } from './result.js';
import { actionsOn, explainPlayed, playsOf } from './scene-text.js';

const NODES: JsonObject[] = [{ id: 'app', title: 'App' }, { id: 'api', title: 'API', motion: 'latido' }, { id: 'db', title: 'BD' }];
const EDGES: JsonObject[] = [{ from: 'app', to: 'api', carry: 'recibo' }, { from: 'api', to: 'db' }];
const ANIMATE: JsonObject = {
  preset: 'scene',
  steps: [
    {
      label: 'Sale el pedido',
      actions: [
        {
          do: 'send',
          packet: 'pedido',
          path: ['app', 'api'],
          overMs: 1000,
          then: [
            { do: 'play', motion: 'latido', on: 'api', times: 2 },
            { do: 'set', on: { from: 'api', to: 'db' }, look: { weight: 3 } },
          ],
        },
      ],
    },
    { label: 'Vuelve', holdMs: 2000, actions: [{ do: 'show', on: ['db', { from: 'db', to: 'api' }], with: 'fade' }] },
  ],
};
const SHOP: JsonObject = {
  type: 'architecture',
  format: 2,
  motions: { latido: { durationMs: 600, frames: [{ at: 0, scale: 1 }, { at: 50, scale: 1.1 }] } },
  packets: { pedido: {}, recibo: {} },
  nodes: NODES,
  zones: [],
  edges: EDGES,
  animate: ANIMATE,
};
const SPEC = parseDiagram(SHOP);

const BOX = { x: 0, y: 0, width: 1, height: 1 };
const SCENE: Scene = {
  preset: 'scene',
  loop: true,
  totalMs: 4200,
  bounds: BOX,
  tracks: [],
  trips: [],
  warnings: [],
  pieces: [
    { ref: { in: 'node', id: 'api' }, role: 'node', look: {}, motion: 'latido', index: 1, box: BOX, rest: {} },
    { ref: { in: 'edge', index: 0 }, role: 'edge', from: 'app', to: 'api', look: {}, carry: 'recibo', index: 3, box: BOX, rest: {} },
  ],
  loops: [{ motion: 'latido', pieces: [1], periodMs: 600, frames: [], inTracks: [] }],
  cargo: [{ piece: 3, packet: {}, way: [], travelMs: 900, everyMs: 1200, travel: 'forward' }],
  steps: [
    {
      nodes: [],
      edges: [],
      label: 'Sale el pedido',
      startMs: 0,
      holdMs: 2200,
      actions: [
        { path: [0], kind: 'send', startMs: 0, endMs: 1000 },
        { path: [0, 0], kind: 'play', startMs: 1000, endMs: 2200 },
        { path: [0, 1], kind: 'set', startMs: 1000, endMs: 1250 },
      ],
    },
    { nodes: [], edges: [], label: 'Vuelve', startMs: 2200, holdMs: 2000, actions: [{ path: [0], kind: 'show', startMs: 2200, endMs: 2600 }] },
  ],
};

const SEND = { do: 'send', packet: 'pedido', path: ['app', 'api'], overMs: 1000 };
const PLAY = { do: 'play', motion: 'latido', on: 'api', times: 2 };
const SET = { do: 'set', on: { from: 'api', to: 'db' }, look: { weight: 3 } };
const SHOW = { do: 'show', on: ['db', { from: 'db', to: 'api' }], with: 'fade' };

describe('explainPlayed', () => {
  it('gives each step and each action with its place, its times and its line', () => {
    const lineAt = (path: readonly (string | number)[]): number | undefined => (path.join('.') === 'animate.steps.0.actions.0.then.1' ? 31 : undefined);
    expect(explainPlayed(SPEC, SCENE, lineAt)).toEqual({
      preset: 'scene',
      totalMs: 4200,
      loop: true,
      steps: [
        {
          index: 0,
          caption: 'Sale el pedido',
          ids: [],
          fromMs: 0,
          toMs: 2200,
          actions: [
            { actionPath: [0], ...SEND, fromMs: 0, toMs: 1000 },
            { actionPath: [0, 0], ...PLAY, fromMs: 1000, toMs: 2200 },
            { actionPath: [0, 1], ...SET, fromMs: 1000, toMs: 1250, line: 31 },
          ],
        },
        { index: 1, caption: 'Vuelve', ids: [], fromMs: 2200, toMs: 4200, actions: [{ actionPath: [0], ...SHOW, fromMs: 2200, toMs: 2600 }] },
      ],
      always: [
        { motion: 'latido', on: ['api'], everyMs: 600 },
        { packet: 'recibo', on: [{ from: 'app', to: 'api' }], everyMs: 1200 },
      ],
    });
  });

  it('gives its times in whole milliseconds, also those that are fitted to the round', () => {
    const [first, ...later] = SCENE.steps;
    if (!first) throw new Error('no step');
    const actions = first.actions.map((time) => ({ ...time, startMs: time.startMs + 1 / 3, endMs: time.endMs + 1000 / 6 }));
    const fitted: Scene = { ...SCENE, totalMs: 4200.4, cargo: SCENE.cargo.map((cargo) => ({ ...cargo, everyMs: 6100 / 6 })), steps: [{ ...first, holdMs: 2200.25, actions }, ...later] };
    const told = explainPlayed(SPEC, fitted);
    expect(JSON.stringify(told)).not.toMatch(/Ms":\d+\.\d/);
    expect(told).toMatchObject({ steps: [{ actions: [{ fromMs: 0, toMs: 1167 }, {}, {}] }, {}], always: [{}, { packet: 'recibo', everyMs: 1017 }] });
  });

  it('says that pulse does not run the actions, and how to run them', () => {
    const told = explainPlayed(parseDiagram({ ...SHOP, animate: { ...ANIMATE, preset: 'pulse' } }), { ...SCENE, preset: 'pulse' });
    expect(told).toMatchObject({ preset: 'pulse', actionsRun: false, steps: [], editWith: [expect.stringContaining('preset: "scene"') as string] });
  });

  it('gives the steps of a diagram without actions, also the last one that shows what no step names', () => {
    const plain = parseDiagram({ type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }], edges: [], animate: { preset: 'build', loop: false, steps: [{ ids: ['a'], label: 'Uno' }] } });
    const played: Timeline = { preset: 'build', loop: false, totalMs: 4300, steps: [{ nodes: ['a'], edges: [], label: 'Uno', startMs: 0, holdMs: 2600 }, { nodes: ['b'], edges: [], startMs: 2600, holdMs: 1700 }] };
    expect(explainPlayed(plain, played)).toEqual({
      preset: 'build',
      totalMs: 4300,
      loop: false,
      steps: [
        { index: 0, caption: 'Uno', ids: ['a'], fromMs: 0, toMs: 2600, actions: [] },
        { index: 1, ids: ['b'], fromMs: 2600, toMs: 4300, inNoStep: true, actions: [] },
      ],
      always: [],
    });
  });
});

describe('playsOf', () => {
  it('counts the steps of an animation', () => {
    expect(playsOf(SPEC, SCENE)).toEqual({ preset: 'scene', steps: 2, totalMs: 4200, loop: true });
  });

  it('says that there are no steps when only something always moves', () => {
    const { animate: _animate, ...still } = SHOP;
    expect(playsOf(parseDiagram(still), { ...SCENE, steps: [] })).toEqual({ steps: 0, continuous: true });
  });
});

describe('actionsOn', () => {
  const on = (element: JsonObject | undefined): Data[] => actionsOn(SHOP, element ?? {});

  it('finds what a box takes part in, the trips that reach it too', () => {
    expect(on(NODES[1])).toEqual([{ step: 0, actionPath: [0], ...SEND }, { step: 0, actionPath: [0, 0], ...PLAY }]);
    expect(on(NODES[2])).toEqual([{ step: 1, actionPath: [0], ...SHOW }]);
  });

  it('finds a connection by its ends in any direction', () => {
    expect(on(EDGES[0])).toEqual([{ step: 0, actionPath: [0], ...SEND }]);
    expect(on(EDGES[1])).toEqual([{ step: 0, actionPath: [0, 1], ...SET }, { step: 1, actionPath: [0], ...SHOW }]);
  });

  it('leaves out what is badly written', () => {
    const broken: JsonObject = { ...SHOP, animate: { steps: [{ actions: [{ do: 'send', path: ['app'] }, { do: 'fly' }] }] } };
    expect(actionsOn(broken, NODES[0] ?? {})).toEqual([]);
  });
});
