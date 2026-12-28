import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../model/index.js';
import { settleFormat } from '../model/look/edit.js';
import { CHAIN_EFFECTS, READY_CASES, READY_MOTIONS, READY_SCENES } from '../model/scene/ready/index.js';
import { CTX, sound } from '../test-utils/commands.js';
import { readyApplyCommand } from './ready.js';
import type { CommandResult } from './types.js';

const run = (doc: JsonObject, args: unknown): CommandResult => {
  const r = readyApplyCommand.execute(doc, args, CTX);
  return r.doc ? { ...r, doc: settleFormat(doc, r.doc) } : r;
};

const IDS = ['client', 'api', 'pay', 'cache', 'base', 'queue', 'worker', 'dead', 'balancer', 'a', 'b', 'c', 'gate'];
const BARE: JsonObject = { type: 'architecture', nodes: IDS.map((id) => ({ id, title: id })), edges: [] };
const steps = (doc: JsonObject): JsonObject[] => (doc.animate as JsonObject).steps as JsonObject[];

describe('ready_apply', () => {
  it.each(Object.keys(READY_MOTIONS))('puts the motion %s on a box', (id) => {
    const made = sound(run(BARE, { kind: 'motion', id, ids: ['api'] }));
    expect(Object.keys(made.motions as JsonObject)).toEqual([id]);
    expect(steps(made)).toHaveLength(1);
  });

  it.each([...READY_SCENES.map((s) => ['scene', s.id]), ...READY_CASES.map((s) => ['case', s.id])])('applies %s %s, adding the links it lacks', (kind, id) => {
    const refusal = run(BARE, { kind, id });
    expect(refusal.refused).toMatch(/connect: true/);
    const made = sound(run(BARE, { kind, id, connect: true }));
    expect(steps(made).length).toBeGreaterThan(0);
    expect((made.edges as unknown[]).length).toBeGreaterThan(0);
  });

  it('refuses a scenario without a title', () => {
    const args = { kind: 'motion', id: 'giro', ids: ['api'], mode: 'scenario' };
    expect(run(BARE, { ...args, title: '' }).refused).toBeTruthy();
    expect(sound(run(BARE, { ...args, title: 'Gira' })).scenarios).toMatchObject([{ title: 'Gira' }]);
  });

  it.each(CHAIN_EFFECTS)('chains with %s', (effect) => {
    expect(steps(sound(run(BARE, { kind: 'chain', effect })))).toHaveLength(1);
  });

  it('reuses an equal definition and renames a different one', () => {
    const once = sound(run(BARE, { kind: 'motion', id: 'giro', ids: ['api'] }));
    const twice = sound(run(once, { kind: 'motion', id: 'giro', ids: ['api'] }));
    expect(Object.keys(twice.motions as JsonObject)).toEqual(['giro']);
    expect(steps(twice)).toHaveLength(2);
    const other: JsonObject = { ...BARE, format: 2, motions: { giro: { durationMs: 300, frames: [{ at: 0 }] } } };
    const made = sound(run(other, { kind: 'motion', id: 'giro', ids: ['api'] }));
    expect(Object.keys(made.motions as JsonObject)).toEqual(['giro', 'giro-2']);
    expect(JSON.stringify(steps(made))).toContain('"motion":"giro-2"');
    expect(Object.keys(sound(run(made, { kind: 'motion', id: 'giro', ids: ['api'] })).motions as JsonObject)).toEqual(['giro', 'giro-2']);
  });

  it('replaces the animation or makes a scenario', () => {
    const once = sound(run(BARE, { kind: 'motion', id: 'giro', ids: ['api'] }));
    expect(steps(sound(run(once, { kind: 'motion', id: 'golpe', ids: ['api'], mode: 'replace' })))).toHaveLength(1);
    const made = sound(run(once, { kind: 'scene', id: 'caido', roles: { where: 'api' }, mode: 'scenario', connect: true }));
    expect(made.format).toBe(3);
    expect(steps(made)).toHaveLength(1);
    expect((made.scenarios as JsonObject[])[0]?.id).toBe('caido');
    const again = sound(run(made, { kind: 'scene', id: 'caido', roles: { where: 'api' }, mode: 'scenario' }));
    expect((again.scenarios as JsonObject[])[1]?.id).toBe('caido-2');
  });

  it('runs an endpoint call, also to the row of the box', () => {
    const roles = { client: 'client', api: 'api', base: 'base', pay: 'pay' };
    expect(sound(run(BARE, { kind: 'endpoint', id: 'crear', roles, connect: true })).format).toBe(2);
    const rows: JsonObject = { ...BARE, format: 3, nodes: [...(BARE.nodes as JsonObject[]).filter((n) => n.id !== 'api'), { id: 'api', title: 'API', endpoints: [{ id: 'crear', method: 'POST', path: '/pedidos' }] }] };
    const made = sound(run(rows, { kind: 'endpoint', id: 'crear', roles, row: true, connect: true }));
    expect(JSON.stringify(steps(made))).toContain('api.crear');
    expect(run(BARE, { kind: 'endpoint', id: 'crear', roles, row: true, connect: true }).refused).toBeDefined();
  });

  it('refuses names that are not there', () => {
    expect(run(BARE, { kind: 'scene', id: 'nada' }).refused).toMatch(/caido/);
    expect(run(BARE, { kind: 'scene', id: 'caido', roles: { where: 'zz' } }).refused).toMatch(/zz/);
    expect(run(BARE, { kind: 'motion', id: 'toString', ids: ['api'] }).refused).toBeDefined();
    expect(run(BARE, { kind: 'motion', id: 'giro' }).refused).toMatch(/ids/);
    expect(run({ type: 'architecture', nodes: [] }, { kind: 'chain' }).refused).toBeDefined();
    expect(run({ type: 'flow', nodes: [{ id: 'x', label: 'x' }] }, { kind: 'case', id: 'cache' }).refused).toBeDefined();
  });
});

describe('ready_apply in the language of the diagram', () => {
  it('writes its packets, steps and titles in it, not in that of the editor', () => {
    const made = sound(run({ ...BARE, lang: 'en' }, { kind: 'case', id: 'cache', connect: true, mode: 'scenario' }));
    const words = Object.values(made.packets as Record<string, { label?: string }>).map(({ label }) => label);
    expect(words).toContain('Data');
    expect(words).not.toContain('Datos');
    expect(JSON.stringify(made.scenarios)).toContain('First time: the cache does not have it');
  });
});
