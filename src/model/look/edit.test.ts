import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { checkDiagram } from 'oak-format/engine/read-diagram.js';
import { definitionsFor } from 'oak-format/engine/model/look/definitions.js';
import { addDefinitions, definitionsUsed, passedLimit, removeDefinition, renameDefinition, setStyle } from './edit.js';
import { resolvedView } from 'oak-format/engine/model/look/resolve.js';

/** `x` and `y` come from the file and use `marca`; the first page has its own `marca`, the second does not. */
const FILE: JsonObject = {
  type: 'pages',
  format: 2,
  colors: { marca: '#112233' },
  styles: { '.x': { order: 1, fill: 'marca' }, '.y': { order: 2, stroke: 'marca' } },
  pages: [
    { id: 'uno', name: 'Uno', diagram: { type: 'flow', colors: { marca: '#abcdef' }, nodes: [{ id: 'a', class: ['x', 'y'], textColor: 'marca' }], edges: [] } },
    { id: 'dos', name: 'Dos', diagram: { type: 'flow', nodes: [{ id: 'b', class: ['x', 'y'], textColor: 'marca' }], edges: [] } },
  ],
};
const PAGE = 'pages.0.diagram';
const drawn = (file: JsonObject): unknown[] => ['uno', 'dos'].map((page) => resolvedView(file, page));

/** The file after the edit, which must be correct and draw the same. */
function sameDrawing(before: JsonObject, after: JsonObject): JsonObject {
  expect(() => checkDiagram(after)).not.toThrow();
  expect(drawn(after)).toEqual(drawn(before));
  return after;
}

describe('a new name for a colour that a page and its file both have', () => {
  it('draws the same when it is the one of the page', () => {
    const after = sameDrawing(FILE, renameDefinition(FILE, PAGE, 'colors', 'marca', 'casa'));
    expect(getAt(after, `${PAGE}.colors`)).toEqual({ casa: '#abcdef', marca: '#abcdef' });
    expect(getAt(after, `${PAGE}.nodes.0.textColor`)).toBe('casa');
  });

  it('draws the same when it is the one of the file', () => {
    const after = sameDrawing(FILE, renameDefinition(FILE, '', 'colors', 'marca', 'casa'));
    expect(after.colors).toEqual({ casa: '#112233' });
    expect(getAt(after, `${PAGE}.colors`)).toEqual({ marca: '#abcdef', casa: '#abcdef' });
    expect(getAt(after, 'pages.1.diagram.colors')).toBeUndefined();
  });

  it('leaves only the new name when no shared style that the page sees uses it', () => {
    const own: JsonObject = { ...FILE, styles: { '.x': { order: 1, opacity: 0.5 }, '.y': { order: 2, opacity: 1 } } };
    expect(getAt(sameDrawing(own, renameDefinition(own, PAGE, 'colors', 'marca', 'casa')), `${PAGE}.colors`)).toEqual({ casa: '#abcdef' });
  });
});

describe('the order of the styles', () => {
  const tied: JsonObject = {
    type: 'flow',
    format: 2,
    styles: { '.a': { order: 1, fill: '#111111' }, '.b': { order: 1, fill: '#222222' } },
    nodes: [{ id: 'n', class: ['a', 'b'] }],
    edges: [],
  };

  it('stays when one of two with the same order gets a name that goes after the other', () => {
    const after = renameDefinition(tied, '', 'styles', '.a', '.z');
    expect(after.styles).toEqual({ '.z': { order: 1, fill: '#111111' }, '.b': { order: 2, fill: '#222222' } });
    expect(resolvedView(after)).toEqual(resolvedView(tied));
  });

  const last: JsonObject = { ...tied, styles: { '.m': { order: Number.MAX_SAFE_INTEGER, fill: '#111111' } } };

  it('puts a new style after one with the highest number', () => {
    expect(setStyle(last, '', '.a', { fill: '#222222' }).styles).toEqual({ '.m': { order: 1, fill: '#111111' }, '.a': { order: 2, fill: '#222222' } });
  });

  it('adds styles after one with the highest number, and the file is correct', () => {
    const after = addDefinitions(last, definitionsFor({ ...tied, colors: { marca: '#333333' } }));
    expect(after.styles).toEqual({ '.m': { order: 1, fill: '#111111' }, '.a': { order: 2, fill: '#111111' }, '.b': { order: 3, fill: '#222222' } });
    expect(() => checkDiagram(after)).not.toThrow();
  });
});

