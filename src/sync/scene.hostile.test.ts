import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { canRead, checkDiagram } from 'oak-format/engine/read-diagram.js';
import { HOSTILE_TEXTS, ODD_TEXTS, PROTOTYPE_NAMES, PULSE, everything, expectQuick, refusals, withValue } from 'oak-format/engine/test-utils/hostile.js';
import { rebaseDoc } from './doc-text.js';
import { DOC_ROOT, jsonSync } from './json-yjs.js';

const sync = jsonSync(Y);
const ACTION = ['animate', 'steps', 0, 'actions', 0] as const;

/** The document of another person, after what this one has goes through the network. */
function received(doc: Y.Doc): JsonObject {
  const other = new Y.Doc();
  Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
  return sync.readDoc(other);
}

it('carries a file that has everything', () => {
  expect(received(sync.docFromJson(everything()))).toEqual(everything());
});

/** `__proto__` never gets in: the cloud refuses it, and the schemas of a scene too. */
describe.each(PROTOTYPE_NAMES.filter((name) => name !== '__proto__'))('something named %s, as every object has', (name) => {
  const LISTS: [string, unknown][] = [
    ['motions', PULSE],
    ['packets', { size: 9 }],
    ['icons', '<svg/>'],
    ['colors', '#112233'],
    ['styles', { order: 3, fill: 'red' }],
    ['positions', { x: 1, y: 2 }],
  ];

  it.each(LISTS)('is added to %s, changed and taken out', (list, value) => {
    const before = withValue(everything(), [list, 'otro'], value);
    const after = withValue(before, [list, name], value);
    for (const write of [
      (doc: Y.Doc, _base: JsonObject, next: JsonObject) => sync.setDoc(doc, next),
      (doc: Y.Doc, base: JsonObject, next: JsonObject) => doc.transact(() => sync.applyChanges(doc.getMap(DOC_ROOT), base, next)),
    ]) {
      const doc = sync.docFromJson(before);
      write(doc, before, after);
      expect(received(doc)).toEqual(after);
      write(doc, after, before);
      expect(received(doc)).toEqual(before);
    }
  });

  it('is taken out of a file that somebody else changes at the same time', () => {
    const file = withValue(everything(), ['positions', name], { x: 1, y: 2 });
    const theirs = withValue(file, ['title'], 'Otra');
    expect(rebaseDoc(sync, theirs, file, everything())).toEqual(withValue(everything(), ['title'], 'Otra'));
  });
});

describe('what another person sends', () => {
  it.each([...HOSTILE_TEXTS, ...ODD_TEXTS])('%j arrives as text or is refused, with its place', (text) => {
    const file = withValue(withValue(everything(), ['packets', 'pedido', 'label'], text), ['animate', 'steps', 1, 'label'], text);
    const there = received(sync.docFromJson(file));
    expect(refusals(there)).toEqual([]);
    expect((there.packets as { pedido: JsonObject }).pedido.label).toBe(Buffer.from(text).toString());
    const named = received(sync.docFromJson(withValue(file, [...ACTION, 'packet'], text)));
    expect(refusals(named).map(({ path }) => path)).toEqual([[...ACTION, 'packet'].join('.')]);
  });

  it('a name __proto__ arrives as data, is refused and pollutes nothing', () => {
    const doc = sync.docFromJson(everything());
    const packets = doc.getMap(DOC_ROOT).get('packets') as Y.Map<unknown>;
    const evil = new Y.Map<unknown>();
    evil.set('polluted', true);
    packets.set('__proto__', evil);
    const there = received(doc);
    expect({}).not.toHaveProperty('polluted');
    expect(canRead(there)).toBe(false);
    expect(Object.keys(there.packets as JsonObject)).toEqual(['pedido', 'caja', '__proto__']);
    expect(Object.getPrototypeOf(there.packets)).toBe(Object.prototype);
  });
});

describe('sizes that nobody writes by hand', () => {
  const steps = (count: number, over: (i: number) => number): JsonObject[] =>
    Array.from({ length: count }, (_, i) => ({ label: `Paso ${i}`, actions: [{ do: 'send', packet: 'pedido', path: ['a', 'b'], overMs: over(i), then: [{ do: 'set', on: 'b', look: { x: i, opacity: 0.5 } }] }] }));

  it('merges 100 steps with their actions that change all at once', async () => {
    const file = withValue(everything(), ['animate', 'steps'], steps(100, () => 900));
    const mine = withValue(file, ['animate', 'steps'], steps(100, (i) => 300 + i));
    const theirs = withValue(file, ['animate', 'steps'], [...steps(100, () => 900)].reverse());
    const merged = await expectQuick(() => rebaseDoc(sync, theirs, file, mine));
    expect(() => checkDiagram(merged)).not.toThrow();
  });

  it('merges a list of 20,000 actions that will be refused', async () => {
    const many = (over: number): JsonObject => withValue(everything(), ['animate', 'steps', 0, 'actions'], Array.from({ length: 20_000 }, (_, i) => ({ do: 'hide', on: ['a'], overMs: over + i })));
    const merged = await expectQuick(() => rebaseDoc(sync, many(0), many(0), many(1)), 6000);
    expect(refusals(merged).length).toBeGreaterThan(0);
  });
});
