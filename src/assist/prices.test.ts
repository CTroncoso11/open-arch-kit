import { describe, expect, it } from 'vitest';
import { costOf } from './prices.js';

const MILLION = 1_000_000;
const usage = { input: MILLION, output: MILLION, cacheRead: MILLION, cacheWrite: MILLION };

describe('costOf', () => {
  it('counts each kind of token at its list price', () => {
    expect(costOf('claude-sonnet-5-6', usage)).toBeCloseTo(2 + 10 + 0.1 + 2.5);
    expect(costOf('claude-opus-5-6', usage)).toBeCloseTo(4 + 20 + 0.2 + 5);
  });

  it('knows that Haiku costs more after 100,000 tokens of request, those of the cache too', () => {
    expect(costOf('claude-haiku-5-5', { input: 40_000, output: 0, cacheRead: 60_000, cacheWrite: 0 })).toBeCloseTo(0.0046);
    expect(costOf('claude-haiku-5-5', { input: 40_000, output: 0, cacheRead: 60_001, cacheWrite: 0 })).toBeCloseTo(0.023);
  });

  it('believes the service first, and does not guess the others', () => {
    expect(costOf('claude-sonnet-5-6', { ...usage, cost: 0 })).toBe(0);
    expect(costOf('gpt-x', usage)).toBeUndefined();
    expect(costOf('toString', usage)).toBeUndefined();
  });
});
