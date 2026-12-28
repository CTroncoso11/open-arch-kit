import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pageBundle, ROOT } from '../browser-lab.js';
import { FakeModel } from './assistant/model.js';
import { diskOf, STORIES, type Story } from './assistant/stories.js';
import { Talk } from './assistant/talk.js';
import { casesFrom, openBrowser, type CaseGroup, type Mismatch, type ReviewCheck } from './lib.js';
import { builtEditor, openEditor } from './real-use/editor.js';
import type { Seat } from './real-use/person.js';
import { AT_ONCE, inLanes, seatsOf, sit, type Place, type UseCase } from './real-use/visit.js';

const FILE = 'review.oak';

async function live(id: string, story: Story, seat: Seat, place: Place): Promise<Mismatch | undefined> {
  const folder = join(place.review.dir, 'files', `${story.name}-${seat.screen}-${seat.lang}`);
  const [editor, model] = await Promise.all([openEditor(place.web, folder), FakeModel.open(story.script)]);
  try {
    writeFileSync(join(folder, FILE), story.file);
    return await sit(id, story.name, seat, folder, FILE, place, async (person) => {
      const talk = new Talk(person, model);
      await person.page.goto(editor.url);
      await person.openFile();
      await talk.connect();
      await story.live(talk, model, diskOf(join(folder, FILE)));
      if (model.heard.length < story.script.length) model.problems.push(`only ${model.heard.length} of ${story.script.length} requests came`);
      for (const got of model.problems) person.problems.push({ what: 'the service of the model complains', expected: 'nothing', got });
      await person.look();
    });
  } finally {
    await Promise.all([editor.close(), model.close()]);
  }
}

export const check: ReviewCheck = {
  name: 'assistant',
  about: 'A person can work with the assistant, also when the model or the line fails.',
  async run(review) {
    const [browser, web, measures] = await Promise.all([openBrowser(review), builtEditor(), pageBundle(join(ROOT, 'scripts', 'review', 'real-use', 'measure-page.ts'))]);
    const place: Place = { review, browser, web, measures };
    const groups = STORIES.map((story, at): CaseGroup<UseCase> => ({
      name: story.name,
      ...casesFrom(seatsOf(at, review.isLong).map((seat, index) => ({ case: `${story.name}:${index}`, ...seat }))),
      canShrink: false,
      test: ({ case: id, ...seat }) => live(id, story, seat, place),
    }));
    await inLanes(groups.map((group) => () => review.each(group)), AT_ONCE);
  },
};
