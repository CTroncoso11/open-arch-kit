import { describe, expect, it } from 'vitest';
import type { Json, JsonObject } from '../model/index.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import { changed, runOn, sound } from '../test-utils/commands.js';
import { SEND, SHOP, nodeOf, shopPages } from '../test-utils/shop.js';

const run = (name: string, args: JsonObject, doc = SHOP): JsonObject => sound(runOn(doc, name, args));
const refusal = (name: string, args: JsonObject, doc = SHOP): string => runOn(doc, name, args).refused ?? '';
const list = (doc: JsonObject, key: string): JsonObject[] => objects(doc[key]);
const show = (...on: Json[]): JsonObject => ({ do: 'show', on });
const text = (value: Json | undefined): string => JSON.stringify(value ?? null);

it('starts from a file that reads', () => {
  expect(run('set_fields', { ids: ['app'], fields: { stereotype: 'Web' } })).toEqual({ ...SHOP, zones: [{ ...list(SHOP, 'zones')[0], nodes: [{ id: 'app', title: 'App', stereotype: 'Web' }, nodeOf(SHOP, 'api'), nodeOf(SHOP, 'db')] }] });
});

describe('what names a piece follows it', () => {
  it('to its new name, with the rows of the box', () => {
    const next = run('rename', { id: 'api', to: 'servicio' });
    expect(text(next)).not.toMatch(/"api[".]/);
    expect(list(next, 'edges').map(({ from, to }) => [from, to])).toEqual([['app', 'servicio.crear'], ['servicio.crear', 'db']]);
    expect(list(next, 'taps').map(({ on }) => on)).toEqual(['app', 'servicio.ver']);
    expect(text(next.traces)).toContain('"to":"servicio.crear","calls":[{"from":"servicio.crear"');
    expect(text(next.animate)).toContain('"to":"servicio"');
    expect((next.datasets as Record<string, JsonObject>).carga?.rows).toEqual([['servicio', 80], ['db', 20]]);
  });
  it.each(['constructor', 'toString', 'hasOwnProperty'])('to a name such as %s', (to) => {
    const next = run('rename', { id: 'api', to });
    expect(text(next)).not.toMatch(/"api[".]/);
    expect(run('rename', { id: to, to: 'api' }, next)).toEqual(SHOP);
  });
  it('out, when the box goes', () => {
    const next = run('delete', { ids: ['api'] });
    expect(next.edges).toEqual([]);
    expect(next).not.toHaveProperty('traces');
    expect(list(next, 'scenarios').map(({ id }) => id)).toEqual(['normal', 'caido']);
    expect(text([next.animate, next.scenarios, next.taps] as Json)).not.toMatch(/api|send/);
    // What waited for the camera takes its place.
    expect(text(next.animate)).toContain('{"do":"show","on":["db"]}');
  });
  it('out, when the connection goes: also the trips that used it', () => {
    const next = run('delete', { ids: ['edges.1'] });
    expect(text(next)).not.toContain('"do":"send"');
    expect(list(next, 'traces')).toEqual([{ title: 'Alta', limitMs: 100, calls: [{ from: 'app', to: 'api.crear' }] }]);
  });
  it('to the other end, when a connection is moved', () => {
    const next = run('reconnect_edge', { id: 'edges.0', end: 'to', node: 'api.ver' });
    expect(list(next, 'edges')[0]?.to).toBe('api.ver');
    expect(text(next.traces)).toContain('"to":"api.ver"');
    expect(refusal('reconnect_edge', { id: 'edges.0', end: 'to', node: 'api.nada' })).not.toBe('');
  });
  it.each([true, false])('inside a page, and leaves the other pages alone (shared definitions: %s)', (isShared) => {
    const book = shopPages(isShared);
    const next = sound(runOn(book, 'rename', { id: 'api', to: 'servicio' }, 'p'));
    expect(list(next, 'pages')[1]).toEqual(list(book, 'pages')[1]);
    const diagram = list(next, 'pages')[0]?.diagram;
    expect(text(diagram)).toContain('servicio.crear');
    const scenario = sound(runOn(book, 'scenario_edit', { action: 'copy', id: 'otro' }, 'p'));
    expect(text(list(scenario, 'pages')[0]?.diagram)).toContain('"id":"otro"');
  });
  it('leaves a file of format 2 with its format and its names', () => {
    const old: JsonObject = { type: 'flow', format: 2, nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], edges: [{ from: 'a', to: 'b' }], animate: { steps: [{ actions: [{ do: 'show', on: ['a', 'b'] }] }] } };
    expect(run('rename', { id: 'a', to: 'c' }, old)).toEqual({ ...old, nodes: [{ id: 'c', label: 'A' }, { id: 'b', label: 'B' }], edges: [{ from: 'c', to: 'b' }], animate: { steps: [{ actions: [{ do: 'show', on: ['c', 'b'] }] }] } });
  });
});

