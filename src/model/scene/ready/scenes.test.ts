import { describe, expect, it } from 'vitest';
import { readyEn } from '../../../i18n/en/ready.js';
import { readyEs } from '../../../i18n/es/ready.js';
import type { ReadyDrawing, ReadySpec } from './index.js';
import { READY_SCENES } from './scenes.js';

const drawing: ReadyDrawing = {
  pieces: [
    { id: 'cliente', title: 'Cliente', x: 0, y: 0 },
    { id: 'api', title: 'API', x: 0, y: 100 },
    { id: 'pagos', title: 'Pagos', x: 0, y: 200 },
  ],
  links: [
    { from: 'cliente', to: 'api' },
    { from: 'api', to: 'pagos' },
  ],
};

const scene = (id: string): ReadySpec => {
  const found = READY_SCENES.find((item) => item.id === id);
  if (!found) throw new Error(`no scene ${id}`);
  return found;
};

const build = (id: string, roles: Record<string, string>, texts = readyEs) => scene(id).build(drawing, roles, undefined, texts);
const resultOf = (outcome: ReturnType<typeof build>) => {
  if ('missing' in outcome) throw new Error(`unexpected missing: ${JSON.stringify(outcome.missing)}`);
  return outcome;
};

describe('ready scenes', () => {
  it('lists the four scenes with their roles', () => {
    expect(READY_SCENES.map((item) => item.id)).toEqual(['caido', 'aprobado', 'trafico', 'nueva']);
    expect(scene('caido').roles).toEqual([{ id: 'where' }]);
    expect(scene('aprobado').roles).toEqual([{ id: 'where' }, { id: 'from', optional: true }]);
  });

  it('a server goes down, sends errors and recovers', () => {
    const result = resultOf(build('caido', { where: 'pagos' }));
    expect(result.format).toBe(2);
    expect(Object.keys(result.motions).sort()).toEqual(['golpe', 'rebote', 'tiembla']);
    expect(Object.keys(result.packets).sort()).toEqual(['error', 'ok', 'pedido']);
    expect(result.steps.map((step) => [step.label, step.holdMs])).toEqual([
      ['Todo funciona', undefined],
      ['Pagos se cae', 2600],
      ['Vuelve a funcionar', 2400],
    ]);
    expect(result.steps[1]?.actions).toMatchObject([
      { do: 'set', on: 'pagos', look: { fill: '#fbe3e6' } },
      { do: 'play', motion: 'tiembla', on: 'pagos', times: 3 },
      { do: 'set', on: { from: 'api', to: 'pagos' }, look: { color: '#b23a48' } },
      { do: 'send', packet: 'pedido', path: ['api', 'pagos'], delayMs: 500, then: [{ do: 'send', packet: 'error', path: ['pagos', 'api'] }] },
    ]);
    expect(result.steps[2]?.actions).toMatchObject([
      { do: 'set', on: 'pagos', look: { fill: '#e6f4df' } },
      { do: 'set', on: { from: 'api', to: 'pagos' }, look: { color: '#3e8a2c' } },
      { do: 'play', motion: 'rebote', on: 'pagos' },
      { do: 'send', packet: 'pedido', path: ['api', 'pagos'], then: [{ do: 'send', packet: 'ok', path: ['pagos', 'api'] }] },
    ]);
  });

  it('a payment goes through the path and comes back with OK', () => {
    const result = resultOf(build('aprobado', { where: 'pagos', from: 'cliente' }));
    expect(result.steps[0]).toMatchObject({
      label: 'El pago va a Pagos',
      actions: [{ do: 'send', packet: 'pago', path: ['cliente', 'api', 'pagos'], overMs: 1600, then: [{ do: 'play', motion: 'golpe', on: 'pagos' }] }],
    });
    expect(result.steps[1]).toMatchObject({
      label: 'Aprobado',
      holdMs: 2600,
      actions: [
        { do: 'set', on: 'pagos', look: { fill: '#e6f4df' } },
        {
          do: 'send',
          packet: 'ok',
          path: ['pagos', 'api', 'cliente'],
          delayMs: 200,
          then: [{ do: 'set', on: 'cliente', look: { fill: '#e6f4df' } }, { do: 'play', motion: 'rebote', on: 'cliente' }],
        },
      ],
    });
    expect(Object.keys(result.packets).sort()).toEqual(['ok', 'pago']);
    expect(Object.keys(result.motions).sort()).toEqual(['golpe', 'rebote']);
  });

  it('guesses the source when aprobado gets no from role', () => {
    const result = resultOf(build('aprobado', { where: 'pagos' }));
    expect(result.steps[0]).toMatchObject({ actions: [{ path: ['cliente', 'api', 'pagos'] }] });
  });

  it('a lot of traffic visits the piece and heats it', () => {
    const result = resultOf(build('trafico', { where: 'pagos' }));
    expect(result.steps.map((step) => step.label)).toEqual(['Un día normal', 'Todos entran a Pagos', 'La carga baja']);
    expect(result.steps[0]?.actions).toEqual([{ do: 'send', packet: 'visita', path: ['api', 'pagos'], overMs: 800, count: 3, everyMs: 420 }]);
    expect(result.steps[1]?.actions).toMatchObject([
      { do: 'send', packet: 'visita', path: ['api', 'pagos'], count: 14, everyMs: 120 },
      { do: 'set', on: 'pagos', look: { fill: '#ffe2c2' }, delayMs: 700, overMs: 900, then: [{ do: 'play', motion: 'tiembla', on: 'pagos', times: 3 }] },
    ]);
    expect(result.steps[2]).toMatchObject({ holdMs: 2200 });
    expect(Object.keys(result.packets)).toEqual(['visita']);
  });

  it('a new version goes out and comes in', () => {
    const result = resultOf(build('nueva', { where: 'pagos' }));
    expect(result.steps.map((step) => [step.label, step.holdMs])).toEqual([
      ['Sale la versión 1', 1100],
      ['Entra Pagos 2', 1500],
      ['Nadie nota el cambio', 2200],
    ]);
    expect(result.steps[0]?.actions).toEqual([{ do: 'hide', on: ['pagos'], with: 'slide-down', overMs: 500 }]);
    expect(result.steps[1]?.actions).toMatchObject([
      { do: 'show', on: ['pagos'], with: 'grow', overMs: 600 },
      { do: 'set', on: 'pagos', look: { fill: '#e6f4df' }, overMs: 100 },
    ]);
    expect(result.steps[2]?.actions).toMatchObject([
      { do: 'send', packet: 'pedido', path: ['api', 'pagos'], then: [{ do: 'play', motion: 'golpe', on: 'pagos' }, { do: 'send', packet: 'ok', path: ['pagos', 'api'] }] },
    ]);
  });

  it('says the same in English and takes no knob', () => {
    const result = resultOf(scene('aprobado').build(drawing, { where: 'pagos', from: 'cliente' }, undefined, readyEn));
    expect(result.steps[0]?.label).toBe('The payment goes to Pagos');
    expect(result.steps[1]?.label).toBe('Approved');
  });

  it('reports the missing link instead of building when the pieces are not connected', () => {
    const apart: ReadyDrawing = { pieces: drawing.pieces, links: [] };
    expect(scene('caido').build(apart, { where: 'pagos' }, undefined, readyEs)).toEqual({ missing: [{ from: 'cliente', to: 'pagos' }] });
    expect(scene('aprobado').build(apart, { where: 'pagos', from: 'cliente' }, undefined, readyEs)).toEqual({ missing: [{ from: 'cliente', to: 'pagos' }] });
    expect(scene('trafico').build(apart, { where: 'pagos' }, undefined, readyEs)).toEqual({ missing: [{ from: 'cliente', to: 'pagos' }] });
    expect(scene('nueva').build(apart, { where: 'pagos' }, undefined, readyEs)).toEqual({ missing: [{ from: 'cliente', to: 'pagos' }] });
  });

  it('uses a one-way link in reverse too', () => {
    const backwards: ReadyDrawing = {
      pieces: drawing.pieces.slice(0, 2),
      links: [{ from: 'api', to: 'cliente' }],
    };
    const result = resultOf(scene('aprobado').build(backwards, { where: 'cliente', from: 'api' }, undefined, readyEs));
    expect(result.steps[0]).toMatchObject({ actions: [{ path: ['api', 'cliente'] }] });
  });
});
