import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { pageBundle, ROOT } from '../browser-lab.js';
import { casesFrom, openBrowser, type CaseGroup, type Mismatch, type ReviewCheck } from './lib.js';
import { builtEditor, openEditor } from './real-use/editor.js';
import { EXPORTED, type ExportedPage } from './real-use/exported.js';
import { IDEAS, READ_ONLY, type Idea } from './real-use/ideas.js';
import type { Seat } from './real-use/person.js';
import { AT_ONCE, inLanes, seatsOf, sit, type Place, type UseCase } from './real-use/visit.js';

async function useIdea(id: string, idea: Idea, seat: Seat, place: Place): Promise<Mismatch | undefined> {
  const [file = 'review.oak'] = Object.keys(idea.files ?? {});
  const folder = join(place.review.dir, 'files', `${idea.name}-${seat.screen}-${seat.lang}`);
  const editor = await openEditor(place.web, folder);
  try {
    for (const [name, text] of Object.entries(idea.files ?? {})) writeFileSync(join(folder, name), text);
    return await sit(id, idea.name, seat, folder, file, place, async (person) => {
      await person.page.goto(editor.url);
      await idea.make(person);
      await person.look();
      await idea.play?.(person);
      await person.undoAll();
    });
  } finally {
    await editor.close();
  }
}

async function useExported(id: string, exported: ExportedPage, seat: Seat, place: Place): Promise<Mismatch | undefined> {
  const folder = join(place.review.dir, 'files', `${exported.name}-${seat.screen}-${seat.lang}`);
  mkdirSync(folder, { recursive: true });
  const file = await exported.write(folder, seat.lang);
  return sit(id, exported.name, seat, folder, file, place, async (person) => {
    await person.page.goto(pathToFileURL(resolve(file)).href);
    await exported.use(person);
  });
}

export const check: ReviewCheck = {
  name: 'real-use',
  about: 'A person can use what is new in the editor and in the exported page.',
  async run(review) {
    const [browser, web, measures] = await Promise.all([openBrowser(review), builtEditor(), pageBundle(join(ROOT, 'scripts', 'review', 'real-use', 'measure-page.ts'))]);
    const place: Place = { review, browser, web, measures };
    const ways: { name: string; test(id: string, seat: Seat): Promise<Mismatch | undefined> }[] = [
      ...[...IDEAS, READ_ONLY].map((idea) => ({ name: idea.name, test: (id: string, seat: Seat) => useIdea(id, idea, seat, place) })),
      ...EXPORTED.map((page) => ({ name: page.name, test: (id: string, seat: Seat) => useExported(id, page, seat, place) })),
    ];
    const groups = ways.map(({ name, test }, at): CaseGroup<UseCase> => ({
      name,
      ...casesFrom(seatsOf(at, review.isLong).map((seat, index) => ({ case: `${name}:${index}`, ...seat }))),
      canShrink: false,
      test: ({ case: id, ...seat }) => test(id, seat),
    }));
    await inLanes(groups.map((group) => () => review.each(group)), AT_ONCE);
  },
};
