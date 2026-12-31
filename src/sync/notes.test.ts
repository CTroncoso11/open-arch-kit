import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { checkDiagram } from 'oak-format/engine/read-diagram.js';
import { agreed, change, meet, people, sync } from '../test-utils/people.js';
import { DOC_RENAMES, DOC_ROOT } from './json-yjs.js';

const HOUR = 60 * 60 * 1000;
const START = Date.UTC(2026, 0, 1);
const columns = (...names: string[]): JsonObject[] => names.map((name) => ({ name, type: 'text' }));
const table = (names: string[], rows: string[][]): JsonObject => ({ columns: columns(...names), rows });
const sales = table(['product', 'total'], [['bread', 'SECRET-1'], ['milk', 'SECRET-2']]);
const chart: JsonObject = { id: 'c', kind: 'chart', chart: 'bar', data: { from: 'sales', by: 'product', count: true }, x: 0, y: 0, width: 200, height: 120 };
const flow = (more: JsonObject = {}): JsonObject => ({ type: 'flow', format: 3, nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b' }], ...more });
const only = (start: JsonObject): Y.Doc => people(1, start)[0] ?? new Y.Doc();
/** What a new reader of the document receives. */
const sent = (doc: Y.Doc): string => Buffer.from(Y.encodeStateAsUpdate(doc)).toString('latin1');
const notes = (doc: Y.Doc): number => doc.getMap(DOC_RENAMES).size;

describe('the notes beside a shared document', () => {
  it('a deleted table is no longer sent once its note is old', () => {
    const doc = only(flow({ datasets: { sales } }));
    change(doc, flow({ datasets: { sales } }), flow());
    expect(sent(doc)).toContain('SECRET-1');
    sync.pruneNotes(doc, { now: START });
    sync.pruneNotes(doc, { now: START + 23 * HOUR });
    expect(sent(doc)).toContain('SECRET-1');
    expect(sync.pruneNotes(doc, { now: START + 24 * HOUR })).toBe(true);
    expect(sent(doc)).not.toContain('SECRET');
    expect(notes(doc)).toBe(0);
    expect(sync.readDoc(doc)).toEqual(flow());
  });

  it('all of them go, however new, before somebody else can read it', () => {
    const doc = only(flow({ datasets: { sales } }));
    change(doc, flow({ datasets: { sales } }), flow());
    sync.pruneNotes(doc, { all: true });
    expect(sent(doc)).not.toContain('SECRET');
  });

  it('while they are new they still repair the edits made at the same time, also the ones of who was away for hours', () => {
    const start = flow({ datasets: { sales } });
    const docs = people(2, start);
    const [ana, beto] = docs;
    if (!ana || !beto) throw new Error('nobody');
    change(ana, start, flow());
    sync.pruneNotes(ana, { now: START });
    change(beto, start, { ...start, shapes: [chart] });
    sync.pruneNotes(ana, { now: START + 12 * HOUR });
    meet(docs);
    const merged = agreed(docs);
    expect(() => checkDiagram(merged)).not.toThrow();
    expect(merged.datasets).toMatchObject({ sales: { columns: sales.columns } });
  });

  it('what a note gives to the diagram is written in it before the note goes', () => {
    const start = flow({ datasets: { sales } });
    const docs = people(2, start);
    docs.forEach((doc, i) => change(doc, start, i === 0 ? flow() : { ...start, shapes: [chart] }));
    meet(docs);
    const before = agreed(docs);
    if (docs[0]) sync.pruneNotes(docs[0], { all: true });
    meet(docs);
    expect(agreed(docs)).toEqual(before);
    expect(docs.map(notes)).toEqual([0, 0]);
  });

  it.each([['all at once', [{ all: true }]], ['the older ones first', [{ now: START + 24 * HOUR }, { now: START + 30 * HOUR }]]])('the cell that somebody wrote under the old name of a column stays: %s', (_how, prunes) => {
    const start = flow({ datasets: { sales: table(['product', 'one'], [['bread', 'old'], ['milk', 'old']]) } });
    const second = flow({ datasets: { sales: table(['product', 'two'], [['bread', 'old'], ['milk', 'old']]) } });
    const third = flow({ datasets: { sales: table(['product', 'three'], [['bread', 'old'], ['milk', 'old']]) } });
    const docs = people(2, start);
    const [ana, beto] = docs;
    if (!ana || !beto) throw new Error('nobody');
    change(beto, start, flow({ datasets: { sales: table(['product', 'one'], [['bread', 'WRITTEN'], ['milk', 'old']]) } }));
    change(ana, start, second);
    sync.pruneNotes(ana, { now: START });
    change(ana, second, third);
    sync.pruneNotes(ana, { now: START + 5 * HOUR });
    meet(docs);
    const before = agreed(docs);
    expect(before.datasets).toEqual({ sales: table(['product', 'three'], [['bread', 'WRITTEN'], ['milk', 'old']]) });
    for (const prune of prunes) {
      sync.pruneNotes(ana, prune);
      meet(docs);
      expect(agreed(docs)).toEqual(before);
    }
    expect(notes(ana)).toBe(0);
    expect(JSON.stringify(ana.getMap(DOC_ROOT).toJSON())).not.toMatch(/=(one|two)/);
  });

  it('a note that is written again starts its time again', () => {
    const start = flow({ datasets: { sales } });
    const doc = only(start);
    change(doc, start, flow());
    sync.pruneNotes(doc, { now: START });
    change(doc, flow(), start);
    change(doc, start, flow());
    sync.pruneNotes(doc, { now: START + 24 * HOUR, rewritten: new Set(doc.getMap(DOC_RENAMES).keys()) });
    expect(sent(doc)).toContain('SECRET-1');
  });

  it('the ones from before they had a time go when the document was last edited long ago', () => {
    const doc = only(flow({ datasets: { sales } }));
    change(doc, flow({ datasets: { sales } }), flow());
    sync.pruneNotes(doc, { now: START, unknownAt: START - 25 * HOUR });
    expect(sent(doc)).not.toContain('SECRET');
  });

  it('many of them stay only for minutes', () => {
    const doc = only(flow());
    for (let i = 0; i < 30; i++) {
      const big = flow({ datasets: { [`t${i}`]: table(['product', 'total'], Array.from({ length: 1000 }, (_x, n) => [`p${n}`, `value ${n}`])) } });
      change(doc, flow(), big);
      change(doc, big, flow());
    }
    sync.pruneNotes(doc, { now: START });
    const full = sent(doc).length;
    sync.pruneNotes(doc, { now: START + 10 * 60 * 1000 });
    expect(notes(doc)).toBe(0);
    expect(sent(doc).length).toBeLessThan(full / 50);
  });

  it('nothing to do changes nothing', () => {
    const doc = only(flow({ datasets: { sales } }));
    expect(sync.pruneNotes(doc)).toBe(false);
  });
});
