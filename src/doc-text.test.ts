import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadDoc, serialize } from './doc-text.js';
import { followImports } from 'oak-format/engine/testing/import-graph.js';

const SRC = dirname(fileURLToPath(import.meta.url));
const FLOW_OAK = 'flow\ntitle "Mini"\n\na "A"\nb "B"\n\na -> b\n';

describe('loadDoc and serialize', () => {
  it('loads .oak, JSON and imported text with the format from the name', () => {
    const oak = loadDoc(FLOW_OAK, 'a.oak');
    expect(oak.format).toBe('oak');
    expect(oak.data).toMatchObject({ type: 'flow', title: 'Mini' });
    const json = loadDoc('{"type":"flow","nodes":[],"edges":[]}', 'a.json');
    expect(json.format).toBe('json');
    const mmd = loadDoc('flowchart LR\n  A --> B\n', 'a.mmd');
    expect(mmd.format).toBe('mermaid');
    expect(mmd.data).toMatchObject({ type: 'flow' });
  });

  it('places errors on their source line', () => {
    expect(() => loadDoc('flow\n  a -> \n', 'roto.oak')).toThrow(/roto\.oak:2:5 /);
    const doc = loadDoc('flow\n\na "A"\na -> fantasma\n', 'x.oak');
    expect(() => doc.check(() => {
      throw new Error('no existe el nodo "fantasma"');
    })).toThrow(/x\.oak:4:/);
  });

  it('serializes .oak, and JSON keeping untouched lines when a previous text is given', () => {
    expect(serialize({ type: 'flow', nodes: [{ id: 'a' }], edges: [] }, 'oak')).toMatch(/^flow\n[\s\S]*\n$/);
    expect(serialize({ a: 1 }, 'json')).toBe('{\n  "a": 1\n}\n');
    const previous = '{\n  "type": "flow",\n  "title": "T",\n  "nodes": [{ "id": "a", "label": "A" }],\n  "edges": []\n}\n';
    const next = { type: 'flow', title: 'U', nodes: [{ id: 'a', label: 'A' }], edges: [] };
    expect(serialize(next, 'json', previous)).toBe(previous.replace('"T"', '"U"'));
  });

  it('refuses to serialize read-only formats', () => {
    expect(() => serialize({ type: 'flow' }, 'mermaid')).toThrow('No se escribe en formato mermaid: usa .json o .oak.');
  });
});

describe('doc-text imports', () => {
  it('reach nothing under render/ and load neither ELK nor simple-icons', () => {
    const report = followImports([join(SRC, 'doc-text.ts')], { base: SRC });
    expect(report.modules.filter((m) => m.startsWith('render/'))).toEqual([]);
    expect(report.packages.filter((pkg) => pkg === 'simple-icons' || pkg.startsWith('@openedges/'))).toEqual([]);
  });
});
