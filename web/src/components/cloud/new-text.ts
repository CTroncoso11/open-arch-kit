import { ZodError } from 'zod';
import { isObject } from 'oak-format/engine/model/model.js';
import { collabTexts } from '../../../../src/i18n/collab.ts';
import { shellTexts } from '../../../../src/i18n/shell.ts';
import type { NewDoc } from '../../api/cloud';
import { FileKindSchema } from '../../api/schemas';
import { KEYS, readTab, writeTab } from '../../store/browser-storage';
import { createDoc, freeTitle, useCloud } from './state';

export const MAX_NEW_TEXT = 100_000;
const MAX_TITLE = 200;

/** The text of a link, until there is a session (Google leaves the page). One letter over the limit is enough to refuse it. */
export const rememberNewText = (text: string): void => void writeTab(KEYS.newText, text.slice(0, MAX_NEW_TEXT + 1));
export const newTextWaits = (): boolean => readTab(KEYS.newText) !== undefined;
export const forgetNewText = (): void => void writeTab(KEYS.newText, undefined);

/** The text that waits, only for the first who asks: one link makes one diagram. */
export function takeNewText(): string | undefined {
  const text = readTab(KEYS.newText);
  forgetNewText();
  return text;
}

/** The text cannot be a diagram, and trying again does not change that. */
export class BadTextError extends Error {}

/** What the server takes as a title: one line, not empty and not too long. */
const cleanTitle = (title: string): string =>
  title
    .replace(/\p{Cc}+/gu, ' ')
    .trim()
    .slice(0, MAX_TITLE)
    .replace(/\p{Cs}$/u, '')
    .trimEnd();

/** The document of a `.oak` text that anybody wrote; it is only read. Throws BadTextError when it cannot be drawn. */
export async function docOfText(text: string): Promise<NewDoc> {
  const t = collabTexts().app;
  if (text.length > MAX_NEW_TEXT) throw new BadTextError(t.newTooLong(MAX_NEW_TEXT));
  const [{ loadEditable }, { inspect }] = await Promise.all([import('oak-format/engine/editable-source.js'), import('oak-format/engine/read-diagram.js')]);
  const { data: content, errors, diagnose } = loadEditable(text, 'oak');
  const { value, issues } = inspect(content, false);
  const [wrong] = errors.length > 0 ? errors : issues.length > 0 ? diagnose(new ZodError(issues)) : [];
  if (wrong || !value || !isObject(content)) throw new BadTextError(t.newInvalid(wrong?.line ?? 1, wrong?.message ?? ''));
  const kind = FileKindSchema.parse(content.type);
  return { title: cleanTitle(value.title ?? '') || shellTexts().starters[kind], format: 'oak', content };
}

/** Makes the diagram of the text and opens it. It is of the person, never of the team whose list was on screen: anybody can write a link. */
export async function createFromText(text: string): Promise<void> {
  const doc = await docOfText(text);
  if (useCloud.getState().space !== null) useCloud.getState().setSpace(null);
  await createDoc({ ...doc, title: await freeTitle(doc.title) }, true);
}
