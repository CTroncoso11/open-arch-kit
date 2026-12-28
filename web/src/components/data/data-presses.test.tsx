// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import { useDoc } from '../../store/doc';
import type { Selection } from '../../store/selected';
import { useSelection } from '../../store/selection';
import { useUi } from '../../store/ui';
import { setupDom } from '../../test/setup-dom';
import { pressPiece, stage } from '../canvas/canvas-fixture';
import { useTimeline } from '../canvas/player/timeline-store';
import { DOUBLE_TAP_MS } from '../canvas/touch';
import { docNow } from '../inspector/parts/test-utils';
import { setPressing } from '../canvas/order-bar';
import { sayDoublePress, sayPiecePress } from '../canvas/piece-press';
import { CANVAS_PRESS } from '../ui/usePopover';
import { useBoxInView, useDataPresses } from './data-presses';
import type { DatumKey } from './kinds';
import { useDataPanel } from './store';

setupDom();

const send = (...path: string[]): JsonObject => ({ do: 'send', packet: 'p', path });
const SHOP: JsonObject = {
  type: 'architecture',
  format: 3,
  packets: { p: {} },
  bodies: { b: { format: 'json', text: '{}' } },
  datasets: { stock: { columns: [{ name: 'id', type: 'number' }, { name: 'n', type: 'number' }], rows: [[1, 2]] }, otra: { columns: [{ name: 'id', type: 'number' }], rows: [[1]] } },
  nodes: [
    { id: 'web', title: 'Tienda' },
    { id: 'api', title: 'API', endpoints: [{ id: 'crear', method: 'POST', path: '/pedidos', status: 201, body: 'b', note: 'n' }, { id: 'ver', method: 'GET', path: '/x' }] },
    { id: 'db', title: 'Base', table: 'otra', show: ['id'], endpoints: [{ id: 'ver', method: 'GET', path: '/y' }] },
  ],
  edges: [{ from: 'web', to: 'api.crear' }, { from: 'api', to: 'db' }],
  zones: [{ id: 'z', title: 'Zona', nodes: [{ id: 'in', title: 'Dentro' }] }],
  shapes: [{ id: 'lista', kind: 'table', x: 0, y: 0, w: 100, h: 50 }, { id: 'nota', kind: 'text', text: 'Hola', x: 0, y: 0, w: 100, h: 50 }],
  scenarios: [{ id: 'uno', data: { n: 1, m: 2 }, seen: { m: { on: 'db' } }, steps: [{ actions: [send('web', 'api.crear')] }] }],
};
const VALUE: DatumKey = { kind: 'value', caseId: 'uno', name: 'n' };
const TABLE = { kind: 'table', name: 'stock', level: 'file' } as const satisfies DatumKey;
const ENDPOINT: DatumKey = { kind: 'endpoint', box: 'api', id: 'crear' };
const node = (id: string): Selection => ({ kind: 'node', ids: [id] });

const passes = (ms: number): void => act(() => void vi.advanceTimersByTime(ms));
const tap = (selection: Selection): void => act(() => pressPiece(selection));
function press(selection: Selection): void {
  tap(selection);
  passes(DOUBLE_TAP_MS);
}
const said = (): string | undefined => useUi.getState().toast;
const marked = (): number => document.querySelectorAll('.ov-drop .tgt').length;
const undoSteps = (): number => useDoc.getState().past.length;
const box = (id: string): JsonObject => (docNow().nodes as JsonObject[]).find((found) => found.id === id) ?? {};
const selected = (): Selection => useSelection.getState().selection;

/** The panel with a datum open, as `DataPanel` uses these hooks. */
function open(editing: DatumKey | undefined, doc: JsonObject = SHOP, drawing?: string): { inView: () => string | undefined } {
  stage(structuredClone(doc), drawing);
  useDataPanel.getState().setOpen(true);
  useDataPanel.getState().edit(editing);
  const { result } = renderHook(() => {
    useDataPresses(useDataPanel((s) => s.editing));
    return useBoxInView();
  });
  return { inView: () => result.current };
}

beforeEach(() => {
  useDataPanel.getState().setOpen(false);
  useTimeline.getState().leave();
  useUi.setState({ toast: undefined });
  vi.useFakeTimers();
});
afterEach(() => void vi.useRealTimers());

