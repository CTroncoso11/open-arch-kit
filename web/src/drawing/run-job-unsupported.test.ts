import { afterEach, expect, it, vi } from 'vitest';

vi.mock('oak-format/engine/platform/index.js', async () => ({ platform: (await import('./platform.ts')).platform }));

import { runJob } from './run-job';

afterEach(() => void vi.unstubAllGlobals());

it('says that the browser is the problem when it has no WebAssembly, and still draws what needs no layout', async () => {
  vi.stubGlobal('WebAssembly', undefined);
  const draw = (text: string) => runJob({ kind: 'preview', file: 'a.oak', text, fileRefs: 'refuse' });
  expect((await draw('sequence\na "A"\nb "B"\na -> b : hi\n')).type).toBe('done');
  expect(await draw('flow right\na "A"\nb "B"\na -> b\n')).toEqual({ type: 'unsupported' });
});
