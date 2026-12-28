import type { Usage } from './chat.js';

/** Dollars for a million tokens. */
interface Price {
  input: number;
  output: number;
  cacheRead: number;
  /** For the five minutes that the assistant asks for. */
  cacheWrite: number;
}

interface ModelPrice extends Price {
  /** Some models cost more when a request is longer than `above` tokens. */
  long?: Price & { above: number };
}

/** The list prices of Anthropic on 2026-12-28, of the models that the assistant offers. */
const PRICES: Readonly<Record<string, ModelPrice>> = {
  'claude-sonnet-5-6': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  'claude-opus-5-6': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125, long: { above: 100_000, input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite: 0.625 } },
};

/** The dollars of a request: what the service said, or the list price of the model; undefined when nobody knows it. */
export function costOf(model: string, usage: Usage): number | undefined {
  if (usage.cost !== undefined) return usage.cost;
  const listed = Object.hasOwn(PRICES, model) ? PRICES[model] : undefined;
  if (listed === undefined) return undefined;
  const { long } = listed;
  const price = long !== undefined && usage.input + usage.cacheRead + usage.cacheWrite > long.above ? long : listed;
  return (usage.input * price.input + usage.output * price.output + usage.cacheRead * price.cacheRead + usage.cacheWrite * price.cacheWrite) / 1_000_000;
}
