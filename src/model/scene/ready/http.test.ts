import { describe, expect, it } from 'vitest';
import type { AnimateStep } from 'oak-format/engine/motion/types.js';
import { readyEn } from '../../../i18n/en/ready.js';
import { readyEs } from '../../../i18n/es/ready.js';
import { READY_ENDPOINTS, READY_METHODS, READY_PACKETS, READY_STATUS, buildResult, endpointSteps, httpPacket, missingLinks, toneOf } from './http.js';
import { READY_MOTIONS, playAction, sendAction } from './motions.js';
import type { ReadyDrawing } from './index.js';

const apiDrawing: ReadyDrawing = {
  pieces: [
    { id: 'cliente', title: 'Cliente', x: 0, y: 0 },
    { id: 'api', title: 'API', x: 200, y: 0 },
    { id: 'base', title: 'Base', x: 200, y: 140 },
    { id: 'pagos', title: 'Pagos', x: 0, y: 140 },
  ],
  links: [
    { from: 'cliente', to: 'api' },
    { from: 'api', to: 'base' },
    { from: 'api', to: 'pagos' },
  ],
};

const ROLES = { client: 'cliente', api: 'api', base: 'base', pay: 'pagos' };

const actionsOf = (actions: readonly unknown[] | undefined): unknown[] => (actions ?? []).flatMap((action) => [action, ...(typeof action === 'object' && action !== null && 'then' in action && Array.isArray(action.then) ? actionsOf(action.then) : [])]);

describe('http packets', () => {
  it('keeps the methods and status texts of the mock', () => {
    expect(READY_METHODS).toEqual({ GET: '#2f6db5', POST: '#3e8a2c', DELETE: '#b23a48' });
    expect(READY_STATUS).toEqual([200, 201, 204, 400, 401, 404, 429, 500, 503]);
    expect(readyEs.http.status[429]).toBe('Muchas llamadas');
    expect(toneOf(204)).toBe('#3e8a2c');
    expect(toneOf(404)).toBe('#8a6d00');
    expect(toneOf(500)).toBe('#b23a48');
  });

  it('makes a packet for a method or a status', () => {
    expect(httpPacket('GET')).toEqual({ label: 'GET', shape: 'pill', color: '#2f6db5', size: 24 });
    expect(httpPacket('post')).toEqual({ label: 'POST', shape: 'pill', color: '#3e8a2c', size: 24 });
    expect(httpPacket('DELETE')).toEqual({ label: 'DELETE', shape: 'pill', color: '#b23a48', size: 24 });
    expect(httpPacket('PATCH')).toEqual({ label: 'PATCH', shape: 'pill', color: '#576b6e', size: 24 });
    expect(httpPacket(201)).toEqual({ label: '201', shape: 'pill', color: '#3e8a2c', size: 24 });
    expect(httpPacket(429)).toEqual({ label: '429', shape: 'pill', color: '#8a6d00', size: 24 });
    expect(httpPacket('r503')).toEqual({ label: '503', shape: 'pill', color: '#b23a48', size: 24 });
    expect(httpPacket('__proto__')).toEqual({ label: '__proto__', shape: 'pill', color: '#576b6e', size: 24 });
    expect(httpPacket(99)).toEqual({ label: '99', shape: 'pill', color: '#576b6e', size: 24 });
  });

  it('has the base and technical packets, safe against prototype names', () => {
    expect(READY_PACKETS.pedido).toEqual({ label: 'Pedido', shape: 'pill', color: '#c33c00', size: 20 });
    expect(READY_PACKETS.visita).toEqual({ shape: 'circle', color: '#ff883d', size: 10 });
    expect(READY_PACKETS.r404).toEqual({ label: '404', shape: 'pill', color: '#8a6d00', size: 24 });
    expect(READY_PACKETS.post).toEqual({ label: 'POST', shape: 'pill', color: '#3e8a2c', size: 24 });
    expect(READY_PACKETS.planb).toEqual({ label: 'Plan B', shape: 'pill', color: '#8a6d00', size: 24 });
    expect(READY_PACKETS.mensaje).toEqual({ shape: 'circle', color: '#ff883d', size: 13 });
    expect(Object.hasOwn(READY_PACKETS, 'constructor')).toBe(false);
    expect(Object.hasOwn(READY_PACKETS, '__proto__')).toBe(false);
  });

  it('finds the missing links once and ignores direction', () => {
    expect(missingLinks(apiDrawing, [['cliente', 'api'], ['api', 'pagos'], ['cli' + 'ente', 'api']])).toEqual([]);
    const backwards: ReadyDrawing = { pieces: apiDrawing.pieces, links: [{ from: 'api', to: 'cliente' }] };
    expect(missingLinks(backwards, [['cliente', 'api']])).toEqual([]);
    expect(missingLinks(backwards, [['cliente', 'api'], ['api', 'base'], ['cliente', 'base']])).toEqual([
      { from: 'api', to: 'base' },
      { from: 'cliente', to: 'base' },
    ]);
  });
});

