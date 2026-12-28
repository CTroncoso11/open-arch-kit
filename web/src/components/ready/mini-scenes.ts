/* The small drawings of the cards: boxes, dots that go from one to another, and boxes that change. Times go from 0 to 100. */

export type Tone = 'go' | 'good' | 'bad' | 'warm';
type Point = readonly [x: number, y: number];

export interface Hop {
  from: number;
  to: number;
  at: readonly [start: number, end: number];
  tone: Tone;
}

export interface Turn {
  box: number;
  at: readonly [start: number, end: number];
  tone?: Tone;
  move?: 'shake' | 'leave';
}

export interface Mini {
  /** The centre of each box, in a drawing of 96 × 56. */
  boxes: readonly Point[];
  lines: readonly (readonly [from: number, to: number])[];
  hops: readonly Hop[];
  turns: readonly Turn[];
  ms: number;
}

const PAIR: readonly Point[] = [[20, 28], [76, 28]];
const ROW: readonly Point[] = [[14, 28], [48, 28], [82, 28]];
const FORK: readonly Point[] = [[14, 28], [46, 28], [82, 14], [82, 42]];
const FAN: readonly Point[] = [[12, 28], [42, 28], [82, 10], [82, 28], [82, 46]];

const hop = (from: number, to: number, start: number, end: number, tone: Tone = 'go'): Hop => ({ from, to, at: [start, end], tone });
const turn = (box: number, start: number, end: number, tone?: Tone, move?: Turn['move']): Turn => ({ box, at: [start, end], ...(tone ? { tone } : {}), ...(move ? { move } : {}) });

export const MINIS: Readonly<Record<string, Mini>> = {
  caido: { boxes: PAIR, lines: [[0, 1]], hops: [hop(0, 1, 5, 25), hop(1, 0, 30, 50, 'bad'), hop(0, 1, 62, 80)], turns: [turn(1, 25, 58, 'bad', 'shake'), turn(1, 60, 96, 'good')], ms: 3000 },
  aprobado: { boxes: PAIR, lines: [[0, 1]], hops: [hop(0, 1, 5, 38), hop(1, 0, 46, 78, 'good')], turns: [turn(1, 40, 96, 'good'), turn(0, 78, 96, 'good')], ms: 2400 },
  trafico: { boxes: PAIR, lines: [[0, 1]], hops: [0, 9, 18, 27, 36, 45, 54].map((at) => hop(0, 1, at + 2, at + 26)), turns: [turn(1, 40, 90, 'warm', 'shake')], ms: 2400 },
  nueva: { boxes: PAIR, lines: [[0, 1]], hops: [hop(0, 1, 60, 84)], turns: [turn(1, 12, 38, undefined, 'leave'), turn(1, 42, 96, 'good')], ms: 2600 },
  reintentos: { boxes: ROW, lines: [[0, 1], [1, 2]], hops: [hop(0, 1, 2, 14), hop(1, 2, 15, 26), hop(1, 2, 42, 53), hop(1, 2, 72, 83)], turns: [turn(2, 26, 38, 'bad', 'shake'), turn(2, 53, 65, 'bad', 'shake'), turn(2, 83, 98, 'good')], ms: 3400 },
  circuito: { boxes: ROW, lines: [[0, 1], [1, 2]], hops: [hop(0, 1, 2, 14), hop(1, 2, 15, 27), hop(0, 1, 44, 56), hop(1, 0, 58, 70, 'bad')], turns: [turn(2, 27, 78, 'bad', 'shake'), turn(1, 40, 78, 'warm'), turn(2, 80, 98, 'good')], ms: 3200 },
  cache: { boxes: FORK, lines: [[0, 1], [1, 2], [1, 3]], hops: [hop(0, 1, 2, 14), hop(1, 3, 15, 34), hop(3, 1, 35, 52, 'good'), hop(0, 1, 62, 70), hop(2, 1, 71, 78, 'good'), hop(1, 0, 79, 87, 'good')], turns: [turn(2, 52, 98, 'good')], ms: 3200 },
  cola: { boxes: FORK, lines: [[0, 1], [1, 2], [1, 3]], hops: [hop(0, 1, 2, 14), hop(0, 1, 8, 20), hop(0, 1, 14, 26), hop(1, 2, 32, 46), hop(1, 2, 52, 66), hop(1, 3, 72, 88, 'bad')], turns: [turn(1, 14, 60, 'warm'), turn(3, 88, 98, 'bad')], ms: 3200 },
  reparto: { boxes: FAN, lines: [[0, 1], [1, 2], [1, 3], [1, 4]], hops: [hop(0, 1, 2, 12), hop(1, 2, 13, 26), hop(1, 3, 28, 41), hop(1, 4, 43, 56), hop(1, 2, 64, 77), hop(1, 4, 79, 92)], turns: [turn(3, 58, 98, 'bad')], ms: 3200 },
  limite: { boxes: ROW, lines: [[0, 1], [1, 2]], hops: [hop(0, 1, 2, 13), hop(1, 2, 14, 25), hop(0, 1, 22, 33), hop(1, 2, 34, 45), hop(0, 1, 52, 63), hop(1, 0, 66, 78, 'bad')], turns: [turn(1, 63, 90, 'bad')], ms: 3000 },
};

