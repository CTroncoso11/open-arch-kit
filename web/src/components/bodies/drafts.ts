import { create } from 'zustand';
import type { Body } from 'oak-format/engine/model/data/types.js';
import type { StyleLevel } from '../styles/look';

/** A body that is being written: the text the editor started from, and what it says now. */
interface BodyDraft {
  start: string;
  text: string;
}

/** Kept by document, page and body, so that a text never goes to another one and waits for the person to come back. */
export const useBodyDrafts = create<{ drafts: Readonly<Record<string, BodyDraft>> }>()(() => ({ drafts: {} }));

export const bodyKey = (place: string | undefined, name: string, level: StyleLevel | undefined): string => `${place ?? ''}\n${level ?? ''}\n${name}`;

/** `undefined`: the editor of that body closes. */
export function writeDraft(key: string, draft: BodyDraft | undefined): void {
  useBodyDrafts.setState(({ drafts: { [key]: _old, ...rest } }) => ({ drafts: draft ? { ...rest, [key]: draft } : rest }));
}

export function moveDraft(from: string, to: string): void {
  const draft = useBodyDrafts.getState().drafts[from];
  if (!draft) return;
  writeDraft(from, undefined);
  writeDraft(to, draft);
}

const isTouched = ({ start, text }: BodyDraft): boolean => start !== text;

/** An editor where nothing was written does not open again. */
export function dropUntouched(key: string): void {
  const draft = useBodyDrafts.getState().drafts[key];
  if (draft && !isTouched(draft)) writeDraft(key, undefined);
}

/** With nothing written yet, the editor follows the body. */
export const followed = (draft: BodyDraft, body: Body): BodyDraft => (isTouched(draft) ? draft : { start: body.text, text: body.text });

/** Another person (or another panel) changed the body since the editor opened, and saving would write over that. */
export const isOvertaken = ({ start, text }: BodyDraft, body: Body): boolean => body.text !== start && body.text !== text;
