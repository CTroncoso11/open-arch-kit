import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { convertSource, drawSource, sheetOf } from './draw-source.js';
import { failureOf } from 'oak-format/engine/failure.js';
import { loadSource } from './source.js';
import { ENGINE_EXAMPLES } from './test-utils/engine-package.js';
import { EXAMPLES } from './test-utils/examples.js';
import { DIAGRAM_TYPES } from 'oak-format/engine/types.js';

const FLOW = '{\n  "type": "flow",\n  "nodes": [{ "id": "a" }, { "id": "b" }],\n  "edges": [{ "from": "a", "to": "b" }]\n}\n';

describe('drawSource', () => {
  it.each(EXAMPLES)('draws %s', async (_file, path) => {
    const text = readFileSync(path, 'utf8');
    const out = await drawSource({ file: path, text }, ENGINE_EXAMPLES);
    expect(out.html).toContain('<svg');
    expect(DIAGRAM_TYPES).toContain(out.meta.kind);
    expect(out.meta.width).toBeGreaterThan(0);
    expect(out.meta.height).toBeGreaterThan(0);
  });

  it('draws a chosen page of a pages document', async () => {
    const file = 'pages.json';
    const abs = join(ENGINE_EXAMPLES, file);
    const text = readFileSync(abs, 'utf8');
    const first = await drawSource({ file: abs, text }, ENGINE_EXAMPLES);
    expect(first.meta.kind).toBe('architecture');
    const out = await drawSource({ file: abs, text, page: 'progress' }, ENGINE_EXAMPLES);
    expect(out.meta.kind).toBe('chart');
    expect(out.html).not.toBe(first.html);
  });
});

describe('convertSource', () => {
  it.each(EXAMPLES)('converts %s to oak, mermaid and sql or fails cleanly', async (file, path) => {
    const text = readFileSync(path, 'utf8');
    for (const to of ['oak', 'mermaid', 'sql'] as const) {
      try {
        const out = convertSource({ file, text, to });
        expect(typeof out.text, `${file} -> ${to}`).toBe('string');
        expect(Array.isArray(out.losses), `${file} -> ${to}`).toBe(true);
        expect(out.from.length, `${file} -> ${to}`).toBeGreaterThan(0);
        if (to === 'oak') expect(loadSource(out.text, 'oak').errors, `${file} -> oak`).toEqual([]);
      } catch (err) {
        const failure = failureOf(err);
        expect([400, 422], `${file} -> ${to}`).toContain(failure.status);
        expect(failure.error.length, `${file} -> ${to}`).toBeGreaterThan(0);
      }
    }
  });

  it('passes the SQL dialect and explicit source format through', () => {
    const file = 'er.json';
    const text = readFileSync(join(ENGINE_EXAMPLES, file), 'utf8');
    const sql = convertSource({ file, text, to: 'sql', dialect: 'mysql' });
    expect(sql.text).toContain('CREATE TABLE `category`');
    const from = convertSource({ file: 'x.txt', text, from: 'json', to: 'oak' });
    expect(from.from).toBe('json');
    expect(loadSource(from.text, 'oak').errors).toEqual([]);
  });
});

describe('sheetOf', () => {
  it('returns the spec, rendered diagram and name, with or without editor metadata', async () => {
    const abs = join(ENGINE_EXAMPLES, 'flow.json');
    const text = readFileSync(abs, 'utf8');
    const plain = await sheetOf({ file: abs, text }, ENGINE_EXAMPLES, false);
    expect(plain.name).toBe('flow');
    expect(plain.spec.type).toBe('flow');
    expect(plain.rendered.svg).not.toContain('oak-route');
    const editor = await sheetOf({ file: abs, text }, ENGINE_EXAMPLES, true);
    expect(editor.rendered.svg).toContain('oak-route');
  });

  it('draws a page that references another file and names it with the page id', async () => {
    const abs = join(ENGINE_EXAMPLES, 'pages.json');
    const text = readFileSync(abs, 'utf8');
    const out = await sheetOf({ file: abs, text }, ENGINE_EXAMPLES, false);
    expect(out.name).toBe('pages-architecture');
    expect(out.spec.type).toBe('architecture');
    expect(out.rendered.svg).toContain('<svg');
  });

  it('uses guarded so failures are placed on source lines', async () => {
    const caught = await sheetOf({ file: 'x.oak', text: 'flow\n\na "A"\na -> fantasma\n' }, ENGINE_EXAMPLES, false).catch((err: unknown) => err);
    expect(failureOf(caught).status).toBe(422);
  });
});

describe('drawSource failures', () => {
  it('rejects an unsupported file extension with 400', async () => {
    const caught = await drawSource({ file: 'x.txt', text: FLOW }, ENGINE_EXAMPLES).catch((err: unknown) => err);
    expect(failureOf(caught)).toMatchObject({ status: 400 });
  });
});
