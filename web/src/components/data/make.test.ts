// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { currentFileDoc, useDoc } from '../../store/doc';
import { useUi } from '../../store/ui';
import { setupDom } from '../../test/setup-dom';
import { docNow, openPartDoc } from '../inspector/parts/test-utils';
import { DATA_KINDS } from './kinds';
import { hasPlaceInBox, makeDatum, whyNot } from './make';

setupDom();

const ARCH: JsonObject = { type: 'architecture', nodes: [{ id: 'api' }, { id: 'db' }], edges: [{ from: 'api', to: 'db' }] };
const open = (doc: JsonObject): void => openPartDoc(structuredClone(doc), doc.type === 'pages' ? 'pages' : 'architecture');
const steps = (): number => useDoc.getState().past.length;

describe('a new datum', () => {
  it.each([
    ['packet', { kind: 'packet', name: 'paquete', level: 'file' }, 'packets.paquete', {}],
    ['body', { kind: 'body', name: 'cuerpo', level: 'file' }, 'bodies.cuerpo.format', 'json'],
    ['table', { kind: 'table', name: 'tabla', level: 'file' }, 'datasets.tabla.rows', [[1, null]]],
    ['endpoint', { kind: 'endpoint', box: 'api', id: 'ruta' }, 'nodes.0.endpoints', [{ id: 'ruta', method: 'GET', path: '/ruta' }]],
    ['value', { kind: 'value', caseId: 'caso-1', name: 'valor' }, 'scenarios.0', { id: 'caso-1', title: 'Caso 1', data: { valor: 1 }, steps: [] }],
  ] as const)('%s is made in one step, with its key', (kind, key, path, made) => {
    open(ARCH);
    expect(makeDatum(kind)).toEqual(key);
    expect(getAt(docNow(), path)).toEqual(made);
    expect(steps()).toBe(1);
  });

  it.each(DATA_KINDS)('%s has another name the second time', (kind) => {
    open(ARCH);
    const [first, second] = [makeDatum(kind), makeDatum(kind)];
    expect(second).toBeDefined();
    expect(second).not.toEqual(first);
    expect(steps()).toBe(2);
  });

  it('goes to the box that is asked for, still in one step', () => {
    open({ ...ARCH, scenarios: [{ id: 'uno', data: { a: 1, b: 2 }, seen: { a: { on: 'api' } }, steps: [] }, { id: 'dos', data: { c: 3 }, seen: { c: { travels: true } }, steps: [] }] });
    expect(makeDatum('table', { box: 'db' })).toBeDefined();
    expect(getAt(docNow(), 'nodes.1.table')).toBe('tabla');
    expect(steps()).toBe(1);
    expect(makeDatum('endpoint', { box: 'db' })).toEqual({ kind: 'endpoint', box: 'db', id: 'ruta' });
    expect(makeDatum('value', { box: 'db' })).toEqual({ kind: 'value', caseId: 'uno', name: 'valor' });
    expect(getAt(docNow(), 'scenarios.0')).toMatchObject({ data: { a: 1, b: 2, valor: 1 }, seen: { a: { on: 'api' }, valor: { on: 'db' } } });
    expect(makeDatum('value', { box: 'db', caseId: 'dos' })).toEqual({ kind: 'value', caseId: 'dos', name: 'valor' });
    expect(getAt(docNow(), 'scenarios.1.seen')).toEqual({ c: { travels: true }, valor: { on: 'db' } });
  });

  it('a table says which one it takes the place of in its box, and nothing in an empty one', () => {
    open(ARCH);
    makeDatum('table', { box: 'db' });
    expect(useUi.getState().toast).toBeUndefined();
    makeDatum('table', { box: 'db' });
    expect(getAt(docNow(), 'nodes.1.table')).toBe('tabla-2');
    expect(useUi.getState().toast).toBe('db muestra tabla-2 en lugar de tabla.');
    expect(steps()).toBe(2);
  });

  it('knows which kinds go in a box', () => {
    expect(DATA_KINDS.filter(hasPlaceInBox)).toEqual(['value', 'table', 'endpoint']);
  });

  it('keeps the place of the others when it has none', () => {
    open({ ...ARCH, scenarios: [{ id: 'uno', data: { a: 1 }, seen: { a: { on: 'api' } }, steps: [] }] });
    makeDatum('value');
    expect(getAt(docNow(), 'scenarios.0')).toMatchObject({ data: { a: 1, valor: 1 }, seen: { a: { on: 'api' } } });
  });

  it('is for the page on the canvas, or for all of them, with a name that nobody has', () => {
    open({ type: 'pages', packets: { paquete: {} }, pages: [{ id: 'p', name: 'P', diagram: structuredClone(ARCH) }, { id: 'q', name: 'Q', diagram: { ...structuredClone(ARCH), format: 3, bodies: { cuerpo: { format: 'text', text: 'a' } } } }] });
    expect(makeDatum('packet')).toEqual({ kind: 'packet', name: 'paquete-2', level: 'page' });
    expect(getAt(currentFileDoc() ?? {}, 'pages.0.diagram.packets')).toEqual({ 'paquete-2': {} });
    expect(makeDatum('body', { level: 'file' })).toEqual({ kind: 'body', name: 'cuerpo-2', level: 'file' });
    expect(getAt(currentFileDoc() ?? {}, 'bodies')).toHaveProperty('cuerpo-2');
  });

  it('says why when it cannot be made, and nothing changes', () => {
    open({ type: 'flow', nodes: [{ id: 'a' }], edges: [] });
    expect(makeDatum('endpoint')).toBeUndefined();
    expect(useUi.getState().toast).toBe('Los endpoints van en las cajas de un diagrama de arquitectura.');
    expect(steps()).toBe(0);
  });

  it('knows before it is asked for what cannot be made', () => {
    const boxless = { type: 'architecture', nodes: [], edges: [] };
    for (const kind of DATA_KINDS) expect(whyNot(kind, undefined, undefined)).toBe('Abre un diagrama para agregarle datos.');
    expect(whyNot('value', {}, {})).toBe('Abre un diagrama para agregarle datos.');
    expect(whyNot('endpoint', boxless, boxless)).toMatch(/^Pon primero una caja/);
    for (const kind of DATA_KINDS) expect(whyNot(kind, ARCH, ARCH)).toBeUndefined();
  });

  it('is for all the pages when the page on the canvas is another file; what goes in a diagram is not made there', () => {
    open({ type: 'pages', pages: [{ id: 'p', name: 'P', diagram: { file: 'otro.oak' } }] });
    expect(makeDatum('packet')).toEqual({ kind: 'packet', name: 'paquete', level: 'file' });
    expect(makeDatum('body')).toEqual({ kind: 'body', name: 'cuerpo', level: 'file' });
    expect(makeDatum('table', { box: 'api' })).toEqual({ kind: 'table', name: 'tabla', level: 'file' });
    expect(steps()).toBe(3);
    expect(makeDatum('value')).toBeUndefined();
    expect(makeDatum('endpoint')).toBeUndefined();
    expect(steps()).toBe(3);
  });
});
