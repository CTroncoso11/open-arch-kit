import { describe, expect, it } from 'vitest';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import { speakIn } from '../i18n/request-lang.js';
import { ArchSpecSchema } from 'oak-format/engine/types.js';
import { applyDrift, discoverFiles, driftReport, formatDrift, toArchSpec, type SourceFile } from './index.js';
import type { ArchInput } from '../convert/shared.js';

const files: SourceFile[] = [
  { path: 'package.json', content: JSON.stringify({ name: 'shop', workspaces: ['apps/*'] }) },
  { path: 'apps/api/package.json', content: JSON.stringify({ name: 'api', dependencies: { express: '^4', pg: '^8', ioredis: '^5' } }) },
  { path: 'apps/api/src/server.ts', content: "import express from 'express';\nimport { users } from './users/repo.js';\n" },
  { path: 'apps/api/src/users/repo.ts', content: "import { Pool } from 'pg';\nimport { cache } from '../cache/client.js';\n" },
  { path: 'apps/api/src/cache/client.ts', content: "import Redis from 'ioredis';\n" },
  { path: 'apps/web/package.json', content: JSON.stringify({ name: 'web', scripts: { dev: 'vite' }, dependencies: { react: '^18', api: '*' } }) },
  { path: 'apps/web/src/main.tsx', content: "import React from 'react';\nimport { client } from 'api';\n" },
  { path: 'docker-compose.yml', content: 'services:\n  api:\n    build: ./apps/api\n    depends_on: [db]\n  db:\n    image: postgres:16\n' },
];
const d = await discoverFiles(files);
const base = toArchSpec(d);

type Mutable = ArchInput & { zones: NonNullable<ArchInput['zones']>; nodes: NonNullable<ArchInput['nodes']> };
const copy = (): Mutable => {
  const spec = structuredClone(base);
  return { ...spec, zones: spec.zones ?? [], nodes: spec.nodes ?? [] };
};
const zone = (spec: Mutable, id: string) => {
  const found = spec.zones.find((z) => z.id === id);
  if (!found) throw new Error(`no zone ${id}`);
  return found;
};

describe('toArchSpec', () => {
  it('builds zones for expanded packages and services, top-level nodes for the rest', () => {
    expect(base).toMatchObject({ type: 'architecture', direction: 'right', title: 'shop · mapa del código', iconColor: 'theme', lead: 'Generado por Oak. Revísalo antes de guardarlo.' });
    expect(base.zones?.map((z) => [z.id, z.title, z.nodes?.map((n) => n.id)])).toEqual([
      ['zone-api', 'api', ['apps-api-src', 'apps-api-src-cache', 'apps-api-src-users']],
      ['zone-external', 'Servicios', ['dep-postgres', 'dep-redis']],
    ]);
    expect(base.nodes).toEqual([{ id: 'apps-web', title: 'web', tech: 'react', source: 'apps/web', lines: ['1 archivo'] }]);
    expect(base.zones?.[1]?.nodes?.[0]).toEqual({ id: 'dep-postgres', title: 'PostgreSQL', tech: 'postgres', source: 'dep:postgres' });
  });

  it('styles edges by label and keeps evidence as file:line', () => {
    const edge = (from: string, to: string) => base.edges.find((e) => e.from === from && e.to === to);
    expect(edge('apps-api-src-users', 'dep-postgres')).toEqual({ from: 'apps-api-src-users', to: 'dep-postgres', label: 'usa', kind: 'sync', evidence: ['apps/api/src/users/repo.ts:1'] });
    expect(edge('apps-api-src', 'apps-api-src-users')).toEqual({ from: 'apps-api-src', to: 'apps-api-src-users', kind: 'flow', evidence: ['apps/api/src/server.ts:2'] });
    expect(edge('apps-api-src', 'dep-postgres')).toMatchObject({ label: 'depende de', kind: 'plain', evidence: ['docker-compose.yml:4'] });
    expect(edge('apps-web', 'apps-api-src')).toMatchObject({ kind: 'flow' });
  });

  it('passes ArchSpecSchema and renders', async () => {
    const out = await renderDiagram(ArchSpecSchema.parse(base));
    expect(out.svg).toContain('data-oak="architecture"');
    for (const id of ['apps-web', 'apps-api-src-users', 'dep-redis']) expect(out.svg).toContain(`data-id="${id}"`);
  });
});