describe('a press on a box while a datum is open', () => {
  it('puts a value there in one undo step, says so and leaves nothing selected', () => {
    open(VALUE);
    press(node('api'));
    expect((docNow().scenarios as JsonObject[])[0]?.seen).toEqual({ n: { on: 'api' }, m: { on: 'db' } });
    expect([said(), undoSteps(), selected().kind]).toEqual(['n se ve en API.', 1, 'none']);
    press(node('api'));
    expect(undoSteps()).toBe(1);
    act(() => useDoc.getState().undo());
    expect((docNow().scenarios as JsonObject[])[0]?.seen).toEqual({ m: { on: 'db' } });
  });

  it.each<[string, DatumKey]>([
    ['value', VALUE],
    ['table', TABLE],
    ['endpoint', ENDPOINT],
  ])('puts no %s where a drag, a right click, a paste, a search or a new box selects something', (_, key) => {
    open(key);
    const { text } = useDoc.getState();
    for (const selection of [node('web'), node('db'), { kind: 'node', ids: ['web', 'db'] } satisfies Selection]) {
      act(() => useSelection.getState().select(selection));
      passes(DOUBLE_TAP_MS);
      expect([useDoc.getState().text, said(), selected()]).toEqual([text, undefined, selection]);
    }
  });

  it('puts it in the box that was selected already, once, and the box stays selected', () => {
    open(VALUE);
    act(() => useSelection.getState().select(node('api')));
    press(node('api'));
    expect([said(), undoSteps(), selected()]).toEqual(['n se ve en API.', 1, node('api')]);
  });

  it('puts nothing with a double click, however slow its second press is to come up', () => {
    open(ENDPOINT);
    tap(node('db'));
    passes(DOUBLE_TAP_MS - 1);
    act(() => void window.dispatchEvent(new Event(CANVAS_PRESS)));
    passes(DOUBLE_TAP_MS);
    act(() => sayPiecePress({ before: selected(), pressed: node('db') }));
    passes(DOUBLE_TAP_MS);
    expect([said(), undoSteps()]).toEqual([undefined, 0]);
    press(node('db'));
    expect(undoSteps()).toBe(1);
  });

  describe('when a double click is slower than the wait', () => {
    function slowDouble(pressed: Selection, between = (): void => undefined): void {
      press(pressed);
      act(between);
      tap(pressed);
      act(sayDoublePress);
      passes(DOUBLE_TAP_MS);
    }

    it.each<[string, DatumKey]>([
      ['value', VALUE],
      ['table', TABLE],
      ['endpoint', ENDPOINT],
    ])('takes the %s out again, with what it said, and leaves it open', (_, key) => {
      open(key);
      const { text } = useDoc.getState();
      slowDouble(node('db'));
      expect([useDoc.getState().text, undoSteps(), said()]).toEqual([text, 0, undefined]);
      expect(useDataPanel.getState().editing).toEqual(key);
      press(node('db'));
      expect(undoSteps()).toBe(1);
    });

    it('undoes nothing when the datum was there already', () => {
      open(VALUE);
      press(node('api'));
      const { text } = useDoc.getState();
      slowDouble(node('api'));
      expect([useDoc.getState().text, undoSteps()]).toEqual([text, 1]);
    });

    it('undoes nothing when something else has changed since', () => {
      open(VALUE);
      slowDouble(node('api'), () => void useDoc.getState().edit((doc) => ({ ...doc, title: 'Otro' })));
      expect(docNow()).toMatchObject({ title: 'Otro', scenarios: [{ seen: { n: { on: 'api' } } }] });
      expect(undoSteps()).toBe(2);
    });

    it('undoes nothing of a press before, nor of one on another box', () => {
      open(VALUE);
      press(node('api'));
      press(node('api'));
      tap(node('api'));
      act(sayDoublePress);
      expect(undoSteps()).toBe(1);
      press(node('web'));
      tap(node('db'));
      act(sayDoublePress);
      expect((docNow().scenarios as JsonObject[])[0]?.seen).toMatchObject({ n: { on: 'web' } });
      expect(undoSteps()).toBe(2);
    });
  });

  it('goes to the last one of two boxes that are pressed at once, in one undo step', () => {
    open(VALUE);
    tap(node('api'));
    press(node('db'));
    expect((docNow().scenarios as JsonObject[])[0]?.seen).toMatchObject({ n: { on: 'db' } });
    expect(undoSteps()).toBe(1);
  });

  it('puts nothing when it is closed before', () => {
    open(VALUE);
    tap(node('api'));
    act(() => useDataPanel.getState().edit(undefined));
    passes(DOUBLE_TAP_MS);
    expect(undoSteps()).toBe(0);
  });

  it('says which table the box showed before', () => {
    open({ kind: 'table', name: 'otra', level: 'file' });
    press(node('api'));
    expect(said()).toBe('API muestra otra.');
    act(() => useDataPanel.getState().edit(TABLE));
    press(node('api'));
    expect(said()).toBe('API muestra stock en lugar de otra.');
    press(node('api'));
    expect([said(), undoSteps()]).toEqual(['API muestra stock.', 2]);
  });

  it('puts no table of the file where the page shows its own with that name', () => {
    const { format: _, ...diagram } = SHOP;
    const doc: JsonObject = { type: 'pages', format: 3, datasets: SHOP.datasets ?? {}, pages: [{ id: 'esta', name: 'Esta', diagram }] };
    open(TABLE, doc);
    expect(marked()).toBe(0);
    press(node('web'));
    expect([said(), undoSteps()]).toEqual(['Esta página tiene su propia tabla stock, y sus cajas muestran esa.', 0]);
    act(() => useDataPanel.getState().edit({ ...TABLE, level: 'page' }));
    press(node('web'));
    expect([said(), undoSteps()]).toEqual(['Tienda muestra stock.', 1]);
  });

  it.each<[string, Selection]>([
    ['a connection', { kind: 'edge', index: 0 }],
    ['a zone', { kind: 'zone', id: 'z' }],
    ['a free shape', { kind: 'shape', ids: ['nota'] }],
    ['two boxes', { kind: 'node', ids: ['web', 'api'] }],
  ])('says that %s takes no value', (_, pressed) => {
    open(VALUE);
    press(pressed);
    expect([said(), undoSteps()]).toEqual(['Toca una caja.', 0]);
  });

  it('makes a box or a table shape show the table, without the columns of the one before', () => {
    open(TABLE);
    press(node('db'));
    expect(box('db')).toMatchObject({ table: 'stock' });
    expect(box('db')).not.toHaveProperty('show');
    expect([said(), undoSteps()]).toEqual(['Base muestra stock en lugar de otra.', 1]);
    press({ kind: 'shape', ids: ['lista'] });
    expect((docNow().shapes as JsonObject[])[0]).toMatchObject({ table: 'stock' });
    expect(undoSteps()).toBe(2);
    press({ kind: 'shape', ids: ['nota'] });
    expect(said()).toMatch(/^Ahí no se puede ver una tabla/);
    expect(undoSteps()).toBe(2);
  });

  it('takes an endpoint to another box with all that it says, in one undo step, and it stays open', () => {
    open(ENDPOINT);
    press(node('in'));
    expect(objects(objects(docNow().zones)[0]?.nodes)[0]?.endpoints).toEqual([{ id: 'crear', method: 'POST', path: '/pedidos', status: 201, body: 'b', note: 'n' }]);
    expect(box('api').endpoints).toEqual([{ id: 'ver', method: 'GET', path: '/x' }]);
    expect([said(), undoSteps()]).toEqual(['POST /pedidos está en Dentro.', 1]);
    expect(useDataPanel.getState().editing).toEqual({ kind: 'endpoint', box: 'in', id: 'crear' });
  });

  it('takes with the endpoint the connections, the actions, the taps and the values that name it, also in a page', () => {
    const named = (id: string): JsonObject => ({
      edges: [{ from: 'web', to: id }, { from: 'api', to: 'db' }],
      taps: [{ on: id, actions: [{ do: 'show', on: [id] }] }],
      scenarios: [{ id: 'uno', data: { n: 1 }, seen: { n: { on: id } }, steps: [{ actions: [send('web', id)] }] }],
    });
    const page = { ...SHOP, ...named('api.crear') };
    delete page.format;
    const docs: JsonObject[] = [{ ...page, format: 3 }, { type: 'pages', format: 3, pages: [{ id: 'otra', name: 'Otra', diagram: page }, { id: 'esta', name: 'Esta', diagram: page }] }];
    for (const doc of docs) {
      open(ENDPOINT, doc);
      if ('pages' in doc) act(() => useDoc.getState().setPage('esta'));
      const before = undoSteps();
      press(node('db'));
      expect(docNow()).toMatchObject(named('db.crear'));
      expect([said(), undoSteps() - before]).toEqual(['POST /pedidos está en Base.', 1]);
      act(() => useDoc.getState().undo());
      expect(docNow()).toMatchObject(named('api.crear'));
    }
  });

  it('leaves in the old box the connection with the new one, and the packet that goes by it', () => {
    open(ENDPOINT);
    press(node('web'));
    expect(box('web').endpoints).toHaveLength(1);
    expect(docNow().edges).toEqual([{ from: 'web', to: 'api' }, { from: 'api', to: 'db' }]);
    expect(docNow().scenarios).toMatchObject([{ steps: [{ actions: [send('web', 'api')] }] }]);
    expect([said(), undoSteps()]).toEqual(['POST /pedidos está en Tienda.', 1]);
  });

  it('says what went away when a packet cannot follow the endpoint, and offers to undo it', () => {
    const edges = [{ from: 'web', to: 'api.crear' }, { from: 'api.crear', to: 'db' }];
    open(ENDPOINT, { ...SHOP, edges, scenarios: [{ id: 'uno', steps: [{ actions: [send('web', 'api.crear', 'db')] }] }] });
    press(node('db'));
    expect(docNow().edges).toEqual([{ from: 'web', to: 'db.crear' }, { from: 'api', to: 'db' }]);
    expect([said(), undoSteps()]).toEqual(['Se quitó 1 acción de la animación', 1]);
    expect(useUi.getState().toastAction?.label).toBe('Deshacer');
  });

  it('gives the endpoint another id when the box has one like it', () => {
    open({ kind: 'endpoint', box: 'api', id: 'ver' });
    press(node('db'));
    expect((box('db').endpoints as JsonObject[]).map(({ id, path }) => [id, path])).toEqual([['ver', '/y'], ['ver-2', '/x']]);
    expect(useDataPanel.getState().editing).toEqual({ kind: 'endpoint', box: 'db', id: 'ver-2' });
  });

  it('says why an endpoint cannot go somewhere', () => {
    const full = { ...SHOP, nodes: [...(SHOP.nodes as JsonObject[]), { id: 'llena', title: 'Llena', endpoints: Array.from({ length: 12 }, (_, i) => ({ id: `e${i}`, method: 'GET', path: '/' })) }] };
    open(ENDPOINT, full);
    press({ kind: 'shape', ids: ['lista'] });
    expect(said()).toMatch(/^Ahí no puede ir un endpoint/);
    press(node('llena'));
    expect([said(), undoSteps()]).toEqual(['Llena ya tiene 12 endpoints, que es lo máximo.', 0]);
  });

  it('only selects the box for a packet or a body, and with nothing open', () => {
    const { inView } = open({ kind: 'packet', name: 'p', level: 'file' });
    press(node('api'));
    expect([selected(), inView(), undoSteps()]).toEqual([node('api'), 'api', 0]);
    act(() => useDataPanel.getState().edit(undefined));
    press(node('db'));
    expect([inView(), undoSteps()]).toEqual(['db', 0]);
  });

  it('keeps the list about the box that was selected before', () => {
    const { inView } = open(undefined);
    press(node('db'));
    act(() => useDataPanel.getState().edit(VALUE));
    expect(undoSteps()).toBe(0);
    press(node('web'));
    expect([inView(), undoSteps()]).toEqual(['db', 1]);
    act(() => useSelection.getState().clear());
    expect(inView()).toBeUndefined();
    press(node('api'));
    expect([inView(), undoSteps()]).toEqual([undefined, 2]);
  });

  it('marks the boxes that can take it, until it is closed or something plays', () => {
    const at = (id: string, cls = 'oak-node'): string => `<g class="${cls}" data-id="${id}" data-x="0" data-y="0" data-w="100" data-h="50"><rect width="100" height="50"/></g>`;
    const drawing = ['web', 'api', 'db', 'in'].map((id) => at(id)).join('') + at('lista', 'oak-shape') + at('nota', 'oak-shape');
    const nodes = [...(SHOP.nodes as JsonObject[]).slice(0, 2), { id: 'db', endpoints: Array.from({ length: 12 }, (_, i) => ({ id: `e${i}`, method: 'GET', path: '/' })) }];
    open(VALUE, { ...SHOP, nodes }, drawing);
    expect(marked()).toBe(4);
    expect(document.querySelector<SVGElement>('.ov-drop .tgt')?.style.strokeDasharray).not.toBe('');
    act(() => useDataPanel.getState().edit(TABLE));
    expect(marked()).toBe(5);
    act(() => useDataPanel.getState().edit(ENDPOINT));
    expect(marked()).toBe(3);
    // A drag that is left as it was, which clears what it showed.
    act(() => setPressing(true));
    document.querySelector('.ov-drop')?.replaceChildren();
    act(() => setPressing(false));
    expect(marked()).toBe(3);
    act(() => useTimeline.getState().play(0));
    expect(marked()).toBe(0);
    act(() => useTimeline.getState().leave());
    expect(marked()).toBe(3);
    act(() => useDataPanel.getState().edit({ kind: 'packet', name: 'p', level: 'file' }));
    expect(marked()).toBe(0);
  });

  it('puts nothing while the drawing plays', () => {
    open(VALUE);
    act(() => useTimeline.getState().play(0));
    press(node('api'));
    expect(undoSteps()).toBe(0);
  });

  it('knows a participant, which the canvas names by its place in the file', () => {
    const chat: JsonObject = {
      type: 'sequence',
      format: 3,
      participants: [{ id: 'u', label: 'Ana' }, { id: 's', label: 'Servidor' }],
      steps: [{ from: 'u', to: 's', label: 'pide' }],
      scenarios: [{ id: 'uno', data: { n: 1 }, steps: [] }],
    };
    const { inView } = open(VALUE, chat);
    press(node('participants.1'));
    expect((docNow().scenarios as JsonObject[])[0]?.seen).toEqual({ n: { on: 's' } });
    expect(said()).toBe('n se ve en Servidor.');
    act(() => useDataPanel.getState().edit(undefined));
    press(node('participants.0'));
    expect(inView()).toBe('u');
  });
});
