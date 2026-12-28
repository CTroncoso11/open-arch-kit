import { describe, expect, it } from 'vitest';
import type { Action } from 'oak-format/engine/model/scene/data.js';
import { readyEn } from '../../../i18n/en/ready.js';
import { readyEs } from '../../../i18n/es/ready.js';
import { READY_CASES, suggestRoles } from './cases.js';
import { READY_SCENES } from './scenes.js';
import type { ReadyDrawing, ReadyPiece, ReadyResult, ReadySpec } from './index.js';

const piece = (id: string, title: string, x: number, y: number): ReadyPiece => ({ id, title, x, y });
const drawingOf = (pieces: ReadyPiece[], links: [string, string][]): ReadyDrawing => ({
  pieces,
  links: links.map(([from, to]) => ({ from, to })),
});

const calls = drawingOf(
  [piece('cliente', 'Cliente', 0, 0), piece('api', 'API', 0, 100), piece('pagos', 'Pagos', 0, 200)],
  [['cliente', 'api'], ['api', 'pagos']],
);
const cacheDrawing = drawingOf(
  [piece('cliente', 'Cliente', 0, 0), piece('api', 'API', 200, 0), piece('cache', 'Caché', 0, 140), piece('base', 'Base', 200, 140)],
  [['cliente', 'api'], ['api', 'cache'], ['api', 'base']],
);
const queueDrawing = drawingOf(
  [piece('api', 'API', 0, 0), piece('cola', 'Cola', 200, 0), piece('errores', 'Errores', 0, 140), piece('worker', 'Worker', 200, 140)],
  [['api', 'cola'], ['cola', 'errores'], ['cola', 'worker']],
);
const balanceDrawing = drawingOf(
  [piece('cliente', 'Clientes', 100, 0), piece('reparte', 'Balanceador', 100, 80), piece('a', 'Copia A', 0, 190), piece('b', 'Copia B', 120, 190), piece('c', 'Copia C', 240, 190)],
  [['cliente', 'reparte'], ['reparte', 'a'], ['reparte', 'b'], ['reparte', 'c']],
);
const limitDrawing = drawingOf(
  [piece('cliente', 'Cliente', 0, 0), piece('puerta', 'Puerta', 200, 0), piece('api', 'API', 200, 140)],
  [['cliente', 'puerta'], ['puerta', 'api']],
);

const READY_CASE = (id: string): ReadySpec => {
  const found = READY_CASES.find((item) => item.id === id);
  if (!found) throw new Error(`no case ${id}`);
  return found;
};

const built = (id: string, drawing: ReadyDrawing, roles: Record<string, string>, knob?: number, texts = readyEs): ReadyResult => {
  const outcome = READY_CASE(id).build(drawing, roles, knob, texts);
  if ('missing' in outcome) throw new Error(`unexpected missing: ${JSON.stringify(outcome.missing)}`);
  return outcome;
};

const actionsOf = (actions: readonly Action[] | undefined): Action[] => (actions ?? []).flatMap((action) => [action, ...('then' in action ? actionsOf(action.then) : [])]);
const flatten = (result: ReadyResult): Action[] => result.steps.flatMap((step) => actionsOf(step.actions));
const used = (result: ReadyResult, key: 'packets' | 'motions'): string[] => {
  const names = new Set<string>();
  for (const action of flatten(result)) {
    if (key === 'packets' && action.do === 'send') names.add(action.packet);
    if (key === 'motions' && action.do === 'play') names.add(action.motion);
  }
  return [...names].sort();
};

