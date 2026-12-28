import { afterEach, describe, expect, it, vi } from 'vitest';
import { NO_USAGE, type Usage } from '../../../../src/assist/chat.ts';
import { spendHint, spendText, spentOf } from './costs';

const LIST: Record<string, number> = { known: 0.0123, cheap: 0.0002, dear: 1.234 };
vi.mock('../../../../src/assist/prices.ts', () => ({ costOf: (model: string, usage: Usage) => usage.cost ?? LIST[model] }));

afterEach(() => vi.restoreAllMocks());

const used = (model: string, usage: Partial<Usage> = {}) => ({ model, usage: { ...NO_USAGE, input: 1000, output: 200, ...usage } });
const text = (...entries: ReturnType<typeof used>[]): string | undefined => {
  const spent = spentOf(entries);
  return spent && spendText(spent).replace(/\s/g, ' ');
};

describe('what a conversation takes', () => {
  it('is nothing before a model answers', () => {
    expect(spentOf([])).toBeUndefined();
    expect(spentOf([{ model: 'known', usage: NO_USAGE }])).toBeUndefined();
  });

  it('is said in tokens, and in dollars when the price is known', () => {
    expect(text(used('known'))).toBe('1,2 mil tokens · US$0,012');
    expect(text(used('strange'))).toBe('1,2 mil tokens');
    expect(text(used('strange', { cost: 0.5 }))).toBe('1,2 mil tokens · US$0,50');
    expect(text(used('cheap'))).toBe('1,2 mil tokens · menos de US$0,001');
    expect(text(used('dear', { input: 45_300 }))).toBe('45,5 mil tokens · US$1,23');
  });

  it('adds all the requests, and says no price when one of them is not known', () => {
    expect(text(used('known'), used('dear'))).toBe('2,4 mil tokens · US$1,25');
    expect(text(used('known'), used('strange'))).toBe('2,4 mil tokens');
  });

  it('keeps what the model read again apart from what is new', () => {
    expect(text(used('known', { input: 2000, cacheWrite: 38_000, output: 2500, cacheRead: 272_000 }))).toBe('42,5 mil tokens nuevos + 272 mil releídos · US$0,012');
  });

  it('explains the numbers', () => {
    const spent = spentOf([used('known', { cacheRead: 5000 })]);
    if (!spent) throw new Error('nothing spent');
    const hint = spendHint(spent, 'answer');
    expect(hint).toContain('Este pedido: el modelo leyó 1000 tokens por primera vez y escribió 200');
    expect(hint).toContain('Así releyó 5000');
    const other = spentOf([used('known')]);
    expect(other && spendHint(other, 'answer')).toContain('no dijo que guardara nada');
    expect(hint).toContain('aproximado');
  });
});