describe('endpoint_edit', () => {
  const rows = (doc: JsonObject): Json[] => objects(nodeOf(doc, 'api').endpoints).map(({ id }) => id ?? null);
  it('adds, changes, moves and takes away a row', () => {
    const added = run('endpoint_edit', { action: 'add', box: 'api', id: 'borrar', method: 'DELETE', url: '/pedidos/{id}', status: 204, at: 1 });
    expect(rows(added)).toEqual(['crear', 'borrar', 'ver']);
    const set = run('endpoint_edit', { action: 'set', box: 'api', id: 'borrar', status: null, note: 'Admin' }, added);
    expect(objects(nodeOf(set, 'api').endpoints)[1]).toEqual({ id: 'borrar', method: 'DELETE', path: '/pedidos/{id}', note: 'Admin' });
    expect(rows(run('endpoint_edit', { action: 'move', box: 'api', id: 'borrar', at: 2 }, set))).toEqual(['crear', 'ver', 'borrar']);
    expect(run('endpoint_edit', { action: 'delete', box: 'api', id: 'borrar' }, added)).toEqual(SHOP);
  });
  it('gives the box its first row and takes away the last one', () => {
    const first = run('endpoint_edit', { action: 'add', box: 'app', id: 'ir', method: 'GET', url: '/' });
    expect(run('endpoint_edit', { action: 'delete', box: 'app', id: 'ir' }, first)).toEqual(SHOP);
  });
  it('takes the connections, trips, taps and traces to the new name', () => {
    const next = run('endpoint_edit', { action: 'rename', box: 'api', id: 'crear', to: 'alta' });
    expect(text(next)).not.toContain('api.crear');
    expect(text(next).match(/api\.alta/g)).toHaveLength(text(SHOP).match(/api\.crear/g)?.length ?? 0);
  });
  it('gives the connections of a row that goes to its box', () => {
    const next = run('endpoint_edit', { action: 'delete', box: 'api', id: 'crear' });
    expect(list(next, 'edges').map(({ from, to }) => [from, to])).toEqual([['app', 'api'], ['api', 'db']]);
    expect(text(next.taps)).toContain('["app","api","db"]');
    expect(list(run('endpoint_edit', { action: 'delete', box: 'api', id: 'ver' }), 'taps')).toHaveLength(1);
  });
  it.each<[string, JsonObject, RegExp]>([
    ['a box that is not there', { action: 'add', box: 'x', id: 'a', method: 'GET', url: '/' }, /"x"/],
    ['a row that is not there', { action: 'set', box: 'api', id: 'constructor', note: 'x' }, /constructor/],
    ['an id that another row has', { action: 'rename', box: 'api', id: 'crear', to: 'ver' }, /ver/],
    ['the same id twice', { action: 'add', box: 'api', id: 'ver', method: 'GET', url: '/' }, /ver/],
    ['a wrong method', { action: 'add', box: 'api', id: 'a', method: 'TRAER', url: '/' }, /./],
    ['a wrong answer', { action: 'set', box: 'api', id: 'ver', status: 900 }, /./],
    ['a body that is not there', { action: 'set', box: 'api', id: 'ver', body: 'nada' }, /nada/],
    ['nothing to change', { action: 'set', box: 'api', id: 'ver' }, /method/],
    ['a place out of the list', { action: 'move', box: 'api', id: 'ver', at: 9 }, /9/],
  ])('refuses %s', (_name, args, why) => expect(refusal('endpoint_edit', args)).toMatch(why));
});

