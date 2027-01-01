import { z } from 'zod';
import { addComment, commentsOf, isObject, replyComment, setResolved, type JsonObject, type Point } from '../model/index.js';
import { isRefusal, resolveRef, targetRef } from './refs.js';
import { defineCommand, edited, refuse, type CommandCtx } from './types.js';
import { commandsTexts } from '../i18n/commands.js';

const CommentId = z.string().min(1).describe('Comment id (see list_comments or canvas_state).');

function missingComment(doc: JsonObject, id: string): string | undefined {
  const ids = commentsOf(doc).map((c) => c.id);
  if (ids.includes(id)) return undefined;
  const t = commandsTexts().comments;
  return `${t.missing(id)} ${ids.length > 0 ? t.available(ids.join(', ')) : t.none}`;
}

/** Where a comment on `on` goes when no point is given: the top-right corner of its canvas box, else its pinned position. */
function anchorPoint(doc: JsonObject, on: string, ctx: CommandCtx): Point | undefined {
  const box = Object.hasOwn(ctx.boxes, on) ? ctx.boxes[on] : undefined;
  if (box) return { x: box.x + box.w, y: box.y };
  const pinned = isObject(doc.positions) ? doc.positions[on] : undefined;
  return isObject(pinned) && typeof pinned.x === 'number' && typeof pinned.y === 'number' ? { x: pinned.x, y: pinned.y } : undefined;
}

const reply = (doc: JsonObject, id: string, text: string, ctx: CommandCtx): JsonObject => replyComment(doc, id, { by: ctx.author.name, at: ctx.now, text });

const startThreadCommand = defineCommand({
  name: 'start_thread',
  title: 'Open a thread',
  description:
    'Pins a new comment on an element (on) or at a point (x, y) of the diagram. Use it to leave questions or notices; it is not drawn on export. One undoable step.',
  args: z.object({
    text: z.string().min(1).describe('Comment text.'),
    on: z.string().min(1).optional().describe('Id of the element it is attached to (node, zone, task, shape…).'),
    x: z.number().optional().describe('Comment point (px) if it is not on an element.'),
    y: z.number().optional(),
  }),
  scope: 'diagram',
  needs: { boxes: true },
  run(doc, args, ctx) {
    const anchor = args.on === undefined ? undefined : resolveRef(doc, args.on);
    if (anchor && isRefusal(anchor)) return refuse(anchor.refused);
    const on = anchor ? targetRef(doc, anchor) : undefined;
    if (anchor && (anchor.kind === 'edge' || anchor.kind === 'comment' || (anchor.kind === 'part' && anchor.id === undefined))) {
      return refuse(`start_thread: ${commandsTexts().comments.needsId(args.on ?? '')}`);
    }
    const near = on === undefined ? undefined : anchorPoint(doc, on, ctx);
    const x = args.x ?? near?.x ?? (on === undefined ? undefined : 0);
    const y = args.y ?? near?.y ?? (on === undefined ? undefined : 0);
    if (x === undefined || y === undefined) return refuse(`start_thread: ${commandsTexts().comments.needsAnchor}`);
    const made = addComment(doc, { at: { x, y }, ...(on === undefined ? {} : { on }), by: ctx.author.name, when: ctx.now, text: args.text });
    return { doc: made.doc, touched: [made.id], summary: commandsTexts().comments.opened(made.id, on) };
  },
});

const replyCommentCommand = defineCommand({
  name: 'reply_comment',
  title: 'Reply to a comment',
  description: 'Adds a reply to a comment of the diagram and, with resolve, marks it resolved. One undoable step.',
  args: z.object({
    id: CommentId,
    text: z.string().min(1).describe('Reply text.'),
    resolve: z.boolean().optional().describe('Mark the comment as resolved (default false).'),
  }),
  scope: 'diagram',
  run(doc, { id, text, resolve }, ctx) {
    const missing = missingComment(doc, id);
    if (missing) return refuse(missing);
    const replied = reply(doc, id, text, ctx);
    const next = resolve ? setResolved(replied, id, true) : replied;
    return edited(doc, next, [id], commandsTexts().comments.replied(id, resolve === true));
  },
});

const resolveThreadCommand = defineCommand({
  name: 'resolve_thread',
  title: 'Resolve or reopen a thread',
  description: 'Marks a comment as resolved (or, with reopen, opens it again), with an optional reply. One undoable step.',
  args: z.object({
    id: CommentId,
    reopen: z.boolean().optional().describe('Reopen instead of resolve (default false).'),
    text: z.string().min(1).optional().describe('Reply to leave in the thread (optional).'),
  }),
  scope: 'diagram',
  run(doc, { id, reopen, text }, ctx) {
    const missing = missingComment(doc, id);
    if (missing) return refuse(missing);
    const resolved = !(reopen ?? false);
    const replied = text === undefined ? doc : reply(doc, id, text, ctx);
    const t = commandsTexts().comments;
    return edited(doc, setResolved(replied, id, resolved), [id], resolved ? t.resolved(id) : t.reopened(id));
  },
});

export const COMMENT_COMMANDS = [startThreadCommand, replyCommentCommand, resolveThreadCommand];
