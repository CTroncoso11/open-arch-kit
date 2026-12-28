import { mkdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { isObject } from '../../src/model/index.js';
import { addUsage, NO_USAGE, type Usage } from '../../src/assist/chat.js';
import { costOf } from '../../src/assist/prices.js';
import { loadSource } from '../../src/source.js';
import { ROOT } from '../browser-lab.js';
import { after } from './after.js';
import { before } from './before.js';
import { REQUESTS, type EvalRequest } from './requests.js';
import type { Side } from './side.js';

/* The same requests to the assistant of before and of now, with a real model. It costs money: it needs a key, and stops at `--max-usd`. */

const USAGE = 'ANTHROPIC_API_KEY=… npm run eval:assist -- [names…] [--side before|after] [--model id] [--max-usd 3]';
const OUT = join(ROOT, 'out', 'assist-eval');
const AT_ONCE = 4;
const SIDES: Readonly<Record<string, Side>> = { before, after };

interface Mark {
  side: string;
  name: string;
  /** What is wrong; undefined when it did what was asked. */
  wrong: string | undefined;
  usage: Usage;
  usd: number;
  steps: number;
  ms: number;
}

async function markOf(sideName: string, side: Side, request: EvalRequest, key: string, model: string): Promise<Mark> {
  const started = performance.now();
  const mark = (wrong: string | undefined, usage = NO_USAGE, steps = 0): Mark => ({ side: sideName, name: request.name, wrong, usage, usd: costOf(model, usage) ?? 0, steps, ms: performance.now() - started });
  try {
    const { text, answer, changed, usage, steps } = await side(request, { key, model });
    writeFileSync(join(OUT, `${request.name}.${sideName}.oak`), text);
    const [doc, old] = [text, request.text].map((source) => (source === '' ? {} : loadSource(source, 'oak').data));
    if (!isObject(doc) || !isObject(old)) return mark('the file cannot be read', usage, steps);
    return mark(request.wrong({ text, doc, before: old, answer, changed }), usage, steps);
  } catch (error) {
    return mark(error instanceof Error ? error.message : String(error));
  }
}

const sum = (marks: readonly Mark[], of: (mark: Mark) => number): number => marks.reduce((total, mark) => total + of(mark), 0);

function line(side: string, marks: readonly Mark[]): string {
  const usage = marks.reduce((total, mark) => addUsage(total, mark.usage), NO_USAGE);
  const right = marks.filter((mark) => mark.wrong === undefined).length;
  const each = (value: number): number => value / Math.max(1, marks.length);
  return `| ${side} | ${right} / ${marks.length} | $${each(sum(marks, (mark) => mark.usd)).toFixed(4)} | ${(each(sum(marks, (mark) => mark.ms)) / 1000).toFixed(1)} s | ${each(sum(marks, (mark) => mark.steps)).toFixed(1)} | ${usage.input + usage.cacheWrite} | ${usage.cacheRead} | ${usage.output} |`;
}

async function main(): Promise<number> {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: { side: { type: 'string' }, model: { type: 'string', default: 'claude-sonnet-5-6' }, 'max-usd': { type: 'string', default: '3' } } });
  const key = process.env.ANTHROPIC_API_KEY;
  const most = Number(values['max-usd']);
  const sides = Object.entries(SIDES).filter(([name]) => values.side === undefined || name === values.side);
  const requests = REQUESTS.filter(({ name }) => positionals.length === 0 || positionals.includes(name));
  if (!key || !(most > 0) || sides.length === 0 || requests.length === 0) {
    console.error(USAGE);
    return 2;
  }
  mkdirSync(OUT, { recursive: true });
  const left = requests.flatMap((request) => sides.map(([name, side]) => ({ name, side, request })));
  const marks: Mark[] = [];
  const work = async (): Promise<void> => {
    for (let next = left.shift(); next; next = left.shift()) {
      if (sum(marks, (mark) => mark.usd) >= most) return void left.unshift(next);
      const mark = await markOf(next.name, next.side, next.request, key, values.model);
      marks.push(mark);
      console.log(`${mark.wrong === undefined ? 'ok  ' : 'BAD '} ${mark.side.padEnd(6)} ${mark.name.padEnd(22)} $${mark.usd.toFixed(4)} ${(mark.ms / 1000).toFixed(1)} s${mark.wrong === undefined ? '' : `  ${mark.wrong}`}`);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  const table = ['| | right | cost of one | time of one | steps | tokens read | from cache | written |', '|---|---|---|---|---|---|---|---|', ...sides.map(([name]) => line(name, marks.filter((mark) => mark.side === name)))].join('\n');
  writeFileSync(join(OUT, 'report.md'), `${values.model}\n\n${table}\n\n${marks.map((mark) => `- ${mark.name} (${mark.side}): ${mark.wrong ?? 'ok'}`).sort().join('\n')}\n`);
  console.log(`\n${table}\n\nspent $${sum(marks, (mark) => mark.usd).toFixed(3)}${left.length > 0 ? `, ${left.length} not run: it reached the most` : ''}\n${relative(ROOT, join(OUT, 'report.md')).replaceAll('\\', '/')}`);
  return 0;
}

process.exitCode = await main();