describe('building the result', () => {
  it('returns only the motions and packets that the nested actions use', () => {
    const steps: AnimateStep[] = [
      {
        label: 'A',
        actions: [
          sendAction('pedido', ['a', 'b'], { then: [playAction('golpe', 'b'), sendAction('r201', ['b', 'a'])] }),
          { do: 'set', on: 'a', look: { fill: '#fff' } },
        ],
      },
      { label: 'B', actions: [playAction('explosion', 'a')] },
    ];
    const result = buildResult(steps);
    expect(result).not.toHaveProperty('colors');
    expect(result.format).toBe(3);
    expect(result.packets).toEqual({ pedido: READY_PACKETS.pedido, r201: READY_PACKETS.r201 });
    expect(result.motions).toEqual({ golpe: READY_MOTIONS.golpe?.definition, explosion: READY_MOTIONS.explosion?.definition });
    expect(result.steps).toEqual(steps);
  });

  it('stays in format 2 unless a format 3 motion is used, and makes a packet for unknown names', () => {
    const steps: AnimateStep[] = [{ label: 'A', actions: [playAction('voltea', 'a')] }];
    expect(buildResult(steps).format).toBe(3);
    expect(buildResult([{ label: 'A', actions: [sendAction('cosa-rara', ['a', 'b'])] }]).packets['cosa-rara']).toEqual({ label: 'cosa-rara', shape: 'pill', color: '#576b6e', size: 24 });
    expect(buildResult([{ label: 'A', actions: [playAction('missing', 'a')] }]).motions).toEqual({});
  });

  it('keeps hostile names as own properties', () => {
    const result = buildResult([{ label: 'A', actions: [sendAction('__proto__', ['a', 'b']), playAction('constructor', 'a')] }]);
    expect(Object.hasOwn(result.packets, '__proto__')).toBe(true);
    expect(result.packets['__proto__']).toMatchObject({ label: '__proto__' });
    expect(Object.hasOwn(result.motions, 'constructor')).toBe(false);
    expect(Object.getPrototypeOf(result.packets)).toBe(Object.prototype);
  });
});

