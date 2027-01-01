import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeIconLibFixture } from '../test-utils/icon-lib-fixture.js';
import { useIconLibsDir } from 'oak-format/engine/icon-libs.js';
import { CATALOG, edgePresetsFor, type CatalogEntry } from '../model/index.js';
import { iconList, shapeList, techList, templateList } from './tools-catalog.js';
import { speakUsually } from '../i18n/request-lang.js';

speakUsually('en');

const ids = (data: Record<string, unknown>, list: string): unknown[] => (data[list] as { id: string }[]).map(({ id }) => id);

describe('list_shapes', () => {
  it('gives id, label, family, scope and size', () => {
    const { shapes } = shapeList('flow');
    expect(shapes).toContainEqual({ id: 'flow-note', label: expect.any(String), family: 'basic', scope: 'flow', w: 120, h: 60 });
    expect(shapes).toContainEqual({ id: 'flow-start', label: expect.any(String), family: 'basic', scope: 'flow', w: 24, h: 24 });
    expect(ids(shapeList('flow'), 'shapes')).not.toContain('c4-person');
  });

  it('accepts every diagram type and filters by family', () => {
    expect(shapeList('sequence')).toBeDefined();
    expect(shapeList('mindmap', 'nota', 'basic')).toEqual({ shapes: [] });
    const flowchart = ids(shapeList('flow', undefined, 'flowchart'), 'shapes');
    expect(flowchart).toContain('flow-process');
    expect(flowchart).not.toContain('flow-note');
    expect(ids(shapeList('flow', undefined, 'basic'), 'shapes')).toEqual(expect.arrayContaining(['flow-note', 'flow-start']));
  });

  it('lists every free entry in every diagram type, with scope free', () => {
    const free: CatalogEntry[] = CATALOG.filter((e) => e.kind === 'free');
    for (const type of ['flow', 'architecture', 'class', 'state', 'er', 'sequence', 'mindmap', 'gantt']) {
      const { shapes } = shapeList(type);
      for (const { id, label } of free) expect(shapes, `${type}:${id}`).toContainEqual(expect.objectContaining({ id, label, scope: 'free' }));
    }
  });

  it('lists icons, libraries and searches the icon catalog', () => {
    const dir = mkdtempSync(join(tmpdir(), 'oak-mcp-icons-'));
    writeIconLibFixture(dir);
    useIconLibsDir(dir);
    try {
      const all = iconList();
      expect(all.local).toContain('db');
      expect(all.libraries).toContainEqual({ id: 'aws4', label: 'AWS', count: 2, status: 'ready', licence: 'Amazon Web Services, Inc.' });
      expect(all.libraries).toContainEqual(expect.objectContaining({ id: 'atlassian', count: 0, status: 'blocked', licence: 'Atlassian Pty Ltd', substitutes: ['si:jira', 'si:confluence'] }));
      expect(iconList('lambda').icons).toContainEqual({ name: 'aws4:lambda', title: 'Lambda', library: 'AWS', category: 'Compute' });
      expect(iconList('database', 'aws4').icons).toContainEqual({ name: 'aws4:rds', title: 'RDS', library: 'AWS', category: 'Database' });
      expect(iconList('lambda', 'gcp').icons).not.toContainEqual(expect.objectContaining({ name: 'aws4:lambda' }));
    } finally {
      useIconLibsDir();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('adds the edge presets of the type as connectors', () => {
    for (const type of ['flow', 'architecture', 'state', 'class'] as const) {
      const presets = edgePresetsFor(type);
      const { connectors } = shapeList(type);
      expect(connectors).toEqual(presets.length === 0 ? undefined : presets.map(({ id, label }) => ({ id, label })));
    }
  });
});

describe('list_tech and list_starter_templates', () => {
  it('groups the technologies and filters them', () => {
    expect(techList('kafka').categories).toContainEqual(
      expect.objectContaining({ tech: expect.arrayContaining([expect.objectContaining({ key: 'kafka', title: 'Kafka', icon: 'si:apachekafka' })]) }),
    );
    expect(techList('zzqqxx')).toEqual({ categories: [] });
  });

  it('gives the templates in the language of who asks', () => {
    const { templates } = templateList('er');
    expect(templates).toEqual([{ id: 'modelo-datos-tienda', type: 'er', title: expect.any(String), description: expect.any(String) }]);
  });
});