describe('scenario_edit', () => {
  const ids = (doc: JsonObject): Json[] => list(doc, 'scenarios').map(({ id }) => id ?? null);
  it('copies the animation, or another scenario, without sharing anything with it', () => {
    const next = run('scenario_edit', { action: 'copy', id: 'lento', title: 'Lento', data: { total: 5 }, at: 0 });
    expect(ids(next)).toEqual(['lento', 'normal', 'caido']);
    expect(list(next, 'scenarios')[0]).toEqual({ id: 'lento', title: 'Lento', data: { total: 5 }, steps: (SHOP.animate as JsonObject).steps });
    expect(list(run('scenario_edit', { action: 'copy', id: 'otro', of: 'caido' }), 'scenarios')[2]?.steps).toEqual(list(SHOP, 'scenarios')[1]?.steps);
  });
  it('changes, renames, moves and takes away', () => {
    const set = run('scenario_edit', { action: 'set', id: 'normal', title: null, expect: 'ok', data: { a: null } });
    expect(list(set, 'scenarios')[0]).toEqual({ id: 'normal', expect: 'ok', data: { a: null }, steps: list(SHOP, 'scenarios')[0]?.steps });
    expect(ids(run('scenario_edit', { action: 'rename', id: 'normal', to: 'bien' }))).toEqual(['bien', 'caido']);
    expect(ids(run('scenario_edit', { action: 'move', id: 'normal', at: 1 }))).toEqual(['caido', 'normal']);
    const one = run('scenario_edit', { action: 'delete', id: 'normal' });
    expect(run('scenario_edit', { action: 'delete', id: 'caido' }, one)).not.toHaveProperty('scenarios');
  });
  it('raises the format of an old file only when it needs it', () => {
    const old: JsonObject = { type: 'flow', nodes: [{ id: 'a', label: 'A' }], edges: [] };
    const next = run('scenario_edit', { action: 'add', id: 'uno', steps: [{ actions: [{ do: 'show', on: ['a'] }] }] }, old);
    expect(next.format).toBe(3);
  });
  it.each<[string, JsonObject, RegExp]>([
    ['an id that is taken', { action: 'add', id: 'normal' }, /normal/],
    ['a scenario that is not there', { action: 'delete', id: '__proto__' }, /__proto__/],
    ['a copy of nothing', { action: 'copy', id: 'x', of: 'toString' }, /toString/],
    ['nothing to change', { action: 'set', id: 'normal' }, /title/],
    ['a step that names nothing', { action: 'add', id: 'x', steps: [{ actions: [{ do: 'show', on: ['nadie'] }] }] }, /nadie/],
    ['a trip without a connection', { action: 'add', id: 'x', steps: [{ actions: [{ ...SEND, path: ['db', 'app'] }] }] }, /app/],
  ])('refuses %s', (_name, args, why) => expect(refusal('scenario_edit', args)).toMatch(why));
});

