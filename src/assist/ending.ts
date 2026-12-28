import { serverTexts } from 'oak-format/engine/i18n/server.js';
import { assistAskTexts } from '../i18n/assist-ask.js';
import type { AskEnd, AskInput, AssistResult } from './ask.js';
import type { Diagnostic } from 'oak-format/engine/source-map.js';
import type { Talk } from './talk.js';

export interface Ending {
  end: AskEnd;
  /** What the model said to the person; empty when it said nothing. */
  said: string;
  /** The text to propose; missing when nothing changed. */
  text?: string;
  errors?: Diagnostic[];
}

/** What the person gets, with the default words where the model left none. */
export function resultOf({ text: before, images }: AskInput, { usage, seesImages }: Talk, { end, said, text, errors = [] }: Ending): AssistResult {
  const changed = text !== undefined;
  const { changesReady, noChanges } = serverTexts().assist;
  const summary = said.trim() || (changed ? changesReady : noChanges);
  const note = images.length > 0 && !seesImages ? `\n\n${assistAskTexts().imagesLeftOut}` : '';
  return { text: text ?? before, summary: `${summary}${note}`, changed, errors, end, usage };
}
