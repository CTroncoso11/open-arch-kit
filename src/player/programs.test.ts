import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readSource } from '../read-source.js';
import { ENGINE_EXAMPLES } from '../test-utils/engine-package.js';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { resolveLook } from 'oak-format/engine/model/look/resolve.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { asCase, isPlayable, Programs } from 'oak-format/engine/player/programs.js';

async function programsOf(example: string): Promise<Programs> {
  const { data: spec } = readSource(join(ENGINE_EXAMPLES, `${example}.oak`));
  if (!isObject(spec)) throw new Error('unread');
  const { svg } = await renderDiagram(parseDiagram(spec));
  return new Programs(svg, resolveLook(spec));
}

describe('what a drawing can play', () => {
  it('its cases, with what they answer', async () => {
    const programs = await programsOf('compra-con-escenarios');
    expect(programs.ownPreset).toBeUndefined();
    expect(programs.cases.map(({ id, data }) => [id, data?.stock])).toEqual([['normal', 3], ['rechazada', 3], ['agotado', 0], ['caida', 3]]);
    const played = programs.cases.map((item) => programs.scenario(item));
    expect(played.map(({ result }) => result)).toEqual([201, 402, 409, 503].map((code) => ({ answer: String(code), isAsExpected: true })));
    for (const { timeline, svg } of played) {
      expect(timeline).toMatchObject({ loop: false });
      expect(timeline.totalMs).toBeGreaterThan(1000);
      expect(svg).toContain('@keyframes');
    }
    const [first] = programs.cases;
    if (!first) throw new Error('no cases');
    expect(programs.scenario({ ...first, expect: 500 }).result).toEqual({ answer: '201', isAsExpected: false });
  });

  it('its taps, each one from where the last one left it', async () => {
    const programs = await programsOf('compra-interactiva');
    const [client, api] = programs.taps;
    if (!client || !api) throw new Error('no taps');
    const first = programs.tap(client, undefined);
    const next = programs.tap(api, first?.at(0));
    const alone = programs.tap(api, undefined);
    expect(first?.timeline).toMatchObject({ loop: false });
    expect(next?.svg).not.toBe(alone?.svg);
    expect(next?.svg).toContain('Con pedido');
    expect(alone?.svg).not.toContain('Con pedido');
    expect(first?.svg).not.toContain('tok_');
  });

  it('nothing in a file without taps and cases', () => {
    expect(isPlayable({ type: 'flow', nodes: [] })).toBe(false);
    expect(isPlayable({ type: 'flow', taps: [{ on: 'a', actions: [] }] })).toBe(false);
  });
});

describe('a case as the animation of its diagram', () => {
  const diagram: JsonObject = { type: 'flow', animate: { loop: true }, scenarios: [{ id: 'a', steps: [{ label: 'uno' }] }] };
  it('goes once and leaves the rest', () => {
    expect(asCase(diagram, 'a')).toEqual({ ...diagram, animate: { preset: 'scene', loop: false, steps: [{ label: 'uno' }] } });
  });
  it.each(['b', 'constructor', ''])('is not there: %j', (id) => expect(asCase(diagram, id)).toBe(diagram));
});