describe('the data of a scenario', () => {
  const value = (data: string, to: Json, more: JsonObject = {}): JsonObject => ({ do: 'value', data, to, ...more });
  const [NORMAL = {}, DOWN = {}] = list(SHOP, 'scenarios');
  const WITH: JsonObject = { ...NORMAL, data: { stock: 3, total: 9 }, seen: { stock: { on: 'db' }, total: { travels: true } }, steps: [{ actions: [{ ...SEND, then: [value('stock', 2, { then: [show('app')] })] }] }, { actions: [value('stock', 1)] }] };
  const DOC: JsonObject = { ...SHOP, scenarios: [WITH, DOWN] };
  const first = (doc: JsonObject): JsonObject => list(doc, 'scenarios')[0] ?? {};

  it('are placed when the scenario is made, copied or changed', () => {
    const made = run('scenario_edit', { action: 'add', id: 'uno', data: { a: 1 }, seen: { a: { on: 'api' } }, at: 0 });
    expect(first(made)).toEqual({ id: 'uno', data: { a: 1 }, seen: { a: { on: 'api' } }, steps: [] });
    expect(Object.keys(first(made))).toEqual(['id', 'data', 'seen', 'steps']);
    expect(first(run('scenario_edit', { action: 'set', id: 'uno', seen: { a: { travels: true } } }, made)).seen).toEqual({ a: { travels: true } });
    expect(first(run('scenario_edit', { action: 'set', id: 'uno', seen: null }, made))).toEqual({ id: 'uno', data: { a: 1 }, steps: [] });
    const { id: _id, title: _title, expect: _expect, ...rest } = WITH;
    expect(first(run('scenario_edit', { action: 'copy', id: 'otro', of: 'normal', at: 0 }, DOC))).toEqual({ id: 'otro', ...rest });
  });

  it('take their place and their changes with them when they go', () => {
    const out = runOn(DOC, 'scenario_edit', { action: 'set', id: 'normal', data: { total: 9 } });
    expect(first(sound(out))).toEqual({ ...NORMAL, data: { total: 9 }, seen: { total: { travels: true } }, steps: [{ actions: [{ ...SEND, then: [show('app')] }] }] });
    expect(out.summary).toMatch(/quita 2 acciones/);
    expect(first(run('scenario_edit', { action: 'set', id: 'normal', data: null }, DOC))).toEqual({ ...NORMAL, steps: [{ actions: [{ ...SEND, then: [show('app')] }] }] });
  });

  it('keep their order, their place and their changes under another name', () => {
    const next = run('scenario_edit', { action: 'rename_datum', id: 'normal', name: 'stock', to: 'unidades' }, DOC);
    expect(Object.keys(first(next).data as JsonObject)).toEqual(['unidades', 'total']);
    expect(first(next).seen).toEqual({ unidades: { on: 'db' }, total: { travels: true } });
    expect(text(first(next).steps)).not.toContain('stock');
    expect(text(first(next).steps).match(/"data":"unidades"/g)).toHaveLength(2);
    expect(run('scenario_edit', { action: 'rename_datum', id: 'normal', name: 'unidades', to: 'stock' }, next)).toEqual(DOC);
  });

  describe('that a tap changes', () => {
    const TAPS: JsonObject[] = [{ on: 'db', actions: [value('stock', 9)] }, { on: 'app', actions: [value('stock', 8, { then: [show('api')] }), value('total', 1)] }];
    const TAPPED: JsonObject = { ...DOC, taps: TAPS };
    const LEFT: JsonObject[] = [{ on: 'app', actions: [show('api'), value('total', 1)] }];

    it('get their new name there too', () => {
      const next = run('scenario_edit', { action: 'rename_datum', id: 'normal', name: 'stock', to: 'unidades' }, TAPPED);
      expect(next.taps).toEqual([{ on: 'db', actions: [value('unidades', 9)] }, { on: 'app', actions: [value('unidades', 8, { then: [show('api')] }), value('total', 1)] }]);
      expect(run('scenario_edit', { action: 'rename_datum', id: 'normal', name: 'unidades', to: 'stock' }, next)).toEqual(TAPPED);
    });

    it('take with them what the tap does to them', () => {
      const out = runOn(TAPPED, 'scenario_edit', { action: 'set', id: 'normal', data: { total: 9 } });
      expect(sound(out).taps).toEqual(LEFT);
      expect(out.summary).toMatch(/quita 4 acciones/);
      expect(run('scenario_edit', { action: 'set', id: 'normal', data: null }, TAPPED).taps).toEqual([{ on: 'app', actions: [show('api')] }]);
    });

    it('let their scenario go', () => {
      const out = runOn(TAPPED, 'scenario_edit', { action: 'delete', id: 'normal' });
      expect(sound(out).taps).toEqual([{ on: 'app', actions: [show('api')] }]);
      expect(out.summary).toMatch(/quita 3 acciones/);
      expect(run('scenario_edit', { action: 'delete', id: 'normal' }, { ...TAPPED, taps: TAPS.slice(0, 1) })).not.toHaveProperty('taps');
    });

    it('stay as they are while another scenario has them', () => {
      const both: JsonObject = { ...TAPPED, scenarios: [WITH, { ...DOWN, data: { stock: 1 } }] };
      const calls: JsonObject[] = [{ action: 'rename_datum', name: 'stock', to: 'unidades' }, { action: 'set', data: { total: 9 } }];
      for (const args of calls) expect(run('scenario_edit', { id: 'normal', ...args }, both).taps).toEqual(TAPS);
      expect(run('scenario_edit', { action: 'set', id: 'normal', data: { total: 9 } }, { ...both, scenarios: [WITH, { ...DOWN, data: { stock: 1, total: 1 } }] }).taps).toEqual(TAPS);
    });
  });

  it('follow their box, and lose their place when it goes', () => {
    expect(first(run('rename', { id: 'db', to: 'base' }, DOC)).seen).toEqual({ stock: { on: 'base' }, total: { travels: true } });
    const gone = first(run('delete', { ids: ['db'] }, DOC));
    expect(gone).toMatchObject({ data: { stock: 3, total: 9 }, seen: { total: { travels: true } } });
  });

  it('change in a step, which the actions edit', () => {
    const next = run('animation_edit', { action: 'add_action', scenario: 'normal', step: 1, do: value('total', 8) }, DOC);
    expect(objects(objects(first(next).steps)[1]?.actions)[1]).toEqual(value('total', 8));
    expect(refusal('animation_edit', { action: 'add_action', scenario: 'normal', step: 1, do: value('totl', 8) }, DOC)).toMatch(/totl/);
    expect(refusal('animation_edit', { action: 'add_action', step: 0, do: value('stock', 8) }, DOC)).toMatch(/stock/);
  });

  it.each<[string, JsonObject, RegExp]>([
    ['a place in a box that is not there', { action: 'set', id: 'normal', seen: { stock: { on: 'nadie' } } }, /nadie/],
    ['a place of a datum that is not there', { action: 'set', id: 'normal', seen: { stok: { on: 'db' } } }, /stok/],
    ['two places at once', { action: 'set', id: 'normal', seen: { stock: { on: 'db', travels: true } } }, /on|travels/],
    ['a place that is none', { action: 'set', id: 'normal', seen: { stock: {} } }, /./],
    ['another name for a datum that is not there', { action: 'rename_datum', id: 'normal', name: 'toString', to: 'x' }, /toString/],
    ['the name of another datum', { action: 'rename_datum', id: 'normal', name: 'stock', to: 'total' }, /total/],
  ])('refuses %s', (_name, args, why) => expect(refusal('scenario_edit', args, DOC)).toMatch(why));
});