describe('endpoint steps', () => {
  it('calls the endpoint row when toRow is on and needs format 3', () => {
    const outcome = endpointSteps(apiDrawing, ROLES, 'crear', 201, true, readyEs);
    if ('missing' in outcome) throw new Error('unexpected missing');
    expect(outcome.format).toBe(3);
    expect(outcome.steps.map((step) => step.label)).toEqual([
      'POST /pedidos',
      'Guarda en la base',
      'Cobra en Pagos',
      'Responde 201: creado',
    ]);
    expect(outcome.steps[0]?.actions?.[0]).toMatchObject({ do: 'send', packet: 'post', path: ['cliente', 'api.crear'], overMs: 900, then: [{ do: 'play', motion: 'golpe', on: 'api.crear' }] });
    expect(outcome.steps[1]?.actions?.[0]).toMatchObject({ do: 'send', packet: 'guardar', path: ['api', 'base'], overMs: 900 });
    expect(outcome.steps[2]?.actions?.[0]).toMatchObject({ do: 'send', packet: 'cobro', path: ['api', 'pagos'], overMs: 800 });
    expect(outcome.steps[3]).toMatchObject({ holdMs: 2600, actions: [{ do: 'set', on: 'api.crear' }, { do: 'send', packet: 'r201', path: ['api.crear', 'cliente'] }] });
    expect(Object.keys(outcome.packets).sort()).toEqual(['aprobado', 'cobro', 'guardar', 'post', 'r201']);
    expect(Object.keys(outcome.motions).sort()).toEqual(['golpe', 'rebote']);
  });

  it('goes to the box and stays in format 2 when toRow is off', () => {
    const outcome = endpointSteps(apiDrawing, ROLES, 'listar', 200, false, readyEs);
    if ('missing' in outcome) throw new Error('unexpected missing');
    expect(outcome.format).toBe(2);
    expect(outcome.steps.map((step) => step.label)).toEqual(['GET /pedidos', 'Lee en la base', 'Responde 200: todo bien']);
    expect(outcome.steps[0]?.actions?.[0]).toMatchObject({ do: 'send', packet: 'get', path: ['cliente', 'api'], then: [{ do: 'play', motion: 'golpe', on: 'api' }] });
    expect(outcome.steps[1]?.actions?.[0]).toMatchObject({
      do: 'send',
      packet: 'leer',
      path: ['api', 'base'],
      then: [{ do: 'play', motion: 'golpe', on: 'base' }, { do: 'send', packet: 'filas', path: ['base', 'api'] }],
    });
    expect(outcome.steps[2]).toMatchObject({
      actions: [
        { do: 'set', on: 'api', look: { fill: '#e6f4df', stroke: '#3e8a2c', weight: 1.5 } },
        { do: 'send', packet: 'r200', path: ['api', 'cliente'], then: [{ do: 'set', on: 'cliente', look: { fill: '#e6f4df' } }, { do: 'play', motion: 'rebote', on: 'cliente' }] },
      ],
    });
  });

  it('answers 400, 401, 404, 500 and 503 as the mock does', () => {
    const badData = endpointSteps(apiDrawing, ROLES, 'crear', 400, false, readyEs);
    if ('missing' in badData) throw new Error('unexpected missing');
    expect(badData.steps.map((step) => step.label)).toEqual(['POST /pedidos', 'La API revisa los datos: están malos', 'Responde 400: datos malos']);
    expect(badData.steps[1]).toMatchObject({ holdMs: 900, actions: [{ do: 'play', motion: 'tiembla', on: 'api', times: 2 }] });

    const badKey = endpointSteps(apiDrawing, ROLES, 'listar', 401, false, readyEn);
    if ('missing' in badKey) throw new Error('unexpected missing');
    expect(badKey.steps.map((step) => step.label)).toEqual(['GET /pedidos', 'The API checks the key: it is no good', 'Answers 401: bad key']);

    const notFound = endpointSteps(apiDrawing, ROLES, 'ver', 404, false, readyEs);
    if ('missing' in notFound) throw new Error('unexpected missing');
    expect(notFound.steps[1]?.actions?.[0]).toMatchObject({ then: [{ do: 'play', motion: 'golpe', on: 'base' }, { do: 'send', packet: 'cero', path: ['base', 'api'] }] });
    expect(notFound.steps[2]?.label).toBe('Responde 404: no existe');

    const server = endpointSteps(apiDrawing, ROLES, 'listar', 500, false, readyEs);
    if ('missing' in server) throw new Error('unexpected missing');
    expect(server.steps[1]?.actions?.[0]).toMatchObject({ then: [{ do: 'set', on: 'base', look: { fill: '#fbe3e6' } }, { do: 'play', motion: 'tiembla', on: 'base', times: 3 }] });
    expect(server.steps[2]).toMatchObject({
      label: 'Responde 500: falla el servidor',
      actions: [
        { do: 'set', on: 'api', look: { fill: '#fbe3e6', stroke: '#b23a48', weight: 1.5 } },
        { do: 'send', packet: 'r500', path: ['api', 'cliente'], then: [{ do: 'set', on: 'cliente', look: { fill: '#fbe3e6' } }, { do: 'play', motion: 'tiembla', on: 'cliente' }] },
      ],
    });

    const fallback = endpointSteps(apiDrawing, ROLES, 'crear', 503, false, readyEs);
    if ('missing' in fallback) throw new Error('unexpected missing');
    expect(fallback.steps[1]?.label).toBe('Guarda en la base');
    expect(fallback.steps[2]?.label).toBe('Cobra en Pagos');
    expect(fallback.steps[3]?.label).toBe('Responde 201: creado');
  });

  it('returns missing links for the boxes that the endpoint needs', () => {
    const noBase: ReadyDrawing = { pieces: apiDrawing.pieces, links: [{ from: 'cliente', to: 'api' }, { from: 'api', to: 'pagos' }] };
    expect(endpointSteps(noBase, ROLES, 'listar', 200, false, readyEs)).toEqual({ missing: [{ from: 'api', to: 'base' }] });
    const noPay: ReadyDrawing = { pieces: apiDrawing.pieces, links: [{ from: 'cliente', to: 'api' }, { from: 'api', to: 'base' }] };
    expect(endpointSteps(noPay, ROLES, 'crear', 201, false, readyEs)).toEqual({ missing: [{ from: 'api', to: 'pagos' }] });
    expect(endpointSteps(noPay, ROLES, 'listar', 200, false, readyEs)).not.toHaveProperty('missing');
  });

  it('uses the method and response of each endpoint of the mock', () => {
    expect(Object.keys(READY_ENDPOINTS)).toEqual(['listar', 'crear', 'ver', 'borrar']);
    const outcome = endpointSteps(apiDrawing, ROLES, 'borrar', 204, false, readyEs);
    if ('missing' in outcome) throw new Error('unexpected missing');
    expect(outcome.steps[0]?.actions?.[0]).toMatchObject({ packet: 'delete', path: ['cliente', 'api'] });
    expect(outcome.steps[1]?.actions?.[0]).toMatchObject({ packet: 'quitar', path: ['api', 'base'] });
    expect(outcome.steps[2]?.label).toBe('Responde 204: borrado');
    expect(actionsOf(outcome.steps.flatMap((step) => step.actions)).length).toBeGreaterThan(5);
  });
});
