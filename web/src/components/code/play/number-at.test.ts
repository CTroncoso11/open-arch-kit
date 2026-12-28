import { describe, expect, it } from 'vitest';
import { parseOak } from 'oak-format/engine/dsl/index.js';
import { isObject } from 'oak-format/engine/model/model.js';
import { isPagesDoc } from 'oak-format/engine/model/pages.js';
import { parseDiagram } from 'oak-format/engine/render/index.js';
import { EXAMPLES } from './test/examples';
import { numberAt, writeNumber, type NumberAtCaret } from './number-at';

/** The number where `|` is. */
function at(marked: string): NumberAtCaret | undefined {
  const offset = marked.indexOf('|');
  return numberAt(marked.replace('|', ''), offset);
}

const HEAD = `architecture right format 3
motion latido 600ms [burst: 14]
  at 0% [scale: 1]
  at 40% [scale: 1.1, rotate: -6]
  at 60% [x: 6]
packet p "P 20" [size: 18]
api "API 7" [latido: 1]
base "Base"
`;
const inFile = (rest: string): NumberAtCaret | undefined => at(`${HEAD}${rest}`);
const send = (attrs: string): NumberAtCaret | undefined => inFile(`animate\n  step\n    send p api -> base [${attrs}]\n`);

const EVERY_NUMBER = /-?\d+(?:\.\d+)?(?:ms|s|%)?/g;

describe('the number under the caret', () => {
  it.each([
    ['over: 30|0ms', { value: 300, unit: 'ms', label: 'Dura', min: 100, max: 3000, step: 50 }],
    ['delay: |1.5s', { value: 1500, unit: 'ms', label: 'Espera', min: 0, max: 3000, step: 50 }],
    ['every: 250ms|', { value: 250, unit: 'ms', label: 'Entre uno y otro', min: 50 }],
    ['count: 3|', { value: 3, unit: '', label: 'Cuántos', min: 1, max: 5, step: 1 }],
    ['count: 40|', { value: 40, min: 1, max: 40 }],
    ['over: 20s|', { value: 20_000, max: 20_000 }],
    ['over: 1333ms|', { value: 1333, step: 1 }],
  ])('of a send [%s]', (attrs, expected) => {
    expect(send(attrs)).toMatchObject({ ...expected, play: { kind: 'step', index: 0 } });
  });

  it.each([
    ['animate 8|s\n  step api\n', { value: 8000, label: 'Todo dura', play: { kind: 'animation' } }],
    ['animate\n  step api : "Paso 5" hold 2|s\n', { value: 2000, label: 'El paso dura', play: { kind: 'step', index: 0 } }],
    ['animate\n  step\n    play latido on api [times: 2|]\n', { value: 2, label: 'Veces', max: 5 }],
    ['animate\n  step\n    play latido on api [over: 50|ms]\n', { value: 50, min: 100 }],
    ['animate\n  step\n    set api [weight: 2.5|, over: 300ms]\n', { value: 2.5, label: 'Grosor', min: 0.5, max: 8, step: 0.5 }],
    ['animate\n  step\n    set api [opacity: 0.45|]\n', { value: 0.45, min: 0, max: 1, step: 0.05 }],
    ['animate\n  step\n    camera api [zoom: 2|]\n', { value: 2, label: 'Acerca', min: 1, max: 4 }],
    ['animate\n  step\n    show api\n      hide base [delay: 700|ms]\n', { value: 700, play: { kind: 'step', index: 0 } }],
    ['scenario a\n  step\n    send p api -> base\n  step hold 1|s\n    hide base\n', { value: 1000, play: { kind: 'case', id: 'a', from: 1 } }],
    ['on tap api\n  hide base [over: 0|ms]\n', { value: 0, min: 0, play: { kind: 'tap', on: 'api' } }],
    ['api -> base : 5 [latency: 40|ms]\n', { value: 40, unit: 'ms', label: 'Tarda', min: 0, max: 1000, step: 10 }],
    ['api -> base [carry: p, every: 800|ms]\n', { value: 800, min: 200 }],
    ['trace "x" [limit: 200|ms]\n  api -> base\n', { value: 200, label: 'Como mucho' }],
    ['cola "Cola" [rotate: 6|, radius: 12]\n', { value: 6, label: 'Giro', min: -45, max: 45, step: 1 }],
    ['cola "Cola" [rotate: 6, radius: 12|]\n', { value: 12, label: 'Esquinas', max: 32 }],
    ['cola "Cola" [shadow: soft, shadowBlur: 60|]\n', { value: 60, max: 60 }],
    ['cola "Cola" [fontSize: 14|]\n', { value: 14, min: 8 }],
    ['style .viva [headSize: 1.2|, weight: 2]\n', { value: 1.2, step: 0.1 }],
    ['shape s rect "S" [width: 90, height: 40, radius: 100|] @ 1,1\n', { value: 100, max: 100 }],
  ])('%s', (rest, expected) => {
    expect(inFile(rest)).toMatchObject(expected);
  });

  it('of an animation: its length, its sparks, its points and what they change', () => {
    expect(at(HEAD.replace('600ms', '60|0ms'))).toMatchObject({ value: 600, label: 'Una vuelta', min: 100, max: 3000, line: 2 });
    expect(at(HEAD.replace('14]', '14|]'))).toMatchObject({ value: 14, min: 4, max: 40, step: 1 });
    expect(at(HEAD.replace('1.1,', '1.1|,'))).toMatchObject({ value: 1.1, min: 0.5, max: 2, step: 0.05, label: 'Tamaño' });
    expect(at(HEAD.replace('-6]', '-6|]'))).toMatchObject({ value: -6, min: -45, step: 1 });
    expect(at(HEAD.replace('18]', '18|]'))).toMatchObject({ value: 18, min: 10, max: 50 });
  });

  it('a point stays between those at its sides', () => {
    expect(at(HEAD.replace('40%', '40|%'))).toMatchObject({ value: 40, unit: '%', label: 'Cuadro', min: 5, max: 55, step: 5 });
    expect(at(HEAD.replace('60%', '6|0%'))).toMatchObject({ min: 45, max: 100 });
    const near = HEAD.replace('40%', '59.5%').replace('59.5%', '59.5|%');
    expect(at(near)).toMatchObject({ value: 59.5, max: 59.5 });
  });

  it('is told with all its word', () => {
    const text = `${HEAD}animate\n  step\n    hide api [over:300ms, delay: 1.5s]\n`;
    const found = numberAt(text, text.indexOf('300ms') + 1);
    expect(text.slice(found?.from, found?.to)).toBe('300ms');
  });

  it.each(['api "API 7|"', 'packet p "P 20|"', 'motion lati|do', 'architecture right format 3|'])('is nothing in %s', (marked) => {
    expect(at(HEAD.replace(marked.replace('|', ''), marked))).toBeUndefined();
  });

  it('is nothing in the data of the file, in a body or in a comment', () => {
    expect(inFile('scenario a\n  data stock: 3|\n  step api\n')).toBeUndefined();
    expect(inFile('body b json """\n  over: 300|ms\n"""\n')).toBeUndefined();
    expect(inFile('# over: 300|ms\n')).toBeUndefined();
    expect(inFile('cola "Cola" [w: 200|]\n')).toBeUndefined();
    expect(inFile('dataset d\n  columns id number, size number\n  row 1, 3|\nanimate\n  step\n    insert d [id: 1, size: 20]\n')).toBeUndefined();
    expect(numberAt('', 0)).toBeUndefined();
    expect(numberAt('nada', 99)).toBeUndefined();
  });

  it('is found in each page, and plays only in the one that is shown', () => {
    const text = 'pages "T" [format: 2]\n  page a "A"\n    flow\n    x -> y\n    animate\n      step x hold 1s\n  page b "B"\n    flow\n    x -> y\n    animate\n      step x hold 3s\n';
    const second = text.indexOf('3s');
    expect(numberAt(text, text.indexOf('1s'))?.play).toEqual({ kind: 'step', index: 0 });
    expect(numberAt(text, second)).toMatchObject({ value: 3000 });
    expect(numberAt(text, second)?.play).toBeUndefined();
    expect(numberAt(text, second, 'b')?.play).toEqual({ kind: 'step', index: 0 });
  });
});