describe('tap_edit', () => {
  it('adds, changes the piece and the hint, and takes away', () => {
    const next = run('tap_edit', { action: 'add', on: 'db', actions: [{ do: 'select', data: 'ventas', where: { pais: 'CL' } }] });
    expect(list(next, 'taps')[2]).toEqual({ on: 'db', actions: [{ do: 'select', data: 'ventas', where: { pais: 'CL' } }] });
    expect(list(run('tap_edit', { action: 'set', on: 'api.ver', to: 'api', hint: null }), 'taps')[1]).toEqual({ on: 'api', actions: [{ do: 'show', on: ['db'] }] });
    expect(run('tap_edit', { action: 'delete', on: 'db' }, next)).toEqual(SHOP);
  });
  it.each<[string, JsonObject, RegExp]>([
    ['a piece with a tap', { action: 'add', on: 'app', actions: [SEND] }, /app/],
    ['a piece that is not there', { action: 'add', on: 'api.nada', actions: [SEND] }, /nada/],
    ['no actions', { action: 'add', on: 'db', actions: [] }, /./],
    ['a piece without a tap', { action: 'set', on: 'db', hint: 'none' }, /db/],
  ])('refuses %s', (_name, args, why) => expect(refusal('tap_edit', args)).toMatch(why));
});

