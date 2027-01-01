import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sourceFormat } from '../source.js';
import { loadDoc, serialize } from '../doc-text.js';
import { speakUsually } from '../i18n/request-lang.js';
import { checkDoc, editFile, runOps, writeAtomic } from './document.js';

const EXCALIDRAW = JSON.stringify({ type: 'excalidraw', version: 2, elements: [] });
const FLOW_DK = 'flow\ntitle "Mini"\n\na "A"\nb "B"\n\na -> b\n';

speakUsually('en');

let dir = '';

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oak-doc-'));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('sourceFormat', () => {
  it('recognizes Excalidraw JSON before plain JSON, by name and by content', () => {
    expect(sourceFormat(EXCALIDRAW)).toBe('excalidraw');
    expect(sourceFormat(EXCALIDRAW, 'x.excalidraw')).toBe('excalidraw');
    expect(sourceFormat('{"type":"flow"}')).toBe('json');
    expect(sourceFormat(FLOW_DK, 'a.oak')).toBe('oak');
    expect(sourceFormat('flowchart LR\n  A --> B\n')).toBe('mermaid');
  });
});

describe('loadDoc and checkDoc', () => {
  it('validates and renders a diagram', async () => {
    expect(await checkDoc(loadDoc(FLOW_DK, 'a.oak'), dir)).toEqual({ kind: 'diagram', type: 'flow', title: 'Mini' });
  });

  it('says what a diagram plays', async () => {
    const { plays } = await checkDoc(loadDoc(`${FLOW_DK}\nanimate walkthrough\n  step a : "Uno"\n  step b : "Dos"\n`, 'a.oak'), dir);
    expect(plays).toEqual({ preset: 'walkthrough', steps: 2, totalMs: expect.any(Number) as number, loop: true });
  });

  it('places syntax and schema errors on their line', async () => {
    expect(() => loadDoc('flow\n  a -> \n', 'roto.oak')).toThrow(/roto\.oak:2:5 /);
    await expect(checkDoc(loadDoc('flow\n\na "A"\na -> fantasma\n', 'x.oak'), dir)).rejects.toThrow(/x\.oak:4:\d+ /);
  });
});

describe('serialize and runOps', () => {
  it('writes .oak and keeps the untouched JSON lines', async () => {
    expect(serialize({ type: 'flow', nodes: [{ id: 'a' }], edges: [] }, 'oak')).toMatch(/^flow\n[\s\S]*\n$/);
    const text = '{\n  "type": "flow",\n  "title": "T",\n  "nodes": [{ "id": "a", "label": "A" }],\n  "edges": []\n}\n';
    const { text: next } = await runOps(loadDoc(text, 'a.json'), [{ op: 'set', id: 'a', fields: { label: 'Alfa' } }]);
    expect(next).toBe(text.replace('"label": "A"', '"label": "Alfa"'));
  });

  it('refuses read-only formats and names the failing op', async () => {
    await expect(runOps(loadDoc('flowchart LR\n  A --> B\n', 'x.mmd'), [{ op: 'delete', ids: ['A'] }])).rejects.toThrow(/read only.+convert/);
    await expect(runOps(loadDoc(FLOW_DK, 'a.oak'), [{ op: 'delete', ids: ['nada'] }])).rejects.toThrow(/^op 1 \(delete\): There is no element "nada"/);
  });
});

describe('editFile and writeAtomic', () => {
  it('applies ops to a file, validates and writes it without leaving temp files', async () => {
    const path = join(dir, 'mini.oak');
    await writeFile(path, FLOW_DK, 'utf8');
    const out = await editFile(path, [{ op: 'add', to: 'nodes', item: { id: 'c', label: 'C' } }, { op: 'add', to: 'edges', item: { from: 'b', to: 'c' } }]);
    expect(out).toMatchObject({ file: path, changed: true, done: [{ command: 'add', ids: ['c'] }, { command: 'add' }] });
    expect(await readFile(path, 'utf8')).toMatch(/b -> c/);
    expect((await readdir(dir)).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });

  it('does not write an invalid result', async () => {
    const path = join(dir, 'keep.oak');
    await writeFile(path, FLOW_DK, 'utf8');
    await expect(editFile(path, [{ op: 'add', to: 'edges', item: { from: 'a', to: 'fantasma' } }])).rejects.toThrow(/fantasma/);
    expect(await readFile(path, 'utf8')).toBe(FLOW_DK);
  });

  it('reports no change for a no-op edit', async () => {
    const path = join(dir, 'same.oak');
    await writeFile(path, FLOW_DK, 'utf8');
    expect((await editFile(path, [{ op: 'set', id: 'a', fields: { label: 'A' } }])).changed).toBe(false);
  });

  it('writeAtomic creates and replaces files', async () => {
    const path = join(dir, 'atomic.txt');
    await writeAtomic(path, 'uno');
    await writeAtomic(path, 'dos');
    expect(await readFile(path, 'utf8')).toBe('dos');
  });

  it('writeAtomic fails with the error of the system and leaves no temp file', async () => {
    const path = join(dir, 'folder.txt');
    await mkdir(path);
    await writeFile(join(path, 'inside'), 'x');
    await expect(writeAtomic(path, 'uno')).rejects.toHaveProperty('code');
    expect((await readdir(dir)).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });
});
