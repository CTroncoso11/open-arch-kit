import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { pageChange, proposalOf, removesMost } from './assist-proposal';

const BEFORE = 'flow right\na "A"\nb "B"\nc "C"\na -> b\n';
const of = (text: string, before = BEFORE) => proposalOf('d.oak', before, { text }, undefined);

describe('proposalOf', () => {
  it('tells what a new text changes in the drawing', () => {
    const proposal = of(BEFORE.replace('c "C"\n', 'd "D"\n'));
    expect(proposal.diff?.items.map(({ target, status, label }) => [target, status, label])).toEqual(
      expect.arrayContaining([
        ['node', 'added', 'D'],
        ['node', 'removed', 'C'],
      ]),
    );
    expect([proposal.nodesBefore, proposal.nodesRemoved, removesMost(proposal)]).toEqual([3, 1, false]);
  });

  it('knows when most of the drawing goes away', () => {
    expect(removesMost(of('flow right\nz "Z"\n'))).toBe(true);
    expect(removesMost(of('flow right\nz "Z"\n', 'flow right\n'))).toBe(false);
  });

  it('has nothing to compare when one of the two texts cannot be read', () => {
    expect(of('flow right\na "A')).toMatchObject({ next: undefined, diff: undefined, nodesBefore: 0 });
    expect(of(BEFORE, 'flow right\na "A')).toMatchObject({ diff: undefined, nodesBefore: 0 });
  });

  it('looks only at the page that is open', () => {
    const pages = (b: string): string => `{"type":"pages","pages":[{"id":"p1","name":"1","diagram":{"type":"flow","nodes":[{"id":"a"}],"edges":[]}},{"id":"p2","name":"2","diagram":{"type":"flow","nodes":[{"id":"${b}"}],"edges":[]}}]}`;
    const changed = (page: string): number => proposalOf('d.json', pages('x'), { text: pages('y') }, page).diff?.items.length ?? 0;
    expect([changed('p1'), changed('p2') > 0]).toEqual([0, true]);
  });

  const SEQUENCE = 'sequence\nactor x "Equis"\nservice y "Ye"\nx -> y : Hola\n';

  it('says the two types and what the new diagram has when the type changes', () => {
    const { diff, replaced } = of(SEQUENCE);
    expect(diff?.items).toEqual([]);
    expect(replaced).toEqual({ from: 'flow', to: 'sequence', names: ['Equis', 'Ye', 'x → y (Hola)'], gone: ['A', 'B', 'C'], isEmpty: false });
  });

  const write = (doc: JsonObject): string => JSON.stringify({ format: 3, ...doc });
  const between = (before: JsonObject, after: JsonObject) => proposalOf('d.json', write(before), { text: write(after) }, undefined);
  const FLOW: JsonObject = { type: 'flow', nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], edges: [] };
  const POINTS: JsonObject = { type: 'chart', kind: 'scatter', points: [{ x: 1, y: 2, label: 'p' }, { x: 3, y: 2 }] };
  const SHAPES: JsonObject = { type: 'flow', nodes: [], edges: [], shapes: ['s1', 's2', 's3'].map((id) => ({ id, kind: 'rect', x: 0, y: 0, width: 5, height: 5, label: id })) };
  const READ: JsonObject = { type: 'chart', kind: 'bar', data: { from: 'ventas', x: 'mes', y: ['total'] }, datasets: { ventas: { columns: ['mes', 'total'], rows: [['Ene', 1]] } } };

  it.each<[string, JsonObject, JsonObject, object]>([
    ['a chart of points', POINTS, FLOW, { from: 'chart', to: 'flow', gone: ['p', '3, 2'] }],
    ['a drawing of only free shapes', SHAPES, { type: 'sequence', participants: [], steps: [] }, { from: 'flow', to: 'sequence', gone: ['s1', 's2', 's3'], isEmpty: true }],
    ['a flow that becomes a chart of points', FLOW, POINTS, { from: 'flow', to: 'chart', names: ['p', '3, 2'], isEmpty: false }],
    ['a chart that reads a table', READ, FLOW, { from: 'chart', to: 'flow', gone: [] }],
    ['a flow that becomes one', FLOW, READ, { from: 'flow', to: 'chart', names: [], isEmpty: false }],
    ['a topic without events', { type: 'topic', id: 't', partitions: 3 }, FLOW, { from: 'topic', to: 'flow' }],
  ])('never takes for empty what is drawn: %s', (_name, before, after, replaced) => {
    expect(between(before, after).replaced).toMatchObject(replaced);
  });

  it('says that the drawing is replaced when its values come from a table from now on, and counts nothing', () => {
    const bars: JsonObject = { type: 'chart', kind: 'bar', categories: ['Ene'], series: [{ name: 'Ventas', values: [1] }] };
    expect(between(bars, READ)).toMatchObject({ losesWhole: true, replaced: { from: 'chart', to: 'chart', names: [], isEmpty: false } });
    expect(between(READ, { ...READ, unit: 'S/' })).toMatchObject({ losesWhole: false, nodesRemoved: 0 });
    expect(between({ type: 'topic', id: 't' }, { type: 'topic', id: 't', events: [{ label: 'Pedido' }] }).replaced).toBeUndefined();
  });

  it('does not take for deleted what is only written with other words', () => {
    const talk = (...labels: string[]): JsonObject => ({ type: 'sequence', participants: [{ id: 'x' }, { id: 'y' }], steps: labels.map((label) => ({ from: 'x', to: 'y', label })) });
    const proposal = between(talk('pide', 'valida', 'guarda', 'responde'), talk('asks', 'checks', 'saves', 'answers'));
    expect([proposal.nodesBefore, proposal.nodesRemoved, removesMost(proposal)]).toEqual([6, 0, false]);
    expect(proposal.pieces.map(({ status }) => status)).toEqual(['changed', 'changed', 'changed', 'changed']);
  });

  it('counts the free shapes of a graph diagram with its pieces', () => {
    const proposal = between(SHAPES, { ...SHAPES, shapes: [] });
    expect([proposal.nodesBefore, proposal.nodesRemoved, removesMost(proposal)]).toEqual([3, 3, true]);
    expect(proposal.diff).toMatchObject({ removed: 3 });
  });

  it('does not say that an empty diagram is replaced', () => {
    expect(of(SEQUENCE, 'flow right\n').replaced).toMatchObject({ from: undefined, to: 'sequence', gone: [] });
    expect(of(SEQUENCE, '').replaced).toMatchObject({ from: undefined, to: 'sequence' });
    expect(of(BEFORE.replace('"A"', '"Z"')).replaced).toBeUndefined();
  });

  it('lists the pieces of the types whose differences are not drawn', () => {
    const { pieces, nodesBefore, nodesRemoved } = of(SEQUENCE.replace('"Ye"', '"Otra"').replace('x -> y : Hola', 'y -> x : Chao'), SEQUENCE);
    expect(pieces.map(({ status, label }) => [status, label])).toEqual([
      ['removed', 'x → y (Hola)'],
      ['changed', 'Otra'],
      ['added', 'y → x (Chao)'],
    ]);
    expect([nodesBefore, nodesRemoved]).toEqual([3, 1]);
  });

  describe('in a document with pages', () => {
    const page = (id: string, count: number): object => ({ id, name: `Hoja ${id}`, diagram: { type: 'flow', nodes: Array.from({ length: count }, (_, i) => ({ id: `${id}${i}` })), edges: [] } });
    const doc = (...pages: object[]): string => JSON.stringify({ type: 'pages', pages });
    const was = doc(page('p1', 2), page('p2', 40), page('p3', 40));
    const from = (text: string, open = 'p1') => proposalOf('d.json', was, { text }, open);

    it('warns when the pages that are not open go away', () => {
      const proposal = from(doc(page('p1', 2)));
      expect(proposal.pages.map(({ status, label }) => [status, label])).toEqual([['removed', 'Hoja p2'], ['removed', 'Hoja p3']]);
      expect([proposal.nodesRemoved, proposal.nodesBefore, removesMost(proposal)]).toEqual([80, 82, true]);
    });

    it('explains with the pages how many pieces go away', () => {
      const { pages, nodesRemoved } = from(doc(page('p1', 2), page('p2', 10)));
      expect(pages.map(({ label, lost }) => [label, lost])).toEqual([['Hoja p3', 40], ['Hoja p2', 30]]);
      expect(nodesRemoved).toBe(70);
    });

    it('says that a page is another drawing when its type changes, or when nobody can count what it had', () => {
      const other = (diagram: object): object => ({ id: 'p2', name: 'Hoja p2', diagram });
      const topic = other({ type: 'topic', id: 't', partitions: 2 });
      const proposal = from(doc(page('p1', 2), other({ type: 'sequence', participants: [{ id: 'x' }], steps: [] }), page('p3', 40)));
      expect(proposal.pages).toMatchObject([{ id: 'p2', status: 'changed', isReplaced: true }]);
      expect(proposal.losesWhole).toBe(true);
      expect(proposalOf('d.json', doc(page('p1', 2), topic), { text: doc(page('p1', 2)) }, 'p1')).toMatchObject({ losesWhole: true, nodesRemoved: 0 });
    });

    it('goes to the page that changes, and stays in the open one when it does too', () => {
      expect(from(doc(page('p1', 2), page('p2', 40), page('p3', 1))).page).toBe('p3');
      expect(from(doc(page('p1', 1), page('p2', 1), page('p3', 40))).page).toBe('p1');
      expect(from(doc(page('p2', 40), page('p3', 40), page('p4', 1))).page).toBe('p4');
      expect(of(BEFORE).page).toBeUndefined();
    });

    it('gives the two sides of a page, and none for the one that is new or goes away', () => {
      const text = doc(page('p1', 2), page('p2', 1), page('p4', 1));
      const sides = (id: string): boolean[] => {
        const { before, after } = pageChange('d.json', was, text, id);
        return [before !== undefined, after !== undefined];
      };
      expect([sides('p2'), sides('p3'), sides('p4')]).toEqual([[true, true], [true, false], [false, true]]);
      expect(pageChange('d.json', was, text, 'p2').pages.map(({ id, status }) => [id, status])).toEqual([['p3', 'removed'], ['p2', 'changed'], ['p4', 'added']]);
    });

    it('takes a diagram that gets pages for the first of them', () => {
      const plain = JSON.stringify((page('p1', 3) as { diagram: object }).diagram);
      const text = doc(page('p1', 3), page('p2', 1));
      expect(proposalOf('d.json', plain, { text }, undefined).page).toBe('p2');
      expect(pageChange('d.json', plain, text, 'p2').before).toBeUndefined();
      expect(pageChange('d.json', plain, text, 'p1').before).toBeDefined();
    });

    it('tells the page that is emptied, the new one and the open one that goes away', () => {
      const proposal = from(doc(page('p2', 0), page('p3', 40), page('p4', 1)));
      expect(proposal.pages.map(({ status, label }) => [status, label])).toEqual([['removed', 'Hoja p1'], ['changed', 'Hoja p2'], ['added', 'Hoja p4']]);
      expect(proposal.nodesRemoved).toBe(42);
    });

    it('does not take the first page of a diagram for a new diagram', () => {
      const plain = JSON.stringify((page('p1', 3) as { diagram: object }).diagram);
      const proposal = proposalOf('d.json', plain, { text: doc(page('p1', 3), page('p2', 1)) }, undefined);
      expect(proposal.pages.map(({ status, label }) => [status, label])).toEqual([['added', 'Hoja p2']]);
      expect(proposal.nodesRemoved).toBe(0);
    });
  });
});
