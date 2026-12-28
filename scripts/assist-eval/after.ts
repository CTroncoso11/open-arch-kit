import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exportDiagram } from '../../src/api.js';
import { ask, type AskDeps } from '../../src/assist/ask.js';
import type { Chat, ImagePart } from '../../src/assist/chat.js';
import { guideBook } from '../../src/assist/guide-book.js';
import { chatWith } from '../../src/assist/providers.js';
import { validateSource } from '../../src/assist/validate.js';
import { guideText } from '../../src/guide.js';
import { nodeIconCatalog } from 'oak-format/engine/icon-libs.js';
import { viewBoxes } from '../../src/mcp/boxes.js';
import { describeIconMatches, findIconsFor } from '../../src/mcp/find-icons.js';
import { loadSource } from '../../src/source.js';
import type { Side } from './side.js';

/* The assistant of now, with what the browser gives it done by Node. */

async function look(text: string): Promise<ImagePart> {
  const dir = mkdtempSync(join(tmpdir(), 'oak-eval-'));
  try {
    const { png } = await exportDiagram(loadSource(text, 'oak').data, dir, 'eval', ['png'], { scale: 1 });
    if (!png) throw new Error('There is no picture.');
    return { type: 'image', media: 'image/png', data: png.toString('base64') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export const depsWith = (chat: Chat): AskDeps => ({
  chat,
  guide: async () => guideBook('oak', guideText('dsl')),
  validate: validateSource,
  boxes: viewBoxes,
  icons: () => nodeIconCatalog,
  find: async (words) => describeIconMatches(findIconsFor(words)),
  look,
  author: { name: 'eval', agent: true },
  now: () => new Date().toISOString(),
});

export const after: Side = async ({ text, prompt, selection = [], past = [] }, { key, model }) => {
  const service = chatWith({ provider: 'anthropic', model, key, baseUrl: '', fetch: (input, init) => fetch(input, init) });
  let steps = 0;
  const chat: Chat = (request) => {
    steps++;
    return service(request);
  };
  const result = await ask({ file: 'eval.oak', format: 'oak', text, prompt, images: [], selection, past }, depsWith(chat));
  if (result.errors.length > 0) throw new Error(`the file is not right: ${result.errors[0]?.message}`);
  if (result.end !== 'done') throw new Error(`it ended with ${result.end}`);
  return { text: result.text, answer: result.summary, changed: result.changed, usage: result.usage, steps };
};
