// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runJob } from '../../../drawing/run-job';
import { MOTION_PRESETS } from '../../../api/client';
import { playableSvg } from './stage';
import { ENGINE_EXAMPLES } from '../../../../../src/test-utils/engine-package.ts';

const EXAMPLE = join(ENGINE_EXAMPLES, 'order-in-motion.oak');
/** The icon of CloudFront has its own `<defs>`, inside those of the drawing. */
const OWN_DEFS = 'architecture\ncdn [tech: aws.cloudfront]\napi [tech: aws.apigateway]\ncdn -> api\n';

async function playedFile(name: string, text: string, motion: (typeof MOTION_PRESETS)[number]): Promise<Document> {
  const done = await runJob({ kind: 'sheet', file: name, text, fileRefs: 'refuse', format: 'svg-animated', options: { motion } });
  if (done.type !== 'done' || done.result.kind !== 'sheet') throw new Error('sheet job failed');
  return new DOMParser().parseFromString(playableSvg(done.result.svg, 'full'), 'image/svg+xml');
}

describe('the file the player opens', () => {
  it.each(MOTION_PRESETS)('is a valid SVG for %s', async (motion) => {
    const file = await playedFile('order-in-motion.oak', readFileSync(EXAMPLE, 'utf8'), motion);
    expect(file.querySelector('parsererror')?.textContent).toBeUndefined();
    expect(file.querySelectorAll('.oak-node')).toHaveLength(6);
  });

  it.each(MOTION_PRESETS)('is a valid SVG for %s with an icon that has its own defs', async (motion) => {
    const file = await playedFile('cdn.oak', OWN_DEFS, motion);
    expect(file.querySelector('parsererror')?.textContent).toBeUndefined();
    expect(file.querySelectorAll('.oak-node')).toHaveLength(2);
  });
});
