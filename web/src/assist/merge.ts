import { sameDoc } from 'oak-sync';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { mergeProposal } from '../../../src/sync/proposal.ts';
import { drawing } from '../drawing/index';
import { codecFor, formatOf } from '../spec/codec';
import { rebaseTyping } from '../sync/text-edit';

export interface Merged {
  text: string;
  doc: JsonObject;
}

/**
 * `current` with what changed from `before` to `after` on top. The two changes are put together in the text too, and
 * that one is kept when it says the same diagram: the comments and the order of a file stay. Undefined when nothing of
 * the change can go in, or one of the three texts cannot be read.
 */
export function mergeTexts(file: string, before: string, after: string, current: string): Merged | undefined {
  const codec = codecFor(file);
  const base = codec.parse(before);
  const content = codec.parse(after);
  const now = codec.parse(current);
  if (!base || !content || !now) return undefined;
  const doc = mergeProposal(now, base, content);
  const woven = rebaseTyping(before, after, current);
  const said = codec.parse(woven);
  if (said && sameDoc(said, doc)) return { text: woven, doc: said };
  if (sameDoc(doc, now)) {
    const isInAlready = !sameDoc(mergeProposal(now, content, base), now);
    return isInAlready ? { text: current, doc: now } : undefined;
  }
  const text = codec.serialize(doc, current);
  return text === undefined ? undefined : { text, doc };
}

export const canBeDrawn = async (file: string, text: string): Promise<boolean> => (await drawing.validate(text, formatOf(file) === 'oak' ? 'oak' : 'json')).length === 0;