describe('ready cases', () => {
  it('lists the six cases with the knobs of the mock', () => {
    expect(READY_CASES.map((item) => item.id)).toEqual(['reintentos', 'circuito', 'cache', 'cola', 'reparto', 'limite']);
    expect(READY_CASE('reintentos').knob).toEqual({ min: 1, max: 3, start: 2 });
    expect(READY_CASE('circuito').knob).toEqual({ min: 2, max: 6, start: 3 });
    expect(READY_CASE('cache').knob).toEqual({ min: 1, max: 6, start: 3 });
    expect(READY_CASE('cola').knob).toEqual({ min: 1, max: 5, start: 3 });
    expect(READY_CASE('reparto').knob).toEqual({ min: 1, max: 5, start: 3 });
    expect(READY_CASE('limite').knob).toEqual({ min: 1, max: 8, start: 4 });
  });

  it('retries with one idempotency key and growing waits, then charges once', () => {
    const result = built('reintentos', calls, { client: 'cliente', api: 'api', pay: 'pagos' }, 3);
    expect(result.format).toBe(2);
    expect(result).not.toHaveProperty('colors');
    expect(result.steps).toHaveLength(7);
    expect(result.steps[0]?.label).toBe('Intento 1: Pagos falla');
    expect(result.steps[2]?.label).toBe('Intento 2, con la misma clave de idempotencia: falla');
    expect(result.steps[4]?.label).toBe('Intento 3, con la misma clave de idempotencia: falla');
    expect(result.steps[1]).toMatchObject({ label: 'Espera 0,7 s: cada vez más, con algo de azar', holdMs: 700 });
    expect(result.steps[3]).toMatchObject({ label: 'Espera 1,6 s: cada vez más, con algo de azar', holdMs: 1600 });
    expect(result.steps[5]).toMatchObject({ label: 'Espera 3,1 s: cada vez más, con algo de azar', holdMs: 3100 });
    expect(result.steps[6]).toMatchObject({
      label: 'Intento 4, con la misma clave de idempotencia: cobra una sola vez',
      holdMs: 2600,
      actions: [
        { do: 'set', on: 'api' },
        { do: 'set', on: 'pagos' },
        { do: 'send', packet: 'post', path: ['api', 'pagos'], then: [{ do: 'play', motion: 'rebote', on: 'pagos' }, { do: 'send', packet: 'r201', path: ['pagos', 'api', 'cliente'] }] },
      ],
    });
    expect(result.steps[0]?.actions?.[1]).toMatchObject({ do: 'send', path: ['cliente', 'api', 'pagos'], then: [{ do: 'play', motion: 'tiembla', on: 'pagos' }, { do: 'send', packet: 'r503', path: ['pagos', 'api'] }] });
    expect(result.steps[2]?.actions?.[1]).toMatchObject({ path: ['api', 'pagos'] });
    expect(used(result, 'packets')).toEqual(['post', 'r201', 'r503']);
    expect(used(result, 'motions')).toEqual(['rebote', 'tiembla']);
    expect(Object.keys(result.packets).sort()).toEqual(['post', 'r201', 'r503']);
    expect(Object.keys(result.motions).sort()).toEqual(['rebote', 'tiembla']);
  });

  it('clamps the retry knob and handles one try', () => {
    const one = built('reintentos', calls, { client: 'cliente', api: 'api', pay: 'pagos' }, 0);
    expect(one.steps.map((step) => step.label)).toEqual([
      'Intento 1: Pagos falla',
      'Espera 0,7 s: cada vez más, con algo de azar',
      'Intento 2, con la misma clave de idempotencia: cobra una sola vez',
    ]);
    const many = built('reintentos', calls, { client: 'cliente', api: 'api', pay: 'pagos' }, 99);
    expect(many.steps).toHaveLength(7);
    expect(many.steps[6]?.label).toBe('Intento 4, con la misma clave de idempotencia: cobra una sola vez');
  });

  it('opens, half opens and closes the circuit breaker', () => {
    const result = built('circuito', calls, { client: 'cliente', api: 'api', pay: 'pagos' }, 4);
    expect(result.steps.map((step) => step.label)).toEqual([
      'Cerrado: pasa todo, pero Pagos falla 4 veces',
      'Abierto: la API ya no llama y contesta sola',
      'Medio abierto: prueba con una sola llamada',
      'Cerrado: todo vuelve a pasar',
    ]);
    expect(result.steps.map((step) => step.holdMs)).toEqual([undefined, 3200, undefined, 2600]);
    expect(result.steps[0]?.actions).toMatchObject([
      { do: 'set', on: 'pagos', look: { fill: '#fbe3e6' } },
      { do: 'send', packet: 'post', path: ['api', 'pagos'], count: 4, everyMs: 650 },
      { do: 'send', packet: 'r503', path: ['pagos', 'api'], count: 4, everyMs: 650, delayMs: 850 },
    ]);
    expect(result.steps[1]?.actions?.[0]).toMatchObject({ do: 'set', on: { from: 'api', to: 'pagos' }, look: { line: 'dashed', color: '#b23a48' } });
    expect(result.steps[2]?.actions?.[0]).toMatchObject({ do: 'set', on: { from: 'api', to: 'pagos' }, look: { line: 'dashed', color: '#8a6d00' } });
    expect(result.steps[3]?.actions?.[0]).toMatchObject({ do: 'set', on: { from: 'api', to: 'pagos' }, look: { line: 'solid', color: '#c33c00' } });
    expect(used(result, 'motions')).toEqual([]);
    expect(result.motions).toEqual({});
    expect(used(result, 'packets')).toEqual(['llamada', 'planb', 'post', 'r201', 'r503']);
  });

  it('reads the base, fills the cache and deletes the copy only after the base changes', () => {
    const result = built('cache', cacheDrawing, { client: 'cliente', api: 'api', cache: 'cache', base: 'base' }, 2);
    expect(result.steps.map((step) => step.label)).toEqual([
      'Primera vez: la caché no lo tiene',
      'La API lee en la base y deja una copia',
      'Las 2 siguientes salen de la caché',
      'Cambia el dato: primero la base, después borra la copia',
    ]);
    expect(result.steps[1]?.actions?.[0]).toMatchObject({
      do: 'send',
      packet: 'leer',
      path: ['api', 'base'],
      then: [
        { do: 'play', motion: 'golpe', on: 'base' },
        {
          do: 'send',
          packet: 'dato',
          path: ['base', 'api'],
          then: [
            { do: 'send', packet: 'dato', path: ['api', 'cache'], then: [{ do: 'set', on: 'cache', look: { fill: '#e6f4df' } }] },
            { do: 'send', packet: 'r200', path: ['api', 'cliente'] },
          ],
        },
      ],
    });
    const invalidate = result.steps[3]?.actions?.[0];
    expect(invalidate).toMatchObject({ do: 'send', packet: 'cambiar', path: ['api', 'base'] });
    expect(invalidate && 'then' in invalidate ? invalidate.then : []).toMatchObject([
      { do: 'play', motion: 'golpe', on: 'base' },
      {
        do: 'send',
        packet: 'olvidar',
        path: ['api', 'cache'],
        then: [{ do: 'set', on: 'cache', look: { fill: '#ffffff' } }, { do: 'play', motion: 'golpe', on: 'cache' }],
      },
    ]);
    expect(used(result, 'packets')).toEqual(['buscar', 'cambiar', 'dato', 'get', 'leer', 'nada', 'olvidar', 'r200']);
    expect(used(result, 'motions')).toEqual(['golpe']);
    const one = built('cache', cacheDrawing, { client: 'cliente', api: 'api', cache: 'cache', base: 'base' }, 1);
    expect(one.steps[2]?.label).toBe('La siguiente sale de la caché');
  });

  it('handles messages one by one and sends the bad one to the dead-letter queue after n tries', () => {
    const result = built('cola', queueDrawing, { api: 'api', queue: 'cola', worker: 'worker', dead: 'errores' }, 4);
    expect(result.steps.map((step) => step.label)).toEqual([
      'Llegan seis mensajes de golpe',
      'El worker los atiende de a uno',
      'Uno falla: intento 1 de 4',
      'Uno falla: intento 2 de 4',
      'Uno falla: intento 3 de 4',
      'Uno falla: intento 4 de 4',
      'Va a la cola de errores, y el resto sigue',
    ]);
    const failures = result.steps.slice(2, 6);
    for (const step of failures) {
      expect(step.actions?.[0]).toMatchObject({
        do: 'send',
        packet: 'malo',
        path: ['cola', 'worker'],
        then: [{ do: 'play', motion: 'tiembla', on: 'worker' }, { do: 'send', packet: 'malo', path: ['worker', 'cola'] }],
      });
    }
    expect(result.steps[6]?.actions?.[0]).toMatchObject({
      do: 'send',
      packet: 'malo',
      path: ['cola', 'errores'],
      then: [{ do: 'set', on: 'errores', look: { fill: '#fbe3e6' } }, { do: 'play', motion: 'golpe', on: 'errores' }],
    });
    expect(used(result, 'packets')).toEqual(['malo', 'mensaje']);
    expect(used(result, 'motions')).toEqual(['golpe', 'tiembla']);
  });

  it('takes copy B out after two failed health checks and brings it back', () => {
    const result = built('reparto', balanceDrawing, { client: 'cliente', balancer: 'reparte', a: 'a', b: 'b', c: 'c' }, 2);
    expect(result.steps.map((step) => step.label)).toEqual([
      '2 llamadas para cada copia, por turnos',
      'Copia B no contesta dos revisiones',
      'Todo va a Copia A y Copia C',
      'Copia B pasa varias revisiones y vuelve',
    ]);
    expect(result.steps[0]?.actions).toMatchObject([
      { do: 'send', packet: 'llamada', path: ['cliente', 'reparte', 'a'], count: 2, everyMs: 660, delayMs: 0 },
      { do: 'send', packet: 'llamada', path: ['cliente', 'reparte', 'b'], count: 2, delayMs: 220 },
      { do: 'send', packet: 'llamada', path: ['cliente', 'reparte', 'c'], count: 2, delayMs: 440 },
    ]);
    expect(result.steps[1]?.actions).toMatchObject([
      { do: 'set', on: 'b', look: { fill: '#fbe3e6' } },
      {
        do: 'send',
        packet: 'revision',
        path: ['reparte', 'b'],
        count: 2,
        then: [{ do: 'play', motion: 'tiembla', on: 'b', times: 2 }, { do: 'set', on: { from: 'reparte', to: 'b' }, look: { line: 'dashed' } }],
      },
    ]);
    expect(result.steps[2]?.actions?.map((action) => (action.do === 'send' ? action.path[2] : undefined))).toEqual(['a', 'c']);
    expect(result.steps[3]?.actions?.[0]).toMatchObject({
      do: 'send',
      packet: 'revision',
      path: ['reparte', 'b'],
      count: 4,
      then: [{ do: 'set', on: 'b', look: { fill: '#e6f4df' } }, { do: 'set', on: { from: 'reparte', to: 'b' }, look: { line: 'solid' } }, { do: 'play', motion: 'rebote', on: 'b' }],
    });
    expect(used(result, 'packets')).toEqual(['llamada', 'revision']);
    expect(used(result, 'motions')).toEqual(['rebote', 'tiembla']);
  });

  it('answers 429 with a wait and lets the next try pass', () => {
    const result = built('limite', limitDrawing, { client: 'cliente', gate: 'puerta', api: 'api' }, 3, readyEn);
    expect(result.steps.map((step) => step.label)).toEqual([
      '3 calls pass',
      'The next one does not pass: 429, wait 30 s',
      'The client waits as told',
      'It tries again, and passes',
    ]);
    expect(result.steps[0]?.actions).toEqual([{ do: 'send', packet: 'llamada', path: ['cliente', 'puerta', 'api'], overMs: 1600, count: 3, everyMs: 260 }]);
    expect(result.steps[1]?.actions?.[0]).toMatchObject({
      do: 'send',
      packet: 'llamada',
      path: ['cliente', 'puerta'],
      then: [
        { do: 'set', on: 'puerta', look: { fill: '#fdf3cf' } },
        { do: 'play', motion: 'tiembla', on: 'puerta', times: 2 },
        { do: 'send', packet: 'r429', path: ['puerta', 'cliente'], then: [{ do: 'set', on: 'cliente', look: { fill: '#fdf3cf' } }] },
      ],
    });
    expect(result.steps[2]).toEqual({ label: 'The client waits as told', holdMs: 1500 });
    expect(result.steps[3]).toMatchObject({ holdMs: 3400 });
    expect(used(result, 'packets')).toEqual(['get', 'llamada', 'r200', 'r429']);
    expect(used(result, 'motions')).toEqual(['golpe', 'tiembla']);
    const one = built('limite', limitDrawing, { client: 'cliente', gate: 'puerta', api: 'api' }, 1);
    expect(one.steps[0]?.label).toBe('Pasa una llamada');
  });

  it('returns the missing links instead of building', () => {
    const noPayment = drawingOf(calls.pieces, [['cliente', 'api']]);
    expect(READY_CASE('reintentos').build(noPayment, { client: 'cliente', api: 'api', pay: 'pagos' }, 2, readyEs)).toEqual({
      missing: [{ from: 'api', to: 'pagos' }],
    });
    const noCache = drawingOf(cacheDrawing.pieces, [['cliente', 'api'], ['api', 'base']]);
    expect(READY_CASE('cache').build(noCache, { client: 'cliente', api: 'api', cache: 'cache', base: 'base' }, 2, readyEs)).toEqual({
      missing: [{ from: 'api', to: 'cache' }],
    });
    const noDead = drawingOf(queueDrawing.pieces, [['api', 'cola'], ['cola', 'worker']]);
    expect(READY_CASE('cola').build(noDead, { api: 'api', queue: 'cola', worker: 'worker', dead: 'errores' }, 2, readyEs)).toEqual({
      missing: [{ from: 'cola', to: 'errores' }],
    });
    const twoCopies = drawingOf(balanceDrawing.pieces, [['cliente', 'reparte'], ['reparte', 'a'], ['reparte', 'b']]);
    expect(READY_CASE('reparto').build(twoCopies, { client: 'cliente', balancer: 'reparte', a: 'a', b: 'b', c: 'c' }, 2, readyEs)).toEqual({
      missing: [{ from: 'reparte', to: 'c' }],
    });
  });

  it('accepts a link in reverse too and hostile ids', () => {
    const backwards: ReadyDrawing = drawingOf(calls.pieces, [['api', 'cliente'], ['pagos', 'api']]);
    const result = built('reintentos', backwards, { client: 'cliente', api: 'api', pay: 'pagos' }, 1);
    expect(result.steps[0]?.actions?.[1]).toMatchObject({ path: ['cliente', 'api', 'pagos'] });
    const hostile = drawingOf(
      [piece('__proto__', 'Cliente', 0, 0), piece('constructor', 'API', 0, 100), piece('toString', 'Pagos', 0, 200)],
      [['__proto__', 'constructor'], ['constructor', 'toString']],
    );
    const odd = built('reintentos', hostile, { client: '__proto__', api: 'constructor', pay: 'toString' }, 1);
    expect(odd.steps[0]?.actions?.[1]).toMatchObject({ path: ['__proto__', 'constructor', 'toString'] });
    expect(odd.packets).toHaveProperty('post');
  });

  it('guesses the roles of a case from the ids, titles and links', () => {
    const guesses: [string, ReadyDrawing, Record<string, string>][] = [
      ['reintentos', calls, { client: 'cliente', api: 'api', pay: 'pagos' }],
      ['circuito', calls, { client: 'cliente', api: 'api', pay: 'pagos' }],
      ['cache', cacheDrawing, { client: 'cliente', api: 'api', cache: 'cache', base: 'base' }],
      ['cola', queueDrawing, { api: 'api', queue: 'cola', worker: 'worker', dead: 'errores' }],
      ['reparto', balanceDrawing, { client: 'cliente', balancer: 'reparte', a: 'a', b: 'b', c: 'c' }],
      ['limite', limitDrawing, { client: 'cliente', gate: 'puerta', api: 'api' }],
    ];
    for (const [id, drawing, expected] of guesses) expect(suggestRoles(drawing, READY_CASE(id))).toEqual(expected);
    expect(suggestRoles(calls, READY_SCENES[0]!)).toEqual({ where: 'pagos' });
    expect(suggestRoles(calls, READY_SCENES[1]!)).toEqual({ where: 'pagos', from: 'cliente' });
  });

  it('guesses by topology when the titles say nothing', () => {
    const blank = drawingOf(
      [piece('x1', 'Uno', 0, 0), piece('x2', 'Dos', 200, 0), piece('x3', 'Tres', 0, 100), piece('x4', 'Cuatro', 200, 100)],
      [['x1', 'x2'], ['x2', 'x3'], ['x2', 'x4']],
    );
    expect(suggestRoles(blank, READY_CASE('cache'))).toEqual({ client: 'x1', api: 'x2', cache: 'x3', base: 'x4' });
    expect(suggestRoles(blank, READY_CASE('reintentos'))).toEqual({ client: 'x1', api: 'x2', pay: 'x3' });
  });
});