describe('driftReport', () => {
  it('is clean on its own output', () => {
    const report = driftReport(base, d);
    expect(report.clean).toBe(true);
    expect(formatDrift(report)).toBe('Sin diferencias: el diagrama coincide con el código.');
  });

  it('reports missing, gone and changed nodes, new and gone links', () => {
    const spec = copy();
    zone(spec, 'zone-external').nodes = zone(spec, 'zone-external').nodes?.filter((n) => n.id !== 'dep-redis');
    spec.nodes = [{ ...spec.nodes[0], id: 'apps-web', tech: 'vue' }, { id: 'old', title: 'Viejo', source: 'apps/old' }];
    spec.edges = [
      ...spec.edges.filter((e) => !(e.from === 'apps-web' && e.to === 'apps-api-src')),
      { from: 'apps-web', to: 'dep-postgres', kind: 'flow' },
      { from: 'old', to: 'apps-web', kind: 'flow' },
    ];
    const report = driftReport(spec, d);
    expect(report.missing.map((p) => p.source)).toEqual(['dep:redis']);
    expect(report.gone).toEqual([{ id: 'old', title: 'Viejo', source: 'apps/old' }]);
    expect(report.changed).toEqual([{ id: 'apps-web', source: 'apps/web', diagram: 'vue', code: 'react' }]);
    expect(report.newLinks).toEqual([
      { from: 'apps/web', to: 'apps/api/src', label: 'imports', evidence: [{ file: 'apps/web/src/main.tsx', line: 2, text: "import { client } from 'api';" }] },
    ]);
    expect(report.goneLinks).toEqual([
      { from: 'apps/web', to: 'dep:postgres' },
      { from: 'apps/old', to: 'apps/web' },
    ]);
    expect(report.clean).toBe(false);
    expect(formatDrift(report).split('\n')).toEqual([
      'Diferencias entre el diagrama y el código (6):',
      '+ falta en el diagrama: dep:redis (Redis) — apps/api/package.json:1',
      '- ya no está en el código: apps/old (Viejo, nodo "old")',
      '~ tecnología distinta en apps/web: diagrama vue, código react',
      '+ conexión nueva: apps/web → apps/api/src (importa) — apps/web/src/main.tsx:2',
      '- conexión sin respaldo en el código: apps/web → dep:postgres',
      '- conexión sin respaldo en el código: apps/old → apps/web',
    ]);
    expect(speakIn('en', () => formatDrift(report)).split('\n')).toEqual([
      'Differences between the diagram and the code (6):',
      '+ missing in the diagram: dep:redis (Redis) — apps/api/package.json:1',
      '- no longer in the code: apps/old (Viejo, node "old")',
      '~ different technology in apps/web: diagram vue, code react',
      '+ new connection: apps/web → apps/api/src (imports) — apps/web/src/main.tsx:2',
      '- connection without support in the code: apps/web → dep:postgres',
      '- connection without support in the code: apps/old → apps/web',
    ]);
  });

  it('ignores hand-made nodes and their edges', () => {
    const spec = copy();
    spec.nodes = [...spec.nodes, { id: 'user', tech: 'user' }];
    spec.edges = [...spec.edges, { from: 'user', to: 'apps-web', label: 'HTTPS' }];
    expect(driftReport(spec, d).clean).toBe(true);
  });

  it('rejects a diagram that is not valid', () => {
    expect(() => driftReport({ type: 'architecture', edges: [{ from: 'a b', to: 'c' }] }, d)).toThrow();
  });
});

describe('applyDrift', () => {
  const drifted = (): Mutable => {
    const spec = copy();
    zone(spec, 'zone-external').nodes = zone(spec, 'zone-external').nodes?.filter((n) => n.id !== 'dep-redis');
    zone(spec, 'zone-api').title = 'API (a mano)';
    spec.nodes = [{ ...spec.nodes[0], id: 'apps-web', tech: 'vue', title: 'Tienda web' }, { id: 'old', title: 'Viejo', source: 'apps/old' }, { id: 'user', tech: 'user' }];
    spec.edges = [
      ...spec.edges.filter((e) => !(e.from === 'apps-web' && e.to === 'apps-api-src')).map((e) => ({ ...e, evidence: ['stale.ts:1'] })),
      { from: 'apps-web', to: 'dep-postgres', kind: 'flow' },
      { from: 'old', to: 'apps-web' },
      { from: 'user', to: 'apps-web', label: 'HTTPS' },
    ];
    spec.positions = { old: { x: 1, y: 1 }, user: { x: 5, y: 5 }, 'apps-web': { x: 9, y: 9 } };
    return spec;
  };

  it('returns a diagram with no drift and does not touch the input', () => {
    const input = drifted();
    const before = structuredClone(input);
    const out = applyDrift(input, d);
    expect(input).toEqual(before);
    expect(driftReport(out, d).clean).toBe(true);
    expect(() => ArchSpecSchema.parse(out)).not.toThrow();
  });

  it('keeps hand-made nodes, titles, zones and positions, and puts new nodes next to their group', () => {
    const out = applyDrift(drifted(), d);
    expect(out.nodes?.map((n) => [n.id, n.title, n.tech])).toEqual([
      ['apps-web', 'Tienda web', 'react'],
      ['user', undefined, 'user'],
    ]);
    expect(out.zones?.map((z) => z.title)).toEqual(['API (a mano)', 'Servicios']);
    expect(out.zones?.[1]?.nodes?.map((n) => n.id)).toEqual(['dep-postgres', 'dep-redis']);
    expect(out.positions).toEqual({ user: { x: 5, y: 5 }, 'apps-web': { x: 9, y: 9 } });
    expect(out.edges.find((e) => e.from === 'user')).toEqual({ from: 'user', to: 'apps-web', label: 'HTTPS' });
    expect(out.edges.some((e) => e.from === 'old' || e.to === 'old')).toBe(false);
    expect(out.edges.find((e) => e.from === 'apps-web' && e.to === 'apps-api-src')?.evidence).toEqual(['apps/web/src/main.tsx:2']);
    expect(out.edges.filter((e) => e.evidence?.includes('stale.ts:1'))).toEqual([]);
  });
});
