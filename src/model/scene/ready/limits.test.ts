import { describe, expect, it } from 'vitest';
import { readyEn } from '../../../i18n/en/ready.js';
import { readyEs } from '../../../i18n/es/ready.js';
import { PACKETS_ON_SCREEN_MAX, SCENE_MAX_MS, SEND_LEGS_MAX } from 'oak-format/engine/model/limits.js';
import { roleProblem } from 'oak-format/engine/model/look/animated.js';
import { actionListProblems, motionProblems, packetProblems } from 'oak-format/engine/model/scene/rules.js';
import { walkActions } from 'oak-format/engine/model/scene/walk.js';
import { READY_CASES, suggestRoles } from './cases.js';
import { chain } from './chain.js';
import { READY_PACKETS, endpointSteps, httpPacket } from './http.js';
import { READY_MOTIONS, sendAction } from './motions.js';
import { READY_SCENES } from './scenes.js';
import type { ReadyBuild, ReadyDrawing, ReadyResult } from './index.js';

const drawingOf = (ids: readonly string[], links: readonly (readonly [string, string])[]): ReadyDrawing => ({
  pieces: ids.map((id, i) => ({ id, title: id, x: i * 10, y: i * 10 })),
  links: links.map(([from, to]) => ({ from, to })),
});

const everyPair = (ids: readonly string[]): [string, string][] => ids.flatMap((from, i) => ids.slice(i + 1).map((to): [string, string] => [from, to]));

const result = (built: ReadyBuild): ReadyResult => {
  if ('missing' in built) throw new Error(JSON.stringify(built.missing));
  return built;
};

/** The engine does not take yet the fields that only format 3 has. */
const todays = (name: string): boolean => READY_MOTIONS[name]?.format === 2;

const problemsOf = ({ steps, packets, motions }: ReadyResult): unknown[] => [
  ...steps.flatMap((step) => (step.actions ? actionListProblems(step.actions) : [])),
  ...Object.entries(packets).flatMap(([name, packet]) => packetProblems(name, packet)),
  ...Object.entries(motions).filter(([name]) => todays(name)).flatMap(([name, motion]) => motionProblems(name, motion)),
  ...steps
    .flatMap((step) => walkActions(step.actions))
    .flatMap(({ action }) => (action.do === 'set' && typeof action.on !== 'string' ? Object.keys(action.look ?? {}).flatMap((key) => roleProblem('edge', key) ?? []) : [])),
];

const names = (built: ReadyResult): string[] => built.steps.flatMap((step) => walkActions(step.actions)).flatMap(({ action }) => (action.do === 'send' ? [action.packet] : action.do === 'play' ? [action.motion] : []));

const defined = (built: ReadyResult): boolean => names(built).every((name) => Object.hasOwn(built.packets, name) || Object.hasOwn(built.motions, name));

const ROLE_IDS = [...new Set(READY_CASES.flatMap((item) => item.roles.map((role) => role.id)))];
const full = drawingOf(ROLE_IDS, everyPair(ROLE_IDS));
const roles = Object.fromEntries(ROLE_IDS.map((id) => [id, id]));

describe('every ready piece passes the rules of the engine', () => {
  it.each(READY_CASES.flatMap((item) => [item.knob?.min, item.knob?.max, undefined, -3, 0, 999, NaN].map((knob) => [item.id, knob, item] as const)))('case %s with %s', (_id, knob, item) => {
    for (const texts of [readyEs, readyEn]) {
      const built = result(item.build(full, roles, knob, texts));
      expect(built.steps.length).toBeGreaterThan(0);
      expect(problemsOf(built)).toEqual([]);
      expect(defined(built)).toBe(true);
      expect(built.format).toBe(2);
    }
  });

  it.each(READY_SCENES.map((item) => [item.id, item] as const))('scene %s', (id, item) => {
    const built = result(item.build(full, { where: 'pay', from: 'client' }, undefined, readyEs));
    expect(problemsOf(built)).toEqual([]);
    expect(defined(built)).toBe(true);
    expect(readyEs.scenes).toHaveProperty(id);
  });

  it('has a name for every case and motion', () => {
    for (const { id } of READY_CASES) expect(readyEs.cases).toHaveProperty(id);
    expect(Object.keys(readyEs.motions)).toEqual(Object.keys(READY_MOTIONS));
  });

  it('gives a valid packet for every name of the catalogue and every endpoint answer', () => {
    expect(Object.entries(READY_PACKETS).flatMap(([name, packet]) => packetProblems(name, packet))).toEqual([]);
    for (const endpoint of ['listar', 'crear', 'ver', 'borrar'] as const) {
      for (const answer of [-1, 0, 200, 400, 401, 404, 500]) {
        const built = result(endpointSteps(full, roles, endpoint, answer, false, readyEs));
        expect(problemsOf(built)).toEqual([]);
        expect(defined(built)).toBe(true);
      }
    }
  });
});

