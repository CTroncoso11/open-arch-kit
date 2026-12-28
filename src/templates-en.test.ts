import { describe, expect, it } from 'vitest';
import { toOak } from 'oak-format/engine/dsl/index.js';
import { templatesEn } from './i18n/en/templates.js';
import { speakIn } from './i18n/request-lang.js';
import { localStarters, STARTER_TYPES, vocab } from './live-data.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { loadSource } from './source.js';
import { TEMPLATES, findTemplate, localTemplates } from './templates.js';

const SPANISH = /[áéíóúñ¿¡]|\b(?:el|la|los|las|una|del|con|por|para|y|de)\b/i;

const english = speakIn('en', localTemplates);

describe('English templates', () => {
  it('has the same ids, types and formats as the Spanish ones', () => {
    const shape = ({ id, type, format }: (typeof TEMPLATES)[number]) => ({ id, type, format });
    expect(english.map(shape)).toEqual(TEMPLATES.map(shape));
    expect(Object.keys(templatesEn.catalog)).toHaveLength(TEMPLATES.length);
    expect(speakIn('en', () => findTemplate('flujo-git'))?.title).toBe('Git workflow');
    expect(findTemplate('flujo-git')?.title).toBe('Flujo de trabajo Git');
  });

  it.each(english)('$id has no Spanish text', (t) => {
    expect([t.title, t.description, ...t.content.split('\n')].filter((line) => SPANISH.test(line))).toEqual([]);
  });

  it.each(english)('$id parses, validates and renders in English', async (t) => {
    const loaded = loadSource(t.content, t.format);
    expect(loaded.errors).toEqual([]);
    const spec = parseDiagram(loaded.data);
    expect(spec).toMatchObject({ type: t.type, lang: 'en' });
    expect((await renderDiagram(spec)).svg).toContain('<svg');
    expect(loadSource(toOak(loaded.data), 'oak').data).toEqual(loaded.data);
  });
});

describe('the language of the editor', () => {
  it.each(STARTER_TYPES)('the English %s starter says it is English', (type) => {
    const starter = speakIn('en', localStarters)[type];
    const diagrams = starter.type === 'pages' ? starter.pages.map((p) => p.diagram) : [starter];
    for (const diagram of diagrams) expect(diagram).toMatchObject({ lang: 'en' });
  });

  it('names the technologies in it, even from a vocabulary built before', () => {
    const words = vocab();
    const database = () => words.tech.find((t) => t.key === 'db');
    expect(speakIn('en', () => [database()?.title, database()?.category])).toEqual(['Database', 'Generic']);
    expect([database()?.title, database()?.category]).toEqual(['Base de datos', 'Genéricos']);
  });
});
