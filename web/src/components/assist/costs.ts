import { NO_USAGE, addUsage, type Usage } from '../../../../src/assist/chat.ts';
import { costOf } from '../../../../src/assist/prices.ts';
import { collabTexts } from '../../../../src/i18n/collab.ts';
import { uiLang } from 'oak-format/engine/i18n/lang.js';
import type { AssistEntry } from '../../store/assist';

export interface Spent {
  usage: Usage;
  /** Undefined when the price of some of it is not known. */
  cost: number | undefined;
}

/** What the model read for the first time, as far as the service says. */
const readOf = ({ input, cacheWrite }: Usage): number => input + cacheWrite;
const freshOf = (usage: Usage): number => readOf(usage) + usage.output;
const tokensOf = (usage: Usage): number => freshOf(usage) + usage.cacheRead;

export function spentOf(entries: readonly Pick<AssistEntry, 'model' | 'usage'>[]): Spent | undefined {
  const paid = entries.filter(({ usage }) => tokensOf(usage) > 0);
  if (paid.length === 0) return undefined;
  const costs = paid.map(({ model, usage }) => costOf(model, usage));
  return {
    usage: paid.reduce((sum, { usage }) => addUsage(sum, usage), NO_USAGE),
    cost: costs.reduce((sum, cost) => (sum === undefined || cost === undefined ? undefined : sum + cost), 0),
  };
}

const LEAST = 0.001;
const count = (n: number): string => n.toLocaleString(uiLang());
const short = (n: number): string => n.toLocaleString(uiLang(), { notation: 'compact', maximumFractionDigits: 1 });

function priceText(cost: number): string {
  const t = collabTexts().assist.spend;
  if (cost > 0 && cost < LEAST) return t.almostNothing;
  return t.dollars(cost.toLocaleString(uiLang(), { minimumFractionDigits: 2, maximumFractionDigits: cost < 0.1 ? 3 : 2 }));
}

export function spendText({ usage, cost }: Spent): string {
  const t = collabTexts().assist.spend;
  const fresh = short(freshOf(usage));
  const tokens = usage.cacheRead > 0 ? t.withReread(fresh, short(usage.cacheRead)) : t.tokens(fresh);
  return cost === undefined ? tokens : `${tokens} · ${priceText(cost)}`;
}

/** What the numbers are, for who does not know what a token is. */
export function spendHint({ usage, cost }: Spent, what: 'answer' | 'total'): string {
  const t = collabTexts().assist.spend;
  return [
    t.explain(t[what], count(readOf(usage)), count(usage.output)),
    t.everyStep,
    usage.cacheRead > 0 ? t.reread(count(usage.cacheRead)) : t.notKept,
    cost === undefined ? t.noPrice : t.price,
  ].join(' ');
}