describe('roles and limits', () => {
  it('builds nothing when a role has no box of its own', () => {
    for (const item of [...READY_CASES, ...READY_SCENES]) expect(result(item.build(drawingOf([], []), {}, undefined, readyEs)).steps).toEqual([]);
    for (const item of READY_SCENES) expect(result(item.build(full, {}, undefined, readyEs)).steps).toEqual([]);
    const [retries] = READY_CASES;
    expect(retries?.build(full, { client: 'api', api: 'api', pay: 'pay' }, undefined, readyEs)).toMatchObject({ steps: [] });
  });

  it('does not ask for the base when the endpoint does not reach it', () => {
    const only = drawingOf(['client', 'api'], [['client', 'api']]);
    expect(result(endpointSteps(only, roles, 'crear', 401, true, readyEs)).format).toBe(3);
  });

  it('names the boxes of the drawing in the labels, also with accents and prototype names', () => {
    const odd = drawingOf(['__proto__', 'constructor', 'Facturación'], [['__proto__', 'constructor'], ['constructor', 'Facturación']]);
    const item = READY_CASES[0];
    const built = result(item!.build(odd, { client: '__proto__', api: 'constructor', pay: 'Facturación' }, 1, readyEs));
    expect(built.steps[0]?.label).toBe('Intento 1: Facturación falla');
    expect(Object.keys(suggestRoles(odd, item!))).toEqual(['client', 'api', 'pay']);
  });

  it('never links a payment to a box without a link', () => {
    const [, approved] = READY_SCENES;
    const apart = drawingOf(['cliente', 'otro'], []);
    expect(approved?.build(apart, { where: 'cliente', from: 'cliente' }, undefined, readyEs)).toEqual({ missing: [{ from: 'otro', to: 'cliente' }] });
  });

  it('keeps a lot of traffic inside what fits on the screen', () => {
    const many = Array.from({ length: 40 }, (_, i) => `n${i}`);
    const star = drawingOf(['hub', ...many], many.map((id): [string, string] => [id, 'hub']));
    const built = result(READY_SCENES[2]!.build(star, { where: 'hub' }, undefined, readyEs));
    const crowd = walkActions(built.steps[1]?.actions).flatMap(({ action }) => (action.do === 'send' ? [action] : []));
    const atOnce = crowd.reduce((sum, send) => sum + Math.ceil((send.overMs ?? 0) / (send.everyMs ?? 1)), 0);
    expect(atOnce).toBeLessThanOrEqual(PACKETS_ON_SCREEN_MAX);
  });

  it('sends a long way in parts that the engine takes', () => {
    const path = Array.from({ length: 30 }, (_, i) => `n${i}`);
    const action = sendAction('pago', path, { delayMs: 200, then: [{ do: 'play', motion: 'golpe', on: 'n29' }] });
    expect(actionListProblems([action])).toEqual([]);
    const sends = walkActions([action]).flatMap(({ action: each }) => (each.do === 'send' ? [each] : []));
    expect(sends.every((send) => send.path.length <= SEND_LEGS_MAX + 1)).toBe(true);
    expect(sends.flatMap((send, i) => (i === 0 ? send.path : send.path.slice(1)))).toEqual(path);
    expect(sends.map((send) => send.delayMs)).toEqual([200, undefined, undefined]);
    expect(walkActions([action]).at(-1)?.action.do).toBe('play');
  });

  it('keeps a chain inside the longest round, and makes none without boxes', () => {
    const ids = Array.from({ length: 250 }, (_, i) => `n${i}`);
    const built = chain(drawingOf(ids, []), { effect: 'aparece', order: 'flechas', gapMs: 1e9 }, readyEs);
    expect(problemsOf(built)).toEqual([]);
    expect(built.steps[0]?.actions?.length).toBeLessThanOrEqual(200);
    expect(built.steps[0]?.actions?.at(-1)?.delayMs).toBeLessThan(SCENE_MAX_MS);
    expect(chain(drawingOf([], []), { effect: 'rebote', order: 'centro', gapMs: -5 }, readyEs).steps).toEqual([]);
  });

  it('gives copies that the caller can change', () => {
    const built = chain(full, { effect: 'rebote', order: 'arriba', gapMs: 0 }, readyEs);
    built.motions.rebote?.frames.pop();
    expect(READY_MOTIONS.rebote?.definition.frames).toHaveLength(7);
    expect(httpPacket('')).toMatchObject({ shape: 'pill' });
  });
});
