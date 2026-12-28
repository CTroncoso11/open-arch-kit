import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { exportPages } from './api.js';
import { convertTo } from './convert-to.js';
import { closeBrowser } from './browser.js';
import { toOak } from 'oak-format/engine/dsl/index.js';
import { pagesHtml } from 'oak-format/engine/page.js';
import { isPagesInput, parsePages, renderPages } from './pages.js';
import { SourceError } from './source.js';
import { MINIMAL_SPECS, issuePaths, tempDir, type TempDir } from 'oak-format/engine/test-utils.js';

const FLOW = { ...MINIMAL_SPECS.flow, title: 'Flujo' };
const DOC = {
  type: 'pages',
  title: 'Documento',
  pages: [
    { id: 'uno', name: 'Uno', diagram: FLOW },
    { id: 'dos', name: 'Dos', diagram: { file: 'chart.oak' } },
  ],
};

let dir: TempDir;
beforeAll(() => {
  dir = tempDir('oak-pages-');
  dir.file('chart.oak', toOak(MINIMAL_SPECS.chart));
  dir.file('roto.oak', 'flow\na -> b\n');
});
afterAll(async () => {
  await closeBrowser();
  dir.remove();
});

describe('pages schema', () => {
  it('detects pages input', () => {
    expect(isPagesInput(DOC)).toBe(true);
    expect(isPagesInput(FLOW)).toBe(false);
    expect(isPagesInput(null)).toBe(false);
  });

  it('validates inline diagrams and file references with precise paths', () => {
    expect(parsePages(DOC).pages[1]?.diagram).toEqual({ file: 'chart.oak' });
    const paths = (input: unknown): string[] => {
      try {
        parsePages(input);
      } catch (err) {
        if (err instanceof ZodError) return issuePaths(err);
      }
      return [];
    };
    expect(paths({ type: 'pages', pages: [] })).toEqual(['pages']);
    expect(paths({ type: 'pages', pages: [{ id: 'a', name: 'A', diagram: { type: 'flow', nodes: [{ id: 'x y' }], edges: [] } }] })).toEqual(['pages.0.diagram.nodes.0.id']);
    expect(paths({ type: 'pages', pages: [{ id: 'a', name: 'A', diagram: { file: '' } }] })).toEqual(['pages.0.diagram.file']);
    expect(paths({ ...DOC, pages: [DOC.pages[0], DOC.pages[0]] })).toEqual(['pages.1.id']);
  });
});

describe('renderPages', () => {
  it('renders each page in order, reading files next to the pages file', async () => {
    const pages = await renderPages(parsePages(DOC), dir.path);
    expect(pages.map((p) => [p.id, p.name, p.spec.type])).toEqual([
      ['uno', 'Uno', 'flow'],
      ['dos', 'Dos', 'chart'],
    ]);
    const html = pagesHtml('Documento', pages);
    expect(html.match(/role="tab"/g)).toHaveLength(2);
    expect(html).toContain('<section class="oak-panel on" id="uno" role="tabpanel" style="page:pg-0">');
    expect(html.match(/class="oak-sheet"/g)).toHaveLength(2);
  });

  it('names the referenced file or the page in errors', async () => {
    const broken = parsePages({ ...DOC, pages: [{ id: 'r', name: 'R', diagram: { file: 'roto.oak' } }] });
    await expect(renderPages(broken, dir.path)).rejects.toThrow(SourceError);
    await expect(renderPages(broken, dir.path)).rejects.toThrow(/roto\.oak:2:1  Conexión a → b: no existe el nodo "a"/);
    const missing = parsePages({ ...DOC, pages: [{ id: 'm', name: 'M', diagram: { file: 'nada.oak' } }] });
    await expect(renderPages(missing, dir.path)).rejects.toThrow('nada.oak');
    const inline = parsePages({ ...DOC, pages: [{ id: 'mal', name: 'M', diagram: { ...FLOW, edges: [{ from: 'a', to: 'zz' }] } }] });
    await expect(renderPages(inline, dir.path)).rejects.toThrow('Página "mal"');
  });

  it('refuses Mermaid for a pages document', () => {
    expect(() => convertTo(DOC, 'mermaid')).toThrow(/varias páginas/);
    expect(convertTo(DOC, 'oak').text.split('\n', 1)[0]).toBe('pages "Documento"');
  });
});

describe('exportPages', () => {
  it('writes svg/png per page, one tabbed html and one multi-page pdf', { timeout: 60_000 }, async () => {
    const out = await exportPages(DOC, dir.path, join(dir.path, 'out'), 'doc', ['svg', 'png', 'html', 'pdf']);
    expect(out.pages.map((p) => Object.keys(p.files).sort())).toEqual([
      ['png', 'svg'],
      ['png', 'svg'],
    ]);
    expect(out.pages[0]?.files.svg).toBe(join(dir.path, 'out', 'doc-uno.svg'));
    expect(out.pages[1]?.files.png).toBe(join(dir.path, 'out', 'doc-dos.png'));
    for (const p of out.pages) for (const f of Object.values(p.files)) expect(existsSync(f)).toBe(true);
    expect(readFileSync(out.files.html ?? '', 'utf8')).toContain('class="oak-tabs"');
    const pdf = readFileSync(out.files.pdf ?? '');
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.toString('latin1').match(/\/MediaBox/g)).toHaveLength(2);
  });

  it('writes only what was asked', async () => {
    const out = await exportPages(DOC, dir.path, join(dir.path, 'solo'), 'doc', ['svg']);
    expect(out.files).toEqual({});
    expect(existsSync(join(dir.path, 'solo', 'doc-dos.svg'))).toBe(true);
    expect(existsSync(join(dir.path, 'solo', 'doc.html'))).toBe(false);
  });
});
