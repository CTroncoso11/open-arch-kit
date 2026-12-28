import { describe, expect, it } from 'vitest';
import type { Action } from 'oak-format/engine/model/scene/data.js';
import { briefThings, type BriefScene } from './brief.js';

const MOTIONS = { beat: { durationMs: 100, frames: [{ at: 50, scale: 1.1 }] } };
const LOOP = { pieces: [0], frames: [], inTracks: [] };
const CARGO = { piece: 0, packet: {}, way: [], everyMs: 1200, travel: 'forward' } as const;

const sceneOf = (actions: readonly Action[], times: readonly (readonly [startMs: number, endMs: number])[], more: Partial<BriefScene> = {}): BriefScene => ({
  steps: [{ nodes: [], edges: [], startMs: 0, holdMs: 5000, actions: times.map(([startMs, endMs], i) => ({ path: [i], kind: actions[i]?.do ?? 'set', startMs, endMs })) }],
  loops: [],
  cargo: [],
  ...more,
});
const source = (actions: Action[]) => ({ animate: { steps: [{ actions }] }, definitions: { motions: MOTIONS } });

describe('briefThings', () => {
  it('names the actions that last less than two frames, with their step', () => {
    const actions: Action[] = [
      { do: 'set', on: 'a', look: { opacity: 0 }, overMs: 150 },
      { do: 'set', on: 'a', look: { opacity: 1 }, overMs: 200 },
    ];
    expect(briefThings(sceneOf(actions, [[0, 150], [0, 200]]), source(actions), 10)).toEqual([{ kind: 'set', step: 0, ms: 150 }]);
    expect(briefThings(sceneOf(actions, [[0, 150], [0, 200]]), source(actions), 20)).toEqual([]);
  });

  it('counts one repetition of a play, and neither its delay nor what changes at once', () => {
    const actions: Action[] = [
      { do: 'play', motion: 'beat', on: 'a', times: 10, delayMs: 3000 },
      { do: 'set', on: 'a', look: { opacity: 0 }, overMs: 0, delayMs: 300 },
    ];
    expect(briefThings(sceneOf(actions, [[0, 4000], [0, 300]]), source(actions), 10)).toEqual([{ kind: 'play', step: 0, ms: 100 }]);
  });

  it('knows how long an entrance of the file lasts', () => {
    const actions: Action[] = [{ do: 'show', on: ['a'], with: 'drop' }];
    const { animate, definitions } = source(actions);
    const drop = { durationMs: 1000, frames: [{ at: 0, y: -60 }] };
    expect(briefThings(sceneOf(actions, [[0, 100]]), { animate, definitions: { ...definitions, transitions: { drop } } }, 10)).toEqual([{ kind: 'show', step: 0, ms: 100 }]);
    expect(briefThings(sceneOf(actions, [[0, 1000]]), { animate, definitions: { ...definitions, transitions: { drop } } }, 3)).toEqual([]);
  });

  it('counts with the round as it is played, when its total stretches or shrinks it', () => {
    const actions: Action[] = [{ do: 'set', on: 'a', look: { opacity: 0 }, overMs: 400 }];
    expect(briefThings(sceneOf(actions, [[0, 80]]), source(actions), 20)).toEqual([{ kind: 'set', step: 0, ms: 80 }]);
  });

  it('names the animations that never stop and the packets that always pass', () => {
    const more = { loops: [{ ...LOOP, motion: 'beat', periodMs: 100 }, { ...LOOP, motion: 'slow', periodMs: 900 }], cargo: [{ ...CARGO, travelMs: 90 }] };
    expect(briefThings(sceneOf([], [], more), source([]), 10)).toEqual([{ kind: 'motion', name: 'beat', ms: 100 }, { kind: 'carry', ms: 90 }]);
  });
});
