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

describe('the visual review', () => {
  const TEXT = 'flow right\na "A"\nb "B"\nc "C"\na -> b\nb -> c\n';

  it('looks at a text and at one page of it', async () => {
    const out = await runJob({ kind: 'review', text: TEXT, format: 'oak' });
    if (out.type !== 'done' || out.result.kind !== 'review') throw new Error('no report');
    expect(out.result.report).toMatchObject({ complete: true, scope: { pages: 1 } });
    // It goes from one thread to another.
    expect(structuredClone(out.result.report)).toEqual(out.result.report);
    const page = await runJob({ kind: 'review', text: PAGES, format: 'json', page: 'nadie' });
    expect(page.type === 'done' && page.result.kind === 'review' && page.result.report.scope.pages).toBe(0);
  });

  it('uses the drawing that comes with the text', async () => {
    const empty = { svg: '<svg xmlns="http://www.w3.org/2000/svg" data-oak="flow" viewBox="0 0 10 10" width="10" height="10"></svg>', width: 10, height: 10, legend: '' };
    const reportWith = async (text: string): Promise<unknown> => {
      const out = await runJob({ kind: 'review', text: TEXT, format: 'oak', drawn: { text, rendered: empty } });
      return out.type === 'done' && out.result.kind === 'review' ? out.result.report : out;
    };
    const own = await runJob({ kind: 'review', text: TEXT, format: 'oak' });
    const report = own.type === 'done' && own.result.kind === 'review' ? own.result.report : own;
    expect(await reportWith(TEXT)).not.toEqual(report);
    expect(await reportWith(`${TEXT}\n`)).toEqual(report);
  });

  it('proposes a fix and leaves the text as it is', async () => {
    const out = await runJob({ kind: 'fix', text: TEXT, format: 'oak', findings: ['nada'] });
    expect(out.type === 'done' && out.result.kind === 'fix' && out.result.fix).toMatchObject({ text: TEXT, changed: [], left: [] });
  });
});