describe('animation_edit of a scenario and of a tap', () => {
  const add = (args: JsonObject, action: JsonObject): JsonObject => run('animation_edit', { action: 'add_action', step: 0, ...args, do: action });
  it('edits only the steps of that one', () => {
    const next = add({ scenario: 'caido' }, { do: 'show', on: ['app'] });
    expect({ ...next, scenarios: SHOP.scenarios }).toEqual(SHOP);
    expect(objects(objects(list(next, 'scenarios')[1]?.steps)[0]?.actions)).toHaveLength(2);
    const tapped = add({ tap: 'app' }, { do: 'show', on: ['db'] });
    expect({ ...tapped, taps: SHOP.taps }).toEqual(SHOP);
    expect(list(tapped, 'taps')[0]?.actions).toEqual([SEND, { do: 'show', on: ['db'] }]);
    expect(list(run('animation_edit', { action: 'remove_action', tap: 'app', step: 0, path: [0] }), 'taps').map(({ on }) => on)).toEqual(['api.ver']);
  });
  it.each<JsonObject>([
    { do: 'count', on: 'api', from: 0, to: 1200, before: '$', with: 'wheel' },
    { do: 'write', on: 'api', text: 'Listo', part: 'subtitle', with: 'type' },
    { do: 'camera', to: 'api', zoom: 2 },
    { do: 'camera', follow: 'pedido', cut: true },
    { do: 'camera' },
    { do: 'insert', data: 'ventas', row: ['CO', 9] },
    { do: 'update', data: 'ventas', key: 'CL', cells: { total: 4 } },
    { do: 'delete', data: 'ventas', key: 'PE' },
    { do: 'select', data: 'ventas', where: { pais: 'CL' } },
    { do: 'data', packet: 'pedido', title: 'Pagado', fields: { id: 1, tarjeta: null } },
    { do: 'set', on: 'api', look: {}, metrics: { cpu: 95 } },
    { do: 'show', on: ['api.ver'], with: 'slide-left' },
  ])('takes $do in every place: %j', (action) => {
    const places: JsonObject[] = [{}, { scenario: 'normal' }, { tap: 'app' }];
    for (const place of places) expect(text(add(place, action))).toContain(text(action));
  });
  it.each<[string, JsonObject, RegExp]>([
    ['a scenario that is not there', { action: 'add_step', scenario: 'nada', label: 'x' }, /nada/],
    ['a scenario and a tap', { action: 'add_action', scenario: 'normal', tap: 'app', step: 0, do: SEND }, /scenario/],
    ['a preset for a scenario', { action: 'set', scenario: 'normal', preset: 'build' }, /set/],
    ['a step for a tap', { action: 'add_step', tap: 'app', label: 'x' }, /add_step/],
    ['the second step of a tap', { action: 'add_action', tap: 'app', step: 1, do: SEND }, /./],
    ['a table that is not there', { action: 'add_action', step: 0, do: { do: 'delete', data: 'constructor', key: 1 } }, /constructor/],
    ['a row that is not there', { action: 'add_action', step: 0, do: { do: 'delete', data: 'ventas', key: 'MX' } }, /MX/],
    ['a meter that the box does not have', { action: 'add_action', step: 0, do: { do: 'set', on: 'api', look: {}, metrics: { ram: 1 } } }, /ram/],
    ['a camera too near', { action: 'add_action', step: 0, do: { do: 'camera', to: 'api', zoom: 40 } }, /./],
  ])('refuses %s', (_name, args, why) => expect(refusal('animation_edit', args)).toMatch(why));
});

