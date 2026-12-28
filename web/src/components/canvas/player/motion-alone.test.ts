import { beforeEach, describe, expect, it } from 'vitest';
import { parseOak } from 'oak-format/engine/dsl/index.js';
import { resolvedView, type ResolvedDoc } from 'oak-format/engine/model/look/resolve.js';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { buildScene, sceneSourceOf } from 'oak-format/engine/scene/index.js';
import { useDoc } from '../../../store/doc';
import { motionSource, motionUsers, withMotionAlone } from './motion-alone';

const TEXT = `architecture right format 3
style .viva [motion: respira]
motion latido 400ms
  at 0% [scale: 1]
  at 50% [scale: 1.1]
motion respira 2s
  at 0% [opacity: 1]
  at 50% [opacity: 0.5]
motion sola 1s
  at 0% [x: 0]
api "API" [class: viva]
base "Base" [motion: latido]
api -> base [motion: respira]
animate loop
  step api
  step base
    show base
      play latido on api
      play latido on api -> base
      play latido on api [times: 2]
  step
    play latido on base
`;

function read(text: string): { doc: JsonObject; seen: ResolvedDoc } {
  const { data } = parseOak(text);
  const seen = isObject(data) ? resolvedView(data) : undefined;
  if (!isObject(data) || !seen) throw new Error('no diagram');
  return { doc: data, seen };
}

describe('an animation by itself', () => {
  beforeEach(() => useDoc.setState({ file: 'a.oak', text: TEXT, page: undefined }));

  it('goes on the pieces of the first step that plays it, else on those that have it, also from a style', () => {
    const { seen } = read(TEXT);
    expect(motionUsers(seen, 'latido')).toEqual(['api', { from: 'api', to: 'base' }]);
    expect(motionUsers(seen, 'respira')).toEqual(['api', { from: 'api', to: 'base' }]);
    expect(motionUsers(seen, 'sola')).toEqual([]);
    expect(motionUsers(read(TEXT.replace(/animate[^]*/, 'on tap api\n  play latido on base\n')).seen, 'latido')).toEqual(['base']);
  });

  it('is the only thing that moves, as many times as it is asked', async () => {
    const { doc, seen } = read(TEXT);
    const alone = withMotionAlone(doc, seen, 'latido', 3);
    const spec = parseDiagram(alone);
    const source = sceneSourceOf(spec);
    const scene = source && buildScene((await renderDiagram(spec)).svg, source, 'scene');
    expect(scene).toMatchObject({ totalMs: 1200, loop: false, loops: [], warnings: [] });
    expect(scene?.steps).toHaveLength(1);
    expect(new Set(scene?.tracks.map(({ property }) => property))).toEqual(new Set(['scale']));
    // Each point of the animation is at its part of the turn: the frame that the code shows is this one.
    expect(scene?.tracks[0]?.points).toContainEqual(expect.objectContaining({ atMs: 200, value: 1.1 }));
    expect(doc.animate).toMatchObject({ loop: true });
  });

  it('is the open file with a change, or nothing when it cannot be', () => {
    expect(motionSource('latido', 2)).toMatchObject({ file: 'a.json' });
    expect(motionSource('sola', 2)).toBeUndefined();
    useDoc.setState({ text: TEXT.replace('step api', 'step api hold nunca') });
    expect(motionSource('latido', 2)).toBeUndefined();
  });
});
