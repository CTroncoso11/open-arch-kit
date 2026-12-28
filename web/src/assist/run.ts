import { AssistError } from '../../../src/assist/errors.ts';
import { ask, type AskDeps, type AskInput, type AssistResult } from '../../../src/assist/ask.ts';
import type { ImagePart } from '../../../src/assist/chat.ts';
import type { EditFormat } from '../../../src/assist/prompt.ts';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';
import type { Box, JsonObject } from 'oak-format/engine/model/model.js';
import { boxesFromSvg } from 'oak-format/engine/render/boxes.js';
import { ApiError } from '../api/client';
import { drawing } from '../drawing/index';
import { formatOf, isEditableFormat } from '../spec/codec';
import { useIcons } from '../store/icons';
import { findFor } from './find';
import { loadGuideBook } from './guide';
import { progressFeed, type Progress } from './progress';
import { chatOf, type Connection } from './transport';

const LOOK_SCALE = 1;

function editFormatOf(file: string): EditFormat {
  const format = formatOf(file);
  if (!isEditableFormat(format)) throw new AssistError(400, serverTexts().assist.readOnly(file, format));
  return format;
}

/** Where the elements are drawn. A diagram that cannot be drawn has them nowhere, and the commands say so. */
async function boxesOf(doc: JsonObject, page: string | undefined, signal: AbortSignal): Promise<Record<string, Box>> {
  try {
    const { html } = await drawing.preview('copy.json', JSON.stringify(doc), page, signal, 'thumbnail');
    const { nodes, groups } = boxesFromSvg(html);
    return { ...groups, ...nodes };
  } catch (err) {
    if (err instanceof ApiError) return {};
    throw err;
  }
}

async function lookAt(file: string, text: string, page: string | undefined, signal: AbortSignal): Promise<ImagePart> {
  const [{ exportLocally }, { pictureOf }] = await Promise.all([import('../export/local/index'), import('../components/assist/pictures')]);
  const { blob } = await exportLocally({ file, text, ...(page === undefined ? {} : { page }), format: 'png', options: { scale: LOOK_SCALE }, signal });
  return pictureOf(blob);
}

/** What the conversation needs, from this browser. `validate` goes on when the person stops it: what is done is checked before it is given. */
const browserDeps = (chat: AskDeps['chat'], file: string, format: EditFormat, signal: AbortSignal): AskDeps => ({
  chat,
  guide: () => loadGuideBook(format),
  validate: (text, as) => drawing.validate(text, as),
  boxes: (doc, page) => boxesOf(doc, page, signal),
  icons: () => useIcons.getState().catalog(),
  find: findFor,
  look: (text, page) => lookAt(file, text, page, signal),
  author: { name: panelTexts().authors.assistant, agent: true },
  now: () => new Date().toISOString(),
});

export interface RunOptions {
  signal: AbortSignal;
  onProgress: (progress: Progress) => void;
}

export type Finished = Progress & { result: AssistResult };

/** Makes one request of the person in this browser. When it fails, what it did until then was already shown. */
export async function runAsk(input: Omit<AskInput, 'format'>, connection: Connection, { signal, onProgress }: RunOptions): Promise<Finished> {
  const format = editFormatOf(input.file);
  const feed = progressFeed(onProgress);
  try {
    const result = await ask({ ...input, format }, browserDeps(chatOf(connection), input.file, format, signal), { onEvent: feed.take, signal });
    return { ...feed.end(), result };
  } catch (err) {
    onProgress(feed.end());
    throw err;
  }
}
