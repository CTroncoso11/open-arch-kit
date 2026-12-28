import { addComment, removeComment, replyComment, setResolved, type CommentView } from 'oak-format/engine/model/comments.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { commentAuthor, useComments } from '../../store/comments';
import { useDoc } from '../../store/doc';
import { activeCanvas } from '../canvas/registry';
import { anchorOf } from '../canvas/pins';

const PIN_BOX = 40;

const now = (): string => new Date().toISOString();

const changed = (fn: (doc: JsonObject) => JsonObject): boolean =>
  useDoc.getState().edit((doc) => {
    const next = fn(doc);
    return next === doc ? undefined : next;
  });

/** Saves the draft as a new comment (one undo step) and focuses it. */
export function submitDraft(text: string): boolean {
  const { draft, setDraft, setFocus } = useComments.getState();
  const body = text.trim();
  if (!draft || body === '') return false;
  const out: { id?: string } = {};
  const ok = changed((doc) => {
    const r = addComment(doc, { at: draft.at, ...(draft.on !== undefined ? { on: draft.on } : {}), by: commentAuthor(), when: now(), text: body });
    out.id = r.id;
    return r.doc;
  });
  setDraft(undefined);
  if (ok && out.id) setFocus(out.id);
  return ok;
}

export const reply = (id: string, text: string): boolean => text.trim() !== '' && changed((doc) => replyComment(doc, id, { by: commentAuthor(), at: now(), text: text.trim() }));

export const resolve = (id: string, done: boolean): boolean => changed((doc) => setResolved(doc, id, done));

export function remove(id: string): boolean {
  const ok = changed((doc) => removeComment(doc, id));
  if (ok && useComments.getState().focus === id) useComments.getState().setFocus(undefined);
  return ok;
}

/** Focuses a thread and brings its pin into view. */
export function focusComment(c: CommentView): void {
  useComments.getState().setFocus(c.id);
  const canvas = activeCanvas();
  const svg = canvas?.svg();
  if (!canvas || !svg) return;
  const at = anchorOf(svg, c);
  canvas.reveal({ x: at.x - PIN_BOX / 2, y: at.y - PIN_BOX / 2, w: PIN_BOX, h: PIN_BOX });
}
