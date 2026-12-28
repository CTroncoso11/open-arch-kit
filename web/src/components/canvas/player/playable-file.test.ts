// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runJob } from '../../../drawing/run-job';
import { MOTION_PRESETS } from '../../../api/client';
import { playableSvg } from './stage';
import { ENGINE_EXAMPLES } from '../../../../../src/test-utils/engine-package.ts';

const EXAMPLE = join(ENGINE_EXAMPLES, 'order-in-motion.oak');

describe('the file the player opens', () => {
  it.each(MOTION_PRESETS)('is a valid SVG for %s', async (motion) => {
    const done = await runJob({ kind: 'sheet', file: 'order-in-motion.oak', text: readFileSync(EXAMPLE, 'utf8'), fileRefs: 'refuse', format: 'svg-animated', options: { motion } });
    if (done.type !== 'done' || done.result.kind !== 'sheet') throw new Error('sheet job failed');
    const file = new DOMParser().parseFromString(playableSvg(done.result.svg, 'full'), 'image/svg+xml');
    expect(file.querySelector('parsererror')?.textContent).toBeUndefined();
    expect(file.querySelectorAll('.oak-node')).toHaveLength(6);
  });
});
