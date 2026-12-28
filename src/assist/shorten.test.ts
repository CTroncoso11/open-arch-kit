import { describe, expect, it } from 'vitest';
import { PNG } from '../test-utils/assist-chat.js';
import type { Part, Turn } from './chat.js';
import { LONG_TALK_LETTERS, shortened } from './shorten.js';

const LONG = 'x'.repeat(8_000);
const text = (said: string): Part => ({ type: 'text', text: said });
const step = (n: number, parts: Part[] = [text(`${n} ${LONG}`)], raw: unknown = { content: null, reasoning_content: 'plain' }): Turn[] => [
  { role: 'assistant', text: '', calls: [{ id: `c${n}`, name: 'read', input: {} }], raw },
  { role: 'tools', answers: [{ id: `c${n}`, parts }] },
];
const talk = (count: number, raw?: unknown): Turn[] => [{ role: 'user', parts: [text('file'), PNG] }, ...Array.from({ length: count }, (_, n) => step(n, undefined, raw)).flat()];

describe('a long conversation', () => {
  it('is left alone until it is long', () => {
    const turns = talk(6);
    expect(shortened(turns)).toBe(turns);
  });

  it('loses its old answers in one go, and not again at the next step', () => {
    const turns = talk(9);
    const once = shortened(turns);
    expect(JSON.stringify(once).length).toBeLessThan(LONG_TALK_LETTERS / 2);
    expect(once[0]).toBe(turns[0]);
    expect(once.filter(({ role }) => role === 'assistant')).toEqual(turns.filter(({ role }) => role === 'assistant'));
    expect(once.slice(-4)).toEqual(turns.slice(-4));
    expect(JSON.stringify(once[2])).toContain('Ask again');
    const more = [...once, ...step(10)];
    expect(shortened(more)).toBe(more);
  });

  it('keeps the last image of the drawing and those of the person', () => {
    const images = [step(20, [PNG]), step(21, [PNG])].flat();
    const [first, ...rest] = talk(9);
    const once = shortened([...(first ? [first] : []), ...images, ...rest]);
    expect(once.map((turn) => (JSON.stringify(turn).includes(PNG.data) ? turn.role : ''))).toEqual(['user', '', '', '', 'tools', ...rest.map(() => '')]);
  });

  it.each([
    ['Claude', [{ type: 'thinking', thinking: '', signature: 'abc' }]],
    ['OpenRouter', { reasoning_details: [{ type: 'reasoning.encrypted', data: 'abc' }] }],
    ['Gemini', { tool_calls: [{ extra_content: { google: { thought_signature: 'abc' } } }] }],
  ])('of %s with signed reasoning is never edited', (_name, raw) => {
    const turns = talk(12, raw);
    expect(shortened(turns)).toBe(turns);
  });
});
