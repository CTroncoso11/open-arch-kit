import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { exportDiagram, exportPages, OUT_FORMATS, readSpecInput, resolveFrom } from './api.js';
import { convertTo } from './convert-to.js';
import { formatError, nameFrom, slug } from 'oak-format/engine/names.js';
import { closeBrowser } from './browser.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { STARTERS } from './live-data.js';
import { SAMPLES } from 'oak-format/engine/render/test-samples.js';
import { tempDir, type TempDir } from 'oak-format/engine/test-utils.js';

const FLOW = SAMPLES.flow;

describe('slug', () => {
  it.each([
    ['Arquitectura de Pagos', 'arquitectura-de-pagos'],
    ['¡Señor Ñandú está aquí!', 'senor-nandu-esta-aqui'],
    ['  --Hola   Mundo--  ', 'hola-mundo'],
    ['API v2 / Core #1', 'api-v2-core-1'],
    ['Ünïcödé', 'unicode'],
  ])('%j → %j', (text, expected) => {
    expect(slug(text)).toBe(expected);
  });

  it('uses the fallback when nothing survives', () => {
    expect(slug('')).toBe('diagrama');
    expect(slug('*** ¿? ***')).toBe('diagrama');
    expect(slug('日本語', 'plano')).toBe('plano');
  });

  it('caps the length at 60 characters', () => {
    expect(slug('a'.repeat(100))).toHaveLength(60);
  });

  it('never ends with "-" after truncation', () => {
    expect(slug(`${'a'.repeat(59)} b`)).not.toMatch(/-$/);
  });
});

describe('nameFrom and resolveFrom', () => {
  it('strips the directory and last extension', () => {
    expect(nameFrom('docs/arq/pagos.json')).toBe('pagos');
    expect(nameFrom('x.tar.gz')).toBe('x.tar');
    expect(nameFrom('sin-extension')).toBe('sin-extension');
  });

  it('resolves a path relative to the directory of the base file', () => {
    expect(resolveFrom('/proj/docs/main.json', '../diagrams/a.json')).toBe(resolve('/proj/diagrams/a.json'));
  });
});

describe('formatError', () => {
  it('lists each Zod issue as a bullet with its path', () => {
    const err = new ZodError([
      { code: 'custom', path: ['nodes', 0, 'id'], message: 'id inválido' },
      { code: 'custom', path: [], message: 'falta todo' },
    ]);
    expect(formatError(err)).toBe('• nodes.0.id: id inválido\n• falta todo');
  });

  it('formats a real validation error', () => {
    const r = (() => {
      try {
        parseDiagram({ type: 'flow', nodes: [{ id: 'a b' }], edges: [] });
      } catch (err) {
        return formatError(err);
      }
      return '';
    })();
    expect(r).toBe('• nodes.0.id: id: solo letras, números, _ . -');
  });

  it('uses the message of an Error and String() of anything else', () => {
    expect(formatError(new Error('falló'))).toBe('falló');
    expect(formatError(42)).toBe('42');
    expect(formatError(undefined)).toBe('undefined');
  });
});

describe('convertTo', () => {
  it('writes pretty JSON ending in a new line', () => {
    const out = convertTo({ a: 1 }, 'json');
    expect(out).toEqual({ text: '{\n  "a": 1\n}\n', losses: [] });
  });

  it('writes .oak text that reads back to the same input', async () => {
    const { text, losses } = convertTo(FLOW, 'oak');
    expect(losses).toEqual([]);
    expect(text.split('\n')[0]).toBe('flow right');
    const { parseOak } = await import('oak-format/engine/dsl/index.js');
    expect(parseDiagram(parseOak(text).data)).toEqual(parseDiagram(FLOW));
  });

  it('validates through check() before writing Mermaid', () => {
    const seen: unknown[] = [];
    const check = <T>(work: (data: unknown) => T): T => {
      seen.push(work);
      return work(FLOW);
    };
    const { text } = convertTo(FLOW, 'mermaid', check);
    expect(seen).toEqual([parseDiagram]);
    expect(text).toMatch(/^flowchart LR/m);
    expect(text).toContain('procesar');
  });

  it('propagates validation errors on the Mermaid path', () => {
    expect(() => convertTo({ type: 'flow', nodes: [{ id: 'con espacio' }], edges: [] }, 'mermaid')).toThrow(ZodError);
    const wrapped = (): never => {
      throw new Error('envuelto');
    };
    expect(() => convertTo(FLOW, 'mermaid', wrapped)).toThrow('envuelto');
  });
});

