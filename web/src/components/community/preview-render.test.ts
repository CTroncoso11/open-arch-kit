import { describe, expect, it } from 'vitest';
import type { PackageCopy } from 'oak-format/engine/model/four/types.js';
import { runJob } from '../../drawing/run-job';
import { previewDocument } from './preview-data';

const COPY: PackageCopy = {
  version: 1,
  order: 1,
  palette: { teal: ['#0b4f59', '#7fd1de'] },
  colors: { brand: '#c33c00' },
  styles: { '.soft': { order: 1, stroke: 'brand' } },
  motions: { beat: { durationMs: 400, frames: [{ at: 0, scale: 1 }, { at: 50, scale: 1.1 }] } },
  values: { release: '2.1' },
  templates: { service: { tech: 'nestjs' } },
  transitions: { drop: { durationMs: 500, frames: [{ at: 0, y: -60, opacity: 0 }] } },
  effects: { alert: { actions: [{ do: 'play', motion: 'beat', on: 'target' }] } },
};

describe('the sample of a package', () => {
  it.each(['svg', 'svg-animated'] as const)('is a diagram that the engine draws as %s', async (format) => {
    const text = JSON.stringify(previewDocument(COPY, 'acme/brand'));
    const outcome = await runJob({ kind: 'sheet', file: 'preview.json', text, format, options: {}, fileRefs: 'refuse' });
    expect(outcome).toMatchObject({ type: 'done', result: { svg: expect.stringContaining('<svg') } });
  });
});
