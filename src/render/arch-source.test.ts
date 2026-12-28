import { describe, expect, it } from 'vitest';
import { exportMermaid as toMermaid } from '../convert/to-mermaid/index.js';
import { parseOak, toOak } from 'oak-format/engine/dsl/index.js';
import { ArchSpecSchema } from 'oak-format/engine/types.js';
import { renderArch } from 'oak-format/engine/render/arch.js';

const evidence = (n: number): string[] => Array.from({ length: n }, (_, i) => `src/a/file${i}.ts:${i + 1}`);

const MAP = {
  type: 'architecture',
  nodes: [
    { id: 'src-a', title: 'a', tech: 'typescript', source: 'src/a' },
    { id: 'src-b', title: 'b & c', tech: 'typescript', source: 'src/<b>' },
    { id: 'pg', tech: 'postgres', source: 'dep:postgres', variant: 'ext' },
    { id: 'manual', title: 'Hecho a mano' },
  ],
  edges: [
    { from: 'src-a', to: 'src-b', evidence: evidence(10) },
    { from: 'src-b', to: 'pg', label: 'uses', kind: 'sync', evidence: ['src/b/db.ts:3'] },
    { from: 'manual', to: 'src-a' },
  ],
} as const;

describe('architecture source and evidence', () => {
  it('keeps source and evidence through the schema', () => {
    const spec = ArchSpecSchema.parse(MAP);
    expect(spec.nodes[0]?.source).toBe('src/a');
    expect(spec.nodes[3]?.source).toBeUndefined();
    expect(spec.edges[1]?.evidence).toEqual(['src/b/db.ts:3']);
  });

  it('shows the source of a node and the evidence of an edge on hover', async () => {
    const { svg } = await renderArch(ArchSpecSchema.parse(MAP));
    expect(svg).toContain('<title>src/a</title>');
    expect(svg).toContain('<title>src/&lt;b&gt;</title>');
    expect(svg).toContain('<title>src/b/db.ts:3</title>');
    const long = /<title>(src\/a\/file0\.ts:1[^<]*)<\/title>/.exec(svg)?.[1] ?? '';
    expect(long.split('\n')).toHaveLength(9);
    expect(long).toContain('src/a/file7.ts:8');
    expect(long).not.toContain('file8');
    expect(long.endsWith('… +2')).toBe(true);
  });

  it('adds no <title> to nodes and edges without source or evidence', async () => {
    const { svg } = await renderArch(ArchSpecSchema.parse(MAP));
    expect(svg.match(/<title>/g)).toHaveLength(5);
  });

  it('writes and reads source and evidence in .oak', () => {
    const text = toOak(MAP);
    expect(text).toMatch(/source: "?src\/a"?/);
    expect(text).toMatch(/evidence: \[/);
    const back = parseOak(text);
    expect(back.errors).toEqual([]);
    const spec = ArchSpecSchema.parse(back.data);
    expect(spec.nodes.map((n) => n.source)).toEqual(['src/a', 'src/<b>', 'dep:postgres', undefined]);
    expect(spec.edges[0]?.evidence).toEqual(evidence(10));
    expect(toOak(back.data)).toBe(text);
  });

  it('lists source and evidence as Mermaid losses', () => {
    const { losses } = toMermaid(ArchSpecSchema.parse(MAP));
    expect(losses.some((l) => l.includes('"source"'))).toBe(true);
    expect(losses.some((l) => l.includes('"evidence"'))).toBe(true);
  });

  it('reports no source or evidence loss for a hand-made diagram', () => {
    const { losses } = toMermaid(ArchSpecSchema.parse({ type: 'architecture', nodes: [{ id: 'a', title: 'A' }], edges: [] }));
    expect(losses.join(' ')).not.toMatch(/"source"|"evidence"/);
  });
});