describe('the text of a number', () => {
  const time: Pick<NumberAtCaret, 'value' | 'unit' | 'min' | 'max' | 'step'> = { value: 300, unit: 'ms', min: 100, max: 3000, step: 50 };
  it.each([
    [time, 500, '500ms'],
    [time, 1500, '1.5s'],
    [time, 2000, '2s'],
    [time, 1255, '1255ms'],
    [time, 9999, '3s'],
    [time, -5, '100ms'],
    [time, Number.NaN, '300ms'],
    [{ ...time, unit: '%' as const, min: 0, max: 100, step: 5 }, 50, '50%'],
    [{ ...time, unit: '' as const, min: 0.5, max: 2, step: 0.05 }, 1.2000000000000002, '1.2'],
    [{ ...time, unit: '' as const, min: -45, max: 45, step: 1 }, -0.2, '0'],
    [{ ...time, unit: '' as const, min: 1, max: 5, step: 1 }, 2.6, '3'],
  ])('%o, %d: %s', (range, value, text) => {
    expect(writeNumber(range, value)).toBe(text);
  });

  it.each(EXAMPLES)('%s: every number takes its limits, and the file is still right', (_, text) => {
    for (const { index } of text.matchAll(EVERY_NUMBER)) {
      const found = numberAt(text, index);
      if (!found) continue;
      for (const value of [found.min, found.max, (found.min + found.max) / 2]) {
        const written = writeNumber(found, value);
        const next = `${text.slice(0, found.from)}${written}${text.slice(found.to)}`;
        const { data, errors } = parseOak(next);
        expect(errors, `${found.label} ${written}`).toEqual([]);
        if (!(isObject(data) && isPagesDoc(data))) expect(() => parseDiagram(data), `${found.label} ${written}`).not.toThrow();
        const again = numberAt(next, found.from);
        expect(again?.to).toBe(found.from + written.length);
        expect(again?.value).toBeGreaterThanOrEqual(found.min);
        expect(again?.value).toBeLessThanOrEqual(found.max);
      }
    }
  });

  it('finds many in the real files', () => {
    const count = EXAMPLES.flatMap(([, text]) => [...text.matchAll(EVERY_NUMBER)].flatMap(({ index }) => numberAt(text, index) ?? [])).length;
    expect(count).toBeGreaterThan(150);
  });
});
