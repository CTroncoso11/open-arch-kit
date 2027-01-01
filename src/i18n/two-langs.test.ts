import { describe, expect, it } from 'vitest';
import { repairMessage } from '../assist/prompt.js';
import { editData } from '../mcp/target.js';
import { loadSource } from '../source.js';
import { DRAW_LANGS } from 'oak-format/engine/model/kinds.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import { DiagramSpecSchema } from 'oak-format/engine/types.js';
import { noChange } from '../commands/index.js';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { inOwnLang } from 'oak-format/engine/i18n/own-lang.js';
import { speakIn } from './request-lang.js';

describe('an editor in one language and an agent in another', () => {
  it.each(DRAW_LANGS)('keeps the reason why nothing changed, said in %s', (lang) => {
    const summary = speakIn(lang, () => `${noChange()}b`);
    const out = editData({ file: 'a.json', summary, detail: 'a, b', changed: false, lines: { before: 1, after: 1 } });
    expect(out).toEqual({ file: 'a.json', changed: false, reason: summary, detail: 'a, b' });
  });

  it('asks the model again for a summary in the language of the editor', () => {
    expect(speakIn('en', () => repairMessage([]))).toContain('en inglés');
    expect(speakIn('es', () => repairMessage([]))).toContain('en español');
  });
});

describe('two elements with the same id', () => {
  it.each([
    { type: 'flow', nodes: [{ id: 'a', label: 'A' }, { id: 'a', label: 'B' }], edges: [] },
    { type: 'er', entities: [{ id: 'a' }, { id: 'a' }], relations: [] },
    { type: 'sequence', participants: [{ id: 'a' }, { id: 'a' }], steps: [] },
    { type: 'class', classes: [{ id: 'a' }, { id: 'a' }], relations: [] },
  ])('is said in the language of the editor: $type', async (data) => {
    const spec = DiagramSpecSchema.parse(data);
    await expect(speakIn('en', () => renderDiagram(spec))).rejects.toThrow('Duplicate id: "a".');
  });
});

describe('a diagram brought from another format', () => {
  const GANTT = 'gantt\n section S\n A :a, 2026-01-05, 3d';

  it('is in the language of the editor', () => {
    expect(speakIn('en', () => loadSource(GANTT, 'mermaid')).data).toMatchObject({ type: 'gantt', lang: 'en' });
    expect(speakIn('es', () => loadSource(GANTT, 'mermaid')).data).not.toHaveProperty('lang');
  });

  it('never changes a file of our own', () => {
    expect(speakIn('en', () => loadSource('{"type":"flow","nodes":[],"edges":[]}', 'json')).data).not.toHaveProperty('lang');
  });

  it('says it in each page, not in the document or in a page of another file', () => {
    const pages = { type: 'pages', pages: [{ id: 'a', diagram: { type: 'flow' } }, { id: 'b', diagram: { file: 'b.oak' } }] };
    expect(speakIn('en', () => inOwnLang(pages))).toEqual({
      type: 'pages',
      pages: [{ id: 'a', diagram: { lang: 'en', type: 'flow' } }, { id: 'b', diagram: { file: 'b.oak' } }],
    });
  });
});

it('counts one warning as one', () => {
  expect(speakIn('es', () => panelTexts().export.withWarnings('Listo', 1))).toBe('Listo (con 1 advertencia)');
  expect(speakIn('es', () => panelTexts().export.withWarnings('Listo', 2))).toBe('Listo (con 2 advertencias)');
});
