import { describe, expect, it } from 'vitest';
import { EXAMPLES, lineWith } from './test/examples';
import { playLinesOf } from './play-lines';

const example = (name: string): string => EXAMPLES.find(([file]) => file === name)?.[1] ?? '';

const DOC = `architecture right format 3
style .late [motion: respira]
motion latido 400ms
  at 0% [scale: 1]
  at 50% [scale: 1.1]
motion respira 2s
  at 0% [opacity: 1]
  at 50% [opacity: 0.5]
motion sola 1s
  at 0% [x: 0]
packet p "P"
api "API" [class: late]
base "Base"
api -> base : animate

animate scene loop
  # step de mentira
  step api : "step b"
    play latido on api
  step base hold 1s

scenario bien "Bien"
  data stock: 3
  step : "Compra"
    send p api -> base
  step : "Fin"
scenario vacio
on tap api [hint: ring]
  hide base
`;

describe('the lines that can be played', () => {
  it('are those of the animation, its steps, the cases, the taps and the animations in use', () => {
    const line = (words: string, from?: number): number => lineWith(DOC, words, from);
    expect([...playLinesOf(DOC)].sort(([a], [b]) => a - b)).toEqual([
      [line('motion latido'), { kind: 'motion', name: 'latido' }],
      [line('motion respira'), { kind: 'motion', name: 'respira' }],
      [line('animate scene'), { kind: 'animation' }],
      [line('step api'), { kind: 'step', index: 0 }],
      [line('step base'), { kind: 'step', index: 1 }],
      [line('scenario bien'), { kind: 'case', id: 'bien' }],
      [line('"Compra"'), { kind: 'case', id: 'bien', from: 0 }],
      [line('"Fin"'), { kind: 'case', id: 'bien', from: 1 }],
      [line('on tap'), { kind: 'tap', on: 'api' }],
    ]);
  });

  it('the pulse has no steps to start from', () => {
    const lines = playLinesOf('flow\na -> b\nanimate pulse\n  step a\n  step b\n');
    expect([...lines]).toEqual([[3, { kind: 'animation' }]]);
  });

  it('what is written with `set` is one thing in one line', () => {
    expect([...playLinesOf('flow\na -> b\nset animate: {steps: [{ids: [a]}, {ids: [b]}]}\n')]).toEqual([[3, { kind: 'animation' }]]);
  });

  it('a file with pages has those of the page that is shown, and its shared animations', () => {
    const PAGES = `pages "Todo" [format: 2]
  motion latido 400ms
    at 0% [scale: 1]
  motion propio 400ms
    at 0% [scale: 1]
  page uno "Uno"
    architecture right
    motion propio 1s
      at 0% [x: 1]
    api "API" [motion: propio]
    animate
      step api
  page dos "Dos"
    architecture right
    base "Base" [motion: latido]
    otra "Otra" [motion: propio]
    animate
      step base
      step otra
  page tres "Tres" [file: "otro.oak"]
`;
    const kinds = (page?: string): [number, string][] => [...playLinesOf(PAGES, page)].map(([line, { kind }]): [number, string] => [line, kind]).sort(([a], [b]) => a - b);
    expect(kinds()).toEqual([[8, 'motion'], [11, 'animation'], [12, 'step']]);
    expect(kinds('uno')).toEqual(kinds());
    expect(kinds('dos')).toEqual([[2, 'motion'], [4, 'motion'], [17, 'animation'], [18, 'step'], [19, 'step']]);
    expect(kinds('tres')).toEqual([]);
  });

  it.each(EXAMPLES)('%s: each line says what it plays', (_, text) => {
    const words = { animation: 'animate', step: 'step', case: /^(scenario|step)$/, motion: 'motion', tap: 'on' };
    const lines = text.split('\n');
    for (const [line, { kind }] of playLinesOf(text)) expect(lines[line - 1]?.trim().split(' ')[0]).toMatch(words[kind]);
  });

  it('counts the steps and the cases of a real file', () => {
    const count = (name: string, kind: string): number => [...playLinesOf(example(name)).values()].filter((target) => target.kind === kind).length;
    expect(count('incidente-con-alarma.oak', 'step')).toBe(5);
    expect(count('incidente-con-alarma.oak', 'motion')).toBe(3);
    expect(count('compra-con-escenarios.oak', 'case')).toBe(9);
    expect(count('secuencia-con-cuerpos.oak', 'tap')).toBe(1);
  });

  it('a text that is half written, or that is not .oak, gives what can be read', () => {
    expect(playLinesOf('').size).toBe(0);
    expect(playLinesOf('{"type": "flow"}').size).toBe(0);
    const [, text] = EXAMPLES.find(([file]) => file === 'compra-con-escenarios.oak') ?? ['', ''];
    for (let end = 0; end < text.length; end += 37) expect(() => playLinesOf(text.slice(0, end))).not.toThrow();
    const broken = DOC.replace('step base hold 1s', 'step base hold nunca');
    expect(playLinesOf(broken).get(lineWith(broken, 'step api'))).toEqual({ kind: 'step', index: 0 });
  });
});
