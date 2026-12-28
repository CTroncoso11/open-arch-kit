import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeIconLibFixture } from '../test-utils/icon-lib-fixture.js';
import { useIconLibsDir } from 'oak-format/engine/icon-libs.js';
import { CATALOG, edgePresetsFor, type CatalogEntry } from '../model/index.js';
import { iconList, shapeList } from './tools-catalog.js';

describe('list_shapes', () => {
  it('formats rows with id, etiqueta, familia, ámbito and size', () => {
    const text = shapeList('flow');
    expect(text).toContain('flow-note · Nota · Esenciales · flow · 120×60');
    expect(text).toContain('flow-start · Inicio · Esenciales · flow · 24×24');
    expect(text).not.toContain('c4-person');
  });

  it('accepts every diagram type and filters by family', () => {
    expect(shapeList('sequence')).toBeDefined();
    expect(shapeList('mindmap', 'nota', 'basic')).toBe('(sin resultados)');
    expect(shapeList('flow', undefined, 'flowchart')).toContain('flow-process');
    expect(shapeList('flow', undefined, 'flowchart')).not.toContain('flow-note ·');
    const basic = shapeList('flow', undefined, 'basic');
    expect(basic).toContain('flow-note');
    expect(basic).toContain('flow-start');
  });

  it('lists every free entry in every diagram type and its ámbit as libre', () => {
    const free: CatalogEntry[] = CATALOG.filter((e) => e.kind === 'free');
    for (const type of ['flow', 'architecture', 'class', 'state', 'er', 'sequence', 'mindmap', 'gantt']) {
      const text = shapeList(type);
      for (const entry of free) {
        expect(text, `${type}:${entry.id}`).toContain(`${entry.id} · ${entry.label}`);
        expect(text, type).toContain(`· libre ·`);
      }
    }
  });

  it('lists icons, libraries and searches the icon catalog', () => {
    const dir = mkdtempSync(join(tmpdir(), 'oak-mcp-icons-'));
    writeIconLibFixture(dir);
    useIconLibsDir(dir);
    try {
      const all = iconList();
      expect(all).toMatch(/^Locales: /);
      expect(all).toContain('aws4 · AWS · 2 · ready · Amazon Web Services, Inc.');
      expect(all).toContain('atlassian · Atlassian · 0 · blocked · Atlassian Pty Ltd');
      expect(all).toContain('Alternativas: si:jira, si:confluence.');
      const lambda = iconList('lambda');
      expect(lambda).toContain('aws4:lambda · Lambda · AWS / Compute');
      expect(iconList('database', 'aws4')).toContain('aws4:rds · RDS · AWS / Database');
      expect(iconList('lambda', 'gcp')).not.toContain('aws4:lambda ·');
    } finally {
      useIconLibsDir();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('adds a footer line with the edge presets of the type', () => {
    for (const type of ['flow', 'architecture', 'state', 'class'] as const) {
      const presets = edgePresetsFor(type);
      const lines = shapeList(type).split('\n');
      if (presets.length === 0) {
        expect(lines.some((l) => l.startsWith('Conectores:'))).toBe(false);
      } else {
        const footer = lines.find((l) => l.startsWith('Conectores:'));
        expect(footer).toBeDefined();
        for (const preset of presets) expect(footer).toContain(`${preset.id} · ${preset.label}`);
      }
    }
  });
});
