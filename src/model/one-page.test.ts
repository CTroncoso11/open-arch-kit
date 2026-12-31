import { describe, expect, it } from 'vitest';
import { convertTo } from '../convert-to.js';
import { loadDoc } from '../doc-text.js';
import { STARTERS } from '../live-data.js';
import { parsePages, renderPages } from '../pages.js';
import { TEMPLATES } from '../templates.js';
import { toOak } from 'oak-format/engine/dsl/index.js';

import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { DIAGRAM_TYPES } from 'oak-format/engine/model/diagram-types.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { SAMPLES } from 'oak-format/engine/render/test-samples.js';
import { asPages, FIRST_PAGE, pageAlone } from './one-page.js';

const plain = (value: unknown): JsonObject => {
  const json: unknown = JSON.parse(JSON.stringify(value));
  if (!isObject(json)) throw new Error('not a diagram');
  return json;
};

const DOCS: [string, JsonObject][] = [
  ...DIAGRAM_TYPES.map((type): [string, JsonObject] => [`starter ${type}`, plain(STARTERS[type])]),
  ...Object.entries(SAMPLES).map(([name, doc]): [string, JsonObject] => [`sample ${name}`, plain(doc)]),
  ...TEMPLATES.map((t): [string, JsonObject] => [`template ${t.id}`, plain(loadDoc(t.content, `${t.id}.${t.format}`, t.format).data)]),
];

describe('a document with its list of pages', () => {
  it.each(DOCS)('%s draws the same, in JSON and in .oak, and comes back whole', async (_name, doc) => {
    const file = asPages(doc);
    const { svg } = await renderDiagram(parseDiagram(doc));
    const oak = toOak(file);
    for (const written of [file, loadDoc(oak, 'x.oak', 'oak').data]) {
      const [page] = await renderPages(parsePages(written), '.');
      expect(page?.rendered.svg).toBe(svg);
    }
    expect(pageAlone(file, FIRST_PAGE)).toEqual(doc);
  });

  it('stays the same when it has the list', () => {
    const file = asPages(plain(SAMPLES.flow));
    expect(asPages(file)).toBe(file);
  });
});

describe('one page alone', () => {
  const flow = { type: 'flow', nodes: [{ id: 'a', class: 'hot' }], edges: [] };
  const file: JsonObject = {
    type: 'pages',
    title: 'Book',
    format: 2,
    colors: { brand: '#c33c00', calm: '#006699' },
    styles: { '.hot': { fill: 'brand', order: 0 } },
    pages: [
      { id: 'one', name: 'One', diagram: flow },
      { id: 'two', name: 'Two', diagram: { ...flow, colors: { brand: '#112233' } } },
      { id: 'far', name: 'Far', diagram: { file: 'x.oak' } },
    ],
  };

  it('takes what all the pages share, and its own counts more', () => {
    expect(pageAlone(file, 'one')).toEqual({ ...flow, format: 2, colors: file.colors, styles: file.styles });
    expect(pageAlone(file, 'two')?.colors).toEqual({ brand: '#112233', calm: '#006699' });
    expect(convertTo(pageAlone(file, 'two'), 'mermaid').text).toContain('#112233');
  });

  it('has nothing for a page in another file', () => {
    expect(pageAlone(file, 'far')).toBeUndefined();
  });
});
