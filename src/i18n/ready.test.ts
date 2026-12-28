import { describe, expect, it } from 'vitest';
import { readyTexts } from './ready.js';
import { readyEn } from './en/ready.js';
import { readyEs } from './es/ready.js';

const shape = (value: unknown, path = ''): string[] => {
  if (typeof value === 'function') return [`${path}:fn`];
  if (typeof value !== 'object' || value === null) return [`${path}:${typeof value}`];
  return Object.entries(value).flatMap(([key, inside]) => shape(inside, `${path}.${key}`)).sort();
};

describe('ready texts', () => {
  it('has the same keys and types in both languages', () => {
    expect(shape(readyEn)).toEqual(shape(readyEs));
  });

  it('names every motion and effect of a chain in its own language', () => {
    expect(Object.keys(readyEn.motions)).toEqual(Object.keys(readyEs.motions));
    for (const id of Object.keys(readyEs.motions) as (keyof typeof readyEs.motions)[]) {
      expect(readyEn.motions[id].name).not.toBe(readyEs.motions[id].name);
    }
    expect([readyEs.motions.rebote.name, readyEn.motions.rebote.name]).toEqual(['Rebote', 'Bounce']);
    expect(Object.keys(readyEn.chain.effects)).toEqual(Object.keys(readyEs.chain.effects));
    expect(Object.values(readyEn.chain.effects).filter((name) => Object.values<string>(readyEs.chain.effects).includes(name))).toEqual([]);
    expect(readyEn.http.asks.guardar).not.toBe(readyEs.http.asks.guardar);
  });

  it('translates the scene and case labels as functions', () => {
    expect(readyEs.scenes.caido.steps.down('Pagos')).toBe('Pagos se cae');
    expect(readyEn.scenes.caido.steps.down('Pagos')).toBe('Pagos goes down');
    expect(readyEs.cases.reintentos.steps.wait(0.7)).toBe('Espera 0,7 s: cada vez más, con algo de azar');
    expect(readyEn.cases.reintentos.steps.wait(0.7)).toBe('Waits 0.7 s: longer each time, with some chance');
    expect(readyEs.cases.cache.steps.hit(1)).toBe('La siguiente sale de la caché');
    expect(readyEs.cases.cache.steps.hit(3)).toBe('Las 3 siguientes salen de la caché');
    expect(readyEn.cases.reparto.steps.share(1)).toBe('One call for each copy, in turns');
    expect(readyEs.cases.reparto.steps.share(2)).toBe('2 llamadas para cada copia, por turnos');
    expect(readyEs.http.steps.responds(503, readyEs.http.status[503])).toBe('Responde 503: no disponible');
    expect(readyEn.http.steps.responds(503, readyEn.http.status[503])).toBe('Answers 503: not available');
  });

  it('uses the current language for readyTexts', () => {
    expect(typeof readyTexts().cases.limite.name).toBe('string');
  });
});