const FILL: Readonly<Record<Tone, string>> = { go: '#ed5119', good: '#3e8a2c', bad: '#b23a48', warm: '#e06a10' };
const PAPER: Readonly<Record<Tone, string>> = { go: '#ffffff', good: '#e6f4df', bad: '#fbe3e6', warm: '#ffe2c2' };
export const toneOf = (tone: Tone): string => FILL[tone];

/** The rules that play it without end: `name-b0` for the first box, `name-h0` for the first dot. */
export function miniCss({ boxes, hops, turns, ms }: Mini, name: string): string {
  const rule = (id: string, frames: string): string => `@keyframes ${name}-${id}{${frames}}.${name}-${id}{animation:${name}-${id} ${ms}ms linear infinite both}`;
  const dots = hops.map(({ from, to, at: [start, end] }, i) => {
    const [a, b] = [boxes[from] ?? [0, 0], boxes[to] ?? [0, 0]];
    const there = `translate:${b[0] - a[0]}px ${b[1] - a[1]}px`;
    return rule(`h${i}`, `0%,${start}%{translate:0 0;opacity:0}${start + 0.5}%{translate:0 0;opacity:1}${end}%{${there};opacity:1}${end + 0.5}%,100%{${there};opacity:0}`);
  });
  const looks = boxes.map((_, box) => {
    const own = turns.filter((t) => t.box === box);
    if (own.length === 0) return '';
    const still = 'fill:#fff;stroke:#7a3b1c;translate:0 0;opacity:1';
    const frames = own.flatMap(({ at: [start, end], tone, move }) => {
      const paint = tone ? `fill:${PAPER[tone]};stroke:${FILL[tone]}` : 'fill:#fff;stroke:#7a3b1c';
      const at = (place: number, x: number): string => `${start + (end - start) * place}%{${paint};translate:${x}px 0;opacity:1}`;
      if (move === 'leave') return [`${start}%{${still}}`, `${start + 12}%,${end - 1}%{${paint};translate:0 26px;opacity:0}`, `${end}%{${paint};translate:0 0;opacity:0}`];
      return [`${start}%{${still}}`, at(0.04, 0), ...(move === 'shake' ? [at(0.12, -3), at(0.22, 3), at(0.32, -3), at(0.42, 3), at(0.5, 0)] : []), at(1, 0), `${Math.min(100, end + 1)}%{${still}}`];
    });
    return rule(`b${box}`, `0%{${still}}${frames.join('')}100%{${still}}`);
  });
  return [...dots, ...looks].join('');
}