describe('readSpecInput and exportDiagram', () => {
  let dir: TempDir;
  beforeAll(() => {
    dir = tempDir('oak-api-');
  });
  afterAll(async () => {
    await closeBrowser();
    dir.remove();
  });

  it('reads spec input from .json and .oak files', () => {
    const json = dir.file('a.json', JSON.stringify(FLOW));
    const oak = dir.file('a.oak', convertTo(FLOW, 'oak').text);
    expect(readSpecInput(json)).toEqual(FLOW);
    expect(parseDiagram(readSpecInput(oak))).toEqual(parseDiagram(FLOW));
  });

  it('exports SVG and HTML without route metadata, with the theme inlined', async () => {
    const editor = await renderDiagram(parseDiagram(FLOW), { editor: true });
    expect(editor.svg).toContain('oak-route');

    const out = await exportDiagram(FLOW, join(dir.path, 'nested', 'out'), 'flujo', ['svg', 'html']);
    expect(out.files.png).toBeUndefined();
    expect(out.png).toBeUndefined();
    expect(out.spec.type).toBe('flow');
    expect(out.width).toBeGreaterThan(0);
    expect(out.height).toBeGreaterThan(0);

    const svgFile = out.files.svg ?? '';
    const htmlFile = out.files.html ?? '';
    expect(svgFile).toBe(join(dir.path, 'nested', 'out', 'flujo.svg'));
    expect(existsSync(svgFile) && existsSync(htmlFile)).toBe(true);

    const svg = readFileSync(svgFile, 'utf8');
    expect(svg).toMatch(/^<svg[^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"[^>]*><style>/);
    expect(svg).not.toContain('oak-route');
    expect(svg).not.toContain('@page');
    expect(svg).toContain('<marker id="arr"');
    expect(svg.match(/<svg\b/g)).toHaveLength(1);

    const html = readFileSync(htmlFile, 'utf8');
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('<title>Nuevo flujo</title>');
    expect(html).toContain('class="oak-sheet"');
    expect(html).not.toContain('oak-route');
  });

  it('writes only the requested formats', async () => {
    const out = await exportDiagram(FLOW, dir.path, 'solo-html', ['html']);
    expect(Object.keys(out.files)).toEqual(['html']);
    expect(existsSync(join(dir.path, 'solo-html.svg'))).toBe(false);
  });

  it('rejects invalid input before writing anything', async () => {
    await expect(exportDiagram({ type: 'flow', nodes: [{ id: 'con espacio' }], edges: [] }, join(dir.path, 'nunca'), 'x', ['svg'])).rejects.toThrow(ZodError);
    expect(existsSync(join(dir.path, 'nunca'))).toBe(false);
  });

  it('escapes the diagram title in the HTML <title>', async () => {
    const out = await exportDiagram({ ...FLOW, title: 'A & B <i>' }, dir.path, 'titulo', ['html']);
    expect(readFileSync(out.files.html ?? '', 'utf8')).toContain('<title>A &amp; B &lt;i&gt;</title>');
  });

  it('exports a PNG through headless Chrome', { timeout: 20_000 }, async () => {
    expect(OUT_FORMATS).toContain('png');
    const out = await exportDiagram(FLOW, dir.path, 'flujo', ['png']);
    expect(out.png?.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(existsSync(out.files.png ?? '')).toBe(true);
  });
});

describe('the name of the exported files', () => {
  it.each(['../escaped', '../../escaped', 'folder/name', '..\\escaped', '/tmp/escaped', '', ' ', 'a\u0000b'])('refuses %j and writes nothing', async (name) => {
    const dir = tempDir('oak-name-');
    try {
      const out = join(dir.path, 'a', 'out');
      await expect(exportDiagram(FLOW, out, name, ['svg'])).rejects.toThrow('nombre de archivo');
      await expect(exportPages({ type: 'pages', pages: [{ id: 'one', name: 'One', diagram: FLOW }] }, dir.path, out, name, ['svg'])).rejects.toThrow('nombre de archivo');
      expect(existsSync(join(dir.path, 'a'))).toBe(false);
    } finally {
      dir.remove();
    }
  });

  it('takes a name with dots and spaces', async () => {
    const dir = tempDir('oak-name-');
    try {
      const { files } = await exportDiagram(FLOW, dir.path, 'orders v1..2', ['svg']);
      expect(files.svg).toBe(join(dir.path, 'orders v1..2.svg'));
    } finally {
      dir.remove();
    }
  });
});
