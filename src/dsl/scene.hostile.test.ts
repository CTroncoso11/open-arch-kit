import { ZodError } from 'zod';
import { describe, expect, it } from 'vitest';
import { dslTexts } from 'oak-format/engine/i18n/dsl.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { checkDiagram, canRead } from 'oak-format/engine/read-diagram.js';
import { loadSource } from '../source.js';
import { HOSTILE_TEXTS, ODD_TEXTS, PROTOTYPE_NAMES, expectQuick, randomFrom } from 'oak-format/engine/test-utils/hostile.js';
import { parseOak, toOak } from 'oak-format/engine/dsl/index.js';

/** A file with one line for each place that takes something of the person; `«name»` is where a bad one goes. */
const SLOTS = {
  color: '#c33c00',
  motion: 'latido',
  length: '600ms',
  at: '50%',
  scale: '1.1',
  fill: 'marca',
  ease: 'out',
  packet: 'pedido',
  packetColor: 'amber',
  size: '20',
  shape: 'pill',
  icon: 'own:caja',
  iconName: 'caja',
  carry: 'pedido',
  every: '900ms',
  boxMotion: 'latido',
  dash: '[6, 3]',
  shadowColor: 'marca',
  sent: 'pedido',
  over: '1s',
  delay: '100ms',
  count: '2',
  played: 'latido',
  times: '2',
  look: '9',
  with: 'draw',
};
type Slot = keyof typeof SLOTS;
const LABELS = { packetLabel: 'Pedido', stepLabel: 'Sale el pedido', boxLabel: 'App' };

const fileWith = (more: Partial<Record<Slot, string>> = {}, labels: Partial<typeof LABELS> = {}): string => {
  const s = { ...SLOTS, ...more };
  const l = { ...LABELS, ...labels };
  const text = JSON.stringify;
  return `flow right format 2
color marca ${more.color === undefined ? text(s.color) : s.color}
motion ${s.motion} ${s.length}
  at 0% [scale: 1]
  at ${s.at} [scale: ${s.scale}, fill: ${s.fill}, ease: ${s.ease}]
packet ${s.packet} ${text(l.packetLabel)} [color: ${s.packetColor}, size: ${s.size}, shape: ${s.shape}, icon: ${s.icon}]
icon ${s.iconName} "<svg viewBox='0 0 8 8'><path d='M0 0h8v8z'/></svg>"
a ${text(l.boxLabel)} [motion: ${s.boxMotion}, dash: ${s.dash}, shadowColor: ${s.shadowColor}]
b "API"
a -> b [carry: ${s.carry}, every: ${s.every}]
animate scene loop
  step : ${text(l.stepLabel)}
    send ${s.sent} a -> b [over: ${s.over}, delay: ${s.delay}, count: ${s.count}, every: 200ms]
      play ${s.played} on b [times: ${s.times}]
      set a [x: ${s.look}]
        show a -> b [with: ${s.with}]
`;
};

/** What a file says of itself: the errors of its text, or those of what it means. Any other failure fails the test. */
function wrongs(text: string): { line: number; message: string }[] {
  const { data, errors, diagnose } = loadSource(text, 'oak');
  if (errors.length > 0) return errors;
  try {
    checkDiagram(data);
    return [];
  } catch (error) {
    if (!(error instanceof ZodError)) throw error;
    return diagnose(error);
  }
}