describe('animations, packets and own icons', () => {
  const ICON = '<svg viewBox="0 0 8 8"><path d="M0 0h8v8z"/></svg>';
  const MOVED: JsonObject = {
    type: 'pages',
    format: 2,
    colors: { marca: '#112233', otra: '#445566' },
    styles: { '.vivo': { order: 1, motion: 'latido' }, '.pago': { order: 2, carry: 'pedido' } },
    motions: { latido: { durationMs: 600, frames: [{ at: 0, shadowColor: 'marca' }] }, suelta: { durationMs: 600, frames: [{ at: 0 }] } },
    packets: { pedido: { icon: 'own:caja', textColor: 'otra' } },
    icons: { caja: ICON, sobra: ICON },
    pages: [
      { id: 'uno', name: 'Uno', diagram: { type: 'flow', motions: { latido: { durationMs: 100, frames: [{ at: 0 }] } }, nodes: [{ id: 'a', class: 'vivo', motion: 'latido' }], edges: [] } },
      { id: 'dos', name: 'Dos', diagram: { type: 'flow', nodes: [{ id: 'b', class: 'vivo', icon: 'own:caja' }, { id: 'c' }], edges: [{ from: 'b', to: 'c', class: 'pago' }] } },
    ],
  };
  const shared = definitionsFor(MOVED, 'dos');

  it('gives the page that has its own animation both names, so that the shared style keeps it', () => {
    const after = renameDefinition(MOVED, '', 'motions', 'latido', 'pulso');
    expect(() => checkDiagram(after)).not.toThrow();
    expect(after.motions).toMatchObject({ pulso: { durationMs: 600 } });
    expect(getAt(after, `${PAGE}.motions`)).toMatchObject({ latido: { durationMs: 100 }, pulso: { durationMs: 100 } });
    expect(getAt(after, `${PAGE}.nodes.0.motion`)).toBe('latido');
  });

  it('follows what a style names, down to the colours of a packet', () => {
    const page = getAt(MOVED, 'pages.1.diagram') as JsonObject;
    const used = definitionsUsed(page, shared);
    expect(used).toEqual({ ...shared, motions: { latido: shared.motions?.latido }, icons: { caja: ICON } });
    expect(definitionsUsed({ type: 'flow', nodes: [{ id: 'x' }], edges: [] }, shared)).toEqual({ colors: {}, styles: {} });
    expect(definitionsUsed(page, shared, shared)).toEqual({ colors: {}, styles: {} });
    expect(addDefinitions({ type: 'flow', packets: { recibo: {} }, nodes: [], edges: [] }, used)).toMatchObject({ packets: { recibo: {}, pedido: {} }, icons: { caja: ICON }, motions: { latido: {} } });
  });

  it('takes an icon out of every page', () => {
    const after = removeDefinition(MOVED, '', 'icons', 'caja');
    expect(() => checkDiagram(after)).not.toThrow();
    expect(JSON.stringify(after)).not.toContain('own:caja');
    expect(after.icons).toEqual({ sobra: ICON });
  });

  it('says which limit an edit passes, also what the icons of all the pages weigh, and lets a file get smaller', () => {
    const list = (count: number, svg: string): JsonObject => Object.fromEntries(Array.from({ length: count }, (_, i) => [`i${i}`, svg]));
    const file = (icons: JsonObject): JsonObject => ({ type: 'flow', format: 2, icons });
    expect(passedLimit(file(list(40, ICON)), file(list(41, ICON)))).toMatch(/hasta 40 íconos/);
    expect(passedLimit(file(list(42, ICON)), file(list(41, ICON)))).toBeUndefined();
    const heavy = ICON.padEnd(30 * 1024);
    expect(passedLimit(file({}), { type: 'pages', icons: list(5, heavy), pages: [{ id: 'p', diagram: { type: 'flow', icons: list(5, heavy) } }] })).toMatch(/hasta 256 KB/);
  });
});
