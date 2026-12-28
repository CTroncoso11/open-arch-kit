import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../canvas-ops.js';
import type { Action } from 'oak-format/engine/model/scene/data.js';
import type { Timeline } from 'oak-format/engine/motion/index.js';
import { parseDiagram } from 'oak-format/engine/render/index.js';
import type { Scene } from 'oak-format/engine/scene/index.js';
import { actionText, actionsOn, explainPlayed, playedLine } from './scene-text.js';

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

describe('explainPlayed', () => {
  it('gives each step and each action with its place, its times and its line', () => {
    const lineAt = (path: readonly (string | number)[]): number | undefined => (path.join('.') === 'animate.steps.0.actions.0.then.1' ? 31 : undefined);
    expect(explainPlayed(SPEC, SCENE, lineAt).split('\n')).toEqual([
      'Animación scene · 2 pasos · 4200 ms por vuelta, se repite',
      'Paso 0 "Sale el pedido" · 0 a 2200 ms',
      '  [0] send pedido app -> api [over: 1s] · 0 a 1000 ms',
      '    [0, 0] play latido on api [times: 2] · 1000 a 2200 ms',
      '    [0, 1] set api -> db [weight: 3] · 1000 a 1250 ms · línea 31',
      'Paso 1 "Vuelve" · 2200 a 4200 ms',
      '  [0] show db, db -> api [with: fade] · 2200 a 2600 ms',
      'Siempre: latido en api, cada 600 ms',
      'Siempre: el paquete recibo por app -> api, uno cada 1200 ms',
      'Lo que está más adentro empieza cuando termina lo de arriba. Para cambiar una acción: animation_edit con step (el número del paso) y path (los números entre corchetes; actionPath donde animation_edit es una tool).',
    ]);
  });

  it('gives its times in whole milliseconds, also those that are fitted to the round', () => {
    const [first, ...later] = SCENE.steps;
    if (!first) throw new Error('no step');
    const actions = first.actions.map((time) => ({ ...time, startMs: time.startMs + 1 / 3, endMs: time.endMs + 1000 / 6 }));
    const fitted: Scene = { ...SCENE, totalMs: 4200.4, cargo: SCENE.cargo.map((cargo) => ({ ...cargo, everyMs: 6100 / 6 })), steps: [{ ...first, holdMs: 2200.25, actions }, ...later] };
    const lines = explainPlayed(SPEC, fitted).split('\n');
    expect(lines.filter((line) => /\d[.,]\d+ ms/.test(line))).toEqual([]);
    expect(lines).toContain('  [0] send pedido app -> api [over: 1s] · 0 a 1167 ms');
    expect(lines).toContain('Siempre: el paquete recibo por app -> api, uno cada 1017 ms');
  });

  it('says that pulse does not run the actions, and how to run them', () => {
    const text = explainPlayed(parseDiagram({ ...SHOP, animate: { ...ANIMATE, preset: 'pulse' } }), { ...SCENE, preset: 'pulse' });
    expect(text).toContain('las acciones no corren. Usa scene');
    expect(text).not.toContain('send pedido');
  });

  it('gives the steps of a diagram without actions, also the last one that shows what no step names', () => {
    const plain = parseDiagram({ type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }], edges: [], animate: { preset: 'build', loop: false, steps: [{ ids: ['a'], label: 'Uno' }] } });
    const played: Timeline = { preset: 'build', loop: false, totalMs: 4300, steps: [{ nodes: ['a'], edges: [], label: 'Uno', startMs: 0, holdMs: 2600 }, { nodes: ['b'], edges: [], startMs: 2600, holdMs: 1700 }] };
    expect(explainPlayed(plain, played).split('\n')).toEqual(['Animación build · 2 pasos · 4300 ms, una sola vez', 'Paso 0 "Uno" · a · 0 a 2600 ms', 'Paso 1 b · 2600 a 4300 ms · lo que ningún paso nombra']);
  });

  it('says that there are no steps when only something always moves', () => {
    const { animate: _animate, ...still } = SHOP;
    expect(playedLine(parseDiagram(still), { ...SCENE, steps: [] })).toBe('Movimiento continuo, sin pasos');
  });
});

describe('actionText', () => {
  it.each<[Action, string]>([
    [{ do: 'send', packet: 'p', path: ['a', 'b', 'c'], count: 3 }, 'send p a -> b -> c [count: 3]'],
    [{ do: 'play', motion: 'm', on: { from: 'a', to: 'b' } }, 'play m on a -> b'],
    [{ do: 'set', on: 'a', look: { fill: 'teal', dash: [4, 2] } }, 'set a [fill: teal, dash: [4, 2]]'],
    [{ do: 'hide', on: ['a', 'b'] }, 'hide a, b'],
  ])('%o', (action, text) => {
    expect(actionText(action)).toBe(text);
  });
});

describe('actionsOn', () => {
  const on = (element: JsonObject | undefined): string[] => actionsOn(SHOP, element ?? {});

  it('finds what a box takes part in, the trips that reach it too', () => {
    expect(on(NODES[1])).toEqual(['- paso 0 [0] send pedido app -> api [over: 1s]', '- paso 0 [0, 0] play latido on api [times: 2]']);
    expect(on(NODES[2])).toEqual(['- paso 1 [0] show db, db -> api [with: fade]']);
  });

  it('finds a connection by its ends in any direction', () => {
    expect(on(EDGES[0])).toEqual(['- paso 0 [0] send pedido app -> api [over: 1s]']);
    expect(on(EDGES[1])).toEqual(['- paso 0 [0, 1] set api -> db [weight: 3]', '- paso 1 [0] show db, db -> api [with: fade]']);
  });

  it('leaves out what is badly written', () => {
    const broken: JsonObject = { ...SHOP, animate: { steps: [{ actions: [{ do: 'send', path: ['app'] }, { do: 'fly' }] }] } };
    expect(actionsOn(broken, NODES[0] ?? {})).toEqual([]);
  });
});