function expectPlaced(text: string, what: string): void {
  const found = wrongs(text);
  expect(found.length, `${what} is accepted:\n${text}`).toBeGreaterThan(0);
  const last = text.split('\n').length;
  for (const { line, message } of found) {
    expect(line >= 1 && line <= last, what).toBe(true);
    expect(message, what).not.toMatch(/\[object |undefined|function /);
    expect(message, what).not.toContain(dslTexts().index.internalError(''));
  }
}

it('takes the file without anything bad, and writes it back the same', () => {
  const { data, errors } = parseOak(fileWith());
  expect(errors).toEqual([]);
  expect(wrongs(fileWith())).toEqual([]);
  expect(parseOak(toOak(data))).toMatchObject({ data, errors: [] });
});

describe.each(Object.keys(SLOTS) as Slot[])('something bad as %s', (slot) => {
  it('is an error on a line of the file', () => {
    const bad = [...HOSTILE_TEXTS, ...ODD_TEXTS].flatMap((text) => [text, JSON.stringify(text)]);
    const lists = slot === 'ease' || slot === 'dash' ? ['[1]', '[a, b]', '[[1, 2], [3, 4]]', '[1e999, 1]', '[-1, -1]'] : ['[1, 2]', '[[]]', '{a: 1}', '{__proto__: {a: 1}}'];
    const names = ['__proto__', 'toString', 'hasOwnProperty', 'X', 'a b', '1e999', '-1e999', 'NaN', 'Infinity', '99999999999999999999999', '-1', '0x10', '1e-400s', ''];
    /** A name that is good for a definition leaves its uses without one, and an empty text is no icon and no size. */
    const good = slot === 'look' ? ['-1'] : [];
    for (const value of [...bad, ...lists, ...names]) if (!good.includes(value)) expectPlaced(fileWith({ [slot]: value }), `${slot} = ${JSON.stringify(value)}`);
  });
});

describe('a text of the person', () => {
  it.each([...HOSTILE_TEXTS, ...ODD_TEXTS])('%j is kept as it is', (text) => {
    for (const place of Object.keys(LABELS) as (keyof typeof LABELS)[]) {
      const data = { type: 'flow', format: 2, packets: { p: { label: text } }, nodes: [{ id: 'a', label: text }, { id: 'b' }], edges: [{ from: 'a', to: 'b', carry: 'p' }], animate: { steps: [{ label: text, actions: [{ do: 'hide', on: ['a'] }] }] } };
      expect(parseOak(toOak(data)), place).toMatchObject({ data, errors: [] });
      const lines = loadSource(fileWith({}, { [place]: text }), 'oak');
      if (lines.errors.length === 0) expect(canRead(lines.data), place).toBe(true);
    }
  });
});

describe('a definition that is badly written', () => {
  const HEADS = ['motion', 'packet', 'icon', 'color', 'style'];
  const TAILS = ['', ' x', ' x y z', ' "x"', ' "', ' [', ' ]', ' x [', ' x [a', ' x [a:', ' x [a: 1]]', ' x 1s 2s', ' x 1s [a: 1]', ' X 1s', ' x -1s', ' x 1h', ' x 1e9s', ' x "a" "b"', ' x : y', ' x {}', ' [x: 1]', ' __proto__ 1s', ' x\n  at', ' x 1s\n  at [scale: 1]', ' x 1s\n  at 0%', ' x 1s\n  at 0% scale', ' x 1s\n  at 0% [scale: 1]\n    at 50% [scale: 1]', ' x 1s\n  step a', ' x 1s\n  at 150% [scale: 1]', ' x 1s\n  at % [scale: 1]'];

  it.each(HEADS)('%s is an error, and never a box', (head) => {
    for (const tail of TAILS) {
      const text = `flow format 2\nb\n${head}${tail}\n`;
      const { data } = loadSource(text, 'oak');
      expect(((data ?? {}) as JsonObject).nodes ?? [{ id: 'b' }], text).toEqual([{ id: 'b' }]);
      const good = wrongs(text).length === 0;
      if (good) expect(`${head}${tail}`).toMatch(/^(?:packet x( "x")?|motion x 1s\n  at 0%)$/);
    }
  });
});

describe('an action that is badly written', () => {
  const ACTIONS = [
    'send', 'send p', 'send p a', 'send p a ->', 'send p -> b', 'send p a -> a -> ', 'send p a b', 'send p a -> b [over]', 'send p a -> b [over: 1h]', 'send p a -> b [over: -1s]', 'send p a -> b [then: x]', 'send p a -> b [do: set]', 'send p a -> b [path: [a, b]]', 'send "" a -> b',
    'play', 'play m', 'play m on', 'play m a', 'play m on a ->', 'play m on -> a', 'play dot on a', 'play m on a [ease: out]', 'play on on', 'play m on a, b',
    'set', 'set a', 'set a [', 'set a []', 'set a [nada: 1]', 'set a [scale]', 'set a -> [x: 1]', 'set a [order: 1]', 'set a [class: x]', 'set a [__proto__: 1]', 'set a: 1',
    'show', 'show ,', 'show a,', 'show a b', 'show a ->', 'show a [with: nada]', 'show a [on: b]', 'hide', 'hide a, , b', 'jump a', '__proto__ a', 'constructor a', 'then a', '-> a', '[a]', '"send" p a -> b',
  ];

  it.each(ACTIONS)('%s', (action) => {
    const text = `flow format 2\nmotion m 1s\n  at 0% [scale: 1]\npacket p\na\nb\na -> b\nanimate\n  step\n    ${action}\n`;
    expectPlaced(text, action);
    expect(wrongs(text).some(({ line }) => line === 10), JSON.stringify(wrongs(text))).toBe(true);
    expectPlaced(text.replace('    set', '    hide a\n      set'), `under another: ${action}`);
  });

  it('that is too deep is an error on its line, however deep it is', async () => {
    const nested = (levels: number): string => `flow format 2\na\nanimate\n  step\n${Array.from({ length: levels }, (_, i) => `${' '.repeat(i + 4)}hide a [over: 1ms]`).join('\n')}\n`;
    expect(wrongs(nested(8))).toEqual([]);
    expectPlaced(nested(9), '9 levels');
    await expectQuick(() => expectPlaced(nested(3000), '3000 levels'));
  });
});

describe.each(PROTOTYPE_NAMES)('the name %s, which every object has', (name) => {
  const wrongAt = (text: string): number[] => wrongs(text).map(({ line }) => line);

  it('is an unknown field on its line in everything that is new', () => {
    expect(wrongAt(`flow format 2\na\nmotion m 1s\n  at 0% [${name}: 1]\n`)).toContain(4);
    expect(wrongAt(`flow format 2\na\npacket p [${name}: 1]\n`)).toContain(3);
    expect(wrongAt(`flow format 2\na\nanimate\n  step\n    hide a [${name}: 1]\n`)).toContain(5);
    expect(wrongAt(`flow format 2\na\nanimate\n  step\n    set a [${name}: 1]\n`)).toContain(5);
  });

  it('is a good id in a scene', () => {
    const text = `flow format 2\npacket p\nmotion m 1s\n  at 0% [scale: 1]\n${name}\nb\n${name} -> b\nanimate\n  step ${name}\n    send p ${name} -> b\n      play m on ${name}\n      set ${name} [x: 1]\n        hide ${name}, ${name} -> b\n`;
    expect(wrongs(text)).toEqual([]);
    const { data } = parseOak(text);
    expect(parseOak(toOak(data))).toMatchObject({ data, errors: [] });
    expect({}).not.toHaveProperty('polluted');
  });
});

describe('sizes that nobody writes by hand', () => {
  const repeat = (count: number, line: (i: number) => string): string => Array.from({ length: count }, (_, i) => line(i)).join('\n');

  it.each<[string, string]>([
    ['20,000 animations', repeat(20_000, (i) => `motion m${i} 1s\n  at 0% [scale: 1]`)],
    ['20,000 packets', repeat(20_000, (i) => `packet p${i} "Texto ${i}" [size: 9]`)],
    ['20,000 packets with the same name', repeat(20_000, () => 'packet p')],
    ['20,000 points', `motion m 1s\n${repeat(20_000, (i) => `  at ${i / 200}% [scale: 1]`)}`],
    ['20,000 actions', `animate\n  step\n${repeat(20_000, () => '    hide a')}`],
    ['20,000 actions that are not', `animate\n  step\n${repeat(20_000, (i) => `    hidde${i} a`)}`],
    ['20,000 actions of pieces that are not there', `animate\n  step\n${repeat(20_000, (i) => `    hide pieza-larga-${i}`)}`],
    ['a way of 100,000 pieces', `animate\n  step\n    send p ${Array.from({ length: 100_000 }, () => 'a').join(' -> ')}`],
    ['a list of 100,000 pieces that are not there', `animate\n  step\n    show ${Array.from({ length: 100_000 }, (_, i) => `z${i}`).join(', ')}`],
    ['a name of a million letters', `packet ${'x'.repeat(1_000_000)}`],
    ['a duration of a million digits', `motion m ${'9'.repeat(1_000_000)}s\n  at 0% [scale: 1]`],
    ['an icon that does not end', `icon caja "<svg ${'a='.repeat(500_000)}`],
  ])('answers %s without a freeze', async (_name, lines) => {
    const text = `flow format 2\na\n${lines}\n`;
    expect((await expectQuick(() => wrongs(text), 4000)).length).toBeGreaterThan(0);
  });
});

describe('texts made of random pieces', () => {
  const PIECES = [
    'motion', 'packet', 'icon', 'at', 'step', 'send', 'play', 'set', 'show', 'hide', 'on', 'animate', 'scene', 'loop', 'm', 'p', 'a', 'b', 'a -> b', '->', ',', ':', '[', ']', '{', '}', '%', '50%', '0%', '1s', '600ms', '-1s', '1e999', 'NaN',
    'scale: 1', 'over: 1s', 'delay: 2', 'with: draw', 'ease: [0, 1, 1, 0]', 'fill: red', 'dash: [4, 2]', 'color', 'constructor', '__proto__', '"', '"x"', '"<svg/>"', '\\', '\n', '\n', '\n  ', '\n    ', '\n      ', '\n        ', ' ', ' ', ' ', '\0', '\u202e', '\ud800',
  ];
  const HEADS = ['flow format 2', 'architecture format 2', 'state format 2', 'er format 2', 'class format 2', 'sequence format 2', 'mindmap format 2', 'gantt format 2', 'pages [format: 2]', 'flow'];
  const STARTS = ['', 'animate\n  step\n    ', 'motion m 1s\n  ', 'packet p\nanimate\n  step a\n    send p a -> b\n      '];

  it('are read, or refused with an error in its place, and are the same after writing them', () => {
    const random = randomFrom(20261225);
    const pick = (list: readonly string[]): string => list[random(list.length)] ?? '';
    for (let n = 0; n < 5000; n++) {
      const text = `${pick(HEADS)}\n${pick(STARTS)}${Array.from({ length: 1 + random(20) }, () => pick(PIECES) + pick(['', ' '])).join('')}`;
      const { data, errors } = parseOak(text);
      const last = text.split('\n').length;
      for (const { line, message } of errors) {
        expect(line >= 1 && line <= last, text).toBe(true);
        expect(message, text).not.toContain(dslTexts().index.internalError(''));
      }
      if (errors.length > 0) continue;
      expect(parseOak(toOak(data)), text).toMatchObject({ data, errors: [] });
      try {
        checkDiagram(data);
      } catch (error) {
        expect(error, text).toBeInstanceOf(ZodError);
      }
    }
  });
});
