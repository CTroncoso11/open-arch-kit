// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { parseOak } from 'oak-format/engine/dsl/index.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { lineWith } from './test/examples';
import { shownDiagram, type ShownDiagram } from './read-text';
import { lineSpans, linesAt, type PlayedSteps } from './running';

const TEXT = `architecture right format 3
packet p "P"
api "API"
base "Base"
api -> base
animate scene
  step api hold 1s
  step base
    send p api -> base [over: 400ms, delay: 100ms]
      hide base [over: 200ms]
    show api [over: 300ms]
scenario bien
  step
    send p api -> base [over: 1s]
  step
    hide api [over: 500ms]
on tap api
  hide base [over: 200ms]
    show base [over: 100ms]
`;
const line = (words: string, from?: number): number => lineWith(TEXT, words, from);

function shownIn(text: string): ShownDiagram {
  const shown = shownDiagram(text, undefined);
  if (!shown) throw new Error('no diagram');
  return shown;
}
const drawn = async (text: string): Promise<string> => (await renderDiagram(parseDiagram(parseOak(text).data))).svg;

async function when(played: PlayedSteps, text = TEXT): Promise<(ms: number) => number[]> {
  const spans = lineSpans(shownIn(text), played, await drawn(text));
  return (ms) => [...linesAt(spans, ms)].sort((a, b) => a - b);
}

describe('the lines that play', () => {
  it('are the step and its actions, each one after its wait and the one that it is under', async () => {
    const at = await when({ place: undefined, preset: 'scene' });
    const [step, send, hide, show] = [line('step base'), line('delay: 100ms'), line('over: 200ms'), line('show api')];
    expect(at(0)).toEqual([line('step api')]);
    expect(at(999)).toEqual([line('step api')]);
    expect(at(1050)).toEqual([step, show]);
    expect(at(1200)).toEqual([step, send, show]);
    expect(at(1400)).toEqual([step, send]);
    expect(at(1600)).toEqual([step, hide]);
    expect(at(1700)).toEqual([]);
  });

  it('go with the times of a round with a written length', async () => {
    const at = await when({ place: undefined, preset: 'scene' }, TEXT.replace('animate scene', 'animate scene 3400ms'));
    expect(at(1999)).toEqual([line('step api')]);
    expect(at(2100)).toEqual([line('step base'), line('show api')]);
    expect(at(2300)).toEqual([line('step base'), line('delay: 100ms'), line('show api')]);
  });

  it('are the one that runs an effect while all of it plays, and those after it keep their own', async () => {
    const text = `architecture right format 4
effect alert target
  set target [fill: teal, over: 300ms]
    set target [fill: red, over: 200ms]
  hide target [over: 100ms]
transition drop 700ms
  at 0% [y: -60]
api "API"
base "Base"
animate scene
  step base
    run alert on api [delay: 100ms]
      hide base [over: 400ms]
    show base [with: drop]
`;
    const at = await when({ place: undefined, preset: 'scene' }, text);
    const [step, run, hide, show] = ['step base', 'run alert', 'hide base', 'show base'].map((words) => lineWith(text, words));
    expect(at(50)).toEqual([step, show]);
    expect(at(550)).toEqual([step, run, show]);
    expect(at(650)).toEqual([step, hide, show]);
    expect(at(900)).toEqual([step, hide]);
  });

  it('are those of a case, or of a tap', async () => {
    const at = await when({ place: { kind: 'case', id: 'bien' }, preset: 'scene' });
    const first = line('step', line('scenario'));
    expect(at(500)).toEqual([first, first + 1]);
    expect(at(1100)).toEqual([first + 2, first + 3]);
    const tap = await when({ place: { kind: 'tap', id: 'api' }, preset: 'scene' });
    expect(tap(100)).toEqual([line('on tap'), line('on tap') + 1]);
    expect(tap(250)).toEqual([line('on tap'), line('on tap') + 2]);
    expect(lineSpans(shownIn(TEXT), { place: { kind: 'case', id: 'otro' }, preset: 'scene' }, await drawn(TEXT))).toEqual([]);
  });

  it('are the one of `animate` when nobody wrote the steps', async () => {
    const text = 'flow\na "A"\nb "B"\na -> b\nanimate\n';
    const at = await when({ place: undefined, preset: 'walkthrough' }, text);
    expect(at(10)).toEqual([5]);
  });

  it('are still the steps when there is no drawing to count with', () => {
    const timeline = { totalMs: 1500, loop: true, steps: [{ startMs: 0, holdMs: 1000 }, { startMs: 1000, holdMs: 500 }] };
    expect([...linesAt(lineSpans(shownIn(TEXT), { place: undefined, preset: 'scene', timeline }, undefined), 1200)]).toEqual([line('step base')]);
  });
});
