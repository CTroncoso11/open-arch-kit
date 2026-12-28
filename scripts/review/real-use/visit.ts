import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import type { Browser } from 'playwright';
import type { Lang } from 'oak-format/engine/i18n/lang.js';
import type { Mismatch, Review } from '../lib.js';
import { asMismatch, openWindow, Person, Trouble, type Seat } from './person.js';

/* A person sits in front of a window, and says how it went. */

/** A type and not an interface: a case is JSON. */
export type UseCase = { case: string; screen: Seat['screen']; lang: Lang; theme: Seat['theme'] };

/** Most of the time a window waits for what moves; with too many the slow ones do not end. */
export const AT_ONCE = Math.max(4, Math.min(13, Math.floor(availableParallelism() / 2)));

const LANGS: readonly Lang[] = ['es', 'en'];

/** Mouse and finger. Each idea is made once in each language, and half of all in dark. */
export function seatsOf(at: number, isLong: boolean): Seat[] {
  return (['mouse', 'touch'] as const).flatMap((screen, i) =>
    LANGS.filter((_, k) => isLong || k === (at + i) % 2).map((lang, k): Seat => ({ screen, lang, theme: (Math.floor(at / 2) + i + k) % 2 === 0 ? 'light' : 'dark' })),
  );
}

export interface Place {
  review: Review;
  browser: Browser;
  /** Folder of the built editor. */
  web: string;
  measures: string;
}

const problemsOf = (person: Person): Mismatch[] => [
  ...(person.complaints.length > 0 ? [{ what: 'the page complains in the console', expected: 'nothing', got: person.complaints.join('\n') }] : []),
  ...person.problems.map(asMismatch),
];

/** Opens a window for a person, who goes until the end or until something fails. */
export async function sit(id: string, name: string, seat: Seat, folder: string, file: string, { review, browser, measures }: Place, visit: (person: Person) => Promise<void>): Promise<Mismatch | undefined> {
  const context = await openWindow(browser, seat, measures);
  const page = await context.newPage();
  const person = new Person(page, seat, folder, file);
  try {
    await visit(person);
    const [first, ...rest] = problemsOf(person);
    for (const problem of rest) if (problem.what !== first?.what) review.fault(problem, { case: id, ...seat }, { case: id });
    return first;
  } catch (error) {
    const saved = `${name}-${seat.screen}-${seat.lang}`;
    await page.screenshot({ path: join(review.dir, `${saved}.png`) }).catch(() => undefined);
    writeFileSync(join(review.dir, `${saved}.txt`), await page.locator('body').ariaSnapshot().catch(String));
    const seen = [`screen: ${saved}.png`, ...person.complaints].join('\n');
    if (error instanceof Trouble) return { ...error.mismatch, what: `${name}: ${error.mismatch.what}`, got: `${error.mismatch.got}\n${seen}` };
    const reason = error instanceof Error ? error.message.split('\n').slice(0, 3).join('\n') : String(error);
    const [act, thing] = person.doing;
    return { what: `${name}: a person cannot ${act}`, expected: thing, got: `${reason}\n${seen}` };
  } finally {
    await context.close();
  }
}

export async function inLanes(work: readonly (() => Promise<void>)[], lanes: number): Promise<void> {
  const left = [...work];
  const lane = async (): Promise<void> => {
    for (let next = left.shift(); next; next = left.shift()) await next();
  };
  await Promise.all(Array.from({ length: lanes }, lane));
}
