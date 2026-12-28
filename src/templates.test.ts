import { describe, expect, it } from 'vitest';
import { toOak } from 'oak-format/engine/dsl/index.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { loadSource } from './source.js';
import { TEMPLATES, findTemplate } from './templates.js';

describe('TEMPLATES', () => {
  it('has 16 templates with unique ids', () => {
    expect(TEMPLATES).toHaveLength(16);
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(16);
  });

  it('finds templates by id', () => {
    expect(findTemplate('flujo-git')?.type).toBe('gitgraph');
    expect(findTemplate('nope')).toBeUndefined();
  });

  it.each(TEMPLATES)('$id has title, description and trailing newline', (t) => {
    expect(t.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(t.title.trim()).not.toBe('');
    expect(t.description.trim()).not.toBe('');
    expect(t.content.endsWith('\n')).toBe(true);
  });

  it.each(TEMPLATES)('$id loads, validates and renders', async (t) => {
    const loaded = loadSource(t.content, t.format);
    expect(loaded.errors).toEqual([]);
    const spec = parseDiagram(loaded.data);
    expect(spec.type).toBe(t.type);
    const out = await renderDiagram(spec);
    expect(out.svg).toContain('<svg');
    expect(out.width).toBeGreaterThan(0);
    expect(out.height).toBeGreaterThan(0);
  });

  it.each(TEMPLATES)('$id round-trips through toOak', (t) => {
    const { data } = loadSource(t.content, t.format);
    expect(loadSource(toOak(data), 'oak').data).toEqual(data);
  });
});