describe('trace_edit and heat_set', () => {
  it('adds, changes, moves and takes away a trace', () => {
    const next = run('trace_edit', { action: 'add', title: 'Baja', calls: [{ from: 'app', to: 'api.crear' }], to: 0 });
    expect(list(next, 'traces').map(({ title }) => title)).toEqual(['Baja', 'Alta']);
    expect(list(run('trace_edit', { action: 'move', at: 0, to: 1 }, next), 'traces').map(({ title }) => title)).toEqual(['Alta', 'Baja']);
    expect(list(run('trace_edit', { action: 'set', at: 1, limitMs: null }, next), 'traces')[1]).not.toHaveProperty('limitMs');
    expect(run('trace_edit', { action: 'delete', at: 0 }, next)).toEqual(SHOP);
  });
  it('sets, changes and takes away the heat map', () => {
    const { heat, ...bare } = SHOP;
    expect(run('heat_set', { metric: 'cpu', data: 'carga', on: 'caja' }, bare).heat).toEqual(heat);
    expect(run('heat_set', { max: 100 }).heat).toEqual({ metric: 'cpu', data: 'carga', on: 'caja', max: 100 });
    expect(run('heat_set', { off: true })).not.toHaveProperty('heat');
  });
  it.each<[string, string, JsonObject]>([
    ['a trace out of the list', 'trace_edit', { action: 'delete', at: 4 }],
    ['a call without a connection', 'trace_edit', { action: 'add', title: 'X', calls: [{ from: 'db', to: 'app' }] }],
    ['a heat map of a table that is not there', 'heat_set', { data: 'nada' }],
    ['a heat map of a column of texts', 'heat_set', { metric: 'caja' }],
    ['off with something else', 'heat_set', { off: true, max: 3 }],
    ['nothing', 'heat_set', {}],
  ])('refuses %s', (_name, command, args) => expect(refusal(command, args)).not.toBe(''));
});

describe('set_fields, add_node and connect with data', () => {
  it('writes a table, a meter and the time of a connection', () => {
    const next = run('set_fields', { ids: ['app'], fields: { table: 'ventas', show: ['total'], rows: 2 } });
    expect(nodeOf(next, 'app')).toEqual({ id: 'app', title: 'App', table: 'ventas', show: ['total'], rows: 2 });
    expect(list(run('set_fields', { ids: ['edges.1'], fields: { latencyMs: 75, body: 'pedido' } }), 'edges')[1]).toEqual({ from: 'api.crear', to: 'db', latencyMs: 75, body: 'pedido' });
    expect(run('set_fields', { ids: ['app'], fields: { table: null, show: null, rows: null } }, next)).toEqual(SHOP);
  });
  it('takes the scenes to the new name of a meter, and stops writing one that goes', () => {
    expect(text(run('set_fields', { ids: ['api'], fields: { meter: 'ram' } }).scenarios)).toContain('"metrics":{"ram":90}');
    const none = run('set_fields', { ids: ['api'], fields: { meter: null, meterAs: null, value: null, max: null } });
    expect(text(none.scenarios)).not.toContain('metrics');
  });
  it('draws a table and a chart as free shapes', () => {
    const chart = run('add_node', { shape: 'chart', id: 'g', fields: { chart: 'bar', data: { from: 'ventas', by: 'pais', sum: 'total' } } });
    expect(list(chart, 'shapes')[0]).toMatchObject({ id: 'g', chart: 'bar', data: { from: 'ventas', by: 'pais', sum: 'total' } });
    expect(refusal('add_node', { shape: 'chart', id: 'g' })).not.toBe('');
    expect(refusal('set_fields', { ids: ['g'], fields: { data: { from: 'nada', by: 'pais', count: true } } }, chart)).toMatch(/nada/);
  });
  it('connects a box with a row, and never a box with its own row', () => {
    expect(list(run('connect', { from: 'db', to: 'api.ver' }), 'edges')[2]).toMatchObject({ from: 'db', to: 'api.ver' });
    expect(refusal('connect', { from: 'api', to: 'api.ver' })).not.toBe('');
    expect(refusal('connect', { from: 'db', to: 'api.nada' })).toMatch(/nada/);
  });
  it('refuses a table that is not there and a field of another kind of diagram', () => {
    expect(refusal('set_fields', { ids: ['app'], fields: { table: 'toString' } })).toMatch(/toString/);
    expect(refusal('set_fields', { ids: ['a'], fields: { meter: 'cpu' } }, { type: 'er', entities: [{ name: 'a', columns: [] }], relations: [] })).not.toBe('');
  });
});

