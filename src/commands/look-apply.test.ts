import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../model/index.js';
import { READY_LOOKS } from '../model/look/ready-looks.js';
import { FIVE_FILES, fiveFile } from 'oak-format/engine/test-utils/five.js';
import { parseOak } from 'oak-format/engine/dsl/index.js';
import { inspect, readDiagram } from 'oak-format/engine/read-diagram.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import { runOn } from '../test-utils/commands.js';

const TYPES = Object.keys(FIVE_FILES);
const fileOf = (type: string): JsonObject => JSON.parse(JSON.stringify(parseOak(fiveFile(type).replace('format 5', '').replace(', class: hot', '').replace(' [class: hot]', '')).data));
const apply = (doc: JsonObject, args: JsonObject): JsonObject => {
  const { doc: next, refused } = runOn(doc, 'look_apply', args);
  expect(refused).toBeUndefined();
  return next ?? doc;
};

describe.each(TYPES)('a ready look in %s', (type) => {
  it.each(READY_LOOKS)('%s is right, draws a page and goes away', async (look) => {
    const next = apply(fileOf(type), { look });
    expect(next.format).toBe(5);
    expect(inspect(next).issues).toEqual([]);
    expect((await renderDiagram(readDiagram(next).spec)).svg).toContain('oak-page-back');
    expect(apply(next, { look: 'none' })).not.toHaveProperty('styles');
  });
});

describe('look_apply', () => {
  const FLOW: JsonObject = { type: 'flow', format: 2, styles: { '.mio': { order: 1, fill: '#ff0000' }, node: { order: 2, fill: '#00ff00' } }, nodes: [{ id: 'a', class: 'mio' }] };

  it('keeps the classes of the file, over the look', () => {
    const { styles } = apply(FLOW, { look: 'signal' }) as { styles: Record<string, { order: number; fill?: string }> };
    expect(styles['.mio']).toMatchObject({ fill: '#ff0000' });
    expect(styles['.mio']?.order).toBeGreaterThan(styles.node?.order ?? 99);
    expect(styles.node?.fill).not.toBe('#00ff00');
  });

  it('changes one look for another without leaving anything of the first', () => {
    expect(apply(apply(FLOW, { look: 'signal' }), { look: 'ink' })).toEqual(apply(FLOW, { look: 'ink' }));
  });

  it('goes to all the pages or to one', () => {
    const pages: JsonObject = { type: 'pages', pages: [{ id: 'uno', name: 'Uno', diagram: { type: 'flow', nodes: [{ id: 'a' }] } }, { id: 'dos', name: 'Dos', diagram: { type: 'er', entities: [{ id: 'u' }] } }] };
    expect(apply(pages, { look: 'paper', level: 'file' })).toMatchObject({ format: 5, styles: { page: { font: 'hand' }, edge: {} } });
    expect(apply(pages, { look: 'paper', level: 'page' })).toMatchObject({ pages: [{ diagram: { styles: { page: { font: 'hand' } } } }, {}] });
  });

  it('refuses a look that is not there', () => {
    expect(runOn(FLOW, 'look_apply', { look: 'otro' }).refused).toMatch(/^look_apply: /);
  });
});
