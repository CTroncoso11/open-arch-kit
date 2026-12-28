import { packageFrom, withPackage, writePack, type ReadPack } from 'oak-format/engine/model/four/pack.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';

/* A package for the tests, with something of each kind. */

const SOURCE: JsonObject = {
  type: 'flow',
  format: 4,
  colors: { sea: '#112233' },
  styles: { '.big': { order: 1, fill: '#ff0000', bold: true } },
  motions: { hop: { durationMs: 500, frames: [{ at: 0, scale: 1 }, { at: 100, scale: 1.2 }] } },
  values: { product: 'Atlas' },
  templates: { service: { fill: '#00ff00', sub: 'interno' } },
  transitions: { rise: { durationMs: 400, frames: [{ at: 0, opacity: 0, y: 20 }, { at: 100, opacity: 1, y: 0 }] } },
  effects: { alert: { actions: [{ do: 'play', motion: 'hop', on: 'target' }] } },
  nodes: [],
  edges: [],
};

export function packOf(version = 1, change: JsonObject = {}): ReadPack {
  const file = { ...SOURCE, ...change };
  const names = (list: unknown): string[] => (typeof list === 'object' && list !== null ? Object.keys(list) : []);
  const picks = Object.fromEntries(['colors', 'styles', 'motions', 'values', 'templates', 'transitions', 'effects'].map((kind) => [kind, names(file[kind])]));
  return packageFrom(file, picks, { name: 'acme/brand', version, title: 'Marca Acme', author: 'Acme', license: 'CC-BY-4.0' });
}
export const packText = (version?: number, change?: JsonObject): string => writePack(packOf(version, change));
export const withBrand = (file: JsonObject, version?: number, change?: JsonObject): JsonObject => withPackage({ format: 4, ...file }, packOf(version, change));
