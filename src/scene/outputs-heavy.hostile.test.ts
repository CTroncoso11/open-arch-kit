import { describe, expect, it } from 'vitest';
import { readDiagram } from 'oak-format/engine/read-diagram.js';
import { HEAVIEST } from 'oak-format/engine/test-utils/heavy.js';
import { filesOf } from '../test-utils/hostile-files.js';
import { expectQuick } from 'oak-format/engine/test-utils/hostile.js';
import { buildScene, presetIn, sceneSourceOf } from 'oak-format/engine/scene/index.js';

describe('the heaviest file that the limits let in', () => {
  const MAX_BYTES = 30_000_000;

  it.each(HEAVIEST)('%s', async (_name, file) => {
    const source = sceneSourceOf(readDiagram(file).spec);
    const points = source ? buildScene('', source, presetIn(source.animate)).tracks.reduce((sum, track) => sum + track.points.length, 0) : 0;
    expect(points, 'points of a round: more take minutes to write').toBeLessThan(500_000);
    const out = await expectQuick(() => filesOf(file, ['svg-animated', 'html']), 20_000);
    for (const [format, text] of Object.entries(out)) expect(text.length, format).toBeLessThan(MAX_BYTES);
  });
});