describe('packet_define and motion_define', () => {
  it('writes what a packet carries', () => {
    const next = run('packet_define', { action: 'set_packet', name: 'pago', packet: { label: 'Pago', fields: [{ name: 'tarjeta', value: '4111', private: true }], open: 'always', headers: true, body: 'pedido' } });
    expect((next.packets as JsonObject).pago).toEqual({ label: 'Pago', fields: [{ name: 'tarjeta', value: '4111', private: true }], open: 'always', headers: true, body: 'pedido' });
    expect(refusal('packet_define', { action: 'set_packet', name: 'pago', packet: { body: 'nada' } })).toMatch(/nada/);
  });
  it('follows a packet that is renamed, in the scenarios, the taps and the camera', () => {
    const doc = run('animation_edit', { action: 'add_action', tap: 'app', step: 0, do: { do: 'camera', follow: 'pedido' } });
    const next = run('packet_define', { action: 'rename_packet', name: 'pedido', to: 'orden' }, doc);
    expect(text([next.animate, next.scenarios, next.taps] as Json)).not.toContain('"pedido"');
    expect(text(next.taps)).toContain('"follow":"orden"');
  });
});

describe('chart_edit with data', () => {
  const CHART: JsonObject = { type: 'chart', format: 3, kind: 'bar', datasets: { ventas: { columns: [{ name: 'pais', type: 'text' }, { name: 'total', type: 'number' }], rows: [['CL', 3], ['PE', 5]] } }, categories: ['A'], series: [{ name: 'S', values: [1] }] };
  const QUERY: JsonObject = { from: 'ventas', by: 'pais', sum: 'total' };
  it('reads a table, and writes what it reads when it is taken apart', () => {
    const next = run('chart_edit', { action: 'data', data: QUERY }, CHART);
    expect(next.data).toEqual(QUERY);
    expect(refusal('chart_edit', { action: 'value', series: 0, category: 0, value: 9 }, next)).not.toBe('');
    const plain = run('chart_edit', { action: 'data', data: null }, next);
    expect(plain).not.toHaveProperty('data');
    expect(plain.categories).toEqual(['CL', 'PE']);
    expect(objects(plain.series)[0]?.values).toEqual([3, 5]);
  });
  it('takes points and a matrix', () => {
    const points: JsonObject[] = [{ x: 1, y: 2, group: 'a' }, { x: 3, y: 4, size: 5, label: 'z' }];
    expect(run('chart_edit', { action: 'points', points }, CHART)).toMatchObject({ kind: 'scatter', points });
    expect(run('chart_edit', { action: 'matrix', matrix: { x: ['a', 'b'], y: ['c'], values: [[1, null]] } }, CHART).kind).toBe('heatmap');
    expect(refusal('chart_edit', { action: 'matrix', matrix: { x: ['a', 'b'], y: ['c'], values: [[1]] } }, CHART)).not.toBe('');
    expect(refusal('chart_edit', { action: 'data', data: { ...QUERY, sum: 'nada' } }, CHART)).toMatch(/nada/);
  });
});

it('no edit writes over the file that it was given', () => {
  const before = structuredClone(SHOP);
  changed(runOn(SHOP, 'rename', { id: 'api', to: 'x' }));
  changed(runOn(SHOP, 'delete', { ids: ['db'] }));
  changed(runOn(SHOP, 'animation_edit', { action: 'add_action', scenario: 'normal', step: 0, do: SEND }));
  expect(SHOP).toEqual(before);
});
