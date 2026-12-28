import { describe, expect, it } from 'vitest';
import { listedEntry } from './live-files.js';

const FLOW = JSON.stringify({ type: 'flow', title: 'Flujo', nodes: [{ id: 'a', label: 'A' }], edges: [] });

describe('listedEntry', () => {
  it('describes a diagram the files list shows', () => {
    expect(listedEntry('a/b/c/flow.json', FLOW)).toEqual({ path: 'a/b/c/flow.json', format: 'json', kind: 'flow', title: 'Flujo', valid: true });
  });

  it.each([
    ['a missing file', 'flow.json', undefined],
    ['a JSON file that is not a diagram', 'package.json', '{"name":"x"}'],
    ['an unsupported extension', 'notes.txt', 'flow'],
    ['a file deeper than the list looks', 'a/b/c/d/flow.json', FLOW],
    ['a skipped folder', 'node_modules/flow.json', FLOW],
    ['a hidden folder', '.cache/flow.json', FLOW],
  ])('leaves out %s', (_label, rel, text) => {
    expect(listedEntry(rel, text)).toBeUndefined();
  });
});
