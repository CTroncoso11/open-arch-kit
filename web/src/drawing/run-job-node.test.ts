import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { langFrom } from 'oak-format/engine/i18n/lang.js';
import { platform as nodePlatform } from 'oak-format/engine/platform/node.js';
import { ENGINE_EXAMPLES } from '../../../src/test-utils/engine-package.ts';
import { runJob } from './run-job';

const PAGES = readFileSync(join(ENGINE_EXAMPLES, 'pages.json'), 'utf8');
const textOf = (value: unknown): string => JSON.stringify(value);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('runJob with the Node platform', () => {
  it('draws icons and referenced files without queues or network requests', async () => {
    langFrom(() => 'es');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect('pending' in nodePlatform.icons).toBe(false);
    expect('pending' in nodePlatform.files).toBe(false);

    const withIcon = await runJob({
      kind: 'preview',
      file: 'flow.json',
      text: textOf({ type: 'flow', nodes: [{ id: 'a', icon: 'si:nodedotjs' }], edges: [] }),
      fileRefs: 'fetch',
    });
    expect(withIcon.type).toBe('done');

    const pages = await runJob({ kind: 'preview', file: join(ENGINE_EXAMPLES, 'pages.json'), text: PAGES, fileRefs: 'fetch' });
    expect(pages.type).toBe('done');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
