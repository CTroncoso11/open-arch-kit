import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { PARTS } from './index.js';

const chart = (): JsonObject => ({ type: 'chart', kind: 'bar', categories: [], series: [] });

describe('adding the first element to an empty diagram', () => {
  it('adds the first sequence participant', () => {
    const edit = PARTS.sequence.add({ type: 'sequence', participants: [], steps: [] }, 'participant', []);
    expect(edit?.doc.participants).toEqual([{ id: 'participante', label: 'Participante' }]);
  });

  it('adds the first gantt section with a task in it', () => {
    const edit = PARTS.gantt.add({ type: 'gantt', sections: [] }, 'section', []);
    expect(edit?.doc.sections).toEqual([{ title: 'Nueva sección', tasks: [expect.objectContaining({ name: 'Nueva tarea' })] }]);
  });

  it('adds the first git commit', () => {
    const edit = PARTS.gitgraph.add({ type: 'gitgraph', actions: [] }, 'commit', []);
    expect(edit?.doc.actions).toEqual([{ do: 'commit', message: 'Nuevo commit' }]);
  });

  it('adds the first wireframe screen with a title', () => {
    const edit = PARTS.wireframe.add({ type: 'wireframe', device: 'phone', screens: [] }, 'screen', []);
    expect(edit?.doc.screens).toEqual([{ title: 'Pantalla 1', elements: [{ kind: 'title', text: 'Pantalla 1' }] }]);
  });

  it('adds the first chart series, then the first category fills its values', () => {
    const series = PARTS.chart.add(chart(), 'series', []);
    expect(series?.doc.series).toEqual([{ name: 'Serie 1', values: [] }]);
    const both = series && PARTS.chart.add(series.doc, 'category', []);
    expect(both?.doc).toMatchObject({ categories: ['Categoría 1'], series: [{ name: 'Serie 1', values: [0] }] });
  });

  it('adds the first chart category, then the first series gets a value per category', () => {
    const category = PARTS.chart.add(chart(), 'category', []);
    expect(category?.doc.categories).toEqual(['Categoría 1']);
    const both = category && PARTS.chart.add(category.doc, 'series', []);
    expect(both?.doc.series).toEqual([{ name: 'Serie 1', values: [0] }]);
  });
});
