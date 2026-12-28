import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ownIconTexts } from 'oak-format/engine/i18n/own-icon.js';
import { ownIconSymbol, readOwnIcon } from 'oak-format/engine/model/icons/own-svg.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import { readDiagram } from 'oak-format/engine/read-diagram.js';
import type { JobResult } from './protocol';

vi.mock('oak-format/engine/platform/index.js', async () => ({ platform: (await import('./platform.ts')).platform }));

import { runJob } from './run-job';

const CAJA = '<svg viewBox="0 0 8 8"><defs><linearGradient id="a"><stop offset="0" stop-color="#f60"/></linearGradient></defs><script>alert(1)</script><path d="M0 0h8v8z" fill="url(#a)" onclick="alert(1)"/></svg>';

const sequence = (icon: string, icons: Record<string, string> = { caja: CAJA }) => ({
  type: 'sequence',
  format: 2,
  icons,
  participants: [{ id: 'a', icon }, { id: 'b' }],
  steps: [{ from: 'a', to: 'b', label: 'hola' }],
});

async function run(kind: 'preview' | 'validate', diagram: unknown): Promise<JobResult> {
  const text = JSON.stringify(diagram);
  const outcome = await runJob(kind === 'preview' ? { kind, file: 'a.json', text, fileRefs: 'refuse' } : { kind, text, format: 'json' });
  if (outcome.type !== 'done') throw new Error(`Expected done, got ${outcome.type}`);
  return outcome.result;
}

describe('the icons of the file in the worker', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  it('are drawn clean, as in Node, and ask the server for nothing', async () => {
    const result = await run('preview', sequence('own:caja'));
    const reading = readOwnIcon(CAJA);
    if (result.kind !== 'preview' || !reading.ok) throw new Error('not drawn');
    const has = (part: string): boolean => result.html.includes(part);
    expect([ownIconSymbol(reading.icon), `<use href="#${reading.icon.id}"`, 'alert(1)', 'onclick'].map(has)).toEqual([true, true, false, false]);
    expect((await renderDiagram(readDiagram(sequence('own:caja')).spec)).svg).toContain(ownIconSymbol(reading.icon));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['own:nada', 'own:roto'])('leaves the piece without one when it cannot be drawn: %s', async (icon) => {
    const result = await run('preview', sequence(icon, { roto: `<!DOCTYPE svg>${CAJA}` }));
    if (result.kind !== 'preview') throw new Error('not drawn');
    expect(result.html.includes('href="#oi-')).toBe(false);
    expect(result.html.includes('class="ic-tile')).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('are checked with the file', async () => {
    const wrong = await run('validate', sequence('own:nada', { roto: `<!DOCTYPE svg>${CAJA}` }));
    if (wrong.kind !== 'validate') throw new Error('not checked');
    const said = JSON.stringify(wrong.errors);
    expect(said).toContain('nada');
    expect(said).toContain(ownIconTexts().doctype);
    expect(await run('validate', sequence('own:caja'))).toEqual({ kind: 'validate', errors: [] });
  });
});
